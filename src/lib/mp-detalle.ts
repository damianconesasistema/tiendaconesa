// Lee la respuesta cruda que guarda el webhook de MercadoPago y saca de ahí
// lo que sirve para controlar una venta.
//
// El webhook guarda el JSON entero en mpRawResponse. En vez de agregar una
// columna por cada dato (y una migración cada vez que MercadoPago agrega
// algo), se parsea acá al mostrarlo.
//
// Todo es opcional a propósito: MercadoPago manda campos distintos según
// cómo se pagó, y un pago con dinero en cuenta no trae datos de tarjeta.

export type DetallePago = {
  metodo?: string; // visa, master, account_money, rapipago...
  tipo?: string; // credit_card, debit_card, ticket, account_money
  ultimos4?: string;
  titular?: string;
  cuotas?: number;
  /** Lo que pagó el cliente. */
  pagado?: number;
  /** Lo que queda en la cuenta después de comisiones. */
  neto?: number;
  /** Comisión de MercadoPago. */
  comision?: number;
  /** Lo que se le cobró de interés al cliente por las cuotas. */
  costoCuotas?: number;
  aprobadoEl?: Date;
  emailPagador?: string;
  idOperacion?: string;
};

function num(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function leerDetallePago(raw: string | null): DetallePago | null {
  if (!raw) return null;
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!p || typeof p !== "object") return null;

  const card = (p.card ?? {}) as Record<string, unknown>;
  const titular = (card.cardholder ?? {}) as Record<string, unknown>;
  const payer = (p.payer ?? {}) as Record<string, unknown>;
  const detalles = Array.isArray(p.fee_details)
    ? (p.fee_details as Array<Record<string, unknown>>)
    : [];

  const comision = detalles
    .filter((d) => d.type === "mercadopago_fee")
    .reduce((s, d) => s + (num(d.amount) ?? 0), 0);

  const transaction = (p.transaction_details ?? {}) as Record<string, unknown>;

  return {
    metodo: typeof p.payment_method_id === "string" ? p.payment_method_id : undefined,
    tipo: typeof p.payment_type_id === "string" ? p.payment_type_id : undefined,
    ultimos4: typeof card.last_four_digits === "string" ? card.last_four_digits : undefined,
    titular: typeof titular.name === "string" ? titular.name : undefined,
    cuotas: num(p.installments),
    pagado: num(p.transaction_amount),
    neto: num(transaction.net_received_amount),
    comision: comision || undefined,
    costoCuotas: num(transaction.installment_amount)
      ? Math.round(
          ((num(transaction.installment_amount) ?? 0) * (num(p.installments) ?? 1) -
            (num(p.transaction_amount) ?? 0)) *
            100,
        ) / 100
      : undefined,
    aprobadoEl: typeof p.date_approved === "string" ? new Date(p.date_approved) : undefined,
    emailPagador: typeof payer.email === "string" ? payer.email : undefined,
    idOperacion: p.id !== undefined ? String(p.id) : undefined,
  };
}

/** V.0.11.303: el pedido se hizo para pagar con MercadoPago (y dice en que
 *  plan). Los demas (transferencia, efectivo) estan a precio de contado: con
 *  ellos no se arma un pago de MercadoPago, que se podria pagar en cuotas. */
export function esPedidoParaMp(medio: string | null | undefined): boolean {
  const m = medio ?? "";
  return m === "mp_1pago" || /^mp_cuotas(_\d+)?$/.test(m);
}

/** V.0.11.303: null si el pago de MercadoPago cubre el pedido; si no, por que
 *  hay que revisarlo. Tiene que haber entrado el total (con el cupon de
 *  MercadoPago, si hubo; un peso de margen por redondeo) y en las cuotas que el
 *  cliente eligio y pago con su recargo: si pago 1 pago y lo pasa a 6 cuotas,
 *  esas cuotas las paga el negocio. */
export function problemaDelPagoMp(raw: unknown, total: number, medio: string | null): string | null {
  const p = (raw ?? {}) as { transaction_amount?: unknown; coupon_amount?: unknown; installments?: unknown };
  const pagado = (Number(p.transaction_amount) || 0) + (Number(p.coupon_amount) || 0);
  if (pagado + 1 < total) return `entraron $${pagado} de $${total}`;
  const cuotas = Number(p.installments) || 1;
  const m = /^mp_cuotas_(\d+)$/.exec(medio ?? "");
  const tope = medio === "mp_1pago" ? 1 : m ? Number(m[1]) : null;
  if (tope != null && cuotas > tope) return `pagó en ${cuotas} cuotas y el pedido era de ${tope}`;
  return null;
}

/** Lo que hace falta de un pago, como lo da la busqueda de Mercado Pago. */
export type PagoMp = {
  id: number | string;
  status: string;
  external_reference?: string | null;
  transaction_amount?: number;
  coupon_amount?: number;
  installments?: number;
  date_created?: string;
};

export type ControlMp = {
  estado: "pagado" | "revisar" | "espera" | "esperando" | "rechazado" | "devuelto" | "sin_pago" | "sin_respuesta";
  texto: string;
  /** La operacion, para buscarla en Mercado Pago. */
  id: string | null;
  monto: number | null;
  mpStatus: string | null;
};

/** V.0.12.127: cuanto se espera a que el cliente termine de pagar antes de
 *  decir "sin pagar". El pedido se guarda al ir a Mercado Pago; el 22/12/2026
 *  el panel decia "Sin pagar" mientras el cliente todavia estaba pagando. */
export const ESPERA_PAGO_MS = 30 * 60_000;

/** Los estados en que el pago todavia puede entrar en cualquier momento: la
 *  pantalla se pone al dia sola mientras haya alguno. */
export function pagoEnCamino(estado: ControlMp["estado"] | undefined): boolean {
  return estado === "esperando" || estado === "espera";
}

/** Que dice Mercado Pago de un pedido, mirando todos sus pagos. Un cliente
 *  puede probar varias veces: vale el aprobado, aunque despues haya otro
 *  rechazado. */
export function controlarPago(
  pagos: readonly PagoMp[],
  o: { number: number; total: number; paymentMethod: string | null; createdAt: Date },
  ahora: number = Date.now(),
): ControlMp {
  // El numero de un pedido borrado se vuelve a usar: un pago de antes de que
  // existiera este pedido no es suyo (con 10 minutos de margen por el reloj).
  const desde = o.createdAt.getTime() - 10 * 60_000;
  const suyos = pagos
    .filter((p) => p.external_reference === String(o.number) && Date.parse(p.date_created ?? "") >= desde)
    .sort((a, b) => Date.parse(b.date_created ?? "") - Date.parse(a.date_created ?? ""));
  const con = (...estados: string[]) => suyos.filter((p) => estados.includes(p.status));
  const arma = (estado: ControlMp["estado"], texto: string, p?: PagoMp): ControlMp => ({
    estado,
    texto,
    id: p ? String(p.id) : null,
    monto: p?.transaction_amount ?? null,
    mpStatus: p?.status ?? null,
  });

  const aprobados = con("approved");
  if (aprobados.length > 1)
    return arma(
      "revisar",
      `Mercado Pago tiene ${aprobados.length} pagos aprobados de este pedido (operaciones ${aprobados.map((p) => p.id).join(" y ")}): puede haber pagado dos veces.`,
      aprobados[0],
    );
  if (aprobados.length === 1) {
    const problema = problemaDelPagoMp(aprobados[0], o.total, o.paymentMethod);
    return problema
      ? arma("revisar", `Mercado Pago lo aprobó, pero ${conPuntos(problema)}.`, aprobados[0])
      : arma("pagado", "Mercado Pago confirma el pago.", aprobados[0]);
  }
  const devuelto = con("refunded", "charged_back")[0];
  if (devuelto) return arma("devuelto", "Mercado Pago devolvió este pago. No lo prepares.", devuelto);
  const espera = con("pending", "in_process", "authorized", "in_mediation")[0];
  if (espera) return arma("espera", "Mercado Pago todavía está procesando el pago. No lo prepares todavía.", espera);
  if (suyos[0]) return arma("rechazado", "Mercado Pago rechazó el pago. No lo prepares.", suyos[0]);
  if (ahora - o.createdAt.getTime() < ESPERA_PAGO_MS)
    return arma(
      "esperando",
      "Todavía no pagó: puede estar pagando en Mercado Pago ahora mismo. Cuando lo apruebe, se marca solo. No lo prepares todavía.",
    );
  return arma("sin_pago", "Mercado Pago no tiene ningún pago de este pedido. No lo prepares.");
}

/** El estado del pedido cuando entra el pago. Uno que ya se esta preparando o
 *  salio no vuelve atras. Uno cancelado si se reabre: entro plata. */
export function estadoAlPagar(status: string): string {
  return status === "pendiente" || status === "cancelado" ? "confirmado" : status;
}

/** Los montos de un motivo, con puntos de miles. */
function conPuntos(motivo: string): string {
  return motivo.replace(
    /\$(\d+(?:\.\d+)?)/g,
    (_, n: string) => "$" + Number(n).toLocaleString("es-AR", { maximumFractionDigits: 2 }),
  );
}

/** Texto legible del medio de pago guardado en Order.paymentMethod. */
export function nombreMedioDePago(paymentMethod: string | null): string {
  if (!paymentMethod) return "A coordinar";
  if (paymentMethod === "mp_1pago") return "MercadoPago · débito o 1 pago";
  if (paymentMethod.startsWith("mp_cuotas")) {
    const n = paymentMethod.split("_")[2];
    return n ? `MercadoPago · ${n} cuotas` : "MercadoPago · cuotas";
  }
  if (paymentMethod === "tarjeta") return "Tarjeta (Payway)";
  if (paymentMethod === "efectivo_local") return "Efectivo en el local";
  if (paymentMethod === "whatsapp") return "Transferencia · a coordinar";
  return paymentMethod;
}

/** Por qué hay que revisar un pago que MercadoPago aprobó, o null si está bien.
 *  El aviso de pago lo deja en mpStatusDetail como "REVISAR: ..." cuando no
 *  entró el total o se pagó en más cuotas (problemaDelPagoMp). Los montos van
 *  con puntos de miles. */
export function motivoDeRevision(status: string | null, detalle: string | null): string | null {
  const m = status === "approved" ? /^REVISAR:\s*(.+)$/.exec(detalle ?? "") : null;
  return m ? conPuntos(m[1]) : null;
}

/** Cómo se ve el estado de MercadoPago en castellano. */
export function estadoPago(status: string | null): {
  texto: string;
  tono: "ok" | "espera" | "mal";
} {
  switch (status) {
    case "approved":
      return { texto: "Aprobado", tono: "ok" };
    case "pending":
    case "in_process":
    case "authorized":
      return { texto: "Pendiente de acreditación", tono: "espera" };
    case "rejected":
      return { texto: "Rechazado", tono: "mal" };
    case "cancelled":
      return { texto: "Cancelado", tono: "mal" };
    case "refunded":
      return { texto: "Devuelto", tono: "mal" };
    case "charged_back":
      return { texto: "Contracargo", tono: "mal" };
    default:
      return { texto: status || "Sin datos", tono: "espera" };
  }
}

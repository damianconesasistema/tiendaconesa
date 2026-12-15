// Las reglas de la cuenta corriente de los clientes y sus cobranzas
// (V.0.11.289). Damian, 27/11/2026: "nos pagaron la venta a cuenta corriente
// de ayer, ahora hay que confirmar el pago"; "la transferencia fue a banco
// santander"; "tambien deberiamos anotarlo".
//
// Sin ningun import a proposito: lo usan la ruta /sistema/cobranzas, la capa
// de base (src/lib/punto-cobranzas.ts), el simulador y las pruebas con node
// solo (scripts/pruebas/punto-cobranzas.test.ts).
//
// Reglas que salen de aca:
// - Lo que debe un cliente son sus ventas con forma de pago "Cuenta
//   corriente" (factura, pedido interno y Recibo X; el remito no, porque
//   acompaña una venta que ya cuenta), menos sus notas de credito, mas sus
//   notas de debito, menos lo que ya se cobro. Lo eliminado y lo anulado no
//   cuenta.
// - Una cobranza salda una o varias ventas del mismo cliente y de la misma
//   razon social (la plata entra a una cuenta de esa razon social). Puede
//   pagar una parte: el resto sigue debiendose. Nunca mas de lo que se debe.
// - La plata se suma en centavos enteros.
//
// V.0.12.10, cuenta corriente con saldo a favor (Damian, 2/12/2026: "un
// cliente viene y me deja 1.000.000 de pesos a cuenta, y se puede ir
// descontando de ahi"; docs/superpowers/specs/2026-12-02-cuenta-corriente-
// saldo-a-favor-design.md):
// - Ademas de la cobranza que tilda ventas, el "pago a cuenta" (plata sin
//   ventas) y la "devolucion" (se le devuelve lo que tiene a favor). Son de
//   un cliente guardado (su id) en una razon social.
// - Lo que dejo a cuenta se aplica solo a sus ventas en cuenta corriente de
//   esa razon social que todavia se deben, de la mas vieja a la mas nueva.
//   Lo que sobra queda a favor. Se calcula: no se guarda la aplicacion.
// - Solo se le vende en cuenta corriente si esta habilitado y no pasa su
//   limite, que es uno solo para las tres razones sociales.

export const FORMAS_COBRO = ["transferencia", "efectivo", "mercadopago", "cheque"] as const;
export type FormaCobro = (typeof FORMAS_COBRO)[number];
export const NOMBRE_FORMA: Record<FormaCobro, string> = {
  transferencia: "Transferencia",
  efectivo: "Efectivo",
  mercadopago: "Mercado Pago",
  cheque: "Cheque",
};
/** A que tipo de cuenta entra cada forma. El cheque puede quedar sin cuenta
 *  (todavia no se deposito). */
export const CUENTAS_DE_FORMA: Record<FormaCobro, readonly string[]> = {
  transferencia: ["banco", "mercadopago"],
  efectivo: ["efectivo"],
  mercadopago: ["mercadopago"],
  cheque: ["banco"],
};

/** Los comprobantes que pueden quedar debiendose. */
export const TIPOS_DEUDA: readonly string[] = ["factura", "pedido-interno", "sin-comprobante"];
/** Los que corrigen a una factura (datos.facturaId). */
export const TIPOS_NOTA: readonly string[] = ["nota-credito", "nota-debito"];

/** V.0.12.10: que es cada fila de PuntoCobranza. */
export type TipoCobranza = "cobranza" | "a-cuenta" | "devolucion";
export const TIPOS_COBRANZA: readonly TipoCobranza[] = ["cobranza", "a-cuenta", "devolucion"];

export const MONTO_MAXIMO = 1e10;
export const MAX_IMPUTACIONES = 60;

/** "08-Cuenta corriente 30 días" (como la guarda la venta). */
export function esCuentaCorriente(forma: unknown): boolean {
  return typeof forma === "string" && (/^\s*08\s*[-.]/.test(forma) || /cuenta\s+corriente/i.test(forma));
}

const cent = (n: number): number => Math.round((Number(n) || 0) * 100);
const pesos = (c: number): number => Math.round(c) / 100;
const soloNum = (s: unknown): string => String(s ?? "").replace(/\D/g, "");
const ID = /^[A-Za-z0-9_-]{8,40}$/;

/** "$ 1.234,50", para los avisos. */
export function pesosTxt(n: number): string {
  const c = cent(n);
  const s = (Math.abs(c) / 100).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (c < 0 ? "−" : "") + "$ " + s;
}

/** Un comprobante de cuenta corriente, como lo lee la base. */
export type DocCC = {
  id: string;
  tipo: string;
  nro: string;
  sucursal: string;
  /** ISO. */
  fecha: string;
  total: number;
  forma: string;
  cliente: { id: string; n: string; doc: string };
  /** En una nota: la factura que corrige. */
  facturaId: string | null;
};

/** "Factura B 0006-00000120", "Recibo P-3001": como se nombra la venta. */
export function nroVenta(d: { tipo: string; letra: string | null; pv: string; numero: number | null; pedido: number }): string {
  const n = d.letra && d.numero != null ? `${d.letra} ${d.pv}-${String(d.numero).padStart(8, "0")}` : `P-${d.pedido}`;
  const t: Record<string, string> = {
    factura: "Factura",
    "pedido-interno": "Pedido interno",
    "sin-comprobante": "Recibo",
    "nota-credito": "Nota de crédito",
    "nota-debito": "Nota de débito",
  };
  return `${t[d.tipo] ?? "Comprobante"} ${n}`;
}

/** Un comprobante guardado (la fila de la base, con datos) como lo usa la
 *  cuenta corriente. */
export function docCCDe(d: {
  id: string;
  tipo: string;
  letra: string | null;
  pv: string;
  numero: number | null;
  pedido: number;
  sucursal: string;
  createdAt: string;
  total: number;
  cliente?: string;
  datos: unknown;
}): DocCC {
  const dt = (d.datos && typeof d.datos === "object" && !Array.isArray(d.datos) ? d.datos : {}) as Record<string, unknown>;
  const c = (dt.cliente && typeof dt.cliente === "object" ? dt.cliente : {}) as Record<string, unknown>;
  return {
    id: d.id,
    tipo: d.tipo,
    nro: nroVenta(d),
    sucursal: d.sucursal,
    fecha: d.createdAt,
    total: Number(d.total) || 0,
    forma: typeof dt.forma === "string" ? dt.forma : "",
    cliente: {
      id: typeof c.id === "string" ? c.id : "",
      n: typeof c.n === "string" && c.n ? c.n : d.cliente || "",
      doc: typeof c.doc === "string" ? c.doc : "",
    },
    facturaId: typeof dt.facturaId === "string" ? dt.facturaId : null,
  };
}

export type Imputacion = { docId: string; nro: string; monto: number };

/** Lo que importa de una cobranza para la cuenta (la base tiene mas). Sin
 *  tipo es una "cobranza" (salda las ventas tildadas). V.0.12.10: el pago a
 *  cuenta y la devolucion no tienen imputaciones: cuentan por su monto, del
 *  cliente (clienteId) en su razon social (sucursal). */
export type CobranzaCC = {
  imputaciones: readonly Imputacion[];
  anulado: boolean;
  tipo?: TipoCobranza;
  monto?: number;
  sucursal?: string;
  clienteId?: string;
};

/** Como esta un cliente en una razon social: lo que debe y lo que tiene a
 *  favor (lo que dejo a cuenta y no se uso). Nunca las dos cosas a la vez. */
export type SaldoCC = { clave: string; clienteId: string; sucursal: string; debe: number; aFavor: number };

export type Pendiente = {
  docId: string;
  tipo: string;
  nro: string;
  sucursal: string;
  fecha: string;
  total: number;
  /** Lo que movieron las notas: negativo la de credito, positivo la de debito. */
  notas: number;
  cobrado: number;
  /** V.0.12.10: lo que cubrio lo que el cliente dejo a cuenta. */
  aCuenta: number;
  /** Lo que falta (0 = pagada). */
  debe: number;
  /** De quien es: el mismo cliente tiene la misma clave en todas sus ventas. */
  clave: string;
  cliente: string;
  clienteId: string;
  clienteDoc: string;
};

export type Deudor = {
  clave: string;
  cliente: string;
  clienteId: string;
  clienteDoc: string;
  debe: number;
  /** Cuantas ventas tiene sin pagar del todo. */
  ventas: number;
  /** La venta sin pagar mas vieja (ISO). "" si no debe ninguna venta. */
  desde: string;
  /** V.0.12.104: lo que debe y no es de una venta (deudaSinVenta); ya esta
   *  sumado en debe. */
  sinVenta: number;
};

/** Lo que debe un cliente guardado y no es de ninguna venta. */
export type DeudaSuelta = { clienteId: string; cliente: string; clienteDoc: string; debe: number };

const nombreClave = (n: string) =>
  "n:" + String(n || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** La cuenta corriente: cuanto debe cada venta (las pagadas tambien, con
 *  debe 0) y como esta cada cliente en cada razon social. Cada venta lleva
 *  la clave de su cliente: el id del cliente; si la venta no lo tiene (se
 *  escribio a mano), su CUIT o DNI, que se junta con el cliente guardado que
 *  tiene ese documento, salvo que el documento este en mas de un cliente
 *  (docsRepetidos, o dos clientes distintos en las ventas): ahi queda aparte,
 *  para que la plata de uno nunca pague lo de otro. Lo que el cliente dejo a
 *  cuenta paga sus ventas de esa razon social de la mas vieja a la mas nueva.
 *  Las ventas, ordenadas de la mas vieja a la mas nueva. */
export function cuentaCorriente(
  docs: readonly DocCC[],
  notas: readonly DocCC[],
  cobranzas: readonly CobranzaCC[],
  docsRepetidos: ReadonlySet<string> = new Set(),
): { pendientes: Pendiente[]; saldos: SaldoCC[] } {
  const ventas = docs.filter((d) => TIPOS_DEUDA.includes(d.tipo) && esCuentaCorriente(d.forma));
  const ajuste = new Map<string, number>();
  for (const n of notas) {
    if (!n.facturaId || !TIPOS_NOTA.includes(n.tipo)) continue;
    ajuste.set(n.facturaId, (ajuste.get(n.facturaId) ?? 0) + (n.tipo === "nota-credito" ? -cent(n.total) : cent(n.total)));
  }
  const cobrado = new Map<string, number>();
  for (const c of cobranzas) {
    if (c.anulado || (c.tipo ?? "cobranza") !== "cobranza") continue;
    for (const i of c.imputaciones) cobrado.set(i.docId, (cobrado.get(i.docId) ?? 0) + cent(i.monto));
  }
  // Las claves: el id; sin id, el documento si es de un solo cliente; si no,
  // el nombre.
  const idsDeDoc = new Map<string, Set<string>>();
  for (const d of ventas) {
    const doc = soloNum(d.cliente.doc);
    if (!ID.test(d.cliente.id) || doc.length < 7) continue;
    const ids = idsDeDoc.get(doc) ?? new Set<string>();
    ids.add(d.cliente.id);
    idsDeDoc.set(doc, ids);
  }
  const claveDe = (d: DocCC): string => {
    if (ID.test(d.cliente.id)) return d.cliente.id;
    const doc = soloNum(d.cliente.doc);
    if (doc.length >= 7) {
      const ids = idsDeDoc.get(doc);
      return ids && ids.size === 1 && !docsRepetidos.has(doc) ? [...ids][0] : "doc:" + doc;
    }
    return nombreClave(d.cliente.n);
  };
  // Lo que dejo cada cliente en cada razon social, menos lo devuelto.
  const lugar = (clave: string, sucursal: string) => clave + "|" + sucursal;
  const pozo = new Map<string, number>();
  for (const c of cobranzas) {
    const tipo = c.tipo ?? "cobranza";
    if (c.anulado || tipo === "cobranza" || !c.sucursal || !ID.test(String(c.clienteId ?? ""))) continue;
    const l = lugar(String(c.clienteId), c.sucursal);
    pozo.set(l, (pozo.get(l) ?? 0) + (tipo === "a-cuenta" ? 1 : -1) * cent(c.monto ?? 0));
  }
  const filas = ventas
    .map((d) => {
      const t = cent(d.total), a = ajuste.get(d.id) ?? 0, c = cobrado.get(d.id) ?? 0;
      return { d, t, a, c, resto: Math.max(0, t + a - c), clave: claveDe(d) };
    })
    .sort((x, y) => (x.d.fecha < y.d.fecha ? -1 : x.d.fecha > y.d.fecha ? 1 : 0));
  // Revision final: lo que se cobro de mas de una venta (una nota de credito
  // despues de cobrarla, o se le bajo el total) y lo cobrado de una venta que
  // ya no esta (se elimino, o es la que se esta editando) es plata del
  // cliente: queda a favor y paga lo que debe. Sin cliente guardado no hay
  // a quien ponersela.
  const ventaIds = new Set(ventas.map((d) => d.id));
  for (const f of filas) {
    const sobra = f.c - (f.t + f.a);
    if (sobra > 0 && ID.test(f.clave)) {
      const l = lugar(f.clave, f.d.sucursal);
      pozo.set(l, (pozo.get(l) ?? 0) + sobra);
    }
  }
  for (const c of cobranzas) {
    if (c.anulado || (c.tipo ?? "cobranza") !== "cobranza" || !c.sucursal || !ID.test(String(c.clienteId ?? ""))) continue;
    for (const i of c.imputaciones) {
      if (ventaIds.has(i.docId)) continue;
      const l = lugar(String(c.clienteId), c.sucursal);
      pozo.set(l, (pozo.get(l) ?? 0) + cent(i.monto));
    }
  }
  const pendientes: Pendiente[] = filas.map((f) => {
    let usado = 0;
    if (ID.test(f.clave)) {
      const l = lugar(f.clave, f.d.sucursal);
      const hay = pozo.get(l) ?? 0;
      usado = Math.max(0, Math.min(hay, f.resto));
      if (usado) pozo.set(l, hay - usado);
    }
    return {
      docId: f.d.id,
      tipo: f.d.tipo,
      nro: f.d.nro,
      sucursal: f.d.sucursal,
      fecha: f.d.fecha,
      total: pesos(f.t),
      notas: pesos(f.a),
      cobrado: pesos(f.c),
      aCuenta: pesos(usado),
      debe: pesos(f.resto - usado),
      clave: f.clave,
      cliente: f.d.cliente.n,
      clienteId: ID.test(f.d.cliente.id) ? f.d.cliente.id : "",
      clienteDoc: soloNum(f.d.cliente.doc),
    };
  });
  const sal = new Map<string, { clave: string; clienteId: string; sucursal: string; debe: number; aFavor: number }>();
  const de = (clave: string, clienteId: string, sucursal: string) => {
    const l = lugar(clave, sucursal);
    let x = sal.get(l);
    if (!x) sal.set(l, (x = { clave, clienteId, sucursal, debe: 0, aFavor: 0 }));
    return x;
  };
  for (const p of pendientes) de(p.clave, ID.test(p.clave) ? p.clave : p.clienteId, p.sucursal).debe += cent(p.debe);
  for (const [l, queda] of pozo) {
    const [clave, sucursal] = l.split("|");
    // Negativo: se le devolvio mas de lo que dejo (se anulo el pago a cuenta
    // despues de devolverle): eso lo debe.
    if (queda >= 0) de(clave, clave, sucursal).aFavor += queda;
    else de(clave, clave, sucursal).debe += -queda;
  }
  return {
    pendientes,
    saldos: [...sal.values()].map((x) => ({ ...x, debe: pesos(x.debe), aFavor: pesos(x.aFavor) })),
  };
}

/** Cuanto debe cada venta de cuenta corriente (ver cuentaCorriente). */
export function calcularDeudas(
  docs: readonly DocCC[],
  notas: readonly DocCC[],
  cobranzas: readonly CobranzaCC[],
  docsRepetidos?: ReadonlySet<string>,
): Pendiente[] {
  return cuentaCorriente(docs, notas, cobranzas, docsRepetidos).pendientes;
}

/** Como esta ese cliente en esa razon social (en cero si no tiene nada). */
export function saldoCCDe(saldos: readonly SaldoCC[], clienteId: string, sucursal: string): SaldoCC {
  return (
    saldos.find((x) => x.clienteId === clienteId && x.sucursal === sucursal) ?? { clave: clienteId, clienteId, sucursal, debe: 0, aFavor: 0 }
  );
}

/** V.0.12.103: lo que debe en esa razon social y no es de ninguna venta: se le
 *  devolvio saldo y despues se anulo el pago a cuenta. No esta en las ventas
 *  pendientes, asi que hay que decirlo aparte. */
export function deudaSinVenta(
  cc: { pendientes: readonly Pendiente[]; saldos: readonly SaldoCC[] },
  clienteId: string,
  sucursal: string,
): number {
  let c = cent(saldoCCDe(cc.saldos, clienteId, sucursal).debe);
  for (const p of cc.pendientes) if (p.clave === clienteId && p.sucursal === sucursal) c -= cent(p.debe);
  return pesos(Math.max(0, c));
}

/** Los que deben algo, el que mas debe primero. */
export function deudores(pend: readonly Pendiente[], sueltas: readonly DeudaSuelta[] = []): Deudor[] {
  const g = new Map<string, { d: Deudor; c: number }>();
  for (const p of pend) {
    if (!(p.debe > 0)) continue;
    let x = g.get(p.clave);
    if (!x) {
      x = { d: { clave: p.clave, cliente: p.cliente, clienteId: p.clienteId, clienteDoc: p.clienteDoc, debe: 0, ventas: 0, desde: p.fecha, sinVenta: 0 }, c: 0 };
      g.set(p.clave, x);
    }
    x.c += cent(p.debe);
    x.d.ventas++;
    if (p.fecha < x.d.desde) x.d.desde = p.fecha;
    // El nombre y los datos de la venta mas nueva (el cliente pudo cambiar de nombre).
    x.d.cliente = p.cliente || x.d.cliente;
    if (p.clienteId) x.d.clienteId = p.clienteId;
    if (p.clienteDoc) x.d.clienteDoc = p.clienteDoc;
  }
  // La clave de un cliente guardado es su id: se abre igual que los demas.
  for (const s of sueltas) {
    if (!(cent(s.debe) > 0)) continue;
    let x = g.get(s.clienteId);
    if (!x) {
      x = { d: { clave: s.clienteId, cliente: s.cliente, clienteId: s.clienteId, clienteDoc: s.clienteDoc, debe: 0, ventas: 0, desde: "", sinVenta: 0 }, c: 0 };
      g.set(s.clienteId, x);
    }
    // Una venta con el cliente escrito a mano no trae el id, y sin el id no se
    // le puede cobrar.
    if (!x.d.clienteId) x.d.clienteId = s.clienteId;
    x.c += cent(s.debe);
    x.d.sinVenta = pesos(cent(x.d.sinVenta) + cent(s.debe));
  }
  return [...g.values()].map((x) => ({ ...x.d, debe: pesos(x.c) })).sort((a, b) => b.debe - a.debe || a.cliente.localeCompare(b.cliente, "es"));
}

/** Si esa venta es de ese cliente: por su clave (la de la lista de los que
 *  deben), por su id o por su CUIT o DNI. */
export function esDelCliente(p: Pendiente, c: { clave?: string; id?: string; doc?: string }): boolean {
  const clave = String(c.clave ?? ""), id = String(c.id ?? ""), doc = soloNum(c.doc);
  return (!!clave && p.clave === clave) || (ID.test(id) && (p.clave === id || p.clienteId === id)) || (doc.length >= 7 && p.clienteDoc === doc);
}

export type PedidoCobranza = {
  idLocal: string;
  forma: FormaCobro;
  cuentaId: string | null;
  /** YYYY-MM-DD del pago, o null = hoy. */
  dia: string | null;
  operacion: string;
  nota: string;
  imputaciones: { docId: string; monto: number }[];
};

const texto = (x: unknown, max: number): string =>
  typeof x === "string" ? x.replace(/[<>]/g, "").replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

const esDia = (x: unknown): x is string => {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const t = Date.parse(x + "T12:00:00Z");
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === x;
};

/** El dia del pago (null = hoy). String = el error. */
function diaDelPago(x: unknown, hoy: string): { dia: string | null } | string {
  if (x == null || x === "") return { dia: null };
  if (!esDia(x)) return "La fecha del pago no se entiende.";
  if (x > hoy) return "La fecha del pago no puede ser de más adelante.";
  if (Date.parse(hoy + "T12:00:00Z") - Date.parse(x + "T12:00:00Z") > 400 * 86_400_000)
    return "La fecha del pago es de hace más de un año: revisala.";
  return { dia: x === hoy ? null : x };
}

/** Lo que manda la pagina para cobrar. String = el error. */
export function limpiarPedidoCobranza(x: unknown, hoy: string): PedidoCobranza | string {
  if (!x || typeof x !== "object") return "No entendí el cobro.";
  const o = x as Record<string, unknown>;
  const idLocal = typeof o.idLocal === "string" ? o.idLocal : "";
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(idLocal)) return "Falta la marca del cobro: recargá la página.";
  const forma = String(o.forma ?? "") as FormaCobro;
  if (!FORMAS_COBRO.includes(forma)) return "Elegí cómo pagó: transferencia, efectivo, Mercado Pago o cheque.";
  const cuentaId = typeof o.cuentaId === "string" && o.cuentaId.trim() ? o.cuentaId.trim().slice(0, 40) : null;
  if (!cuentaId && forma !== "cheque") return "Elegí a qué cuenta entró la plata.";
  const dp = diaDelPago(o.dia, hoy);
  if (typeof dp === "string") return dp;
  const dia = dp.dia;
  if (!Array.isArray(o.imputaciones) || !o.imputaciones.length) return "Tildá qué venta paga.";
  if (o.imputaciones.length > MAX_IMPUTACIONES) return `Se cobran hasta ${MAX_IMPUTACIONES} ventas de una vez.`;
  const imputaciones: { docId: string; monto: number }[] = [];
  const vistos = new Set<string>();
  for (const i of o.imputaciones as unknown[]) {
    const r = (i && typeof i === "object" ? i : {}) as Record<string, unknown>;
    const docId = typeof r.docId === "string" ? r.docId : "";
    if (!ID.test(docId)) return "Una de las ventas no se entiende: recargá la página.";
    if (vistos.has(docId)) return "La misma venta vino dos veces.";
    vistos.add(docId);
    const m = typeof r.monto === "number" ? r.monto : Number.NaN;
    if (!Number.isFinite(m) || m <= 0) return "Lo que paga cada venta tiene que ser mayor que cero.";
    if (m > MONTO_MAXIMO) return "El monto es demasiado grande.";
    const monto = pesos(cent(m));
    if (!(monto > 0)) return "Lo que paga cada venta tiene que ser mayor que cero.";
    imputaciones.push({ docId, monto });
  }
  return {
    idLocal,
    forma,
    cuentaId,
    dia,
    operacion: texto(o.operacion, 120),
    nota: texto(o.nota, 200),
    imputaciones,
  };
}

export type CobranzaArmada = {
  sucursal: string;
  clave: string;
  cliente: string;
  clienteId: string;
  clienteDoc: string;
  monto: number;
  imputaciones: Imputacion[];
};

/** Revisa el cobro contra lo que se debe hoy. String = el error. */
export function armarCobranza(p: PedidoCobranza, pend: readonly Pendiente[]): CobranzaArmada | string {
  const porId = new Map(pend.map((x) => [x.docId, x]));
  const imputaciones: Imputacion[] = [];
  let sucursal = "", clave = "", total = 0;
  let ultima: Pendiente | null = null;
  for (const i of p.imputaciones) {
    const x = porId.get(i.docId);
    if (!x) return "Una de las ventas ya no figura en cuenta corriente: recargá la ventana.";
    if (!(x.debe > 0)) return `${x.nro}: ya se pagó todo.`;
    if (cent(i.monto) > cent(x.debe)) return `${x.nro}: quedan ${pesosTxt(x.debe)}, no se puede cobrar más que eso.`;
    if (clave && x.clave !== clave) return "Las ventas son de clientes distintos: cobralas por separado.";
    if (sucursal && x.sucursal !== sucursal)
      return "Las ventas son de razones sociales distintas: cobralas por separado (la plata entra a la cuenta de cada una).";
    clave = x.clave;
    sucursal = x.sucursal;
    total += cent(i.monto);
    imputaciones.push({ docId: x.docId, nro: x.nro, monto: pesos(cent(i.monto)) });
    if (!ultima || x.fecha >= ultima.fecha) ultima = x;
  }
  if (!ultima || !(total > 0)) return "Tildá qué venta paga.";
  return {
    sucursal,
    clave,
    cliente: ultima.cliente,
    clienteId: pend.find((x) => x.clave === clave && x.clienteId)?.clienteId ?? "",
    clienteDoc: pend.find((x) => x.clave === clave && x.clienteDoc)?.clienteDoc ?? "",
    monto: pesos(total),
    imputaciones,
  };
}

/** Si la plata puede entrar a esa cuenta. null = puede. */
export function revisarCuenta(
  forma: FormaCobro,
  cuenta: { tipo: string; sucursal: string; activa: boolean } | null,
  sucursal: string,
): string | null {
  if (!cuenta) return forma === "cheque" ? null : "Elegí a qué cuenta entró la plata.";
  if (!cuenta.activa) return "Esa cuenta está dada de baja.";
  if (cuenta.sucursal !== sucursal) return "La cuenta tiene que ser de la misma razón social que la venta.";
  if (!CUENTAS_DE_FORMA[forma].includes(cuenta.tipo))
    return forma === "efectivo"
      ? "El efectivo entra a una caja de efectivo."
      : forma === "mercadopago"
        ? "Lo de Mercado Pago entra a la cuenta de Mercado Pago."
        : forma === "cheque"
          ? "Un cheque se deposita en un banco."
          : "Una transferencia entra a un banco o a Mercado Pago.";
  return null;
}

/** "00000012". */
export const nroRecibo = (n: number): string => String(Math.max(0, Math.round(n))).padStart(8, "0");

/** El detalle del movimiento en la cuenta (Cuentas y gastos). */
export function detalleCobranza(
  a: Pick<CobranzaArmada, "cliente" | "imputaciones">,
  numero: number,
  forma: FormaCobro,
  operacion: string,
): string {
  const ventas = a.imputaciones.map((i) => i.nro).join(", ");
  const s = `${a.cliente} · ${ventas} · recibo ${nroRecibo(numero)} · ${NOMBRE_FORMA[forma]}${operacion ? ` ${operacion}` : ""}`;
  return s.replace(/[<>]/g, "").slice(0, 200);
}

// ------------------------------------------ V.0.12.10: SALDO A FAVOR
/** El cliente como lo mira el control de la venta en cuenta corriente. */
export type ClienteCC = {
  id: string;
  nombre: string;
  ccHabilitada: boolean;
  limite: number;
  /** V.0.12.19: las sucursales donde tiene cuenta corriente ("srl", "cnc", "tsl"). */
  ccSucursales: readonly string[];
};

/** V.0.12.19: las sucursales, en orden. Son las de SUCURSALES_PUNTO
 *  (src/lib/punto-permisos.ts; una prueba mira que sean las mismas): aca van
 *  copiadas para que este archivo no importe nada y se pruebe con node solo. */
export const SUCURSALES_CC: readonly { id: string; nombre: string }[] = [
  { id: "srl", nombre: "CONESA SRL" },
  { id: "cnc", nombre: "SANITARIOS CNC" },
  { id: "tsl", nombre: "TRASLASIERRA" },
];
const nombreSucCC = (id: string) => SUCURSALES_CC.find((x) => x.id === id)?.nombre ?? id;
const listaSucCC = (ids: readonly string[]) => {
  const n = ids.map(nombreSucCC);
  return n.length > 1 ? n.slice(0, -1).join(", ") + " y " + n[n.length - 1] : n[0] ?? "";
};

/** V.0.12.19: ¿tiene cuenta corriente en esa sucursal? */
export function ccEnSucursal(c: { ccHabilitada: boolean; ccSucursales: readonly string[] }, sucursal: string): boolean {
  return !!c.ccHabilitada && c.ccSucursales.includes(sucursal);
}

/** V.0.12.103: donde se le puede anotar un pago a cuenta: en las sucursales
 *  donde tiene la cuenta corriente. Dado de baja o sin habilitar, en ninguna
 *  (lo mismo que controla la ruta al guardarlo). */
export function sucursalesPagoACuenta(
  c: { ccHabilitada: boolean; inactivo: boolean; ccSucursales: readonly string[] } | null,
): string[] {
  return c && c.ccHabilitada && !c.inactivo ? [...c.ccSucursales] : [];
}

/**
 * V.0.12.19. Damián: "tiene que haber un botón que se pueda habilitar por
 * sucursal [...] eso debería setearse y no cambiarse, salvo Gerencia". Las
 * sucursales con que queda la cuenta corriente de un cliente:
 * - pedidas undefined = no se tocan (cambiar el límite, deshabilitar);
 * - la primera vez las elige el que la habilita, entre las suyas;
 * - ya puestas, solo Gerencia las cambia;
 * - deshabilitar no las borra: al volver a habilitarla siguen las mismas.
 */
export function sucursalesCC(
  pedidas: unknown,
  antes: readonly string[],
  yo: { gerencia: boolean; sucursales: readonly string[] | null },
  habilitada: boolean,
): { sucursales: string[] } | { error: string } {
  let quedan: string[];
  if (pedidas === undefined) quedan = SUCURSALES_CC.map((x) => x.id).filter((id) => antes.includes(id));
  else {
    if (!Array.isArray(pedidas)) return { error: "No entendí en qué sucursales." };
    if (pedidas.some((x) => typeof x !== "string" || !SUCURSALES_CC.some((s) => s.id === x))) return { error: "Esa sucursal no existe." };
    quedan = SUCURSALES_CC.map((x) => x.id).filter((id) => pedidas.includes(id));
    const mismas = quedan.length === antes.length && quedan.every((id) => antes.includes(id));
    if (!yo.gerencia && !mismas) {
      if (antes.length) return { error: "Las sucursales de la cuenta corriente ya están puestas: las cambia Gerencia." };
      const fuera = yo.sucursales ? quedan.filter((id) => !yo.sucursales!.includes(id)) : [];
      if (fuera.length) return { error: "Solo la podés habilitar en tus sucursales: " + listaSucCC(yo.sucursales!) + "." };
    }
  }
  if (habilitada && !quedan.length) return { error: "Elegí en qué sucursal tiene cuenta corriente." };
  return { sucursales: quedan };
}

/** null si se le puede vender en cuenta corriente; si no, por que no. El
 *  limite es uno solo: suma lo que debe en las otras razones sociales y, en
 *  la de esta venta, lo que debe menos lo que tiene a favor mas esta venta.
 *  Lo que tiene a favor en una razon social no paga lo de otra. */
export function revisarVentaCC(c: ClienteCC | null, sucursal: string, total: number, saldos: readonly SaldoCC[]): string | null {
  if (!c || !ID.test(c.id)) return "Para vender en cuenta corriente elegí un cliente guardado.";
  if (!c.ccHabilitada)
    return `${c.nombre} no tiene la cuenta corriente habilitada. La habilita el que tiene el permiso "Habilitar cuenta corriente".`;
  if (!ccEnSucursal(c, sucursal))
    return `${c.nombre} tiene la cuenta corriente habilitada en ${listaSucCC(c.ccSucursales)}, no en ${nombreSucCC(sucursal)}.`;
  const lim = Math.max(0, cent(c.limite));
  let otras = 0;
  for (const x of saldos) if (x.clienteId === c.id && x.sucursal !== sucursal) otras += cent(x.debe);
  const aca = saldoCCDe(saldos, c.id, sucursal);
  const despues = cent(aca.debe) - cent(aca.aFavor) + cent(total);
  // Revision final: si la paga entera con lo que dejo aca, no aumenta lo que
  // debe: sale aunque deba en otra razon social.
  if (despues <= 0) return null;
  const deuda = otras + despues;
  if (deuda <= lim) return null;
  if (otras > lim)
    return `Debe ${pesosTxt(pesos(otras))} en otra razón social y su límite es ${pesosTxt(pesos(lim))}: primero hay que cobrar eso, o cobrá esta venta con otra forma.`;
  const falta = pesosTxt(pesos(deuda - lim));
  return lim === 0
    ? `Le quedan ${pesosTxt(aca.aFavor)} a favor y la venta es de ${pesosTxt(total)}. Anotá antes un pago a cuenta por ${falta}, o cobrala con otra forma.`
    : `Con esta venta debería ${pesosTxt(pesos(deuda))} y su límite es ${pesosTxt(pesos(lim))}. Anotá antes un pago a cuenta por ${falta}, o cobrala con otra forma.`;
}

export type PedidoACuenta = {
  idLocal: string;
  clienteId: string;
  forma: FormaCobro;
  cuentaId: string | null;
  dia: string | null;
  operacion: string;
  nota: string;
  monto: number;
};

/** El monto de un pago a cuenta o una devolucion. String = el error. */
function montoDe(x: unknown): number | string {
  const m = typeof x === "number" ? x : Number.NaN;
  if (!Number.isFinite(m) || m <= 0) return "El monto tiene que ser mayor que cero.";
  if (m > MONTO_MAXIMO) return "El monto es demasiado grande.";
  const monto = pesos(cent(m));
  return monto > 0 ? monto : "El monto tiene que ser mayor que cero.";
}

/** Lo que manda la pagina para un pago a cuenta. String = el error. */
export function limpiarPedidoACuenta(x: unknown, hoy: string): PedidoACuenta | string {
  if (!x || typeof x !== "object") return "No entendí el pago.";
  const o = x as Record<string, unknown>;
  const idLocal = typeof o.idLocal === "string" ? o.idLocal : "";
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(idLocal)) return "Falta la marca del pago: recargá la página.";
  const clienteId = typeof o.clienteId === "string" ? o.clienteId.trim() : "";
  if (!ID.test(clienteId)) return "Elegí el cliente.";
  const forma = String(o.forma ?? "") as FormaCobro;
  if (!FORMAS_COBRO.includes(forma)) return "Elegí cómo pagó: transferencia, efectivo, Mercado Pago o cheque.";
  const cuentaId = typeof o.cuentaId === "string" && o.cuentaId.trim() ? o.cuentaId.trim().slice(0, 40) : null;
  if (!cuentaId && forma !== "cheque") return "Elegí a qué cuenta entró la plata.";
  const dp = diaDelPago(o.dia, hoy);
  if (typeof dp === "string") return dp;
  const monto = montoDe(o.monto);
  if (typeof monto === "string") return monto;
  return { idLocal, clienteId, forma, cuentaId, dia: dp.dia, operacion: texto(o.operacion, 120), nota: texto(o.nota, 200), monto };
}

export type PedidoDevolucion = { idLocal: string; clienteId: string; cuentaId: string; dia: string | null; nota: string; monto: number };

/** Lo que manda la pagina para devolver el saldo a favor. String = el error. */
export function limpiarPedidoDevolucion(x: unknown, hoy: string): PedidoDevolucion | string {
  if (!x || typeof x !== "object") return "No entendí la devolución.";
  const o = x as Record<string, unknown>;
  const idLocal = typeof o.idLocal === "string" ? o.idLocal : "";
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(idLocal)) return "Falta la marca de la devolución: recargá la página.";
  const clienteId = typeof o.clienteId === "string" ? o.clienteId.trim() : "";
  if (!ID.test(clienteId)) return "Elegí el cliente.";
  const cuentaId = typeof o.cuentaId === "string" && o.cuentaId.trim() ? o.cuentaId.trim().slice(0, 40) : "";
  if (!cuentaId) return "Elegí de qué cuenta sale la plata.";
  const dp = diaDelPago(o.dia, hoy);
  if (typeof dp === "string") return dp;
  const monto = montoDe(o.monto);
  if (typeof monto === "string") return monto;
  return { idLocal, clienteId, cuentaId, dia: dp.dia, nota: texto(o.nota, 200), monto };
}

/** null si se le puede devolver ese monto: no mas de lo que tiene a favor. */
export function revisarDevolucion(monto: number, s: SaldoCC): string | null {
  return cent(monto) > cent(s.aFavor)
    ? `Tiene ${pesosTxt(s.aFavor)} a favor en esta razón social: no se puede devolver más.`
    : null;
}

/** V.0.12.104: el pago a cuenta de un cliente sin la cuenta corriente
 *  habilitada (o no en esa sucursal, o dado de baja): solo para cancelar lo
 *  que debe y no es de una venta, sin pasarse (no puede quedarle plata a
 *  favor). Lo de las ventas se le cobra como siempre. `sinCC`: por que no la
 *  tiene. String = por que no. */
export function revisarPagoSinCC(monto: number, sinVenta: number, sinCC: string): string | null {
  // Sin deuda se llega aca si otra caja la cobro recien.
  if (!(cent(sinVenta) > 0)) return `${sinCC} Y fuera de sus ventas no debe nada: volvé a abrir su cuenta.`;
  return cent(monto) > cent(sinVenta) ? `${sinCC} Se le puede cobrar lo que debe: hasta ${pesosTxt(sinVenta)}.` : null;
}

/** El detalle del movimiento de un pago a cuenta (Cuentas y gastos). */
export function detalleACuenta(cliente: string, numero: number, forma: FormaCobro, operacion: string): string {
  const s = `${cliente} · pago a cuenta · recibo ${nroRecibo(numero)} · ${NOMBRE_FORMA[forma]}${operacion ? ` ${operacion}` : ""}`;
  return s.replace(/[<>]/g, "").slice(0, 200);
}

/** El detalle del movimiento de una devolucion (Cuentas y gastos). */
export function detalleDevolucion(cliente: string, numero: number): string {
  return `${cliente} · devolución del saldo a favor · constancia ${nroRecibo(numero)}`.replace(/[<>]/g, "").slice(0, 200);
}

/** Antes de anular un pago a cuenta que ya no esta entero a favor: cuanto pasa
 *  a deber. null si lo que tiene a favor alcanza (anularlo no lo deja
 *  debiendo). V.0.12.103: decia "ya se usaron $ X de este pago", y podia ser
 *  plata que se le devolvio, o de otro pago a cuenta. Dice la razon social:
 *  en otra puede tener plata a favor, que no cuenta aca. */
export function avisoAnularACuenta(monto: number, s: Pick<SaldoCC, "debe" | "aFavor" | "sucursal">): string | null {
  const falta = cent(monto) - cent(s.aFavor);
  if (falta <= 0) return null;
  const en = nombreSucCC(s.sucursal);
  const queda = cent(s.aFavor) > 0
    ? `al cliente le quedan ${pesosTxt(s.aFavor)} a favor en ${en}: lo demás ya se usó o se le devolvió`
    : `al cliente no le queda nada a favor en ${en}: ya se usó o se le devolvió`;
  const debe = cent(s.debe);
  const pasa = debe > 0
    ? `pasa a deber ${pesosTxt(pesos(debe + falta))} (hoy debe ${pesosTxt(s.debe)})`
    : `queda debiendo ${pesosTxt(pesos(falta))}`;
  return `Este pago a cuenta es de ${pesosTxt(monto)} y ${queda}. Si lo anulás, ahí ${pasa}.`;
}

const NOMBRE_ANULADO: Record<TipoCobranza, string> = {
  cobranza: "la cobranza",
  "a-cuenta": "el pago a cuenta",
  devolucion: "la devolución",
};

/** El motivo que queda en el movimiento de la cuenta cuando se anula la
 *  cobranza, el pago a cuenta o la devolucion. */
export function motivoPorAnular(tipo: TipoCobranza, motivo: string): string {
  return `Se anuló ${NOMBRE_ANULADO[tipo]}: ${motivo}`.slice(0, 200);
}

/** V.0.12.105: que pasa al anular la cobranza de una venta. Si el cliente
 *  tiene plata a favor en esa razon social, la venta se paga sola con eso (con
 *  plata a favor no debe ninguna otra). Decia siempre "vuelve a deberse". */
export function efectoAnularCobranza(monto: number, s: { aFavor: number; sucursal: string }): string {
  const m = cent(monto), a = Math.max(0, cent(s.aFavor));
  if (!a) return "la venta vuelve a deberse";
  const en = nombreSucCC(s.sucursal);
  if (a < m) return `la venta vuelve a deberse: se usan los ${pesosTxt(pesos(a))} que tiene a favor en ${en} y queda debiendo ${pesosTxt(pesos(m - a))}`;
  return `la venta se paga sola con los ${pesosTxt(pesos(a))} que tiene a favor en ${en}` +
    (a > m ? `: le quedan ${pesosTxt(pesos(a - m))} a favor` : " y no le queda nada a favor");
}

/** Al anular un movimiento desde Cuentas y gastos: que mas se anulo. null =
 *  nada (un movimiento anotado a mano). `s`: la cobranza y lo que el cliente
 *  tenia a favor antes de anularla. */
export function notaAlAnular(tipo: TipoCobranza | null, s?: { monto: number; aFavor: number; sucursal: string } | null): string | null {
  if (!tipo) return null;
  if (tipo === "a-cuenta") return "El pago a cuenta también se anuló: esa plata deja de contar para el cliente.";
  if (tipo === "devolucion") return "La devolución también se anuló: esa plata vuelve al cliente, paga lo que debe y lo que sobre le queda a favor.";
  if (!s || !(cent(s.aFavor) > 0)) return "La cobranza también se anuló: la venta vuelve a deberse y la podés cobrar de nuevo.";
  return `La cobranza también se anuló: ${efectoAnularCobranza(s.monto, s)}.` + (cent(s.aFavor) < cent(s.monto) ? " La podés cobrar de nuevo." : "");
}

/** El limite y la habilitacion de un cliente que llega del Excel de GBP: el
 *  que ya esta conserva los suyos; uno nuevo trae el limite del Excel (y
 *  queda habilitado si es mayor que cero) solo si el que importa tiene el
 *  permiso "Habilitar cuenta corriente". */
export function camposCCDelImport(
  viejo: { limite: number; ccHabilitada: boolean } | null,
  limiteExcel: number,
  puedeHabilitar: boolean,
): { limite: number; ccHabilitada: boolean } {
  if (viejo) return { limite: viejo.limite, ccHabilitada: viejo.ccHabilitada };
  const limite = puedeHabilitar && Number.isFinite(limiteExcel) && limiteExcel > 0 ? pesos(cent(limiteExcel)) : 0;
  return { limite, ccHabilitada: limite > 0 };
}

// ---------------------------------------------------- el comprobante adjunto
// V.0.11.292. Damian: "agregale adjuntar comprobante" (la foto o el PDF de la
// transferencia). La pagina achica las fotos antes de mandarlas.
export const TIPOS_ADJUNTO: readonly string[] = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export const MAX_ADJUNTO = 6 * 1024 * 1024;

export type AdjuntoPedido = { tipo: string; nombre: string; base64: string; bytes: number };

/** Lo que manda la pagina para adjuntar. String = el error. */
export function limpiarAdjunto(x: unknown): AdjuntoPedido | string {
  if (!x || typeof x !== "object") return "No llegó el comprobante.";
  const o = x as Record<string, unknown>;
  const tipo = typeof o.tipo === "string" ? o.tipo.toLowerCase().trim() : "";
  if (!TIPOS_ADJUNTO.includes(tipo)) return "El comprobante tiene que ser una foto (JPG o PNG) o un PDF.";
  const base64 = typeof o.datos === "string" ? o.datos.replace(/^data:[^,]*,/, "").replace(/\s+/g, "") : "";
  if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return "El archivo no llegó bien: probá de nuevo.";
  const relleno = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  const bytes = Math.floor((base64.length * 3) / 4) - relleno;
  if (bytes < 100) return "El archivo está vacío.";
  if (bytes > MAX_ADJUNTO) return "El comprobante pesa más de 6 MB: sacale una foto más chica o mandá el PDF.";
  const nombre = texto(o.nombre, 120) || (tipo === "application/pdf" ? "comprobante.pdf" : "comprobante.jpg");
  return { tipo, nombre, base64, bytes };
}

// ------------------------------------------ LA FACTURA DE UN PEDIDO INTERNO
// V.0.11.302. Damian, 27/11/2026: "cuando es con cuenta corriente la persona
// retira no paga pero se lleva el producto, tiene que tener un detalle de lo
// que se lleva, valorizado y tiene que firmar el recibo de retiro, por lo
// tanto se tiene que descontar del stock, pero aun no se facturo". Al retirar
// sale el pedido interno (baja el stock, lo firma el que retira); cuando paga
// se cobra (Comprobantes → Cobrar) y, si lleva factura, se factura ese pedido.
//
// La factura de un pedido (origenId = el pedido, datos.dePedido):
// - no mueve stock: ya salio con el pedido;
// - no suma deuda: la deuda es la del pedido, que se cobra con la cobranza;
// - lleva lo mismo que el pedido y da el mismo total. Si cambiaron los
//   precios, el pedido se actualiza antes (Editar), no la factura.
// - un pedido se factura una sola vez (como el presupuesto se vende una vez).

/** Lo que hace falta del pedido y de la factura nueva para revisarlos. */
export type PedidoParaFacturar = {
  tipo: string;
  sucursal: string;
  total: number;
  eliminado: boolean;
  renglones: readonly { cod?: unknown; cant?: unknown }[];
};
export type FacturaDePedido = {
  tipo: string;
  sucursal: string;
  total: number;
  renglones: readonly { cod?: unknown; cant?: unknown }[];
};

/** Cuanto de cada articulo, para comparar sin importar el orden. */
function cantidades(rs: readonly { cod?: unknown; cant?: unknown }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rs) {
    const cod = String(r?.cod ?? "").trim();
    if (!cod) continue;
    m.set(cod, Math.round(((m.get(cod) ?? 0) + (Number(r?.cant) || 0)) * 1000) / 1000);
  }
  return m;
}

/** null si la factura puede salir de ese pedido; si no, por que no. */
export function revisarFacturaDePedido(pedido: PedidoParaFacturar, f: FacturaDePedido): string | null {
  if (pedido.tipo !== "pedido-interno") return "Eso no es un pedido interno.";
  if (pedido.eliminado) return "Ese pedido está eliminado: no se factura.";
  if (f.tipo !== "factura") return "De un pedido interno sale la factura A o B: el pedido ya es el comprobante sin factura.";
  if (f.sucursal !== pedido.sucursal) return "La factura tiene que salir de la misma razón social que el pedido.";
  const a = cantidades(pedido.renglones);
  const b = cantidades(f.renglones);
  const igual = a.size === b.size && [...a].every(([cod, cant]) => b.get(cod) === cant);
  if (!igual)
    return "La factura tiene que llevar lo mismo que el pedido (los mismos artículos y cantidades). Si cambió algo, primero editá el pedido.";
  if (Math.abs(cent(f.total) - cent(pedido.total)) > 50)
    return `La factura da ${pesosTxt(f.total)} y el pedido ${pesosTxt(pedido.total)}. Si cambiaron los precios, primero actualizá el pedido (Editar) y después facturalo.`;
  return null;
}

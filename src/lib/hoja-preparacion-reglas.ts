// Que va en la hoja para preparar un pedido de la tienda. El dibujo esta en
// hoja-preparacion.ts; aca, sin base ni PDF, para poder probarlo.
import type { DetallePago } from "@/lib/mp-detalle";

/** Lo que hace falta de un articulo de Punto. */
export type ArticuloParaHoja = {
  tit: string;
  fab?: string | null;
  combo?: { piezas: { cod: string; cant: number }[] } | null;
};
export type ItemDelPedido = {
  qty: number;
  title: string;
  /** El que se muestra en el panel (skuParaMostrar, en sku.ts). */
  sku: string;
  /** Las piezas, si es un combo de la web (piezasParaBuscar, en sku.ts). */
  piezas: string[] | null;
  product: { sku: string | null; itemId: string; codigoSistema: string | null } | null;
  /** El precio por unidad que se cobro. */
  price?: number;
};
/** titulo null: ese codigo no esta en Punto. */
export type PiezaDeLaHoja = { cant: number; cod: string; titulo: string | null; fab: string | null };
export type RenglonDeLaHoja = {
  cant: number;
  sku: string;
  titulo: string;
  fab: string | null;
  piezas: PiezaDeLaHoja[];
  /** Precio por cantidad; null si no vino el precio. */
  importe: number | null;
};

/** El articulo de Punto de un producto de la web, con el mismo cruce que los
 *  precios (cruzarWebConPunto, en punto-precio-reglas.ts). */
function enPunto(p: NonNullable<ItemDelPedido["product"]>, punto: ReadonlyMap<string, ArticuloParaHoja>) {
  const cod = [p.codigoSistema, p.sku, p.itemId, p.itemId.split("-").pop()]
    .map((c) => (c ?? "").trim())
    .find((c) => c && punto.has(c));
  return cod ? punto.get(cod)! : null;
}

/** Un renglon por articulo vendido. Los combos se abren en sus piezas, cada
 *  una por la cantidad vendida: es lo que hay que ir a buscar. */
export function renglonesParaPreparar(
  items: readonly ItemDelPedido[],
  punto: ReadonlyMap<string, ArticuloParaHoja>,
): RenglonDeLaHoja[] {
  return items.map((it) => {
    const p = it.product;
    const art = p ? enPunto(p, punto) : null;
    const partes: { cod: string; cant: number }[] =
      it.piezas
        ? it.piezas.map((cod) => ({ cod, cant: 1 }))
        : (art?.combo?.piezas ?? []).map((x) => ({ cod: String(x.cod), cant: Number(x.cant) || 1 }));
    const juntas = new Map<string, number>();
    for (const x of partes) juntas.set(x.cod, (juntas.get(x.cod) ?? 0) + x.cant);
    return {
      cant: it.qty,
      sku: it.sku,
      titulo: it.title,
      fab: art?.fab || null,
      importe: it.price === undefined ? null : it.price * it.qty,
      piezas: [...juntas].map(([cod, cant]) => ({
        cant: cant * it.qty,
        cod,
        titulo: punto.get(cod)?.tit ?? null,
        fab: punto.get(cod)?.fab || null,
      })),
    };
  });
}

/** Si el pedido se puede preparar. paidAt es lo que vale: el aviso de Mercado
 *  Pago lo pone solo si entro el total y en las cuotas elegidas. */
export function avisoDePago(o: {
  status: string;
  paidAt: Date | null;
  mpStatus: string | null;
  paywayStatus: string | null;
}): { tono: "ok" | "ojo" | "mal"; texto: string } {
  if (o.status === "cancelado") return { tono: "mal", texto: "PEDIDO CANCELADO · NO PREPARAR" };
  if (["refunded", "charged_back", "cancelled"].includes(o.mpStatus ?? "") && o.paidAt)
    return { tono: "mal", texto: "PAGO DEVUELTO · NO PREPARAR" };
  if (o.paidAt || o.paywayStatus === "approved") return { tono: "ok", texto: "PAGADO" };
  if (o.mpStatus === "approved") return { tono: "ojo", texto: "PAGO A REVISAR · CONSULTAR ANTES DE ENTREGAR" };
  return { tono: "ojo", texto: "SIN PAGO CONFIRMADO · CONSULTAR ANTES DE ENTREGAR" };
}

const pesos = (n: number) => `$ ${n.toLocaleString("es-AR")}`;

const TIPO_DE_PAGO: Readonly<Record<string, string>> = {
  credit_card: "Tarjeta de crédito",
  debit_card: "Tarjeta de débito",
  prepaid_card: "Tarjeta prepaga",
  account_money: "Dinero en cuenta de Mercado Pago",
  ticket: "Efectivo (cupón de pago)",
};

export type DatosDeLaVenta = {
  compro: { nombre: string; dni: string; telefono: string; email: string };
  pago: string[];
  totales: { titulo: string; monto: string }[];
};

/** Los datos de la venta para la nota de pedido (Damian, 22/12/2026: "los
 *  datos del comprador, ademas de quien recibe. Quiero que esten todos los
 *  datos de la venta"). Lo mismo que muestra el pedido en el panel. medio:
 *  nombreMedioDePago (mp-detalle.ts); mp: leerDetallePago del pago. */
export function datosDeLaVenta(
  o: {
    customer: { firstName: string; lastName: string; dni: string | null; phone: string; email: string };
    medio: string;
    shipping: string;
    envioGratis: boolean;
    subtotal: number;
    shippingCost: number;
    surcharge: number;
    total: number;
    paidAt: Date | null;
    mpPaymentId: string | null;
    paywayCardBrand: string | null;
    paywayCardLast4: string | null;
    paywayCardInstallments: number | null;
    paywayAuthCode: string | null;
  },
  mp: DetallePago | null,
): DatosDeLaVenta {
  const c = o.customer;
  const cuotas = (n: number | null | undefined) => (n && n > 1 ? ` · ${n} cuotas` : "");
  const pago = [o.medio];
  if (mp) {
    const tarjeta = [TIPO_DE_PAGO[mp.tipo ?? ""] ?? mp.tipo, mp.metodo && mp.ultimos4 ? `${mp.metodo.toUpperCase()} ···· ${mp.ultimos4}` : mp.metodo?.toUpperCase()]
      .filter(Boolean)
      .join(" · ");
    if (tarjeta) pago.push(tarjeta + cuotas(mp.cuotas));
    if (mp.titular) pago.push(`Titular: ${mp.titular}`);
  }
  if (o.paywayCardBrand && o.paywayCardLast4)
    pago.push(`${o.paywayCardBrand.toUpperCase()} ···· ${o.paywayCardLast4}${cuotas(o.paywayCardInstallments)}`);
  if (o.paywayAuthCode) pago.push(`Cód. de autorización: ${o.paywayAuthCode}`);
  // El recargo de la forma de pago ya esta en el precio de cada articulo
  // (checkout/actions.ts): surcharge solo anota cuanto fue. No se suma.
  if (o.surcharge > 0) pago.push(`Recargo por la forma de pago, ya incluido en los precios: ${pesos(o.surcharge)}`);
  const operacion = mp?.idOperacion ?? o.mpPaymentId;
  if (operacion) pago.push(`Operación de Mercado Pago: ${operacion}`);
  pago.push(o.paidAt ? `Pago confirmado el ${fechaHora(o.paidAt)}` : "Pago sin confirmar");

  const totales = [{ titulo: "Subtotal", monto: pesos(o.subtotal) }];
  if (o.shipping === "retiro") totales.push({ titulo: "Retira en el local", monto: "Sin cargo" });
  else
    totales.push({
      titulo: "Envío",
      monto: o.envioGratis ? "Gratis" : o.shippingCost > 0 ? pesos(o.shippingCost) : "A coordinar",
    });
  totales.push({ titulo: "Total", monto: pesos(o.total) });

  return {
    compro: {
      nombre: `${c.firstName} ${c.lastName}`.replace(/\s+/g, " ").trim(),
      dni: c.dni?.trim() ?? "",
      telefono: c.phone?.trim() ?? "",
      email: c.email?.trim() ?? "",
    },
    pago,
    totales,
  };
}

/** La misma fecha y hora que fechaHoraPedido (order.ts), sin importarla: las
 *  pruebas cargan este archivo solo. */
function fechaHora(d: Date): string {
  const zona = { timeZone: "America/Argentina/Buenos_Aires" } as const;
  return `${d.toLocaleDateString("es-AR", { ...zona, day: "2-digit", month: "2-digit", year: "numeric" })} ${d.toLocaleTimeString("es-AR", { ...zona, hour: "2-digit", minute: "2-digit" })}`;
}

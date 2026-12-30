// Las ventas de la tienda web, adentro de Punto (V.0.12.192). Damián,
// 29/12/2026: "¿cómo estás manejando las ventas de la web? ¿la estás anotando
// en la sucursal de Conesa SRL?... por eso debería entrar". Cada pedido que
// Mercado Pago aprueba entra solo como una venta de CONESA SRL; si se cancela
// o se devuelve, se deshace solo.
//
// Acá, qué hacer con cada pedido y cómo queda la venta. Leer y guardar está en
// punto-venta-web.ts. Sin imports a propósito: lo cargan las pruebas con node.

/** Quién figura haciendo la venta. También marca lo que se deshizo solo: lo
 *  que eliminó una persona no se vuelve a cargar. */
export const QUIEN_WEB = "Tienda web";
/** No está entre las formas del mostrador: así no se ofrece al cobrar. */
export const FORMA_WEB = "09-Tienda web";
/** Los pagados antes no se cargan: el saldo de Mercado Pago que carga Damián
 *  ya los tiene adentro. */
export const VENTAS_WEB_DESDE = new Date("2026-12-29T03:00:00.000Z");
/** V.0.12.194: menos estos, pagados antes de que entraran solas, que Damián
 *  pidió cargar (30/12/2026: "Sí, cargalos"). Van con el día en que se pagaron,
 *  así no cambian el saldo ni son ventas de hoy, y no mueven el stock. */
export const VENTAS_WEB_DE_ANTES: readonly number[] = [1, 3, 4];
export const deAntes = (numero: number): boolean => VENTAS_WEB_DE_ANTES.includes(numero);

export type PedidoWeb = {
  status: string;
  paidAt: Date | null;
  paymentMethod: string | null;
  mpStatus: string | null;
  /** El local del pedido ("bsas"); null en los viejos, que son de Buenos Aires. */
  sucursal: string | null;
  /** Uno de VENTAS_WEB_DE_ANTES: el medio y el local quedaron con el formato
   *  viejo, así que alcanza con que Mercado Pago lo haya aprobado. */
  deAntes?: boolean;
};
/** Lo que hace falta de la venta que ya está en Punto. */
export type VentaCargada = { eliminado: boolean; eliminadoPor: string | null; firma: string };
export type QueHacer = "crear" | "cambiar" | "deshacer" | "rehacer" | null;

const SE_DEVOLVIO = ["refunded", "charged_back", "cancelled", "rejected"];
const esDeMp = (medio: string | null) => /^mp_(1pago|cuotas(_\d+)?)$/.test(medio ?? "");

/** p null = el pedido se borró del panel. */
export function queHacer(p: PedidoWeb | null, v: VentaCargada | null, firma: string, desde: Date): QueHacer {
  if (v && !v.eliminado) {
    if (!p || p.status === "cancelado" || SE_DEVOLVIO.includes(p.mpStatus ?? "")) return "deshacer";
    return v.firma === firma ? null : "cambiar";
  }
  const vale =
    !!p && !!p.paidAt && p.mpStatus === "approved" && p.status !== "cancelado" &&
    (p.deAntes || (p.paidAt >= desde && esDeMp(p.paymentMethod) && (p.sucursal ?? "bsas") === "bsas"));
  if (!vale) return null;
  if (!v) return "crear";
  return v.eliminadoPor === QUIEN_WEB ? "rehacer" : null;
}

type Montos = { subtotal: number; shippingCost: number; surcharge: number; total: number };

/** Lo que tiene el pedido: si Gerencia cambia un artículo, deja de ser igual. */
export function firmaWeb(
  p: Montos,
  items: readonly { productId: string; skuManual: string | null; title: string; price: number; qty: number }[],
): string {
  return JSON.stringify([p.shippingCost, p.surcharge, p.total, items.map((i) => [i.productId, i.skuManual, i.title, i.price, i.qty])]);
}

/** El código con el que Punto encuentra el artículo. El mismo cruce que los
 *  precios (cruzarWebConPunto, punto-precio-reglas.ts); un combo de la web va
 *  con los de sus piezas, que es como lo descuenta del stock. */
export function codigoWeb(
  it: {
    skuManual: string | null;
    piezas: string[] | null;
    product: { itemId: string; sku: string | null; codigoSistema: string | null } | null;
  },
  hay: (cod: string) => boolean,
): string {
  if (it.skuManual != null) return it.skuManual.replace(/\s*\+\s*/g, "+").trim() || "WEB";
  if (it.piezas?.length) return it.piezas.join("+");
  const p = it.product;
  if (!p) return "WEB";
  const posibles = [p.codigoSistema, p.sku, p.itemId, p.itemId.split("-").pop()].map((c) => (c ?? "").trim());
  return posibles.find((c) => c && hay(c)) ?? (p.sku?.trim() || p.itemId);
}

export type RenglonWeb = { cod: string; tit: string; cant: number; contado: number; unPago: number; costo: number; iva: number };
const cent = (n: number) => Math.round(n * 100) / 100;

/** Los renglones de la venta. En cuotas, el precio del pedido ya trae el
 *  recargo adentro: se saca, como en el mostrador (no es ganancia, lo cobra la
 *  tarjeta). Sin costo conocido, el costo es el precio, como un artículo a
 *  mano. `antes`: al cambiar un artículo, los otros quedan con su costo. */
export function renglonesWeb(
  p: Montos,
  items: readonly { cod: string; tit: string; price: number; qty: number; iva: number; costo: number | null }[],
  antes: readonly { cod: string; costo: number }[] = [],
): RenglonWeb[] {
  const f = p.surcharge > 0 && p.surcharge < p.subtotal ? (p.subtotal - p.surcharge) / p.subtotal : 1;
  const out = items.map((i) => {
    const contado = cent(i.price * f);
    const costo = antes.find((a) => a.cod === i.cod)?.costo ?? i.costo ?? contado;
    return { cod: i.cod, tit: i.tit, cant: i.qty, contado, unPago: contado, costo, iva: i.iva };
  });
  if (p.shippingCost > 0)
    out.push({ cod: "WEB-ENVIO", tit: "Envío", cant: 1, contado: p.shippingCost, unPago: p.shippingCost, costo: p.shippingCost, iva: 21 });
  return out;
}

/** La suma de los renglones contra lo que se cobró. */
export function sumaWeb(renglones: readonly RenglonWeb[], total: number): { bruto: number; descuento: number; recargo: number } {
  const bruto = cent(renglones.reduce((a, r) => a + r.contado * r.cant, 0));
  const descuento = cent(Math.max(0, bruto - total));
  return { bruto, descuento, recargo: total > bruto && bruto > 0 ? Math.round((total / bruto) * 10000) / 10000 : 1 };
}

/** Lo que Mercado Pago se queda de ese pago: lo pagado menos lo que entró en
 *  la cuenta. 0 si todavía no lo dice. */
export function comisionWeb(d: { pagado?: number; neto?: number; comision?: number } | null): number {
  if (!d) return 0;
  if (d.pagado && d.neto) return Math.max(0, cent(d.pagado - d.neto));
  return Math.max(0, cent(d.comision ?? 0));
}

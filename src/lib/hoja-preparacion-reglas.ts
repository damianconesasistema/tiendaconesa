// Que va en la hoja para preparar un pedido de la tienda. El dibujo esta en
// hoja-preparacion.ts; aca, sin base ni PDF, para poder probarlo.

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
};
/** titulo null: ese codigo no esta en Punto. */
export type PiezaDeLaHoja = { cant: number; cod: string; titulo: string | null; fab: string | null };
export type RenglonDeLaHoja = {
  cant: number;
  sku: string;
  titulo: string;
  fab: string | null;
  piezas: PiezaDeLaHoja[];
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

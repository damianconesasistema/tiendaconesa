/* Cambiar el articulo de un renglon de un pedido de la tienda. Damian,
   22/12/2026: "hay un producto que no hay en stock y se cambio por otro. ¿Eso
   se puede editar para cambiarlo? Para que quede bien todo asentado". El
   precio queda el que pago el cliente ("Si, con el precio pagado"), pero se
   puede cambiar "por las dudas para que quede".

   Cada cambio queda guardado en el renglon (que habia antes, quien lo cambio y
   cuando). Si cambia el precio, cambian el subtotal y el total del pedido por
   la diferencia, y el total deja de coincidir con lo cobrado: se avisa. Un
   pedido facturado no se toca: la factura quedo asi en ARCA. Sin imports: lo
   prueban los tests. */

export type CambioDeArticulo = {
  antes: { titulo: string; sku: string; precio: number };
  ahora: { titulo: string; sku: string; precio: number };
  /** El usuario del panel que lo cambio. */
  por: string;
  /** Cuando (ISO). */
  el: string;
};

/** Por que no se puede cambiar. null si se puede. */
export function revisarCambio(
  o: { facturado: boolean; gbp?: boolean; status: string },
  precio: number,
): string | null {
  if (o.facturado)
    return "El pedido ya está facturado: la factura quedó así en ARCA. Para cambiar el artículo hay que anular la factura primero.";
  // La factura de GBP adjunta (src/lib/factura-gbp.ts): el articulo se cambia
  // antes de facturar.
  if (o.gbp)
    return "El pedido ya tiene la factura de GBP adjunta: el artículo se cambia antes de facturar.";
  if (o.status === "cancelado") return "El pedido está cancelado.";
  if (!Number.isInteger(precio) || precio <= 0) return "El precio tiene que ser un número entero mayor que cero.";
  return null;
}

/** El subtotal y el total con el precio nuevo del renglon. Al total se le
 *  suma solo la diferencia: el envio y el recargo quedan como estaban. */
export function totalesConCambio(
  o: { subtotal: number; total: number; items: { id: string; price: number; qty: number }[] },
  itemId: string,
  precio: number,
): { subtotal: number; total: number } {
  const subtotal = o.items.reduce((s, i) => s + (i.id === itemId ? precio : i.price) * i.qty, 0);
  return { subtotal, total: o.total + (subtotal - o.subtotal) };
}

const esLado = (x: unknown): boolean => {
  const l = x as { titulo?: unknown; precio?: unknown } | null;
  return !!l && typeof l.titulo === "string" && typeof l.precio === "number";
};

/** Los cambios guardados de un renglon. Lo que no se entiende no va. */
export function leerCambios(raw: string | null | undefined): CambioDeArticulo[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (!Array.isArray(v)) return [];
    return v.filter((c) => c && esLado(c.antes) && esLado(c.ahora)) as CambioDeArticulo[];
  } catch {
    return [];
  }
}

/** Lo que se guarda en el renglon: los de antes y este al final. */
export function sumarCambio(raw: string | null | undefined, cambio: CambioDeArticulo): string {
  return JSON.stringify([...leerCambios(raw), cambio]);
}

/** Cuanto se movio el total del pedido por los cambios de precio (0 si todos
 *  quedaron con el precio pagado). */
export function diferenciaPorCambios(items: { qty: number; cambios: string | null }[]): number {
  return items.reduce(
    (s, i) => s + leerCambios(i.cambios).reduce((d, c) => d + (c.ahora.precio - c.antes.precio), 0) * i.qty,
    0,
  );
}

const limpio = (x: unknown, max: number) =>
  String(x ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

/** Un articulo escrito a mano, cuando el que se entrega no esta en la tienda
 *  (Damian, 22/12/2026: "o yo editarlo a mano"). El nombre es obligatorio;
 *  el codigo no. */
export function limpiarArticuloAMano(x: { titulo: unknown; sku: unknown }): { titulo: string; sku: string } | { error: string } {
  const titulo = limpio(x.titulo, 200);
  if (!/[\p{L}\p{N}]/u.test(titulo)) return { error: "Escribí el nombre del artículo." };
  return { titulo, sku: limpio(x.sku, 60) };
}

/** Quien puede cambiar articulos: solo Gerencia (Damian, 22/12/2026: "es
 *  cuando no hay en stock algo o compro mal y en realidad necesitaba otra
 *  cosa ... Pero solamente, obviamente, lo vamos a hacer gerencia"). Es el
 *  permiso "Gerencia" de Punto (los permisos ya vienen expandidos: null de la
 *  base = todos). Si no se sabe quien es, no pasa. */
export function soloGerencia(yo: { permisos: readonly string[] } | null): string | null {
  return yo?.permisos.includes("gerencia") ? null : "Cambiar artículos de un pedido lo hace solo Gerencia.";
}

/** Si el articulo esta publicado: lo que la tienda muestra en el local del
 *  pedido, activo y con stock ahi (src/lib/catalogo.ts). La casilla "active"
 *  del articulo es la de antes de los locales y no dice nada.
 *  local: lo del articulo en ese local; undefined = no esta cargado en ese
 *  local; null = el pedido no tiene local (se mira el articulo). */
export function publicadoEnElLocal(
  art: { active: boolean; stock: number },
  local: { active: boolean; stock: number } | null | undefined,
): boolean {
  const x = local === null ? art : local;
  return !!x && x.active && x.stock > 0;
}

/** Los publicados primero ("que se pueda elegir de los articulos
 *  publicados"), despues los demas; cada grupo por nombre. */
export function publicadosPrimero<T extends { titulo: string; publicado: boolean }>(xs: readonly T[]): T[] {
  return [...xs].sort((a, b) => Number(b.publicado) - Number(a.publicado) || a.titulo.localeCompare(b.titulo, "es"));
}

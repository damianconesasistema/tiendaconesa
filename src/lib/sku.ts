// El codigo con el que se muestra un articulo en el panel. La tienda guarda
// dos: el itemId (casi siempre el codigo de Punto) y el sku, que a veces lo
// repite con la marca adelante y a veces es otro.

/** Si el SKU dice lo mismo que el codigo del articulo, con o sin la marca
 *  adelante y con otros separadores: "TST-10633" y "10633", o
 *  "COMBO-PRIN-3440-3443-3442" y "3440+3443+3442". Solo letras y numeros. */
export function repiteElCodigo(sku: string, itemId: string): boolean {
  const solo = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const a = solo(sku);
  const b = solo(itemId);
  return b !== "" && a.endsWith(b);
}

/** Los codigos de las piezas de un combo, para buscarlas en Punto; null si es
 *  un articulo suelto.
 *
 *  Salen del codigo del combo ("8030+11180"), salvo que el SKU ya sea una
 *  lista de codigos: ahi mandan esos. Es para los combos que se armaron con
 *  codigos que no existen (los Onix, migracion 82): se corrigen en el SKU
 *  porque del codigo dependen los links, los carritos y el precio. */
export function piezasParaBuscar(product: { sku: string | null; itemId: string }): string[] | null {
  if (!product.itemId.includes("+")) return null;
  const lista = product.sku?.includes("+") ? product.sku : product.itemId;
  return lista.split("+").map((c) => c.trim()).filter(Boolean);
}

/** El codigo en la tabla de Productos: el SKU va aparte solo si de verdad es
 *  otro codigo ("TST-10633 · 10633" era el mismo numero dos veces). */
export function skuEnProductos(p: { sku: string | null; itemId: string }): string {
  const piezas = piezasParaBuscar(p);
  if (piezas && p.sku?.includes("+")) return piezas.join("+");
  return p.sku && !repiteElCodigo(p.sku, p.itemId) ? `${p.sku} · ${p.itemId}` : p.itemId;
}

/** El SKU en los pedidos: el que sirve para buscar el articulo en Punto.
 *  Un combo muestra los codigos de sus piezas. De los cargados a mano en el
 *  panel no va el codigo "MAN-..." que inventa la tienda, si hay un SKU. */
export function skuParaMostrar(
  product: { sku: string | null; itemId: string } | null,
): string {
  if (!product) return "-";
  const sku = product.sku?.trim() ?? "";
  const piezas = piezasParaBuscar(product);
  const codigo = piezas ? piezas.join(" + ") : product.itemId;
  if (!sku || repiteElCodigo(sku, product.itemId) || (piezas && sku.includes("+"))) return codigo;
  if (/^MAN-/i.test(product.itemId)) return sku;
  return `${sku} · ${codigo}`;
}

/** El SKU de un renglon de un pedido. Si el articulo se escribio a mano al
 *  cambiarlo (src/lib/cambiar-articulo.ts), va el codigo que se escribio y no
 *  el de la ficha, que es la del articulo de antes. */
export function skuDelRenglon(it: {
  skuManual?: string | null;
  product: { sku: string | null; itemId: string } | null;
}): string {
  if (it.skuManual != null) return it.skuManual.trim() || "sin código";
  return skuParaMostrar(it.product);
}

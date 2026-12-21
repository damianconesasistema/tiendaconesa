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

/** El SKU en los pedidos: el que sirve para buscar el articulo en Punto.
 *  Un combo muestra los codigos de sus piezas. De los cargados a mano en el
 *  panel no va el codigo "MAN-..." que inventa la tienda, si hay un SKU. */
export function skuParaMostrar(
  product: { sku: string | null; itemId: string } | null,
): string {
  if (!product) return "-";
  const sku = product.sku?.trim() ?? "";
  const codigo = product.itemId.split("+").join(" + ");
  if (!sku || repiteElCodigo(sku, product.itemId)) return codigo;
  if (/^MAN-/i.test(product.itemId)) return sku;
  return `${sku} · ${codigo}`;
}

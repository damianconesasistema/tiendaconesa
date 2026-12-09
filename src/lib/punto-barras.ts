// Los codigos de barras de fabrica que Punto va aprendiendo (V.0.12.59).
// Damián, 9/12/2026: "deberías aprender cada uno de los códigos de barra de
// los productos; por ejemplo, las griferías". Cuando el escaner de la Venta
// lee un codigo que Punto no conoce, el vendedor dice que articulo es y queda
// guardado: la proxima vez lo suma solo. Se guardan en un Setting
// (punto-barras-guardar.ts): {codigo de barras: codigo de Punto}.

/** El codigo de barras tal como se guarda: sin espacios, solo letras,
 *  numeros y - . _ /; de 4 a 64. Vacio si no sirve. */
export function limpiarCodigoBarras(x: unknown): string {
  const s = String(x ?? "").trim();
  if (s.length < 4 || s.length > 64) return "";
  return /^[A-Za-z0-9._/-]+$/.test(s) ? s : "";
}

/** La lista con ese codigo agregado (o cambiado a otro articulo). No toca la
 *  que vino. */
export function agregarBarra(
  barras: Readonly<Record<string, string>>,
  codigo: string,
  cod: string,
): Record<string, string> {
  return { ...barras, [codigo]: cod };
}

// Las anotaciones que salen al pie del PDF del comprobante (V.0.12.36).
// Damián, 3/12/2026: "en los recibos y facturas agregame en el panel cuando
// es vendedor y cuando se va a cobrar la posibilidad de hacer unas
// anotaciones para que salgan en el pie del PDF". Las escribe el que vende
// o el que cobra; las ve el cliente. Van solo en el papel: a ARCA no se
// manda nada de esto. Regla pura, sin base (la cargan las pruebas con node).
// La misma limpieza, más corta, está en la página (notaPieDe, punto.ts).

/** Cuántas letras entran (unos 3 o 4 renglones en el PDF). */
export const NOTA_PIE_MAX = 300;
/** Cuántos renglones, como mucho. */
const RENGLONES_MAX = 6;

/** El texto de la anotación listo para guardar: sin < > ni caracteres de
 *  control, a lo sumo un renglón en blanco seguido, 6 renglones y
 *  NOTA_PIE_MAX letras. Lo que no es texto queda "". */
export function limpiarNotaPie(x: unknown): string {
  if (typeof x !== "string") return "";
  const renglones = x
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .replace(/[<>]/g, "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, "")
    .split("\n")
    .map((l) => l.replace(/\s+$/, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .split("\n")
    .slice(0, RENGLONES_MAX)
    .join("\n");
  // Cortar y después toWellFormed: la mitad de un emoji cortado no queda suelta.
  return renglones.slice(0, NOTA_PIE_MAX).trimEnd().toWellFormed();
}

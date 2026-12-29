// El margen objetivo de Rentabilidad: uno solo para las tres sucursales. Con
// él se pintan los semáforos de Venta y Artículos, Rentabilidad y Gerencia.
// Sin imports a propósito: lo cargan las pruebas con node solo.

/** De 0 a 90, con un decimal. null = no es un objetivo. */
export function limpiarObjetivo(x: unknown): number | null {
  if (typeof x !== "number" && typeof x !== "string") return null;
  const t = String(x).trim().replace(",", ".");
  const n = t ? Number(t) : NaN;
  return n >= 0 && n <= 90 ? Math.round(n * 10) / 10 : null;
}

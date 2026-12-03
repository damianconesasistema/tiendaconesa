// El total, al peso (V.0.12.29). Damián, 3/12/2026: "necesito que el total
// siempre redondee para abajo si es por debajo de 0,50 centavos, y si es más
// arriba que suba para arriba el total". La misma cuenta está en la página
// (redondearPeso, src/app/sistema/punto.ts). Regla pura, sin base.

/** Al peso más cercano: menos de 50 centavos baja, 50 o más sube. */
export function redondearAlPeso(n: number): number {
  const c = Math.round((Number(n) || 0) * 100);
  return c >= 0 ? Math.floor((c + 50) / 100) : -Math.floor((-c + 50) / 100);
}

/** Lo que se redondeó en un comprobante (entre −0,50 y 0,50; si no, 0). */
export function limpiarRedondeo(x: unknown): number {
  const n = typeof x === "number" ? x : Number.NaN;
  if (!Number.isFinite(n) || Math.abs(n) > 0.5) return 0;
  return Math.round(n * 100) / 100;
}

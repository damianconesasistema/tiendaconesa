// Cantidades con decimales (V.0.12.26). Damián, 3/12/2026: "en la pantalla de
// venta los vendedores necesitan vender en fracciones, es decir 1 caño poner
// 0.5 en cantidad y debería poner la mitad del valor". Regla pura, sin base.

/** Hasta cuántos decimales se acepta una cantidad (0,001). */
export const DECIMALES_CANTIDAD = 3;
export const MAX_CANTIDAD = 1_000_000;

/** La cantidad de un renglón, redondeada a 3 decimales; null si no sirve
 *  (cero, negativa, texto o más de un millón). */
export function cantidadDe(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : Number.NaN;
  if (!Number.isFinite(n)) return null;
  const r = Math.round(n * 10 ** DECIMALES_CANTIDAD) / 10 ** DECIMALES_CANTIDAD;
  return r > 0 && r <= MAX_CANTIDAD ? r : null;
}

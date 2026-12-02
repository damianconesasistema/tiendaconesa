// Cobro en dólares en efectivo (V.0.12.25). Damián, 2/12/2026: "que aparezca
// la opción de dólares, tildarlo, y que me tome el tipo de cambio Banco Nación
// venta para tomar los dólares, y que quede a cuánto lo tomo en el momento y
// que haga la conversión para saber cuántos dólares son, y la diferencia se da
// en pesos, el vuelto, y que quede asentado". Y eligió que la caja cuente los
// dólares aparte: la caja en pesos solo baja el vuelto (ver punto-cierres.ts).
//
// Reglas puras: sin base, para probarlas con node solo.

export type PagoDolares = {
  /** Los dólares que entrega. */
  usd: number;
  /** A cuánto se tomó cada dólar (BNA venta del momento). */
  cotizacion: number;
  fuente: "BNA venta";
  /** usd × cotizacion. */
  enPesos: number;
  /** Lo que paga además en pesos (0 si es todo en dólares). */
  pesos: number;
  /** El vuelto, siempre en pesos. */
  vuelto: number;
};

const cent = (n: number) => Math.round(n * 100);
const pesosTxt = (n: number) => "$ " + n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Cuánto se puede alejar la cotización de la pantalla de la del servidor. */
const TOLERANCIA = 0.03;

/**
 * El pago en dólares de una venta en efectivo, revisado. null = no paga en
 * dólares. cotRef = el BNA venta que tiene el servidor (null si no lo pudo
 * leer: entonces vale la de la pantalla).
 */
export function limpiarPagoDolares(
  x: unknown,
  total: number,
  cotRef: number | null,
): { dolares: PagoDolares } | { error: string } | null {
  if (x == null) return null;
  if (typeof x !== "object" || Array.isArray(x)) return { error: "No entendí el pago en dólares." };
  const o = x as Record<string, unknown>;
  const usd = typeof o.usd === "number" ? o.usd : Number.NaN;
  if (!Number.isFinite(usd) || usd <= 0 || usd > 1e7) return { error: "Poné cuántos dólares paga." };
  const cot = typeof o.cotizacion === "number" ? o.cotizacion : Number.NaN;
  if (!Number.isFinite(cot) || cot <= 0 || cot > 1e6) return { error: "Falta la cotización del dólar." };
  const pesos = o.pesos == null ? 0 : typeof o.pesos === "number" ? o.pesos : Number.NaN;
  if (!Number.isFinite(pesos) || pesos < 0 || pesos > 1e11) return { error: "Lo que paga en pesos no es un monto." };
  if (cotRef != null && cotRef > 0 && Math.abs(cot - cotRef) / cotRef > TOLERANCIA)
    return { error: `La cotización cambió: el BNA venta está en ${pesosTxt(cotRef)}. Volvé a cobrar.` };
  const usdC = cent(usd), pesosC = cent(pesos), cotC = cent(cot);
  const enPesosC = Math.round((usdC * cotC) / 100);
  const vueltoC = enPesosC + pesosC - cent(total);
  if (vueltoC < 0) return { error: `No alcanza: faltan ${pesosTxt(-vueltoC / 100)}.` };
  return {
    dolares: { usd: usdC / 100, cotizacion: cotC / 100, fuente: "BNA venta", enPesos: enPesosC / 100, pesos: pesosC / 100, vuelto: vueltoC / 100 },
  };
}

/** Las cuentas del cierre en dólares, aparte de los pesos. */
export function cuentaCierreUsd(p: {
  apertura: number;
  ventas: number;
  contado: number;
  retiro: number;
}): { esperado: number; diferencia: number; queda: number } | { error: string } {
  const contado = Number(p.contado);
  if (!Number.isFinite(contado) || contado < 0) return { error: "Los dólares contados no son un número válido." };
  const retiro = Number(p.retiro) || 0;
  if (!Number.isFinite(retiro) || retiro < 0) return { error: "Los dólares que se retiran no son un número válido." };
  if (cent(retiro) > cent(contado)) return { error: "No se pueden retirar más dólares de los que se contaron." };
  const esperadoC = cent(Number(p.apertura) || 0) + cent(Number(p.ventas) || 0);
  return {
    esperado: esperadoC / 100,
    diferencia: (cent(contado) - esperadoC) / 100,
    queda: (cent(contado) - cent(retiro)) / 100,
  };
}

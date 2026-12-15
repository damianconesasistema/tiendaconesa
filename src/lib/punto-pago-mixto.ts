// Una venta cobrada con dos formas de pago (V.0.12.107): las reglas, sin base.
//
// Damián, 15/12/2026: "tenemos que poner 2 modalidades de pago para cuando se
// hace un venta hay posibilidad?". El caso: Daniel cobró una venta con
// $100.000 en efectivo y el resto por transferencia. Diseño:
// docs/superpowers/specs/2026-12-15-dos-formas-de-pago-design.md
//
// - Son dos partes, la principal (la «Condición de venta») primero, y suman el
//   total al centavo.
// - Las dos, formas sin recargo (01 a 05): el precio de la venta no cambia y no
//   hay que repartir un recargo entre los renglones de la factura. Nada de
//   cuotas ni de cuenta corriente.
// - El comprobante guarda `datos.forma` y `datos.caja` de siempre (la
//   principal) y además `datos.pagos`. Sin `pagos`, todo se cuenta como antes.
//
// Sin ningún import a propósito: lo usan el servidor y las pruebas con node solo.

/** Una parte como llega de la pantalla. */
export type ParteNueva = { forma: string; monto: number; cuentaId: string | null };
/** Una parte como queda guardada en el comprobante. */
export type ParteGuardada = { forma: string; monto: number; caja?: { id: string; nombre: string; tipo: string } };

const NO = " No se emitió nada.";
const cent = (n: number) => Math.round(n * 100);
const ID = /^[\w-]{1,40}$/;

/** Efectivo: "01-…" o que diga efectivo (lo mismo que cajaParaCobro). */
export function esEfectivoForma(f: unknown): boolean {
  const s = typeof f === "string" ? f : "";
  return /^\s*01\s*[-.]/.test(s) || /efectivo/i.test(s);
}

/** Las formas que valen Lista, sin recargo: de la 01 a la 05. */
export function formaSinRecargo(f: unknown): boolean {
  return typeof f === "string" && /^\s*0[1-5]\s*[-.]/.test(f);
}

/** Las dos partes que mandó la pantalla, revisadas. null = no vino ninguna
 *  (venta de una sola forma de pago). */
export function limpiarPagos(x: unknown, total: number, forma: string): { pagos: ParteNueva[] } | { error: string } | null {
  if (x == null) return null;
  if (!Array.isArray(x) || x.length !== 2 || x.some((p) => !p || typeof p !== "object" || Array.isArray(p)))
    return { error: "Las formas de pago no llegaron bien." + NO };
  const crudas = x as Record<string, unknown>[];
  const formas = crudas.map((p) => (typeof p.forma === "string" ? p.forma.replace(/[<>]/g, "").trim().slice(0, 60) : ""));
  if (formas[0] !== forma) return { error: "La primera forma de pago tiene que ser la de la venta." + NO };
  if (!formas.every(formaSinRecargo))
    return {
      error:
        "Con dos formas de pago, las dos tienen que ser sin recargo (efectivo, transferencia, QR, débito o crédito en 1 pago)." + NO,
    };
  if (formas[0] === formas[1]) return { error: "Las dos formas de pago son la misma: elegí otra." + NO };
  const montos = crudas.map((p) => (typeof p.monto === "number" && Number.isFinite(p.monto) ? cent(p.monto) : 0));
  if (montos.some((m) => m <= 0)) return { error: "Cada forma de pago tiene que tener un monto." + NO };
  if (montos[0] + montos[1] !== cent(total)) return { error: "Las dos formas de pago no suman el total de la venta." + NO };
  return {
    pagos: crudas.map((p, i) => ({
      forma: formas[i],
      monto: montos[i] / 100,
      cuentaId: typeof p.cuentaId === "string" && ID.test(p.cuentaId) ? p.cuentaId : null,
    })),
  };
}

/** Lo que entró en efectivo en un comprobante con dos formas, y en qué caja
 *  (la de la primera parte en efectivo). null = no es arreglo o no hay efectivo. */
export function parteEfectivo(pagos: unknown): { monto: number; cajaId: string | null } | null {
  if (!Array.isArray(pagos)) return null;
  let c = 0;
  let cajaId: string | null = null;
  let hay = false;
  for (const p of pagos) {
    if (!p || typeof p !== "object") continue;
    const o = p as Record<string, unknown>;
    if (!esEfectivoForma(o.forma)) continue;
    c += cent(Number(o.monto) || 0);
    if (!hay) {
      const k = o.caja && typeof o.caja === "object" ? (o.caja as Record<string, unknown>).id : null;
      cajaId = typeof k === "string" && k ? k : null;
      hay = true;
    }
  }
  return hay ? { monto: c / 100, cajaId } : null;
}

/** Una fila del cierre de efectivo: con dos formas, cuenta solo la parte en
 *  efectivo, en su caja. Sin dos formas, la misma fila. */
export function conParteEfectivo<T extends { total: number; cajaId: string | null; pagos?: unknown }>(fila: T): T {
  if (!Array.isArray(fila.pagos)) return fila;
  const e = parteEfectivo(fila.pagos);
  return { ...fila, total: e ? e.monto : 0, cajaId: e ? e.cajaId : null };
}

/** Editar una venta cobrada con dos formas: si cambia el total o la forma
 *  principal, no (las partes dejarían de sumar). null = se puede. */
export function cambioEnVentaPartida(
  prev: Record<string, unknown>,
  nuevo: { forma: string; total: number },
  totalAntes: number,
): string | null {
  if (!Array.isArray(prev.pagos)) return null;
  if (cent(nuevo.total) === cent(totalAntes) && nuevo.forma === prev.forma) return null;
  return "Esa venta se cobró con dos formas de pago: para cambiarle el total o la forma, eliminala y cobrala de nuevo.";
}

const sinPrefijo = (f: string) => f.replace(/^\s*\d+\s*[-.]\s*/, "");

/** "Efectivo $ 100.000,00 + Transferencia $ 700,00", o la forma sola. */
export function textoFormasPago(datos: { forma?: unknown; pagos?: unknown }, pesos: (n: number) => string): string {
  if (Array.isArray(datos.pagos) && datos.pagos.length) {
    return datos.pagos
      .map((p) => {
        const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
        return sinPrefijo(String(o.forma ?? "")) + " " + pesos(Number(o.monto) || 0);
      })
      .join(" + ");
  }
  return typeof datos.forma === "string" ? sinPrefijo(datos.forma) : "";
}

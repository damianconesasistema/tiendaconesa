// Los adelantos de sueldo (V.0.12.205). Damián, 31/12/2026, por un retiro de la
// caja que decía "ADELANTO" y el nombre: "adelantó dinero y sacó... debería
// descontarse de lo que cobró hoy y tiene que avisar eso".
//
// Un adelanto se anota como siempre: en Caja, Anotar movimiento, Retiro, con
// "adelanto" y el nombre en el detalle. Acá se reconoce y se descuenta al pagar
// el sueldo. Queda guardado en el sueldo pagado (PuntoPago.notas, clase "AD"):
// así no se descuenta dos veces y, si se deshace el pago, vuelve a quedar.
// Sin base ni pantalla: lo prueba scripts/pruebas/punto-adelantos.test.ts.

const CLASE = "AD";
const RUBRO = "Sueldos";
export const ADELANTOS_MAXIMO = 20;
/** Hasta cuándo se busca: con nombre, cuatro meses; uno que no dice de quién es, un mes y medio. */
export const DIAS_CON_NOMBRE = 120;
export const DIAS_SIN_NOMBRE = 45;

export type MovAdelanto = {
  id: string;
  grupo: string;
  /** El día en Argentina, YYYY-MM-DD. */
  dia: string;
  tipo: string;
  rubro: string;
  detalle: string;
  /** Negativo: salió de la caja. */
  monto: number;
};
/** Lo que se descontó de un sueldo. tipo y rubro: cómo estaba anotado antes. */
export type AdelantoUsado = { id: string; dia: string; monto: number; tipo: string; rubro: string };
export type Adelanto = {
  id: string;
  dia: string;
  detalle: string;
  /** Lo que falta descontar. */
  saldo: number;
  /** De quién es, por el nombre. Uno: seguro. Varios o ninguno: se elige al pagar. */
  de: string[];
};

const cent = (n: number) => Math.round((Number(n) || 0) * 100);
const palabras = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const DICE = /^(adelantos?|anticipos?)$/;

/** ¿Ese movimiento es un adelanto de sueldo? Los retiros del cierre de caja no
 *  (es toda la plata que se sacó), ni un gasto que no sea de Sueldos. */
export function esAdelanto(m: Pick<MovAdelanto, "grupo" | "tipo" | "rubro" | "detalle" | "monto">): boolean {
  if (cent(m.monto) >= 0 || m.grupo.startsWith("cierrecaja-")) return false;
  const lo = palabras(`${m.detalle} ${m.rubro}`).some((p) => DICE.test(p));
  return lo && (m.tipo === "retiro" || (m.tipo === "gasto" && palabras(m.rubro).some((p) => p === "sueldo" || p === "sueldos" || DICE.test(p))));
}

/** De quién es: los que tienen más palabras de su nombre en el detalle. */
export function deQuienEs(detalle: string, personas: readonly { id: string; nombre: string }[]): string[] {
  const dice = new Set(palabras(detalle));
  const cuantas = personas.map((p) => ({ id: p.id, n: new Set(palabras(p.nombre).filter((w) => w.length > 2 && dice.has(w))).size }));
  const mas = Math.max(0, ...cuantas.map((x) => x.n));
  return mas ? cuantas.filter((x) => x.n === mas).map((x) => x.id) : [];
}

/** Los que se descontaron en ese sueldo. */
export function adelantosGuardados(notas: unknown): AdelantoUsado[] {
  if (!Array.isArray(notas)) return [];
  return notas.flatMap((n: (Partial<AdelantoUsado> & { clase?: unknown }) | null) =>
    n && typeof n === "object" && n.clase === CLASE && typeof n.id === "string" && n.id && Number(n.monto) > 0
      ? [{ id: n.id, dia: String(n.dia ?? ""), monto: cent(Number(n.monto)) / 100, tipo: String(n.tipo ?? "retiro"), rubro: String(n.rubro ?? "") }]
      : [],
  );
}
export const paraGuardar = (l: readonly AdelantoUsado[]) => l.map((x) => ({ clase: CLASE, ...x }));
export const sumaAdelantos = (l: readonly { monto: number }[]): number => l.reduce((t, x) => t + cent(x.monto), 0) / 100;

/** Lo que falta descontar de cada uno, del más viejo al más nuevo. */
export function adelantosPendientes(
  movs: readonly MovAdelanto[],
  usados: readonly AdelantoUsado[],
  personas: readonly { id: string; nombre: string }[],
  hoy: string,
): Adelanto[] {
  const dias = (d: string) => Math.round((Date.parse(hoy + "T12:00:00Z") - Date.parse(d + "T12:00:00Z")) / 864e5);
  return movs
    .filter(esAdelanto)
    .map((m) => ({
      id: m.id, dia: m.dia, detalle: m.detalle, de: deQuienEs(m.detalle, personas),
      saldo: (-cent(m.monto) - usados.filter((u) => u.id === m.id).reduce((t, u) => t + cent(u.monto), 0)) / 100,
    }))
    .filter((a) => a.saldo > 0 && dias(a.dia) <= (a.de.length ? DIAS_CON_NOMBRE : DIAS_SIN_NOMBRE))
    .sort((a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : 0));
}

/** Descuenta los elegidos de un sueldo, del más viejo al más nuevo. Si son más
 *  que el sueldo, lo que sobra queda para el próximo. */
export function descontar(sueldo: number, elegidos: readonly { id: string; dia: string; saldo: number }[]): { usados: { id: string; dia: string; monto: number }[]; neto: number } {
  let queda = cent(sueldo);
  const usados: { id: string; dia: string; monto: number }[] = [];
  for (const a of [...elegidos].sort((x, y) => (x.dia < y.dia ? -1 : x.dia > y.dia ? 1 : 0))) {
    const va = Math.min(queda, cent(a.saldo));
    if (va <= 0) continue;
    usados.push({ id: a.id, dia: a.dia, monto: va / 100 });
    queda -= va;
  }
  return { usados, neto: queda / 100 };
}

/** V.0.12.209 (Damián: "tendría que avisar cuando se va a pagar el sueldo"):
 *  cuánto se le va a descontar a cada sueldo pendiente. Va del próximo sueldo de
 *  esa persona y, si no entra, lo que sobra del que sigue. Solo los que se sabe
 *  de quién son: los otros se eligen al pagar. */
export function repartirAdelantos(
  pendientes: readonly { id: string; persona: string; vence: string; monto: number }[],
  adelantos: readonly Pick<Adelanto, "saldo" | "de">[],
): Map<string, number> {
  const r = new Map<string, number>();
  const queda = new Map<string, number>();
  for (const a of adelantos) if (a.de.length === 1) queda.set(a.de[0], (queda.get(a.de[0]) ?? 0) + cent(a.saldo));
  for (const p of [...pendientes].sort((a, b) => (a.vence < b.vence ? -1 : a.vence > b.vence ? 1 : 0))) {
    const va = Math.min(queda.get(p.persona) ?? 0, cent(p.monto));
    if (va <= 0) continue;
    r.set(p.id, va / 100);
    queda.set(p.persona, (queda.get(p.persona) ?? 0) - va);
  }
  return r;
}

/** Los que vienen de la página: los id de los movimientos. */
export function limpiarAdelantos(x: unknown): string[] | string {
  if (x == null) return [];
  if (!Array.isArray(x)) return "No entendí los adelantos: volvé a abrir la pantalla.";
  const l = [...new Set(x.filter((v): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v)))];
  if (l.length !== x.length || l.length > ADELANTOS_MAXIMO) return "No entendí los adelantos: volvé a abrir la pantalla.";
  return l;
}

const pesos = (n: number) => "$ " + n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Para el detalle del movimiento del sueldo ("adelantado", y no "adelanto",
 *  para que ese movimiento no se tome como otro adelanto). */
export const textoAdelantos = (l: readonly AdelantoUsado[]): string =>
  l.length ? "menos lo adelantado " + l.map((x) => `el ${x.dia.slice(8, 10)}/${x.dia.slice(5, 7)} (${pesos(x.monto)})`).join(" y ") : "";
/** Un adelanto ya descontado cuenta como gasto de Sueldos: si quedara como
 *  retiro, en los gastos faltaría esa parte del sueldo. */
export const COMO_SUELDO = { tipo: "gasto", rubro: RUBRO } as const;

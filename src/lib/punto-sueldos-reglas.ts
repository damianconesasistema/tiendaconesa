// Los sueldos (V.0.12.153). Damián, 24/12/2026: "en Traslasierra, un apartado
// de la parte de gastos, que es sueldo, y los sueldos se pagan semanalmente
// todos los sábados... algunos meses tenés 4 sábados o tenés 5... Necesito que
// sea recordatorio para todos los sábados y el monto que se va a pagar a cada
// una de las personas". "En CONESA SRL y SANITARIOS CNC los sueldos son
// mensuales con recibo de sueldos y se cobran del 1 al 10".
//
// Cada sueldo es un pago más de la agenda (gasto, rubro Sueldos): por eso
// avisa, entra en el calendario y, al pagarlo, baja de la cuenta. Aca estan las
// cuentas de fechas, la lista de personas y como se juntan para mostrarlos.
// Sin base ni pantalla: lo prueba scripts/pruebas/punto-sueldos.test.ts.

import { type AdelantoUsado, sumaAdelantos } from "@/lib/punto-adelantos-reglas";

export const RUBRO_SUELDOS = "Sueldos";
export const PERSONAS_MAXIMO = 200;
const MONTO_MAXIMO = 1e10;
const UN_DIA = 24 * 60 * 60 * 1000;
const NOMBRES: Record<string, string> = { srl: "CONESA SRL", cnc: "SANITARIOS CNC", tsl: "TRASLASIERRA" };
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export type PersonaSueldo = {
  id: string;
  nombre: string;
  sucursal: string;
  /** V.0.12.175 (Damián: "debería preguntar si es semanal o mensual"): cómo
   *  cobra. Sin decir (los de antes), como se paga en su razón social. */
  modo?: ModoSueldo;
  /** Lo que cobra por semana o por mes. */
  monto: number;
  /** El primer día de pago que le toca (un sábado, o el 10 del mes). */
  desde: string;
  /** El último; null = sigue. */
  hasta: string | null;
};

const cent = (n: number) => Math.round((Number(n) || 0) * 100);
const dosCifras = (n: number) => String(n).padStart(2, "0");
const masDias = (dia: string, n: number) => new Date(Date.parse(dia + "T12:00:00Z") + n * UN_DIA).toISOString().slice(0, 10);
const masMeses = (mes: string, n: number): string => {
  const [a, m] = mes.split("-").map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${dosCifras((t % 12) + 1)}`;
};
const diaTxt = (d: string) => d.split("-").reverse().join("/");
const texto = (x: unknown, max: number): string =>
  typeof x === "string" ? x.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "";
const plano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export const esMes = (x: unknown): x is string => typeof x === "string" && /^20\d{2}-(0[1-9]|1[0-2])$/.test(x);
export const esSucursalSueldo = (x: unknown): x is string => typeof x === "string" && x in NOMBRES;

// ------------------------------------------------------------- las fechas
export type ModoSueldo = "semanal" | "mensual";
const MODOS: readonly ModoSueldo[] = ["semanal", "mensual"];
/** Cómo se paga en general en esa razón social. */
export const modoDe = (sucursal: string): ModoSueldo => (sucursal === "tsl" ? "semanal" : "mensual");
/** Cómo cobra esa persona. */
export const modoPersona = (p: Pick<PersonaSueldo, "sucursal" | "modo">): ModoSueldo => p.modo ?? modoDe(p.sucursal);
/** De un sueldo ya agendado, por su concepto (conceptoSueldo). */
export const modoDelConcepto = (concepto: string): ModoSueldo => (/^Sueldo del sábado/.test(concepto) ? "semanal" : "mensual");

export function sabadosDelMes(mes: string): string[] {
  const [a, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const l: string[] = [];
  for (let d = 1; d <= ultimo; d++) if (new Date(Date.UTC(a, m - 1, d)).getUTCDay() === 6) l.push(`${mes}-${dosCifras(d)}`);
  return l;
}
/** Los días de pago de los sueldos de ese mes: sus sábados, o el 10 del mes siguiente. */
export const vencimientosDelMes = (sucursal: string, mes: string, modo = modoDe(sucursal)): string[] =>
  modo === "semanal" ? sabadosDelMes(mes) : [`${masMeses(mes, 1)}-10`];
/** El mes del sueldo que se paga ese día. */
export const mesDelPago = (sucursal: string, vence: string, modo = modoDe(sucursal)): string =>
  modo === "semanal" ? vence.slice(0, 7) : masMeses(vence.slice(0, 7), -1);
/** Desde cuándo avisa: el viernes; o del 1 al 10. */
const avisarDe = (modo: ModoSueldo) => (modo === "semanal" ? 1 : 9);

/** El mes que toca pagar (el del primer día de pago desde hoy). */
export function mesPorDefecto(sucursal: string, hoy: string): string {
  const este = hoy.slice(0, 7);
  return [masMeses(este, -1), este, masMeses(este, 1)].find((m) => vencimientosDelMes(sucursal, m).some((d) => d >= hoy)) ?? este;
}
export function conceptoSueldo(sucursal: string, vence: string, modo = modoDe(sucursal)): string {
  if (modo === "semanal") return `Sueldo del sábado ${diaTxt(vence)}`;
  const [a, m] = mesDelPago(sucursal, vence, modo).split("-");
  return `Sueldo de ${MESES[Number(m) - 1]} ${a}`;
}
/** Los días de pago para elegir desde o hasta cuándo cobra: el anterior y los que vienen. */
export function fechasParaElegir(sucursal: string, hoy: string, modo = modoDe(sucursal)): string[] {
  const este = hoy.slice(0, 7);
  const todos = [-2, -1, 0, 1, 2].flatMap((n) => vencimientosDelMes(sucursal, masMeses(este, n), modo));
  const i = todos.findIndex((d) => d >= hoy);
  return todos.slice(Math.max(0, i - 1), i + (modo === "semanal" ? 5 : 2));
}

// ------------------------------------------------------- lo que se agenda
const MARCA = "sueldo-";
export const esSueldo = (grupo: string): boolean => grupo.startsWith(MARCA);
export const grupoSueldo = (personaId: string, vence: string): string => `${MARCA}${personaId}-${vence}`;
export const GRUPO_SUELDOS = MARCA;
/** De quién es ese sueldo ("" = no es un sueldo). */
export const personaDeGrupo = (grupo: string): string => /^sueldo-(.+)-\d{4}-\d{2}-\d{2}$/.exec(grupo)?.[1] ?? "";

export type FilaSueldo = {
  grupo: string;
  proveedor: string;
  sucursal: string;
  concepto: string;
  monto: number;
  vence: string;
  avisar: number;
  tipo: "gasto";
  rubro: string;
};
const cobraEl = (p: Pick<PersonaSueldo, "desde" | "hasta">, dia: string) => dia >= p.desde && (!p.hasta || dia <= p.hasta);

const mesesAgendados = (modo: ModoSueldo) => (modo === "semanal" ? [-2, -1, 0, 1] : [-2, -1, 0]);
/** Los sueldos que tienen que estar en la agenda: del que cobra por semana, los
 *  sábados de este mes y del que viene; del que cobra por mes, el de este mes. */
export function filasSueldos(personas: readonly PersonaSueldo[], hoy: string): FilaSueldo[] {
  const este = hoy.slice(0, 7);
  const piso = masDias(hoy, -45);
  return personas.flatMap((p) => {
    const modo = modoPersona(p);
    return mesesAgendados(modo)
      .flatMap((n) => vencimientosDelMes(p.sucursal, masMeses(este, n), modo))
      .filter((d) => d >= piso && cobraEl(p, d))
      .map((vence) => ({
        grupo: grupoSueldo(p.id, vence), proveedor: p.nombre, sucursal: p.sucursal, concepto: conceptoSueldo(p.sucursal, vence, modo),
        monto: p.monto, vence, avisar: avisarDe(modo), tipo: "gasto" as const, rubro: RUBRO_SUELDOS,
      }));
  });
}
export type SueldoPrevisto = { sucursal: string; vence: string; monto: number; personas: number; nombres: string };
/** V.0.12.175: los que todavía no están en la agenda, juntos por día de pago y
 *  hasta el mismo mes del año que viene. Para el Calendario. */
export function sueldosPrevistos(personas: readonly PersonaSueldo[], hoy: string): SueldoPrevisto[] {
  const este = hoy.slice(0, 7), hasta = masMeses(este, 12);
  const de = new Map<string, SueldoPrevisto>();
  const quienes = new Map<string, string[]>();
  for (const p of personas) {
    const modo = modoPersona(p);
    for (let n = Math.max(...mesesAgendados(modo)) + 1; n <= 12; n++)
      for (const vence of vencimientosDelMes(p.sucursal, masMeses(este, n), modo)) {
        if (vence.slice(0, 7) > hasta || !cobraEl(p, vence)) continue;
        const k = `${p.sucursal}-${vence}`, x = de.get(k) ?? { sucursal: p.sucursal, vence, monto: 0, personas: 0, nombres: "" };
        quienes.set(k, [...(quienes.get(k) ?? []), p.nombre]);
        de.set(k, { ...x, monto: (cent(x.monto) + cent(p.monto)) / 100, personas: x.personas + 1 });
      }
  }
  return [...de].map(([k, x]) => ({ ...x, nombres: nombresJuntos(quienes.get(k) ?? []) })).sort((a, b) => (a.vence < b.vence ? -1 : a.vence > b.vence ? 1 : 0));
}

// ------------------------------------------------------------ las personas
/** Una persona nueva, como llega de la página. String = el error. */
export function personaDe(x: unknown, hoy: string, id: string): PersonaSueldo | string {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const nombre = texto(o.nombre, 80);
  if (nombre.length < 2) return "Escribí el nombre de la persona.";
  if (!esSucursalSueldo(o.sucursal)) return "Elegí qué razón social le paga.";
  // Una página abierta de antes no lo manda: va como se paga en esa razón social.
  const modo = o.modo === undefined ? modoDe(o.sucursal) : MODOS.find((x) => x === o.modo);
  if (!modo) return "Elegí si cobra por semana o por mes.";
  const m = typeof o.monto === "number" ? o.monto : typeof o.monto === "string" && o.monto.trim() ? Number(o.monto) : Number.NaN;
  const porCada = modo === "semanal" ? "por semana" : "por mes";
  if (!Number.isFinite(m) || cent(m) <= 0 || m > MONTO_MAXIMO) return `Poné cuánto cobra ${porCada}.`;
  if (typeof o.desde !== "string" || !fechasParaElegir(o.sucursal, hoy, modo).includes(o.desde)) return "Elegí desde cuándo se le paga.";
  return { id, nombre, sucursal: o.sucursal, modo, monto: cent(m) / 100, desde: o.desde, hasta: null };
}

export function personasGuardadas(valor: string): PersonaSueldo[] {
  let l: unknown;
  try {
    l = JSON.parse(valor);
  } catch {
    return [];
  }
  if (!Array.isArray(l)) return [];
  const dia = (x: unknown) => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
  return l.filter(
    (p): p is PersonaSueldo =>
      !!p && typeof p === "object" && typeof p.id === "string" && !!p.id && typeof p.nombre === "string" && !!p.nombre &&
      esSucursalSueldo(p.sucursal) && (p.modo === undefined || MODOS.includes(p.modo)) && typeof p.monto === "number" && p.monto > 0 && dia(p.desde) && (p.hasta === null || dia(p.hasta)),
  );
}

const enOrden = (l: PersonaSueldo[]) => l.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
const sigue = (p: PersonaSueldo, hoy: string) => !p.hasta || p.hasta >= hoy;
type CambioPersona = { lista: PersonaSueldo[]; persona: PersonaSueldo; antes: PersonaSueldo | null };

/** Agrega una persona o, con id, le cambia el nombre o el monto (la razón
 *  social, cómo cobra y desde cuándo quedan). String = el error. */
export function cambiarPersona(lista: readonly PersonaSueldo[], x: unknown, hoy: string, idNuevo: string): CambioPersona | string {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const antes = o.id ? (lista.find((p) => p.id === o.id && sigue(p, hoy)) ?? null) : null;
  if (o.id && !antes) return "Esa persona ya no está en la lista: volvé a abrirla.";
  const pide = antes
    ? personaDe({ ...o, sucursal: antes.sucursal, modo: modoPersona(antes), desde: fechasParaElegir(antes.sucursal, hoy, modoPersona(antes))[0] }, hoy, antes.id)
    : personaDe(o, hoy, idNuevo);
  if (typeof pide === "string") return pide;
  const persona = antes ? { ...antes, nombre: pide.nombre, monto: pide.monto } : pide;
  const otras = lista.filter((p) => p.id !== persona.id);
  if (otras.some((p) => p.sucursal === persona.sucursal && sigue(p, hoy) && plano(p.nombre) === plano(persona.nombre)))
    return `${persona.nombre} ya está en los sueldos de ${NOMBRES[persona.sucursal]}.`;
  if (!antes && lista.length >= PERSONAS_MAXIMO) return `La lista llega hasta ${PERSONAS_MAXIMO} personas.`;
  return { lista: enOrden([...otras, persona]), persona, antes };
}

/** La saca: desde ahora (ultimo = null) o después de ese día de pago. Queda
 *  guardada para que se vean los meses en que cobró. */
export function sacarPersona(lista: readonly PersonaSueldo[], id: unknown, ultimo: unknown, hoy: string): CambioPersona | string {
  const antes = lista.find((p) => p.id === id && sigue(p, hoy));
  if (!antes) return "Esa persona ya no está en la lista: volvé a abrirla.";
  const elegibles = fechasParaElegir(antes.sucursal, hoy, modoPersona(antes)).filter((d) => d >= hoy);
  if (ultimo != null && ultimo !== "" && !(typeof ultimo === "string" && elegibles.includes(ultimo))) return "Elegí la última fecha en que cobra.";
  const persona = { ...antes, hasta: typeof ultimo === "string" && ultimo ? ultimo : masDias(hoy, -1) };
  return { lista: enOrden([...lista.filter((p) => p.id !== antes.id), persona]), persona, antes };
}

// ------------------------------------------------------------- la planilla
export type FilaPago = {
  id: string;
  grupo: string;
  sucursal: string;
  vence: string;
  monto: number;
  estado: "pendiente" | "pagado" | "anulado";
  version: number;
  montoPagado: number | null;
  pagadoDia: string | null;
  pagadoPor: string | null;
  cuentaId: string | null;
  marcaPago: string | null;
  /** Si el movimiento tiene el recibo (o el comprobante) adjunto. */
  recibo?: boolean;
  /** V.0.12.205: los adelantos que se le descontaron al pagarlo. */
  adelantos?: AdelantoUsado[];
  /** V.0.12.209: de un pendiente, el adelanto que se le va a descontar. */
  porDescontar?: number;
};
export type CeldaSueldo =
  | { estado: "previsto"; monto: number }
  | (Pick<FilaPago, "id" | "version" | "monto" | "estado" | "pagadoDia" | "pagadoPor" | "cuentaId" | "marcaPago"> & {
      recibo: boolean;
      adelantos: { dia: string; monto: number }[];
      /** V.0.12.209: lo adelantado, ya descontado (pagado) o por descontar (pendiente). Se le da monto menos esto. */
      adelantado: number;
    });
export type Planilla = {
  sucursal: string;
  modo: ModoSueldo;
  mes: string;
  /** Los días de pago del mes: los sábados y, si alguien cobra por mes, el 10. */
  fechas: { vence: string; modo: ModoSueldo; total: number; pagado: number; adelantado: number; pendientes: number }[];
  filas: { id: string; nombre: string; celdas: (CeldaSueldo | null)[]; total: number; adelantado: number }[];
  /** Los sueldos enteros. V.0.12.209: cuánto de eso va (o fue) como adelanto. */
  total: number;
  pagado: number;
  adelantado: number;
  adelantadoPagado: number;
};

/** Las personas de esa razón social contra los días de pago del mes. Lo que
 *  todavía no está en la agenda (meses de más adelante) va como previsto. */
export function planillaSueldos(sucursal: string, mes: string, personas: readonly PersonaSueldo[], pagos: readonly FilaPago[]): Planilla {
  const de = new Map(pagos.map((p) => [p.grupo, p]));
  const suyas = personas.filter((p) => p.sucursal === sucursal);
  const cobraEnElMes = (p: PersonaSueldo) => vencimientosDelMes(sucursal, mes, modoPersona(p)).some((d) => cobraEl(p, d) || de.has(grupoSueldo(p.id, d)));
  const hay = MODOS.filter((m) => suyas.some((p) => modoPersona(p) === m && cobraEnElMes(p)));
  const dias = (hay.length ? hay : [modoDe(sucursal)]).flatMap((modo) => vencimientosDelMes(sucursal, mes, modo).map((vence) => ({ vence, modo })));
  const filas = enOrden([...suyas])
    .map((p) => {
      const celdas = dias.map(({ vence: dia, modo }): CeldaSueldo | null => {
        if (modo !== modoPersona(p)) return null;
        const x = de.get(grupoSueldo(p.id, dia));
        if (!x) return cobraEl(p, dia) ? { estado: "previsto", monto: p.monto } : null;
        // Se anuló porque dejó de cobrar antes de esa fecha: no es un "no se paga".
        if (x.estado === "anulado" && !cobraEl(p, dia)) return null;
        // V.0.12.205: el sueldo entero: lo que se le dio más lo que ya se le había adelantado.
        const adelantos = x.estado === "pagado" ? (x.adelantos ?? []).map(({ dia: d, monto }) => ({ dia: d, monto })) : [];
        return {
          id: x.id, version: x.version, estado: x.estado, adelantos,
          adelantado: x.estado === "pagado" ? sumaAdelantos(adelantos) : x.estado === "pendiente" ? (x.porDescontar ?? 0) : 0,
          monto: x.estado === "pagado" && x.montoPagado != null ? sumaAdelantos([...adelantos, { monto: x.montoPagado }]) : x.monto,
          pagadoDia: x.pagadoDia, pagadoPor: x.pagadoPor, cuentaId: x.cuentaId, marcaPago: x.marcaPago, recibo: x.recibo === true,
        };
      });
      return { id: p.id, nombre: p.nombre, celdas, total: 0, adelantado: 0 };
    })
    .filter((f) => f.celdas.some(Boolean));
  const suma = (l: (CeldaSueldo | null)[], si: (c: CeldaSueldo) => boolean) =>
    l.reduce((t, c) => t + (c && c.estado !== "anulado" && si(c) ? cent(c.monto) : 0), 0) / 100;
  const adelantado = (l: (CeldaSueldo | null)[], si: (c: CeldaSueldo) => boolean = () => true) =>
    l.reduce((t, c) => t + (c && c.estado !== "previsto" && si(c) ? cent(c.adelantado) : 0), 0) / 100;
  const columna = (i: number) => filas.map((f) => f.celdas[i]);
  for (const f of filas) Object.assign(f, { total: suma(f.celdas, () => true), adelantado: adelantado(f.celdas) });
  const todas = filas.flatMap((f) => f.celdas);
  return {
    sucursal,
    modo: modoDe(sucursal),
    mes,
    fechas: dias.map(({ vence, modo }, i) => ({
      vence,
      modo,
      total: suma(columna(i), () => true),
      pagado: suma(columna(i), (c) => c.estado === "pagado"),
      adelantado: adelantado(columna(i)),
      pendientes: columna(i).filter((c) => c?.estado === "pendiente").length,
    })),
    filas,
    total: suma(todas, () => true),
    pagado: suma(todas, (c) => c.estado === "pagado"),
    adelantado: adelantado(todas),
    adelantadoPagado: adelantado(todas, (c) => c.estado === "pagado"),
  };
}

// ------------------------------------------------- en la agenda y los avisos
type ParaJuntar = {
  estado: string;
  grupo: string;
  sucursal: string;
  vence: string;
  monto: number;
  proveedor: string;
  concepto?: string;
  montoPagado?: number | null;
  adelantado?: number;
  /** V.0.12.209: en un pendiente, el adelanto que ya se le restó al monto. */
  porDescontar?: number;
  pagadoDia?: string | null;
  cuentaId?: string | null;
  marcaPago?: string | null;
};
const nombresJuntos = (l: readonly string[]): string => [...l].sort((a, b) => a.localeCompare(b, "es")).join(", ");
/** Los sueldos de un mismo día de pago van en un solo renglón. Lo anulado no va.
 *  En la agenda, con el nombre completo de cada uno (V.0.12.177, Damián: "por
 *  qué dice 1 persona, el nombre completo"); en los avisos de arriba y los que
 *  llegan a la compu o al celular, solo cuántas personas son. */
type Junto<T> = T & { sueldos?: number; sueldoModo?: ModoSueldo };
export function juntarSueldos<T extends ParaJuntar>(pagos: readonly T[], conNombres = false): Junto<T>[] {
  const quienes = new Map<string, string[]>();
  const r: Junto<T>[] = [];
  const de = new Map<string, Junto<T>>();
  for (const p of pagos) {
    if (!esSueldo(p.grupo)) {
      r.push(p);
      continue;
    }
    if (p.estado === "anulado") continue;
    // Los semanales y los mensuales, cada uno en su renglón (un 10 puede caer sábado).
    const sueldoModo = p.concepto ? modoDelConcepto(p.concepto) : modoDe(p.sucursal);
    const clave = ["sueldos", p.sucursal, p.vence, p.estado === "pagado" ? p.pagadoDia || "pagado" : "pendiente", ...(sueldoModo === modoDe(p.sucursal) ? [] : [sueldoModo])].join("-");
    const ya = de.get(clave);
    quienes.set(clave, [...(quienes.get(clave) ?? []), p.proveedor]);
    if (!ya) {
      const nuevo = { ...p, id: clave, grupo: clave, sueldos: 1, sueldoModo, nota: "", marcaPago: null, comprobante: undefined, comprobantes: undefined };
      de.set(clave, nuevo);
      r.push(nuevo);
      continue;
    }
    ya.sueldos = (ya.sueldos ?? 0) + 1;
    ya.monto = (cent(ya.monto) + cent(p.monto)) / 100;
    if (p.montoPagado != null) ya.montoPagado = (cent(ya.montoPagado ?? 0) + cent(p.montoPagado)) / 100;
    if (p.porDescontar) ya.porDescontar = (cent(ya.porDescontar ?? 0) + cent(p.porDescontar)) / 100;
    if (p.adelantado) ya.adelantado = (cent(ya.adelantado ?? 0) + cent(p.adelantado)) / 100;
    if (ya.cuentaId !== p.cuentaId) ya.cuentaId = null;
  }
  // V.0.12.209: el aviso dice que hay un adelanto, sin nombrar de quién.
  const ade = (n?: number) => (n ? ` (ya restados $ ${n.toLocaleString("es-AR", { maximumFractionDigits: 2 })} de adelantos)` : "");
  for (const [clave, x] of de)
    x.proveedor = conNombres
      ? nombresJuntos(quienes.get(clave) ?? [])
      : `Sueldos de ${NOMBRES[x.sucursal] ?? x.sucursal} · ${x.sueldos} ${x.sueldos === 1 ? "persona" : "personas"}${ade(x.porDescontar)}`;
  return r;
}

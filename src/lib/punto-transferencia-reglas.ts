// Retiros de mercadería de una sucursal a otra
// (docs/superpowers/specs/2026-12-12-transferencia-design.md). Damián,
// 12/12/2026: "es cuando se pasa mercaderia de buenos aires a cordoba",
// "internamente al valor de costo mas iva", "movimiento interno".
//
// Las reglas, sin base: armar el retiro, recibirlo, lo que falta y anularlo.
// La base está en src/lib/punto-transferencia.ts.
// - Al anotarlo baja el stock de donde sale; el de la que se la lleva sube
//   recién cuando confirma que llegó. En el medio está "en camino" y no cuenta
//   en ningún depósito. Damián, 29/12/2026: "una vez que se confirma en la
//   sucursal que va a recibir, ahí recién se va a ingresar al stock".
// - Un combo se manda entero, pero mueve las piezas que tenía al salir
//   (quedan guardadas): si después cambia, entra lo que salió.
// - V.0.12.187. Damián, 29/12/2026: "no son envíos, son retiros de mercadería
//   que se lleva con transporte propio". Se elige de quién sale (CONESA SRL o
//   SANITARIOS CNC) y al costo de ese día queda debiéndose
//   (src/lib/punto-deuda-envios-reglas.ts).
// - V.0.12.190. Damián, 29/12/2026: "el movimiento de mercadería tiene que ser
//   entre las tres sucursales", "se anota a la sucursal de donde se retira, y
//   se pone la que se lleva la mercadería". CONESA SRL y SANITARIOS CNC
//   comparten el depósito: entre ellas no se mueve stock ni hay qué recibir,
//   solo se debe.
//
// Sin imports de valores a propósito: lo cargan las pruebas con node solo.

export type Pieza = { cod: string; cant: number };
export type Mov = { cod: string; cant: number };
/** fr: se vende fraccionado (caño, 0,5): puede llegar una fracción. */
export type RenglonEnvio = { cod: string; fab: string; tit: string; cant: number; costo: number; fr?: true; piezas?: Pieza[] };
/** Qué pasó con lo que faltó: llegó después (sube el destino), no se cargó y
 *  vuelve a donde salió, o se perdió o rompió (no vuelve a ningún lado). */
export type Que = "llego" | "vuelve" | "perdido";
export type Resolucion = { idLocal: string; i: number; cod: string; cant: number; que: Que; motivo: string; por: string; nombre: string; en: string };
export type EstadoEnvio = "camino" | "recibido" | "faltante" | "anulado";
/** recibido: cuánto llegó de cada renglón, por posición; null = en camino. */
export type Movido = { renglones: RenglonEnvio[]; recibido: number[] | null; resoluciones: Resolucion[]; anulado: boolean };

export const MAX_RENGLONES_ENVIO = 200;
const MAX_CANT = 100_000;

const r2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;
const r3 = (n: number): number => Math.round((Number(n) || 0) * 1000) / 1000;
const cantTxt = (n: number): string => String(r3(n)).replace(".", ",");
const entera = (n: number): boolean => Math.abs(n - Math.round(n)) < 0.0005;
const corto = (s: string): string => {
  const t = String(s || "").trim();
  return t.length > 40 ? t.slice(0, 40).trim() + "…" : t;
};
/** Una línea de texto: sin < > ni caracteres de control, cortada. */
const linea = (x: unknown, max: number): string =>
  typeof x === "string"
    ? x
        .replace(/[<>]/g, "")
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";

/** Un número escrito a la argentina: "1,5", "12.345,67", "2". NaN si no. */
function numeroAR(x: unknown): number {
  if (typeof x === "number") return x;
  if (typeof x !== "string") return Number.NaN;
  let s = x.trim().replace(/\s/g, "");
  if (!s) return Number.NaN;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : Number.NaN;
}

const ID_LOCAL = /^[A-Za-z0-9_-]{8,64}$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const objetos = (x: unknown): Record<string, unknown>[] =>
  Array.isArray(x) ? x.filter((r): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r)) : [];

export const numeroTR = (n: number): string => "TR-" + String(Math.max(0, Math.round(Number(n) || 0))).padStart(8, "0");

/* ------------------------------------------------------------- armar */

export type RenglonPedido = { cod: string; cant: number; costo: number };
/** para: la sucursal que se la lleva. llevaId: el usuario que la retira
 *  (V.0.12.201; el nombre lo pone el servidor). */
export type PedidoEnvio = { idLocal: string; de: string; para: string; llevaId: string; patente: string; nota: string; renglones: RenglonPedido[] };

/** Sin espacios, puntos ni guiones: para saber si dos patentes son la misma. */
const clavePatente = (x: string): string => x.toUpperCase().replace(/[^A-ZÑ0-9]/g, "");
const PATENTES = [/^([A-Z]{2})(\d{3})([A-Z]{2})$/, /^([A-Z]{3})(\d{3})$/, /^([A-Z])(\d{3})([A-Z]{3})$/, /^(\d{3})([A-Z]{3})$/];

/** "ab123cd", "AB-123-CD" -> "AB 123 CD": siempre escrita igual, así se
 *  recuerda una sola vez. Lo que no es una patente argentina queda como está. */
export function patenteProlija(x: unknown): string {
  const t = linea(x, 40).toUpperCase(), k = clavePatente(t);
  if (!k) return "";
  for (const p of PATENTES) {
    const m = p.exec(k);
    if (m) return m.slice(1).join(" ");
  }
  return t.slice(0, 12).trim();
}

/** Las que ya se cargaron, una vez cada una y en orden. */
export function patentesUsadas(lista: readonly string[]): string[] {
  const por = new Map<string, string>();
  for (const x of lista) {
    const p = patenteProlija(x);
    if (p && !por.has(clavePatente(p))) por.set(clavePatente(p), p);
  }
  return [...por.values()].sort((a, b) => a.localeCompare(b, "es"));
}

export type QuienRetira = { id: string; nombre: string };
export const nombreQuienRetira = (u: { username: string; nombre: string }): string => linea(u.nombre, 80) || linea(u.username, 80);

/** Los usuarios para elegir quién la retira, por nombre. Si dos se llaman
 *  igual, se ve también el usuario. */
export function quienesRetiran(filas: readonly { id: string; username: string; nombre: string }[]): QuienRetira[] {
  const veces = new Map<string, number>(), clave = (n: string) => n.toLowerCase();
  const l = filas.map((f) => ({ id: f.id, username: f.username, nombre: nombreQuienRetira(f) }));
  for (const u of l) veces.set(clave(u.nombre), (veces.get(clave(u.nombre)) ?? 0) + 1);
  return l
    .map((u) => ({ id: u.id, nombre: (veces.get(clave(u.nombre)) ?? 0) > 1 ? `${u.nombre} (${u.username})` : u.nombre }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

export function limpiarEnvio(x: unknown): PedidoEnvio | string {
  if (!x || typeof x !== "object") return "No entendí lo que me mandaste.";
  const o = x as Record<string, unknown>;
  const idLocal = typeof o.idLocal === "string" ? o.idLocal.trim() : "";
  if (!ID_LOCAL.test(idLocal)) return "Falta la marca del retiro: recargá la página.";
  // Una página abierta de antes manda el nombre escrito a mano.
  if (o.llevaId === undefined && linea(o.lleva, 80))
    return "Quién la retira ahora se elige de los usuarios del sistema: recargá la página. Lo que cargaste no se pierde.";
  const llevaId = typeof o.llevaId === "string" ? o.llevaId.trim() : "";
  if (!ID.test(llevaId)) return "Elegí quién la retira.";
  const filas = objetos(o.renglones);
  if (filas.length > MAX_RENGLONES_ENVIO) return `Son más de ${MAX_RENGLONES_ENVIO} artículos: hacelo en dos retiros.`;
  const por = new Map<string, RenglonPedido>();
  for (const f of filas) {
    const cod = linea(f.cod, 60);
    if (!cod) return "Hay un renglón sin código: sacalo y volvé a ponerlo.";
    const cant = r3(numeroAR(f.cant));
    if (!(cant > 0) || cant > MAX_CANT) return `Revisá la cantidad de ${cod}.`;
    const c = Number(f.costo);
    const costo = Number.isFinite(c) && c > 0 && c < 1e10 ? r2(c) : 0;
    const ya = por.get(cod);
    if (ya) ya.cant = r3(ya.cant + cant);
    else por.set(cod, { cod, cant, costo });
  }
  if (!por.size) return "Cargá al menos un artículo.";
  return { idLocal, de: linea(o.de, 10), para: linea(o.para, 10), llevaId, patente: patenteProlija(o.patente), nota: linea(o.nota, 300), renglones: [...por.values()] };
}

/** Los renglones como quedan guardados: con la descripción, el código de
 *  fabricante y las piezas de ese momento. */
export function armarRenglones(
  pedido: readonly RenglonPedido[],
  art: (cod: string) => { tit: string; fab: string; fracciona: boolean } | null,
  piezas: (cod: string) => Pieza[] | undefined,
): RenglonEnvio[] | string {
  const out: RenglonEnvio[] = [];
  for (const p of pedido) {
    const a = art(p.cod);
    if (!a) return `${p.cod} no está en Artículos: sacalo del retiro.`;
    const pz = piezas(p.cod);
    const fr = a.fracciona && !pz;
    if (!fr && !entera(p.cant)) return `${corto(a.tit || p.cod)} va en unidades enteras.`;
    out.push({ cod: p.cod, fab: a.fab, tit: a.tit, cant: p.cant, costo: p.costo, ...(fr ? { fr: true as const } : {}), ...(pz && pz.length ? { piezas: pz } : {}) });
  }
  return out;
}

/** ¿Lo que se pidió es lo que ya está guardado? (se cortó la respuesta y se
 *  volvió a mandar, quizá con algo cambiado). */
export function mismoPedido(rs: readonly RenglonEnvio[], pedido: readonly RenglonPedido[]): boolean {
  if (rs.length !== pedido.length) return false;
  const por = new Map(rs.map((r) => [r.cod, r.cant]));
  return pedido.every((p) => por.get(p.cod) === p.cant);
}

export const unidadesDe = (rs: readonly RenglonEnvio[]): number => r3(rs.reduce((s, r) => s + r.cant, 0));
export const totalDe = (rs: readonly RenglonEnvio[]): number => r2(rs.reduce((s, r) => s + r2(r.cant * r.costo), 0));

/** Lo que se mueve en el stock por esas cantidades (una por renglón): los
 *  combos, por las piezas que tenían al salir. */
export function movimientos(rs: readonly RenglonEnvio[], cants: readonly number[], signo: 1 | -1 = 1): Mov[] {
  const suma = new Map<string, number>();
  const mas = (cod: string, n: number) => suma.set(cod, r3((suma.get(cod) ?? 0) + n));
  rs.forEach((r, i) => {
    const c = r3((Number(cants[i]) || 0) * signo);
    if (!c) return;
    if (r.piezas && r.piezas.length) for (const p of r.piezas) mas(p.cod, c * (Number(p.cant) || 1));
    else mas(r.cod, c);
  });
  return [...suma].filter(([, cant]) => cant !== 0).map(([cod, cant]) => ({ cod, cant }));
}

/* ----------------------------------------------------------- recibir */

export type PedidoLlegada = { id: string; todo: boolean; llego: { i: number; cant: number }[] };

export function limpiarLlegada(x: unknown): PedidoLlegada | string {
  if (!x || typeof x !== "object") return "No entendí lo que me mandaste.";
  const o = x as Record<string, unknown>;
  const id = typeof o.id === "string" ? o.id.trim() : "";
  if (!ID.test(id)) return "No sé qué retiro es: recargá la página.";
  if (o.todo === true) return { id, todo: true, llego: [] };
  const llego = objetos(o.llego).map((r) => ({ i: Number(r.i), cant: r3(numeroAR(r.cant)) }));
  if (!llego.length || llego.some((r) => !Number.isInteger(r.i) || r.i < 0)) return "No entendí qué llegó: recargá la página.";
  const raw = objetos(o.llego);
  if (raw.some((r) => !Number.isFinite(numeroAR(r.cant)) || numeroAR(r.cant) < 0)) return "Revisá la cantidad que llegó: va de 0 a lo que salió.";
  return { id, todo: false, llego };
}

/** Cuánto llegó de cada renglón, por posición. De cada uno hay que decir
 *  algo (aunque sea 0): lo que no se dijo no se da por llegado ni por
 *  perdido. No puede llegar más de lo que salió. */
export function recibir(rs: readonly RenglonEnvio[], p: { todo: boolean; llego: readonly { i: number; cant: number }[] }): number[] | string {
  if (p.todo) return rs.map((r) => r.cant);
  const por = new Map(p.llego.map((x) => [x.i, r3(x.cant)]));
  const out: number[] = [];
  for (const [i, r] of rs.entries()) {
    const c = por.get(i);
    const que = corto(r.tit || r.cod);
    if (c === undefined) return `Falta decir cuánto llegó de ${que}.`;
    if (c > r.cant + 1e-9) return `De ${que} salieron ${cantTxt(r.cant)}: no pueden llegar ${cantTxt(c)}. Lo que sobra va en otro retiro.`;
    if (c < 0) return `Revisá cuánto llegó de ${que}.`;
    if (!r.fr && !entera(c)) return `${que} va en unidades enteras.`;
    out.push(c);
  }
  return out;
}

/* -------------------------------------------------------- lo que falta */

export function faltaDe(e: Movido, i: number): number {
  const r = e.renglones[i];
  if (!r || !e.recibido || e.anulado) return 0;
  const resuelto = e.resoluciones.reduce((s, x) => s + (x.i === i ? Number(x.cant) || 0 : 0), 0);
  const f = r3(r.cant - (Number(e.recibido[i]) || 0) - resuelto);
  return f > 0 ? f : 0;
}
export const faltaTotal = (e: Movido): number => r3(e.renglones.reduce((s, _r, i) => s + faltaDe(e, i), 0));

export function estadoDe(e: Movido): EstadoEnvio {
  if (e.anulado) return "anulado";
  if (!e.recibido) return "camino";
  return faltaTotal(e) > 0 ? "faltante" : "recibido";
}

export type PedidoResolucion = { id: string; idLocal: string; i: number; cant: number; que: Que; motivo: string };

export function limpiarResolucion(x: unknown): PedidoResolucion | string {
  if (!x || typeof x !== "object") return "No entendí lo que me mandaste.";
  const o = x as Record<string, unknown>;
  const id = typeof o.id === "string" ? o.id.trim() : "";
  if (!ID.test(id)) return "No sé qué retiro es: recargá la página.";
  const idLocal = typeof o.idLocal === "string" ? o.idLocal.trim() : "";
  if (!ID_LOCAL.test(idLocal)) return "Falta la marca del cambio: recargá la página.";
  const i = Number(o.i);
  if (!Number.isInteger(i) || i < 0) return "No sé qué artículo es: recargá la página.";
  const cant = r3(numeroAR(o.cant));
  if (!(cant > 0)) return "Poné cuántos.";
  if (o.que !== "llego" && o.que !== "vuelve" && o.que !== "perdido") return "Elegí qué pasó con lo que faltó.";
  const motivo = linea(o.motivo, 200);
  if (o.que === "perdido" && !motivo) return "Escribí qué pasó: cómo se perdió o se rompió.";
  return { id, idLocal, i, cant, que: o.que, motivo };
}

/** De qué depósito se habla: el de donde salió o el de la que se la lleva. */
export type Lado = "origen" | "destino";

/** Qué pasó con (parte de) lo que faltó de un artículo, y qué stock mueve.
 *  El mismo idLocal otra vez (doble toque, corte) no mueve nada. */
export function resolver(
  e: Movido,
  p: Omit<PedidoResolucion, "id">,
  quien: { usuario: string; nombre: string },
  ahora: string,
): { resolucion: Resolucion; lado: Lado | null; movs: Mov[]; repetido: boolean } | string {
  const ya = e.resoluciones.find((r) => r.idLocal === p.idLocal);
  if (ya) return { resolucion: ya, lado: null, movs: [], repetido: true };
  if (e.anulado) return "Ese retiro está anulado.";
  if (!e.recibido) return "Ese retiro todavía no se recibió.";
  const r = e.renglones[p.i];
  if (!r) return "Ese artículo no está en el retiro: recargá la página.";
  const que = corto(r.tit || r.cod);
  const falta = faltaDe(e, p.i);
  if (!(falta > 0)) return `De ${que} ya no falta nada: recargá la página.`;
  if (p.cant > falta + 1e-9) return `De ${que} faltan ${cantTxt(falta)}: no pueden ser ${cantTxt(p.cant)}.`;
  if (!r.fr && !entera(p.cant)) return `${que} va en unidades enteras.`;
  const resolucion: Resolucion = { idLocal: p.idLocal, i: p.i, cod: r.cod, cant: p.cant, que: p.que, motivo: p.motivo, por: quien.usuario, nombre: quien.nombre, en: ahora };
  const lado: Lado | null = p.que === "llego" ? "destino" : p.que === "vuelve" ? "origen" : null;
  const movs = lado ? movimientos(e.renglones, e.renglones.map((_x, i) => (i === p.i ? p.cant : 0))) : [];
  return { resolucion, lado, movs, repetido: false };
}

/** Lo que hay que mover para dejar los dos depósitos como antes del retiro:
 *  a donde salió vuelve lo enviado (menos lo que ya volvió) y del destino
 *  sale lo que entró. */
export function alAnular(e: Movido): Record<Lado, Mov[]> {
  const de = (i: number, que: Que) => e.resoluciones.reduce((s, x) => s + (x.i === i && x.que === que ? Number(x.cant) || 0 : 0), 0);
  return {
    origen: movimientos(e.renglones, e.renglones.map((r, i) => r3(r.cant - de(i, "vuelve")))),
    destino: e.recibido ? movimientos(e.renglones, e.recibido.map((c, i) => r3((Number(c) || 0) + de(i, "llego"))), -1) : [],
  };
}

/* ------------------------------------------------- para el resto de Punto */

export type EnCamino = Record<string, Record<Deposito, number> & { de: { numero: number; en: string; cant: number; para: string }[] }>;

/** Cuánto hay en camino de cada artículo hacia cada depósito (los combos,
 *  por sus piezas). Sin costos: lo ve cualquiera de Punto. */
export function enCaminoPorArticulo(envios: readonly (Movido & { numero: number; creadoEn: string; para: string })[]): EnCamino {
  const por: EnCamino = Object.create(null);
  for (const e of envios) {
    if (estadoDe(e) !== "camino") continue;
    for (const m of movimientos(e.renglones, e.renglones.map((r) => r.cant))) {
      const x = (por[m.cod] ??= { BA: 0, TS: 0, de: [] }), dep = depositoDe(e.para);
      x[dep] = r3(x[dep] + m.cant);
      x.de.push({ numero: e.numero, en: e.creadoEn, cant: m.cant, para: e.para });
    }
  }
  return por;
}

export const SUCURSALES_RETIRO = ["srl", "cnc", "tsl"] as const;
export type SucRetiro = (typeof SUCURSALES_RETIRO)[number];
export const NOMBRE_SUC: Record<SucRetiro, string> = { srl: "CONESA SRL", cnc: "SANITARIOS CNC", tsl: "TRASLASIERRA" };
export const nombreSuc = (s: string): string => NOMBRE_SUC[s as SucRetiro] ?? s;

export type Deposito = "BA" | "TS";
/** En qué depósito está el stock de esa sucursal. */
export const depositoDe = (s: string): Deposito => (s === "tsl" ? "TS" : "BA");
export const mismoDeposito = (de: string, para: string): boolean => depositoDe(de) === depositoDe(para);

/** De cuál sale y cuál se la lleva. Con algunas sucursales nada más, una de
 *  las dos tiene que ser suya. Sin `para` (una página de antes) es
 *  Traslasierra, la única que había. */
export function elegirPar(de: string, para: string, sucursales: readonly string[] | null): { de: SucRetiro; para: SucRetiro } | { error: string } {
  const una = (x: string) => SUCURSALES_RETIRO.find((s) => s === x);
  const d = una(de);
  if (!d) return { error: "Elegí de dónde sale la mercadería. Si no ves la opción, recargá la página." };
  const p = una(para || (d === "tsl" ? "" : "tsl"));
  if (!p) return { error: "Elegí quién se la lleva. Si no ves la opción, recargá la página." };
  if (d === p) return { error: "Sale de una sucursal y se la lleva otra: elegiste la misma." };
  if (sucursales && sucursales.length && !sucursales.includes(d) && !sucursales.includes(p))
    return { error: `Tu usuario no anota retiros entre ${NOMBRE_SUC[d]} y ${NOMBRE_SUC[p]}.` };
  return { de: d, para: p };
}

/** La llegada la confirma la sucursal que recibe: con sucursales fijas, tiene
 *  que ser una de las suyas. */
export function porQueNoRecibe(para: string, sucursales: readonly string[] | null): string | null {
  return !sucursales || !sucursales.length || sucursales.includes(para) ? null : `La llegada la confirma ${nombreSuc(para)}, que es la que recibe: tu usuario no trabaja en esa sucursal.`;
}

/** Armar, recibir, resolver y anular en camino: el permiso «Retiros de
 *  mercadería». Anular uno ya recibido, además, quien administra los usuarios. */
export function permisosEnvio(puede: (id: string) => boolean, admin: boolean): { envia: boolean; anulaRecibido: boolean } {
  const envia = puede("envios");
  return { envia, anulaRecibido: envia && admin };
}

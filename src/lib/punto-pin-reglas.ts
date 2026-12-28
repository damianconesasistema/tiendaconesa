// El PIN para entrar a Gerencia, las reglas (V.0.12.161). Sin base ni Next: se
// prueban solas (scripts/pruebas/punto-pin.test.ts). Lo que guarda y firma está
// en src/lib/punto-pin.ts y la dirección en src/app/sistema/pin/route.ts.
//
// Damián, 28/12/2026: "cuando ingreso en gerencia podes ponerle que tenga un
// codigo de acceso porque daniel deja la maquina a veces en el negocio y queda
// el usuario logueado ... se ingrese un pin de 4 numeros, y si intentan entrar
// que me avise que intentaron entrar pero cada vez que ingreso siempre lo
// pida". Y después: "solamente el usuario daniel, en las 3 sucursales".
//
// - Cierra todo lo de adentro de Gerencia y también Usuarios: desde ahí se
//   resetea la contraseña de otro dueño, y con ella se entraba igual.
// - Lo del mostrador (vender, cobrar, caja, proveedores) queda como estaba,
//   pero sin sueldos ni gastos personales: los ve recién con el PIN.
// - Lo controla el servidor: sin el pase, cada dirección contesta que no.
import { timingSafeEqual } from "node:crypto";

/** A quién se le pide (si tiene uno puesto). */
export const PIDEN_PIN: readonly string[] = ["daniel"];
/** A quién se le avisa que intentaron entrar. */
export const AVISAR_A: readonly string[] = ["damian", "admin"];

const MIN = 60_000;
/** Lo que dura el pase sin usarse. La página lo renueva mientras se usa y lo
 *  devuelve al salir de Gerencia; esto es por si se corta internet. */
export const DURA_PASE_MS = 10 * MIN;
export const MAX_FALLAS = 5;
export const FRENO_MS = 15 * MIN;
const DIA_MS = 24 * 60 * MIN;
/** Si lo ponen bien enseguida de equivocarse, es la misma vez. */
const MISMA_VEZ_MS = 10 * MIN;

/** Lo que se contesta cuando falta. La página, con pin: true, lo pide. */
export const FALTA_PIN = { error: "Poné el PIN de Gerencia para ver esta parte.", pin: true } as const;

/** Uno nuevo, listo para guardar, o por qué no sirve. */
export function limpiarPin(x: unknown): string | { error: string } {
  const p = typeof x === "string" ? x.trim() : "";
  if (!/^[0-9]{4}$/.test(p)) return { error: "El PIN son 4 números." };
  const paso = p.charCodeAt(1) - p.charCodeAt(0);
  const parejo = p.charCodeAt(2) - p.charCodeAt(1) === paso && p.charCodeAt(3) - p.charCodeAt(2) === paso;
  if (parejo && Math.abs(paso) <= 1) return { error: "Ese PIN se adivina enseguida: elegí otro." };
  return p;
}

export type Pase = { sesion: number; vence: number; firma: string };

export const textoPase = (sesion: number, vence: number, firma: string): string => `${sesion}.${vence}.${firma}`;

export function leerPase(texto: string | null | undefined): Pase | null {
  const m = /^(\d{1,16})\.(\d{1,16})\.([0-9a-f]{1,128})$/.exec(String(texto ?? ""));
  return m ? { sesion: Number(m[1]), vence: Number(m[2]), firma: m[3] } : null;
}

/** ¿Sirve? Es de esta sesión, no venció y la firma es la que corresponde (la
 *  firma lleva la huella del PIN: si lo cambian, los pases de antes no valen). */
export function paseVale(p: Pase | null, sesion: number, ahora: number, firma: string): boolean {
  if (!p || !firma || p.sesion !== sesion || p.vence <= ahora || p.vence > ahora + DURA_PASE_MS) return false;
  const a = Buffer.from(p.firma), b = Buffer.from(firma);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Cómo salió: "bien", "mal", "frenado" (probó mientras estaba frenado),
 *  "cerro" (cerró la ventana sin ponerlo), "cambio" (le pusieron otro PIN) o
 *  "probando" (anotado antes de mirar si está bien). */
export type Intento = { resultado: string; t: number };

/** Cuántos lleva mal desde la última vez que entró bien (o le cambiaron el
 *  PIN), en el último día, y si tiene que esperar. Desde el quinto, 15 minutos
 *  después de cada uno. */
export function frenoPin(intentos: readonly Intento[], ahora: number): { frenado: boolean; hasta: number; fallas: number } {
  const desde = intentos.reduce((a, i) => (i.resultado === "bien" || i.resultado === "cambio" ? Math.max(a, i.t) : a), ahora - DIA_MS);
  const malos = intentos.filter((i) => (i.resultado === "mal" || i.resultado === "probando") && i.t > desde).map((i) => i.t);
  const hasta = malos.length >= MAX_FALLAS ? Math.max(...malos) + FRENO_MS : 0;
  return hasta > ahora ? { frenado: true, hasta, fallas: malos.length } : { frenado: false, hasta: 0, fallas: malos.length };
}

const DE_GERENCIA = ["gerencia", "renta", "contable", "cuentas"];

/** El usuario como si no tuviera Gerencia: lo que le toca sin el PIN. */
export function sinGerencia<T extends { permisos: string[]; adminUsuarios: boolean; empleados: "" | "encargado" | "gerencia" }>(yo: T): T {
  return { ...yo, permisos: yo.permisos.filter((p) => !DE_GERENCIA.includes(p)), adminUsuarios: false, empleados: "" };
}

export type FilaIntento = Intento & { usuario: string; sucursal: string; visto: boolean };
export type ResumenIntentos = {
  usuario: string;
  mal: number;
  cerro: number;
  ultimo: number;
  sucursales: string[];
  /** Cuándo entraron con el PIN bien, si fue enseguida; 0 = no entraron. */
  entro: number;
};

/** Lo que todavía no vio, junto por usuario. */
export function resumenIntentos(filas: readonly FilaIntento[]): ResumenIntentos[] {
  const de = new Map<string, ResumenIntentos>();
  for (const f of [...filas].sort((a, b) => a.t - b.t)) {
    const r = de.get(f.usuario) ?? { usuario: f.usuario, mal: 0, cerro: 0, ultimo: 0, sucursales: [], entro: 0 };
    if (f.resultado === "bien") {
      if (r.ultimo && f.t - r.ultimo <= MISMA_VEZ_MS) r.entro = f.t;
      continue;
    }
    if (f.visto || f.resultado === "cambio") continue;
    if (f.resultado === "cerro") r.cerro++;
    else r.mal++;
    r.ultimo = f.t;
    r.entro = 0;
    if (f.sucursal && !r.sucursales.includes(f.sucursal)) r.sucursales.push(f.sucursal);
    de.set(f.usuario, r);
  }
  return [...de.values()];
}

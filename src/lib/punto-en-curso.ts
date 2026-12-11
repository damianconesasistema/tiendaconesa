// Quien esta subiendo un Excel o cambiando articulos en masa en este momento
// (V.0.12.89), para avisarle a los demas. Damian, 11/12/2026: "cuando alguien
// este subiendo un Excel o aplicando cambios, que se diga: se esta subiendo un
// Excel, para que no se pise informacion".
//
// Cada ventana abierta avisa cada 20 segundos que sigue ahi; si la compu se
// apaga o se cierra la pestana, deja de figurar sola. Sin base ni red: las
// cuentas de aca se prueban con node --test.

export type QueEnCurso = "excel" | "masivo";
export type FaseEnCurso = "revisando" | "aplicando";
export type AvisoEnCurso = {
  /** Una por ventana abierta: el mismo usuario puede estar en dos compus. */
  ventana: string;
  que: QueEnCurso;
  /** El archivo o lo que se filtro. */
  detalle: string;
  n: number;
  fase: FaseEnCurso;
};
export type EnCurso = AvisoEnCurso & { usuario: string; nombre: string; desde: string; visto: string };

/** Cuanto vale el ultimo aviso. Mas de 60 segundos: el navegador le baja los
 *  relojes a una pestana de fondo a uno por minuto. */
export const VIGENCIA_MS = 90_000;
const MAXIMO = 30;

const texto = (x: unknown, max: number) =>
  typeof x === "string" ? x.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Lo que manda la pagina, revisado. null = no se entiende. */
export function limpiarEnCurso(x: unknown): AvisoEnCurso | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const ventana = typeof o.ventana === "string" && /^[A-Za-z0-9-]{8,40}$/.test(o.ventana) ? o.ventana : "";
  const que = o.que === "excel" || o.que === "masivo" ? o.que : null;
  const fase = o.fase === "revisando" || o.fase === "aplicando" ? o.fase : null;
  if (!ventana || !que || !fase) return null;
  const n = Math.floor(Number(o.n));
  return { ventana, que, detalle: texto(o.detalle, 80), n: Number.isFinite(n) && n > 0 ? Math.min(n, 100_000) : 0, fase };
}

/** Los que siguen ahi. */
export function vigentesEnCurso(lista: unknown, ahora: number): EnCurso[] {
  if (!Array.isArray(lista)) return [];
  return (lista as EnCurso[]).filter(
    (x) => !!x && typeof x === "object" && typeof x.ventana === "string" && ahora - Date.parse(x.visto) <= VIGENCIA_MS,
  );
}

/** Esa ventana sigue abierta (o se abrio recien). */
export function anotarEnCurso(
  lista: unknown,
  aviso: AvisoEnCurso,
  quien: { usuario: string; nombre: string },
  ahora: number,
): EnCurso[] {
  const van = vigentesEnCurso(lista, ahora);
  const ya = van.find((x) => x.ventana === aviso.ventana);
  const visto = new Date(ahora).toISOString();
  const nuevo: EnCurso = { ...aviso, usuario: quien.usuario, nombre: quien.nombre, desde: ya ? ya.desde : visto, visto };
  return [...van.filter((x) => x.ventana !== aviso.ventana), nuevo].slice(-MAXIMO);
}

/** Esa ventana se cerro o ya termino. */
export function sacarEnCurso(lista: unknown, ventana: string, usuario: string, ahora: number): EnCurso[] {
  return vigentesEnCurso(lista, ahora).filter((x) => !(x.ventana === ventana && x.usuario === usuario));
}

// V.0.12.63: los modelos de repuesto para leer un comprobante.
//
// Para qué: el modelo de Google que lee las fotos se satura seguido y
// contesta 503 ("high demand"). Reintentar con el MISMO modelo a los pocos
// segundos casi nunca alcanza, y el que está cargando un gasto se queda con
// "No pude leer el comprobante". Cada modelo tiene su propia capacidad y su
// propio cupo: si uno está saturado, otro de la misma familia suele andar.
//
// Sin imports: así lo pueden probar los tests con node --test.

type ModeloDeGoogle = { name?: unknown; supportedGenerationMethods?: unknown };

const version = (n: string) => Number(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);

/** De la lista que devuelve Google (GET /v1beta/models), hasta dos modelos
 *  para probar en lugar de `actual`: el flash más nuevo y el flash-lite más
 *  nuevo, distintos del que falló. Solo los que leen imágenes y texto
 *  (nada de image, tts, audio, live, embedding, preview ni experimentales). */
export function modelosDeRepuesto(lista: unknown, actual: string): string[] {
  if (!Array.isArray(lista)) return [];
  const sirven: string[] = [];
  for (const m of lista as ModeloDeGoogle[]) {
    if (!m || typeof m.name !== "string") continue;
    const nombre = m.name.replace(/^models\//, "");
    const metodos = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
    if (!metodos.includes("generateContent")) continue;
    if (!/^gemini-[\d.]+-flash(-lite)?$/.test(nombre)) continue;
    if (nombre === actual) continue;
    sirven.push(nombre);
  }
  const masNuevo = (lite: boolean) =>
    sirven
      .filter((n) => n.endsWith("-lite") === lite)
      .sort((x, y) => version(y) - version(x))[0];
  return [masNuevo(false), masNuevo(true)].filter((n): n is string => !!n);
}

/** Si vale la pena probar con otro modelo: saturado (503, "overloaded",
 *  "high demand"), error interno de Google (500), sin cupo (429: el cupo es
 *  por modelo) o el modelo configurado no existe (404). Una clave mala o una
 *  imagen demasiado grande no se arreglan cambiando de modelo. */
export function pideOtroModelo(status: number, mensaje: string): boolean {
  if (status === 503 || status === 500 || status === 429 || status === 404) return true;
  return /overloaded|high demand|is not found/i.test(mensaje || "");
}

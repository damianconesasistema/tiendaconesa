import { prisma } from "@/lib/db";
import { agregarBarra } from "@/lib/punto-barras";

// Donde se guardan los codigos de barras aprendidos (ver punto-barras.ts):
// un Setting con {barras: {codigo de barras: codigo de Punto}}.

const CLAVE_BARRAS = "punto.barras";
/** Mas que esto no se guarda (un Setting no es una tabla). */
export const MAXIMO_BARRAS = 30000;

function deTexto(v: string | null | undefined): Record<string, string> {
  if (!v) return {};
  try {
    const d = JSON.parse(v) as { barras?: unknown };
    const b = d && typeof d.barras === "object" && d.barras ? (d.barras as Record<string, unknown>) : {};
    const out: Record<string, string> = {};
    for (const [k, c] of Object.entries(b)) if (typeof c === "string" && c) out[k] = c;
    return out;
  } catch {
    return {};
  }
}

export async function leerBarras(): Promise<Record<string, string>> {
  const f = await prisma.setting.findUnique({ where: { key: CLAVE_BARRAS } });
  return deTexto(f?.value);
}

/** Guarda ese codigo para ese articulo (o lo cambia de articulo). Devuelve la
 *  lista como quedo, o un texto si no entra. */
export async function guardarBarra(codigo: string, cod: string): Promise<Record<string, string> | string> {
  return prisma.$transaction(async (tx) => {
    const f = await tx.setting.findUnique({ where: { key: CLAVE_BARRAS } });
    const antes = deTexto(f?.value);
    if (!(codigo in antes) && Object.keys(antes).length >= MAXIMO_BARRAS)
      return `Ya hay ${MAXIMO_BARRAS} códigos de barras guardados: no entran más.`;
    const barras = agregarBarra(antes, codigo, cod);
    const value = JSON.stringify({ barras });
    await tx.setting.upsert({ where: { key: CLAVE_BARRAS }, create: { key: CLAVE_BARRAS, value }, update: { value } });
    return barras;
  });
}

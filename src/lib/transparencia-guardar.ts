import { prisma } from "@/lib/db";
import { CLAVE_IIBB_CABA, limpiarIibbCaba, ponerIibb, sacarIibb, type IibbCaba, type VigenciaIibb } from "@/lib/transparencia-fiscal";

// La alicuota de Ingresos Brutos de CABA que va en la Factura B (V.0.12.158,
// ver src/lib/transparencia-fiscal.ts), en el Setting punto.iibb.caba.

export async function leerIibbCaba(): Promise<IibbCaba> {
  const f = await prisma.setting.findUnique({ where: { key: CLAVE_IIBB_CABA } });
  if (!f) return {};
  try {
    return limpiarIibbCaba(JSON.parse(f.value));
  } catch {
    return {};
  }
}

/** Suma una vigencia, o la saca (`v` es la fecha). Devuelve como queda. */
export async function guardarIibbCaba(sucursal: string, v: VigenciaIibb | string): Promise<IibbCaba> {
  return prisma.$transaction(async (tx) => {
    // De a uno: dos a la vez no se pisan.
    await tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext(${CLAVE_IIBB_CABA}))`;
    const f = await tx.setting.findUnique({ where: { key: CLAVE_IIBB_CABA } });
    // Si lo guardado no se entiende, no se pisa: que salte el error.
    const hoy = f ? limpiarIibbCaba(JSON.parse(f.value)) : {};
    const nuevo = typeof v === "string" ? sacarIibb(hoy, sucursal, v) : ponerIibb(hoy, sucursal, v);
    const value = JSON.stringify(nuevo);
    await tx.setting.upsert({ where: { key: CLAVE_IIBB_CABA }, create: { key: CLAVE_IIBB_CABA, value }, update: { value } });
    return nuevo;
  });
}

// La contraseña de "admin", guardada desde el panel (V.0.12.106). Las reglas
// están en src/lib/claves-reglas.ts; acá solo se lee y se escribe la base.
import { prisma } from "@/lib/db";
import {
  adminEntraCon,
  CLAVE_ADMIN,
  huella,
  leerClaveGuardada,
  sesionDeAdminVale,
  textoClaveGuardada,
  type ClaveGuardada,
} from "@/lib/claves-reglas";

// El panel pregunta en cada pantalla si la sesión de admin sigue valiendo:
// para no ir a la base cada vez, se recuerda unos segundos.
let recordada: { valor: ClaveGuardada | null; hasta: number } | null = null;

/** undefined = la base no contestó. */
async function guardada(): Promise<ClaveGuardada | null | undefined> {
  if (recordada && recordada.hasta > Date.now()) return recordada.valor;
  try {
    const fila = await prisma.setting.findUnique({ where: { key: CLAVE_ADMIN } });
    const valor = leerClaveGuardada(fila?.value);
    recordada = { valor, hasta: Date.now() + 15_000 };
    return valor;
  } catch {
    return undefined;
  }
}

/** Si "admin" entra con esa contraseña. Sin base no se puede saber cuál vale:
 *  no entra. */
export async function claveDeAdminCorrecta(clave: string): Promise<boolean> {
  const g = await guardada();
  if (g === undefined) return false;
  return adminEntraCon(clave, g, process.env.ADMIN_PASSWORD || null);
}

/** Si la sesión de admin abierta en "inicio" (ms) sigue valiendo. Si la base
 *  no contesta, no se echa a nadie por eso. */
export async function sesionDeAdminVigente(inicio: number): Promise<boolean> {
  const g = await guardada();
  return g === undefined ? true : sesionDeAdminVale(inicio, g);
}

/** Guarda la contraseña nueva de admin. Desde ahora la del servidor no sirve
 *  y las sesiones de admin abiertas antes se cierran. */
export async function guardarClaveDeAdmin(clave: string): Promise<void> {
  const g: ClaveGuardada = { huella: huella(clave), desde: Date.now() };
  const value = textoClaveGuardada(g);
  await prisma.setting.upsert({ where: { key: CLAVE_ADMIN }, create: { key: CLAVE_ADMIN, value }, update: { value } });
  recordada = { valor: g, hasta: Date.now() + 15_000 };
}

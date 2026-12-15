// Las contraseñas del panel, sin base ni servidor (se prueban solas:
// scripts/pruebas/clave-admin.test.ts).
//
// La contraseña nunca se guarda: se guarda su huella con scrypt y una sal
// propia ("scrypt$sal$huella"). Al entrar se calcula la huella de lo que se
// escribió y se compara.
//
// LA DE ADMIN (V.0.12.106). Antes vivía solo en /etc/conesa.env y se cambiaba
// entrando al servidor. El 7/11/2026 ese archivo quedó a la vista en una
// captura. Ahora admin la cambia desde el panel como cualquiera: se guarda la
// huella en Setting (CLAVE_ADMIN) con la hora del cambio ("desde"). Desde ahí
// la del servidor deja de servir, y las sesiones de admin abiertas antes de
// esa hora se cierran. Si se olvida, deploy/clave-panel.sh borra la guardada
// y vuelve a valer la del servidor.
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const CLAVE_ADMIN = "panel.admin.clave";

export type ClaveGuardada = { huella: string; desde: number };

export function huella(clave: string): string {
  const sal = randomBytes(16);
  return `scrypt$${sal.toString("hex")}$${scryptSync(clave, sal, 64).toString("hex")}`;
}

export function claveCorrecta(clave: string, guardada: string): boolean {
  const [tipo, sal, h] = guardada.split("$");
  if (tipo !== "scrypt" || !sal || !h) return false;
  const esperado = Buffer.from(h, "hex");
  const calculado = scryptSync(clave, Buffer.from(sal, "hex"), esperado.length);
  return calculado.length === esperado.length && timingSafeEqual(calculado, esperado);
}

export function textoClaveGuardada(g: ClaveGuardada): string {
  return JSON.stringify({ huella: g.huella, desde: g.desde });
}

export function leerClaveGuardada(valor: string | null | undefined): ClaveGuardada | null {
  try {
    const o = JSON.parse(String(valor ?? ""));
    if (o && typeof o.huella === "string" && o.huella.startsWith("scrypt$") && Number.isFinite(o.desde))
      return { huella: o.huella, desde: Number(o.desde) };
  } catch {
    // no es JSON: no hay contraseña guardada
  }
  return null;
}

/** Si "admin" entra con esa contraseña: la del panel si hay una guardada,
 *  si no la del servidor (ADMIN_PASSWORD). */
export function adminEntraCon(clave: string, guardada: ClaveGuardada | null, delServidor: string | null): boolean {
  if (!clave) return false;
  if (guardada) return claveCorrecta(clave, guardada.huella);
  if (!delServidor) return false;
  const a = Buffer.from(clave);
  const b = Buffer.from(delServidor);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Una sesión de admin abierta en "inicio" (ms) sigue valiendo si no se
 *  cambió la contraseña después. */
export function sesionDeAdminVale(inicio: number, guardada: ClaveGuardada | null): boolean {
  return !guardada || inicio >= guardada.desde;
}

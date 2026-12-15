"use server";

import { revalidatePath } from "next/cache";
import { createAdminSession, getAdminSession } from "@/lib/admin-auth";
import { guardarClaveDeAdmin } from "@/lib/clave-admin";
import { prisma } from "@/lib/db";
import { guardarPermisos as aGuardar } from "@/lib/permisos";
import { claveProvisoria, huella, olvidarVigencia, PRINCIPAL, problemaConLaClave, usuarioLimpio } from "@/lib/usuarios";
import { conRegistro } from "@/lib/actividad";
import { nombrePropio } from "@/lib/nombre-persona";

// Los usuarios del panel (src/lib/usuarios.ts). Crear, desactivar, borrar y
// cambiarle la contrasena a otro: solo "admin". Cambiar la propia: cualquiera.

type R = { ok?: true; error?: string };

async function soloPrincipal(): Promise<string | null> {
  const s = await getAdminSession();
  if (!s) return "No autorizado";
  if (s.username !== PRINCIPAL) return "Solo el usuario admin puede hacer esto.";
  return null;
}

async function crearUsuario__(datos: { nombre: string; usuario: string; clave: string }): Promise<R> {
  const no = await soloPrincipal();
  if (no) return { error: no };
  // V.0.12.05: con mayuscula inicial, se escriba como se escriba.
  const nombre = nombrePropio(String(datos.nombre ?? ""));
  const username = usuarioLimpio(datos.usuario);
  if (!nombre) return { error: "Poné el nombre de la persona." };
  if (username.length < 3) return { error: "El usuario tiene que tener al menos 3 letras (sin espacios)." };
  if (username === PRINCIPAL) return { error: "Ese usuario ya existe: es el principal." };
  const mal = problemaConLaClave(String(datos.clave ?? ""));
  if (mal) return { error: mal };
  if (await prisma.adminUser.findUnique({ where: { username } })) return { error: `Ya hay un usuario "${username}".` };
  // La que le pone admin es provisoria: al entrar elige la suya.
  await prisma.adminUser.create({
    data: { username, nombre, passwordHash: huella(datos.clave), debeCambiarClave: true },
  });
  revalidatePath("/admin/usuarios");
  return { ok: true };
}

async function cambiarClave__(datos: { id?: string; clave: string }): Promise<R> {
  const s = await getAdminSession();
  if (!s) return { error: "No autorizado" };
  const mal = problemaConLaClave(String(datos.clave ?? ""));
  if (mal) return { error: mal };
  // Sin id: la propia. Con id: solo admin le cambia la de otro.
  const where = datos.id ? { id: datos.id } : { username: s.username };
  if (datos.id && s.username !== PRINCIPAL) return { error: "Solo el usuario admin puede cambiar la contraseña de otro." };
  // V.0.12.106: la de admin se guarda en el panel (src/lib/clave-admin.ts). La
  // del servidor deja de servir y se cierran las otras sesiones de admin; la
  // de quien la cambia se renueva para que no lo saque a el.
  if (!datos.id && s.username === PRINCIPAL) {
    await guardarClaveDeAdmin(datos.clave);
    await createAdminSession(PRINCIPAL);
    revalidatePath("/admin", "layout");
    return { ok: true };
  }
  const fila = await prisma.adminUser.findUnique({ where });
  if (!fila) return { error: "No está ese usuario." };
  // Si se la pone admin a otro, es provisoria; si es la propia, ya es la suya.
  await prisma.adminUser.update({
    where: { id: fila.id },
    data: { passwordHash: huella(datos.clave), debeCambiarClave: !!datos.id },
  });
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** Admin le resetea la contrasena a alguien que se la olvido: se genera una
 *  provisoria, se muestra UNA vez para dictarsela, y al entrar con ella el
 *  panel le pide que elija la suya. Sin mail. */
async function resetearClave__(id: string): Promise<R & { clave?: string }> {
  const no = await soloPrincipal();
  if (no) return { error: no };
  const clave = claveProvisoria();
  const fila = await prisma.adminUser
    .update({ where: { id }, data: { passwordHash: huella(clave), debeCambiarClave: true } })
    .catch(() => null);
  if (!fila) return { error: "No está ese usuario." };
  revalidatePath("/admin/usuarios");
  return { ok: true, clave };
}

async function cambiarNombre__(id: string, nombre: string): Promise<R> {
  const no = await soloPrincipal();
  if (no) return { error: no };
  const limpio = nombrePropio(String(nombre ?? ""));
  if (!limpio) return { error: "Poné el nombre de la persona." };
  const fila = await prisma.adminUser.update({ where: { id }, data: { nombre: limpio } }).catch(() => null);
  if (!fila) return { error: "No está ese usuario." };
  revalidatePath("/admin/usuarios");
  return { ok: true };
}

async function activarUsuario__(id: string, activo: boolean): Promise<R> {
  const no = await soloPrincipal();
  if (no) return { error: no };
  const fila = await prisma.adminUser.update({ where: { id }, data: { activo } }).catch(() => null);
  if (!fila) return { error: "No está ese usuario." };
  olvidarVigencia(fila.username);
  revalidatePath("/admin/usuarios");
  return { ok: true };
}

async function borrarUsuario__(id: string): Promise<R> {
  const no = await soloPrincipal();
  if (no) return { error: no };
  const fila = await prisma.adminUser.delete({ where: { id } }).catch(() => null);
  if (!fila) return { error: "No está ese usuario." };
  olvidarVigencia(fila.username);
  revalidatePath("/admin/usuarios");
  return { ok: true };
}

/** Las partes del panel que ve (src/lib/permisos.ts). Todo tildado = todo,
 *  incluidas las partes que se agreguen mas adelante. */
async function cambiarPermisos__(id: string, secciones: string[]): Promise<R> {
  const no = await soloPrincipal();
  if (no) return { error: no };
  const permisos = aGuardar(Array.isArray(secciones) ? secciones.map(String) : []);
  const fila = await prisma.adminUser.update({ where: { id }, data: { permisos } }).catch(() => null);
  if (!fila) return { error: "No está ese usuario." };
  revalidatePath("/admin", "layout");
  return { ok: true };
}

// ---- Registro de actividad (src/lib/actividad.ts): cada accion, si sale
// bien, queda anotada con el usuario que la hizo. Damian, 19/11/2026:
// "quiero que cada modificacion ... quede asentado con el usuario que toco".
export async function crearUsuario(...a: Parameters<typeof crearUsuario__>): ReturnType<typeof crearUsuario__> {
  return conRegistro("crearUsuario", a, () => crearUsuario__(...a));
}
export async function cambiarClave(...a: Parameters<typeof cambiarClave__>): ReturnType<typeof cambiarClave__> {
  return conRegistro("cambiarClave", a, () => cambiarClave__(...a));
}
export async function resetearClave(...a: Parameters<typeof resetearClave__>): ReturnType<typeof resetearClave__> {
  return conRegistro("resetearClave", a, () => resetearClave__(...a));
}
export async function cambiarNombre(...a: Parameters<typeof cambiarNombre__>): ReturnType<typeof cambiarNombre__> {
  return conRegistro("cambiarNombre", a, () => cambiarNombre__(...a));
}
export async function activarUsuario(...a: Parameters<typeof activarUsuario__>): ReturnType<typeof activarUsuario__> {
  return conRegistro("activarUsuario", a, () => activarUsuario__(...a));
}
export async function borrarUsuario(...a: Parameters<typeof borrarUsuario__>): ReturnType<typeof borrarUsuario__> {
  return conRegistro("borrarUsuario", a, () => borrarUsuario__(...a));
}
export async function cambiarPermisos(...a: Parameters<typeof cambiarPermisos__>): ReturnType<typeof cambiarPermisos__> {
  return conRegistro("cambiarPermisos", a, () => cambiarPermisos__(...a));
}

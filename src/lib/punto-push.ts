import { prisma } from "@/lib/db";
import { registrar } from "@/lib/actividad";
import { PUNTO_URL } from "@/lib/dominio";
import { cumplesDeClientes } from "@/lib/punto-clientes";
import { cumplesPara } from "@/lib/punto-empleados";
import { avisoCumples } from "@/lib/punto-empleados-reglas";
import { ocultoPara, pendientesParaAviso } from "@/lib/punto-pagos";
import { avisoPush } from "@/lib/punto-pagos-reglas";
import { puedePunto } from "@/lib/punto-permisos";
import { conAdelantos, sueldosAlDia } from "@/lib/punto-sueldos";
import { juntarSueldos } from "@/lib/punto-sueldos-reglas";
import { yoDeUsuario } from "@/lib/punto-yo";
import { sigueActivo } from "@/lib/usuarios";
import { type ClavesVapid, type Suscripcion, clavesVapidNuevas, limpiarSuscripcion, mandarPush } from "@/lib/web-push";

// V.0.12.72: el aviso de la agenda de pagos al celular. Damián, 10/12/2026,
// entre WhatsApp y una notificación de Punto: "Notificación de Punto".
//
// - En la agenda, "🔔 Avisarme en este celular": el navegador pide permiso y
//   da su suscripción (src/lib/web-push.ts), que se guarda acá con el usuario.
// - Cada mañana a las 7 (hora de Argentina), un solo aviso por celular con lo
//   mismo que la franja de arriba: vencidos, los que vencen hoy y los que ya
//   entraron en sus días de aviso (avisoPush). Si no hay nada, no llega nada.
// - Lo recibe el mismo que ve la franja: agenda de pagos + Gerencia, con sus
//   sucursales y sin los gastos de Gerencia si no es Gerencia. Se mira con
//   los permisos de ese día: si le sacan el permiso, deja de llegar.
// - Lo arranca src/instrumentation.ts cada 10 minutos; el día se "toma" en la
//   base, así con dos procesos andando (al publicar) sale uno solo.
// - V.0.12.100: los cumpleaños de los empleados van en otro aviso, con su
//   propio día tomado (avisosCumplesDelDia): si uno falla, el otro sale igual.
//   Los recibe el que ve el fichero de empleados; el encargado, los de sus
//   sucursales.
// - V.0.12.101: y los de los clientes en otro (avisosClientesDelDia), para el
//   que tiene Clientes. El celular se prende una sola vez para todos.
// - V.0.12.102: primero se arma y recién después se toma el día. Si la base
//   se corta justo a las 7, el día no queda tomado y la vuelta que viene (10
//   minutos) lo prueba de nuevo; antes ese aviso se perdía sin dejar rastro.

export const HORA_AVISO = 7;
const CLAVE_VAPID = "punto.push.vapid";
const CLAVE_DIA = "punto.push.dia";
const CLAVE_DIA_CUMPLES = "punto.push.dia.cumples";
const CLAVE_DIA_CLIENTES = "punto.push.dia.clientes";
/** A dónde va el aviso: la agenda entera (V.0.12.175: en Proveedores ya no se
 *  ven los gastos; la página elige la solapa según lo que ve cada uno). */
const URL_AGENDA = "/sistema#agenda";
/** Lo que lleva cada aviso: adónde abre y con cuál se reemplaza (tag: ya en
 *  el celular, y también mientras espera que lo prendan). */
const DE_PAGOS = { url: URL_AGENDA, tag: "agenda-pagos", ir: "pagos" };
const DE_CUMPLES = { url: "/sistema#empleados", tag: "cumples", ir: "empleados" };
const DE_PIN = { url: "/sistema", tag: "pin-gerencia", ir: "pin" };
const DE_CLIENTES = { url: "/sistema#clientes", tag: "cumples-clientes", ir: "clientes" };

/** El que recibe el aviso: el mismo que ve la franja de arriba. */
export const recibeAvisos = (permisos: readonly string[] | null): boolean =>
  puedePunto(permisos, "pagos") && puedePunto(permisos, "gerencia");

/** Las claves de Punto para firmar los avisos: se arman la primera vez y
 *  quedan guardadas (si cambiaran, los celulares tendrían que prender los
 *  avisos de nuevo). */
export async function clavesVapid(): Promise<ClavesVapid> {
  const leer = async (): Promise<ClavesVapid | null> => {
    const f = await prisma.setting.findUnique({ where: { key: CLAVE_VAPID } });
    if (!f) return null;
    try {
      const c = JSON.parse(f.value) as ClavesVapid;
      return typeof c.publica === "string" && typeof c.privada === "string" ? c : null;
    } catch {
      return null;
    }
  };
  const ya = await leer();
  if (ya) return ya;
  const nuevas = clavesVapidNuevas();
  try {
    await prisma.setting.create({ data: { key: CLAVE_VAPID, value: JSON.stringify(nuevas) } });
    return nuevas;
  } catch {
    // Otro proceso las armó al mismo tiempo: valen las suyas.
    const otras = await leer();
    if (otras) return otras;
    throw new Error("No pude armar las claves de los avisos.");
  }
}

/** V.0.12.176: si el navegador que prendió el aviso es de una compu (para el
 *  Registro). Un celular o una tableta dicen Android, iPhone o Mobile. */
export const enCompu = (navegador: string): boolean => /Windows|Macintosh|Linux|CrOS/.test(navegador) && !/Android|iPhone|iPad|Mobile/.test(navegador);

/** Guarda el celular de ese usuario. true = es nuevo (no estaba prendido). */
export async function guardarSuscripcion(usuario: string, s: Suscripcion, aparato: string): Promise<boolean> {
  const antes = await prisma.puntoPushSuscripcion.findUnique({ where: { endpoint: s.endpoint }, select: { usuario: true } });
  await prisma.puntoPushSuscripcion.upsert({
    where: { endpoint: s.endpoint },
    create: { endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth, usuario, aparato },
    update: { p256dh: s.p256dh, auth: s.auth, usuario, aparato, ultimoError: "" },
  });
  return !antes || antes.usuario !== usuario;
}

/** Apaga los avisos de ese celular (la dirección solo la conoce ese navegador). */
export async function borrarSuscripcion(endpoint: string): Promise<number> {
  return (await prisma.puntoPushSuscripcion.deleteMany({ where: { endpoint } })).count;
}

/** El aviso de hoy para ese usuario, con sus permisos de ahora. */
async function avisoDe(usuario: string, hoy: string): Promise<{ titulo: string; cuerpo: string } | null | "sin permiso"> {
  const yo = await yoDeUsuario(usuario);
  if (!yo || !recibeAvisos(yo.permisos)) return "sin permiso";
  await sueldosAlDia(hoy);
  const pend = juntarSueldos(await conAdelantos((await pendientesParaAviso(yo.sucursales)).filter((p) => !ocultoPara(yo.permisos, p)), hoy));
  return avisoPush(pend, hoy);
}

type Fila = { id: string; endpoint: string; p256dh: string; auth: string };

/** Le manda el texto a ese celular y anota cómo le fue. Si el celular ya no
 *  recibe (apagó o desinstaló), lo borra. */
async function mandarA(f: Fila, texto: string, claves: ClavesVapid, tema: string): Promise<{ ok: boolean; status: number; vencida: boolean; error: string }> {
  let r: { ok: boolean; status: number; vencida: boolean; detalle: string };
  try {
    r = await mandarPush(f, texto, claves, PUNTO_URL, tema);
  } catch (e) {
    const error = String((e as Error)?.message || e).slice(0, 200);
    await prisma.puntoPushSuscripcion.update({ where: { id: f.id }, data: { ultimoError: error } }).catch(() => {});
    return { ok: false, status: 0, vencida: false, error };
  }
  if (r.vencida) {
    await prisma.puntoPushSuscripcion.delete({ where: { id: f.id } }).catch(() => {});
    return { ...r, error: "ese celular ya no recibe avisos" };
  }
  const error = r.ok ? "" : `el servicio de avisos contestó ${r.status}${r.detalle ? ` (${r.detalle})` : ""}`;
  await prisma.puntoPushSuscripcion
    .update({ where: { id: f.id }, data: r.ok ? { ultimoAviso: new Date(), ultimoError: "" } : { ultimoError: error } })
    .catch(() => {});
  return { ...r, error };
}

const fechaAR = (ahora: number) => new Date(ahora - 3 * 60 * 60 * 1000);

type Aviso = { titulo: string; cuerpo: string };
/** motivo: de quién fue y qué pasó, si a alguien no se le pudo armar. */
type Reparto = { celulares: number; enviados: number; fallados: number; motivo?: string };
/** Lo que le toca hoy a ese usuario, con sus permisos de ahora. */
type Armar = (usuario: string, hoy: string) => Promise<Aviso | null | "sin permiso">;

/** El de la mañana: arma todo, toma el día en la base y manda. Si otro
 *  proceso ya lo tomó (o ya salió hoy), no hace nada. Devuelve null si no le
 *  tocaba; si falla antes de mandar, el día queda sin tomar. */
const delDia =
  (clave: string, armar: Armar, va: typeof DE_PAGOS) =>
  async (ahora = Date.now()): Promise<Reparto | null> => {
    const ar = fechaAR(ahora);
    if (ar.getUTCHours() < HORA_AVISO) return null;
    const hoy = ar.toISOString().slice(0, 10);
    const ya = await prisma.setting.findUnique({ where: { key: clave } });
    if (ya && ya.value >= hoy) return null;
    const p = await preparar((usuario) => armar(usuario, hoy), va);
    if (!(await tomarDia(clave, hoy))) return null;
    return mandar(p);
  };
export const avisosDelDia = delDia(CLAVE_DIA, avisoDe, DE_PAGOS);
/** V.0.12.100: el de los cumpleaños de los empleados. */
export const avisosCumplesDelDia = delDia(CLAVE_DIA_CUMPLES, cumplesDeHoy, DE_CUMPLES);
/** V.0.12.101: el de los cumpleaños de los clientes. */
export const avisosClientesDelDia = delDia(CLAVE_DIA_CLIENTES, cumplesDeClientesHoy, DE_CLIENTES);

/** Los de hoy y mañana que ve ese usuario, con su acceso de ahora. */
async function cumplesDeHoy(usuario: string, hoy: string): Promise<Aviso | null | "sin permiso"> {
  const yo = await yoDeUsuario(usuario);
  if (!yo || !yo.empleados) return "sin permiso";
  return avisoCumples(await cumplesPara({ usuario, acceso: yo.empleados, sucursales: yo.sucursales }, hoy, 1));
}

async function cumplesDeClientesHoy(usuario: string, hoy: string): Promise<Aviso | null | "sin permiso"> {
  const yo = await yoDeUsuario(usuario);
  if (!yo || !puedePunto(yo.permisos, "clientes")) return "sin permiso";
  return avisoCumples(await cumplesDeClientes(hoy, 1), true);
}

/** true = le toca a este proceso (nadie tomó ese día todavía). */
async function tomarDia(clave: string, hoy: string): Promise<boolean> {
  return (
    (await prisma.setting.updateMany({ where: { key: clave, value: { lt: hoy } }, data: { value: hoy } })).count === 1 ||
    (await prisma.setting.create({ data: { key: clave, value: hoy } }).then(() => true, () => false))
  );
}

/** V.0.12.161: alguien puso mal el PIN de Gerencia. Sale en el momento, a los
 *  celulares prendidos de esos usuarios. */
export async function avisarIntento(
  a: readonly string[],
  usuario: string,
  x: { fallas: number; frenado: string; donde: string; hora: string },
): Promise<Reparto> {
  const nombre = (await prisma.adminUser.findUnique({ where: { username: usuario }, select: { nombre: true } }))?.nombre ?? usuario;
  const cuerpo =
    `Con el usuario de ${nombre}, a las ${x.hora}${x.donde ? `, en ${x.donde}` : ""}: PIN equivocado` +
    `${x.fallas > 1 ? ` (van ${x.fallas})` : ""}.${x.frenado ? ` Queda cerrada hasta las ${x.frenado}.` : ""}`;
  return mandar(await preparar(async (u) => (a.includes(u) ? { titulo: "Intentaron entrar a Gerencia", cuerpo } : null), DE_PIN));
}

type Preparado = Reparto & { claves: ClavesVapid | null; tema: string; envios: { f: Fila; texto: string }[] };

/** Lo que le toca a cada celular prendido, sin mandar nada todavía. Al que
 *  desactivaron no le llega nada. Si falla el de un usuario, sus celulares
 *  quedan contados en fallados y los demás salen igual; si por eso no queda
 *  ninguno para mandar, falla entero (se prueba en la vuelta que viene). */
async function preparar(armar: (usuario: string) => Promise<Aviso | null | "sin permiso">, va: typeof DE_PAGOS): Promise<Preparado> {
  const filas = await prisma.puntoPushSuscripcion.findMany({ select: { id: true, endpoint: true, p256dh: true, auth: true, usuario: true } });
  const r: Preparado = { celulares: filas.length, enviados: 0, fallados: 0, claves: null, tema: va.tag, envios: [] };
  if (!filas.length) return r;
  r.claves = await clavesVapid();
  const porUsuario = new Map<string, typeof filas>();
  for (const f of filas) porUsuario.set(f.usuario, [...(porUsuario.get(f.usuario) ?? []), f]);
  let fallo: unknown = null;
  for (const [usuario, suyas] of porUsuario) {
    try {
      if (!(await sigueActivo(usuario))) continue;
      const a = await armar(usuario);
      if (!a || a === "sin permiso") continue;
      const texto = JSON.stringify({ ...a, ...va });
      for (const f of suyas) r.envios.push({ f, texto });
    } catch (e) {
      fallo = e ?? new Error("No pude armar el aviso.");
      r.fallados += suyas.length;
      r.motivo ??= `${usuario}: ${String((e as Error)?.message || e).slice(0, 200)}`;
    }
  }
  if (fallo && !r.envios.length) throw fallo;
  return r;
}

async function mandar(p: Preparado): Promise<Reparto> {
  const r: Reparto = { celulares: p.celulares, enviados: 0, fallados: p.fallados, ...(p.motivo ? { motivo: p.motivo } : {}) };
  if (!p.claves) return r;
  for (const { f, texto } of p.envios) {
    const x = await mandarA(f, texto, p.claves, p.tema);
    if (x.ok) r.enviados++;
    else if (!x.vencida) r.fallados++;
  }
  return r;
}

/** "Probar": le manda ya a ese celular el aviso de hoy (o, si no hay nada
 *  que avisar, uno de muestra). Devuelve un texto si no se pudo. */
export async function probarAviso(endpoint: string, usuario: string): Promise<{ habia: boolean } | string> {
  const f = await prisma.puntoPushSuscripcion.findUnique({ where: { endpoint }, select: { id: true, endpoint: true, p256dh: true, auth: true } });
  if (!f) return "Acá no están prendidos los avisos: recargá la página y tocá el botón para prenderlos.";
  const a = await avisoDe(usuario, fechaAR(Date.now()).toISOString().slice(0, 10));
  if (a === "sin permiso") return "Los avisos de pagos son para Gerencia.";
  const aviso = a ?? {
    titulo: "Punto: avisos prendidos ✅",
    cuerpo: `Hoy no hay pagos vencidos ni por vencer. Cuando haya, te llega un aviso así a las ${HORA_AVISO} de la mañana.`,
  };
  return mandarPrueba(f, aviso, DE_PAGOS, !!a);
}

/** "Probar" desde Empleados o desde Clientes: los cumpleaños de hoy y mañana,
 *  o uno de muestra. */
async function probarCumples(endpoint: string, usuario: string, deClientes: boolean): Promise<{ habia: boolean } | string> {
  const f = await prisma.puntoPushSuscripcion.findUnique({ where: { endpoint }, select: { id: true, endpoint: true, p256dh: true, auth: true } });
  if (!f) return "Acá no están prendidos los avisos: recargá la página y tocá el botón para prenderlos.";
  const a = await (deClientes ? cumplesDeClientesHoy : cumplesDeHoy)(usuario, fechaAR(Date.now()).toISOString().slice(0, 10));
  if (a === "sin permiso")
    return deClientes ? "Los avisos de cumpleaños de clientes son para quien tiene Clientes." : "Los avisos de cumpleaños son para quien ve el fichero de empleados.";
  const aviso = a ?? {
    titulo: "Punto: avisos prendidos ✅",
    cuerpo: `Hoy y mañana no cumple años ${deClientes ? "ningún cliente" : "nadie"}. Cuando haya un cumpleaños, te llega un aviso así a las ${HORA_AVISO} de la mañana.`,
  };
  return mandarPrueba(f, aviso, deClientes ? DE_CLIENTES : DE_CUMPLES, !!a);
}

/** Prender, probar y apagar los avisos desde Empleados o desde Clientes: lo
 *  que se le contesta a la página, o null si la acción es otra. Los permisos
 *  los mira antes la ruta. */
export async function accionPush(
  c: { accion?: unknown; sub?: unknown; endpoint?: unknown },
  usuario: string,
  navegador: string | null,
  deClientes: boolean,
): Promise<Record<string, unknown> | null> {
  if (c.accion === "push-prender") {
    const s = limpiarSuscripcion(c.sub);
    if (typeof s === "string") return { error: s };
    const aparato = (navegador ?? "").slice(0, 160);
    if (await guardarSuscripcion(usuario, s, aparato)) await registrar(`Punto: prendió los avisos en ${enCompu(aparato) ? "una compu" : "un celular"}`, aparato.slice(0, 120), usuario);
    return { ok: true, hora: HORA_AVISO };
  }
  if (c.accion !== "push-probar" && c.accion !== "push-apagar") return null;
  const endpoint = typeof c.endpoint === "string" ? c.endpoint.slice(0, 1000) : "";
  if (!endpoint) return { error: "No sé de qué aparato se trata: recargá la página." };
  if (c.accion === "push-apagar") {
    if (await borrarSuscripcion(endpoint)) await registrar(`Punto: apagó los avisos en ${enCompu(navegador ?? "") ? "una compu" : "un celular"}`, "", usuario);
    return { ok: true };
  }
  const r = await probarCumples(endpoint, usuario, deClientes);
  return typeof r === "string" ? { error: r } : { ok: true, ...r };
}

async function mandarPrueba(f: Fila, aviso: Aviso, va: typeof DE_PAGOS, habia: boolean): Promise<{ habia: boolean } | string> {
  const x = await mandarA(f, JSON.stringify({ ...aviso, ...va }), await clavesVapid(), va.tag);
  if (x.vencida) return "Acá ya no llegan los avisos (se apagaron en el navegador): prendelos de nuevo.";
  if (!x.ok) return `No salió el aviso: ${x.error}. Probá de nuevo en un rato.`;
  return { habia };
}

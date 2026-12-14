import { registrar } from "@/lib/actividad";
import { nombrePropio } from "@/lib/nombre-persona";
import { limpiarAdjunto } from "@/lib/punto-cobranzas-reglas";
import {
  type Adjunto,
  adjuntarANovedad,
  anotarNovedad,
  anularNovedad,
  archivoDeNovedad,
  cambiarFicha,
  crearFicha,
  cumplesPara,
  darDeBaja,
  fichaParaAnotar,
  listarEmpleados,
  reincorporar,
  usuariosParaUnir,
  verFicha,
} from "@/lib/punto-empleados";
import {
  NO_ESTA_FICHA,
  type Quien,
  SIN_ACCESO,
  limpiarBaja,
  limpiarFicha,
  limpiarMotivo,
  limpiarNovedad,
} from "@/lib/punto-empleados-reglas";
import { hoyAR } from "@/lib/punto-pagos-reglas";
import { HORA_AVISO, borrarSuscripcion, clavesVapid, guardarSuscripcion, probarCumples } from "@/lib/punto-push";
import { type YoPunto, yoPunto } from "@/lib/punto-yo";
import { limpiarSuscripcion } from "@/lib/web-push";
import { quienEntra } from "../clave";

// El fichero de empleados (docs/superpowers/specs/2026-12-14-empleados-design.md;
// reglas en src/lib/punto-empleados-reglas.ts, base en src/lib/punto-empleados.ts).
// Lo ven los que tienen el acceso puesto en Usuarios (AdminUser.empleados) y
// los que administran los usuarios. El encargado recibe todo ya recortado.
//
// GET ?anio=2026 -> {acceso, hoy, anio, empleados, cumples, usuarios?}
// GET ?ficha=ID&anio=2026 -> {empleado, novedades, totales, anios}
// GET ?aviso=1 -> {cumples, hoy}: los de hoy y mañana, para la franja.
// GET ?archivo=ID -> el certificado de esa novedad. Solo Gerencia.
// GET ?push=1 -> la clave para prender los avisos en el celular.
// POST {yo, accion}:
//   - "novedad" {idLocal, empleadoId, tipo, desde, ..., archivo?, confirmar?}
//     -> {novedad} o {aviso} si ya hay una igual (se repite con confirmar).
//   - "anular" {id, motivo}
//   - solo Gerencia: "ficha" {id?, version?, ...}, "baja" {id, version, fecha,
//     motivo}, "volver" {id, version}, "adjuntar" {id, archivo}
//   - "push-prender" {sub}, "push-probar" {endpoint}, "push-apagar" {endpoint}
// Los errores van con 200 y {error}: Cloudflare tapa los 5xx con su página. El
// de la base no se muestra ni se copia: puede traer lo que se estaba guardando.
// El Registro dice de quién fue la novedad, no qué: lo lee más gente.

export const dynamic = "force-dynamic";

function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store, max-age=0",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  });
}

async function quienSoy(): Promise<YoPunto | Response> {
  if ((await quienEntra()) !== "ok") return json({ error: "Se cerró tu sesión: entrá de nuevo con tu usuario." }, 401);
  let yo: YoPunto | null;
  try {
    yo = await yoPunto();
  } catch {
    return json({ error: "No pude leer los permisos de tu usuario: probá de nuevo en un momento." });
  }
  if (!yo) return json({ error: "Se cerró tu sesión: entrá de nuevo con tu usuario." }, 401);
  return yo;
}

const quienDe = (yo: YoPunto): Quien => ({ usuario: yo.usuario, acceso: yo.empleados, sucursales: yo.sucursales });
/** Para el registro del servidor: qué clase de falla fue, sin el mensaje (el
 *  de la base copia los datos que se estaban guardando). */
const anotarFalla = (que: string, e: unknown) =>
  console.error(`[empleados] ${que}: ${(e as { code?: string })?.code ?? (e as Error)?.name ?? "error"}`);
const SOLO_GERENCIA = "Eso lo hace solo Gerencia.";

export async function GET(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  const u = new URL(req.url);
  const q = quienDe(yo);
  const hoy = hoyAR();
  try {
    // La franja la piden todas las páginas: sin acceso, vacía y sin error.
    if (u.searchParams.get("aviso")) return json({ hoy, cumples: q.acceso ? await cumplesPara(q, hoy, 1) : [] });
    if (!q.acceso) return json({ error: SIN_ACCESO });
    if (u.searchParams.get("push")) return json({ clave: (await clavesVapid()).publica, hora: HORA_AVISO });

    const arch = u.searchParams.get("archivo");
    if (arch) {
      if (q.acceso !== "gerencia") return json({ error: SOLO_GERENCIA });
      const a = await archivoDeNovedad(arch);
      if (!a) return json({ error: "Esa novedad no tiene archivo." });
      const nombre = a.nombre.replace(/[^A-Za-z0-9 _.-]/g, "_").slice(0, 100) || "archivo";
      return new Response(new Uint8Array(a.datos), {
        status: 200,
        headers: {
          "Content-Type": a.tipo,
          "Content-Disposition": `inline; filename="${nombre}"`,
          "Cache-Control": "private, no-store, max-age=0",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      });
    }

    const pedido = Number(u.searchParams.get("anio"));
    const anio = Number.isInteger(pedido) && pedido >= 2000 && pedido <= 2100 ? pedido : Number(hoy.slice(0, 4));
    const ficha = u.searchParams.get("ficha");
    if (ficha) {
      const f = await verFicha(q, ficha, anio);
      return json(typeof f === "string" ? { error: f } : { ...f, acceso: q.acceso, hoy, anio });
    }
    const [l, usuarios] = await Promise.all([listarEmpleados(q, anio, hoy), q.acceso === "gerencia" ? usuariosParaUnir() : null]);
    return json({ acceso: q.acceso, hoy, anio, ...l, ...(usuarios ? { usuarios } : {}) });
  } catch (e) {
    anotarFalla("leer", e);
    return json({ error: "No pude leer el fichero de empleados: probá de nuevo en un momento." });
  }
}

/** El archivo que manda la página, o el error para mostrar. */
function adjuntoDe(x: unknown): Adjunto | string | null {
  if (!x) return null;
  const a = limpiarAdjunto(x);
  return typeof a === "string" ? `El archivo: ${a}` : { tipo: a.tipo, nombre: a.nombre, datos: Buffer.from(a.base64, "base64") };
}

export async function POST(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  const q = quienDe(yo);
  if (!q.acceso) return json({ error: SIN_ACCESO });
  let c: Record<string, unknown>;
  try {
    c = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "No entendí lo que me mandaste." });
  }
  if (!c || typeof c !== "object" || Array.isArray(c)) return json({ error: "No entendí lo que me mandaste." });
  // La página se abrió con otro usuario que el de la sesión de ahora.
  if (typeof c.yo === "string" && c.yo && c.yo !== yo.usuario)
    return json({ error: `En esta compu ahora entró ${yo.usuario}: recargá la página para seguir con tu usuario. No se guardó nada.` });
  const hoy = hoyAR();

  try {
    if (c.accion === "novedad") {
      const e = await fichaParaAnotar(q, c.empleadoId);
      if (!e) return json({ error: NO_ESTA_FICHA });
      const p = limpiarNovedad(c, hoy, e.horario);
      if (typeof p === "string") return json({ error: p });
      if (c.archivo && q.acceso !== "gerencia") return json({ error: "Los archivos los adjunta Gerencia." });
      const archivo = adjuntoDe(c.archivo);
      if (typeof archivo === "string") return json({ error: archivo });
      const r = await anotarNovedad(q, e, p, yo.nombre, archivo, c.confirmar === true);
      if (typeof r === "string") return json({ error: r });
      if ("aviso" in r) return json({ aviso: r.aviso });
      if (!r.yaEstaba) await registrar("Punto: anotó una novedad de un empleado", e.nombre, yo.usuario);
      return json({ ok: true, ...r });
    }

    if (c.accion === "anular") {
      const r = await anularNovedad(q, c.id, limpiarMotivo(c.motivo));
      if (typeof r === "string") return json({ error: r });
      await registrar("Punto: anuló una novedad de un empleado", r.empleado, yo.usuario);
      return json({ ok: true });
    }

    // Los avisos en el celular (src/lib/punto-push.ts): el mismo celular
    // recibe el de pagos, si le toca, y el de cumpleaños.
    if (c.accion === "push-prender") {
      const s = limpiarSuscripcion(c.sub);
      if (typeof s === "string") return json({ error: s });
      const aparato = String(req.headers.get("user-agent") || "").slice(0, 160);
      const nuevo = await guardarSuscripcion(yo.usuario, s, aparato);
      if (nuevo) await registrar("Punto: prendió los avisos en un celular", aparato.slice(0, 120), yo.usuario);
      return json({ ok: true, hora: HORA_AVISO });
    }
    if (c.accion === "push-probar" || c.accion === "push-apagar") {
      const endpoint = typeof c.endpoint === "string" ? c.endpoint.slice(0, 1000) : "";
      if (!endpoint) return json({ error: "No sé de qué celular se trata: recargá la página." });
      if (c.accion === "push-apagar") {
        if (await borrarSuscripcion(endpoint)) await registrar("Punto: apagó los avisos en un celular", "", yo.usuario);
        return json({ ok: true });
      }
      const r = await probarCumples(endpoint, yo.usuario);
      return json(typeof r === "string" ? { error: r } : { ok: true, ...r });
    }

    if (q.acceso !== "gerencia") return json({ error: SOLO_GERENCIA });

    if (c.accion === "ficha") {
      const p = limpiarFicha(c);
      if (typeof p === "string") return json({ error: p });
      p.nombre = nombrePropio(p.nombre);
      if (c.id) {
        const r = await cambiarFicha(c.id, c.version, p);
        if (typeof r === "string") return json({ error: r });
        await registrar("Punto: cambió la ficha de un empleado", r.nombre, yo.usuario);
        return json({ ok: true, id: r.id });
      }
      const r = await crearFicha(p, yo.usuario);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba) await registrar("Punto: creó la ficha de un empleado", r.empleado.nombre, yo.usuario);
      return json({ ok: true, id: r.empleado.id, yaEstaba: r.yaEstaba });
    }
    if (c.accion === "baja") {
      const b = limpiarBaja(c, hoy);
      if (typeof b === "string") return json({ error: b });
      const r = await darDeBaja(c.id, c.version, b);
      if (typeof r === "string") return json({ error: r });
      await registrar("Punto: dio de baja a un empleado", r.nombre, yo.usuario);
      return json({ ok: true });
    }
    if (c.accion === "volver") {
      const r = await reincorporar(c.id, c.version);
      if (typeof r === "string") return json({ error: r });
      await registrar("Punto: reincorporó a un empleado", r.nombre, yo.usuario);
      return json({ ok: true });
    }
    if (c.accion === "adjuntar") {
      const a = adjuntoDe(c.archivo);
      if (a === null) return json({ error: "Elegí el archivo." });
      if (typeof a === "string") return json({ error: a });
      const r = await adjuntarANovedad(c.id, a, yo.usuario);
      if (typeof r === "string") return json({ error: r });
      await registrar("Punto: adjuntó un archivo a un empleado", r.empleado, yo.usuario);
      return json({ ok: true });
    }
    return json({ error: "No sé qué querés hacer." });
  } catch (e) {
    anotarFalla("guardar", e);
    return json({ error: "No se pudo guardar: probá de nuevo en un momento." });
  }
}

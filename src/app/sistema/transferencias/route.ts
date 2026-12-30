import { registrar } from "@/lib/actividad";
import { emisorDe } from "@/lib/punto-emisor";
import { puedePunto } from "@/lib/punto-permisos";
import {
  type Envio,
  type Quien,
  anularEnvio,
  datosParaRetirar,
  enviar,
  envioPorId,
  listarEnvios,
  recibirEnvio,
  resolverFaltante,
  resumenEnvios,
} from "@/lib/punto-transferencia";
import { generarEnvioPdf, nombreArchivoEnvio } from "@/lib/punto-transferencia-pdf";
import { faltaDe, limpiarEnvio, limpiarLlegada, limpiarResolucion, nombreSuc, numeroTR, permisosEnvio } from "@/lib/punto-transferencia-reglas";
import { type YoPunto, yoPunto } from "@/lib/punto-yo";
import { quienEntra } from "../clave";

// Retiros de mercadería de una sucursal a otra
// (docs/superpowers/specs/2026-12-12-transferencia-design.md; reglas en
// src/lib/punto-transferencia-reglas.ts, base en src/lib/punto-transferencia.ts).
//
// GET ?resumen=1 -> {enCamino: {cod: {BA, TS, de}}, abiertos, puede}: lo que está
//   en camino de cada artículo, sin costos. Cualquiera de Punto (lo muestra
//   Artículos); abiertos (para el aviso de arriba) viene vacío sin el permiso.
// GET ?datos=1 -> {usuarios:[{id, nombre}], patentes}: para armar uno, los
//   usuarios activos y las patentes ya cargadas. Con el permiso.
// GET -> {envios, enCamino, puede}; GET ?id=ID -> {envio, puede};
// GET ?pdf=ID -> el remito interno. Con el permiso «Retiros de mercadería».
// POST {yo, accion}, con el permiso:
//   - "enviar" {idLocal, de, para: "srl"|"cnc"|"tsl", llevaId, patente, nota, renglones:[{cod, cant, costo}]}
//   - "recibir" {id, todo:true} o {id, llego:[{i, cant}]}
//   - "resolver" {id, idLocal, i, cant, que:"llego"|"vuelve"|"perdido", motivo}
//   - "anular" {id, motivo, estaba}: si ya se recibió, solo quien administra
//     los usuarios de Punto.
// Los errores van con 200 y {error}: Cloudflare tapa los 5xx con su página.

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

const SIN_PERMISO = "Tu usuario no tiene «Retiros de mercadería» (se tilda en Usuarios).";
const permisosDe = (yo: YoPunto) => ({ ...permisosEnvio((id) => puedePunto(yo.permisos, id), yo.adminUsuarios), suyas: yo.sucursales && yo.sucursales.length ? yo.sucursales : null });
const texto = (x: unknown, max: number) =>
  typeof x === "string" ? x.replace(/[<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
const cantTxt = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");
const movido = (e: Envio) => ({ renglones: e.renglones, recibido: e.recibido, resoluciones: e.resoluciones, anulado: e.estado === "anulado" });
const queLleva = (e: Envio) =>
  e.renglones
    .map((r) => `${cantTxt(r.cant)} × ${r.cod}`)
    .join(", ")
    .slice(0, 300);
const queFalta = (e: Envio) =>
  e.renglones
    .map((r, i) => ({ cod: r.cod, n: faltaDe(movido(e), i) }))
    .filter((x) => x.n > 0)
    .map((x) => `${cantTxt(x.n)} × ${x.cod}`)
    .join(", ")
    .slice(0, 300);
const QUE = { llego: "llegó después", vuelve: "volvió a donde salió", perdido: "se perdió o se rompió" } as const;

export async function GET(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  const u = new URL(req.url);
  const puede = permisosDe(yo);
  try {
    if (u.searchParams.get("resumen")) {
      const r = await resumenEnvios();
      return json({ enCamino: r.enCamino, abiertos: puede.envia ? r.abiertos : [], puede });
    }
    if (!puede.envia) return json({ error: SIN_PERMISO });
    if (u.searchParams.get("datos")) return json(await datosParaRetirar());
    const id = u.searchParams.get("id");
    if (id) {
      const envio = await envioPorId(id);
      return envio ? json({ envio, puede }) : json({ error: "No encontré ese retiro." });
    }
    const pdf = u.searchParams.get("pdf");
    if (pdf) {
      const e = await envioPorId(pdf);
      if (!e) return json({ error: "No encontré ese retiro." });
      const archivo = await generarEnvioPdf(
        {
          numero: e.numero,
          de: nombreSuc(e.sucursal),
          para: nombreSuc(e.para),
          directo: e.directo,
          creadoEn: e.creadoEn,
          armo: e.nombre || e.usuario,
          lleva: e.lleva,
          patente: e.patente,
          nota: e.nota,
          renglones: e.renglones.map((r, i) => ({
            cod: r.cod,
            fab: r.fab,
            tit: r.tit,
            cant: r.cant,
            costo: r.costo,
            llego: e.recibido ? e.recibido[i] : null,
            falta: faltaDe(movido(e), i),
          })),
          unidades: e.unidades,
          total: e.total,
          recibidoEn: e.recibidoEn,
          recibio: e.recibidoNombre || e.recibidoPor || "",
          resueltos: e.resoluciones.map((r) => ({ cant: r.cant, cod: r.cod, que: r.que, motivo: r.motivo, nombre: r.nombre || r.por, en: r.en })),
          anulado: e.estado === "anulado",
        },
        await emisorDe(e.sucursal),
      );
      return new Response(new Uint8Array(archivo), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${nombreArchivoEnvio(e.numero)}"`,
          "Cache-Control": "private, no-store, max-age=0",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      });
    }
    const [envios, r] = await Promise.all([listarEnvios(), resumenEnvios()]);
    return json({ envios, enCamino: r.enCamino, puede });
  } catch {
    return json({ error: "No pude leer los retiros: probá de nuevo en un momento." });
  }
}

export async function POST(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "No entendí lo que me mandaste." });
  }
  if (!cuerpo || typeof cuerpo !== "object") return json({ error: "No entendí lo que me mandaste." });
  if (typeof cuerpo.yo === "string" && cuerpo.yo && cuerpo.yo !== yo.usuario)
    return json({ error: `En esta compu ahora entró ${yo.usuario}: recargá la página para seguir con tu usuario. No se guardó nada.` });
  const puede = permisosDe(yo);
  if (!puede.envia) return json({ error: SIN_PERMISO });
  const quien: Quien = { usuario: yo.usuario, nombre: yo.nombre || yo.usuario };
  try {
    if (cuerpo.accion === "enviar") {
      const p = limpiarEnvio(cuerpo);
      if (typeof p === "string") return json({ error: p });
      const r = await enviar(p, quien, yo.sucursales);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(`Punto: retiro de mercadería ${numeroTR(r.envio.numero)}`, `De ${nombreSuc(r.envio.sucursal)} a ${nombreSuc(r.envio.para)} · $ ${r.envio.total.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} al costo con IVA · se la lleva ${r.envio.lleva} · ${cantTxt(r.envio.unidades)} unidades · ${queLleva(r.envio)}`, quien.usuario);
      return json({ ok: true, ...r });
    }
    if (cuerpo.accion === "recibir") {
      const p = limpiarLlegada(cuerpo);
      if (typeof p === "string") return json({ error: p });
      const r = await recibirEnvio(p, quien, yo.sucursales);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(`Punto: recibió el retiro ${numeroTR(r.envio.numero)}`, r.envio.falta > 0 ? `Faltó ${queFalta(r.envio)}` : "Llegó todo", quien.usuario);
      return json({ ok: true, ...r });
    }
    if (cuerpo.accion === "resolver") {
      const p = limpiarResolucion(cuerpo);
      if (typeof p === "string") return json({ error: p });
      const r = await resolverFaltante(p, quien);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(
          `Punto: retiro ${numeroTR(r.envio.numero)} · ${QUE[r.resolucion.que]}`,
          `${cantTxt(r.resolucion.cant)} × ${r.resolucion.cod}${r.resolucion.motivo ? " · " + r.resolucion.motivo : ""}`,
          quien.usuario,
        );
      return json({ ok: true, envio: r.envio, yaEstaba: r.yaEstaba, stock: r.stock });
    }
    if (cuerpo.accion === "anular") {
      const motivo = texto(cuerpo.motivo, 200);
      if (!motivo) return json({ error: "Escribí por qué se anula." });
      const id = typeof cuerpo.id === "string" ? cuerpo.id : "";
      const r = await anularEnvio({ id, motivo, estaba: String(cuerpo.estaba ?? "") }, quien, puede.anulaRecibido);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(`Punto: anuló el retiro ${numeroTR(r.envio.numero)}`, `${motivo} · ${r.envio.recibido ? `ya había entrado en ${nombreSuc(r.envio.para)}` : "estaba en camino"}`, quien.usuario);
      return json({ ok: true, ...r });
    }
    return json({ error: "No sé qué querés hacer con el retiro." });
  } catch {
    return json({ error: "No se pudo: probá de nuevo en un momento." });
  }
}

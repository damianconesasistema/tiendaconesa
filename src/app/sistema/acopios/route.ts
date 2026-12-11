import { registrar } from "@/lib/actividad";
import {
  type Acopio,
  acopioPorId,
  anularAcopio,
  cargarAMano,
  crearDesdeDocumento,
  deshacerRetiro,
  enAcopio,
  listarAcopios,
  retirar,
} from "@/lib/punto-acopio";
import { generarRetiroPdf, nombreArchivoRetiro } from "@/lib/punto-acopio-pdf";
import { NOMBRE_DEP, limpiarCarga, limpiarRetiro, pendienteDe, permisosAcopio } from "@/lib/punto-acopio-reglas";
import { documentoPorId } from "@/lib/punto-documentos";
import { emisorDe } from "@/lib/punto-emisor";
import { esSucursalPunto, fueraDeSucursal, nombreSucursalPunto, puedePunto } from "@/lib/punto-permisos";
import { type YoPunto, yoPunto } from "@/lib/punto-yo";
import { quienEntra } from "../clave";

// Acopio: lo que el cliente pagó y deja para retirar después (V.0.12.95,
// docs/superpowers/specs/2026-12-11-acopio-design.md; reglas en
// src/lib/punto-acopio-reglas.ts, base en src/lib/punto-acopio.ts).
//
// GET ?enAcopio=1 -> {enAcopio: {cod: {BA, TS}}}: lo que hay en acopio de
//   cada artículo (todas las razones sociales, sin nombres). Cualquiera de
//   Punto.
// GET ?suc=srl[&todos=1&dias=180] -> {acopios, enAcopio, puede}: los
//   abiertos de esa razón social (con todos, también completos y anulados).
//   Solo una de sus sucursales.
// GET ?id=ID -> {acopio, puede}: uno solo, de una de sus sucursales.
// GET ?pdf=ID[&retiro=N] -> el remito de retiro (sin retiro: el último).
// POST {yo, accion}:
//   - "pasar" {documentoId}: un comprobante ya emitido pasa a acopio.
//     Despachar, o el que lo cobró (se olvidó de la casilla).
//   - "cargar" {CargaAcopio}: uno de antes (GBP o papel). Admin.
//   - "retirar" {id, idLocal, renglones:[{i, cant}], nota}: Despachar.
//   - "deshacer" {id}: el último retiro. Despachar (y el que lo entregó o
//     admin, lo mira la regla).
//   - "anular" {id, motivo, devolver}: Admin.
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

const idDe = (x: unknown) => (typeof x === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(x.trim()) ? x.trim() : "");
const texto = (x: unknown, max: number) =>
  typeof x === "string" ? x.replace(/[<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
const cantTxt = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");
const permisosDe = (yo: YoPunto) => permisosAcopio((id) => puedePunto(yo.permisos, id), yo.adminUsuarios);
/** Lo ve el que trabaja con comprobantes, ventas, la caja, el depósito o clientes. */
const veAcopios = (yo: YoPunto) => ["comprobantes", "despachar", "venta", "cobrar", "clientes", "caja"].some((p) => puedePunto(yo.permisos, p));
const deOtra = (yo: YoPunto, suc: string) => (yo.sucursales && fueraDeSucursal(yo.sucursales, suc) ? `Tu usuario no trabaja en ${nombreSucursalPunto(suc)}.` : "");
const resumen = (a: Acopio) =>
  a.renglones
    .map((r) => ({ r, p: pendienteDe(r) }))
    .filter((x) => x.p > 0)
    .map((x) => `${cantTxt(x.p)} × ${x.r.cod}`)
    .join(", ")
    .slice(0, 300);

export async function GET(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  const u = new URL(req.url);
  try {
    if (u.searchParams.get("enAcopio")) return json({ enAcopio: await enAcopio() });
    if (!veAcopios(yo)) return json({ error: "Tu usuario no ve los acopios." });
    // Uno solo (el de un comprobante, completo o anulado también).
    const uno = idDe(u.searchParams.get("id"));
    if (uno) {
      const a = await acopioPorId(uno);
      if (!a) return json({ error: "No encontré ese acopio." });
      const mal = deOtra(yo, a.sucursal);
      if (mal) return json({ error: mal });
      return json({ acopio: a, puede: permisosDe(yo) });
    }
    const pdf = idDe(u.searchParams.get("pdf"));
    if (pdf) {
      const a = await acopioPorId(pdf);
      if (!a) return json({ error: "No encontré ese acopio." });
      const mal = deOtra(yo, a.sucursal);
      if (mal) return json({ error: mal });
      const pedido = Number(u.searchParams.get("retiro"));
      const vigentes = a.retiros.filter((r) => !r.deshecho);
      const ret = Number.isInteger(pedido) && pedido > 0 ? a.retiros.find((r) => r.n === pedido) : vigentes[vigentes.length - 1];
      if (!ret) return json({ error: "Ese acopio todavía no tiene retiros." });
      // Lo que le quedaba después de ESE retiro (para reimprimir uno viejo).
      const hasta = a.retiros.filter((r) => !r.deshecho && r.n <= ret.n);
      const queda = a.renglones
        .map((r, i) => ({ cod: r.cod, tit: r.tit, cant: Math.max(0, Math.round((r.cant - hasta.reduce((s, x) => s + x.renglones.filter((y) => y.i === i).reduce((t, y) => t + y.cant, 0), 0)) * 1000) / 1000) }))
        .filter((x) => x.cant > 0);
      const archivo = await generarRetiroPdf(
        {
          numero: a.numero,
          retiro: ret.n,
          en: ret.en,
          dep: a.dep,
          cliente: a.cliente,
          origen: a.origen,
          entrego: ret.nombre || ret.por,
          lleva: ret.renglones.map((x) => ({ cod: x.cod, tit: a.renglones[x.i]?.tit ?? "", cant: x.cant })),
          queda,
          nota: ret.nota,
          deshecho: !!ret.deshecho,
        },
        await emisorDe(a.sucursal),
      );
      return new Response(new Uint8Array(archivo), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${nombreArchivoRetiro(a.numero, ret.n)}"`,
          "Cache-Control": "private, no-store, max-age=0",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      });
    }
    const suc = u.searchParams.get("suc") ?? "";
    if (!esSucursalPunto(suc)) return json({ error: "¿De qué razón social?" });
    const mal = deOtra(yo, suc);
    if (mal) return json({ error: mal });
    const todos = !!u.searchParams.get("todos");
    const [acopios, por] = await Promise.all([
      listarAcopios({ sucursales: [suc], todos, dias: Number(u.searchParams.get("dias")) || 180 }),
      enAcopio(),
    ]);
    return json({ acopios, enAcopio: por, puede: permisosDe(yo) });
  } catch {
    return json({ error: "No pude leer los acopios: probá de nuevo en un momento." });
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
  const quien = yo.usuario;
  if (typeof cuerpo.yo === "string" && cuerpo.yo && cuerpo.yo !== quien)
    return json({ error: `En esta compu ahora entró ${quien}: recargá la página para seguir con tu usuario. No se guardó nada.` });
  const perm = permisosDe(yo);
  try {
    if (cuerpo.accion === "pasar") {
      const documentoId = idDe(cuerpo.documentoId);
      const doc = documentoId ? await documentoPorId(documentoId) : null;
      if (!doc) return json({ error: "Ese comprobante no está." });
      const mal = deOtra(yo, doc.sucursal);
      if (mal) return json({ error: mal });
      const puede = puedePunto(yo.permisos, "despachar") || (puedePunto(yo.permisos, "cobrar") && doc.usuario === quien);
      if (!puede) return json({ error: "Pasar a acopio lo hace el que despacha (o el que cobró ese comprobante)." });
      const r = await crearDesdeDocumento(documentoId, quien);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(`Punto: acopio ${r.acopio.numero}`, `${r.acopio.origen} · ${r.acopio.cliente} · ${NOMBRE_DEP[r.acopio.dep]} · ${resumen(r.acopio)}`, quien);
      return json({ ok: true, acopio: r.acopio, yaEstaba: r.yaEstaba });
    }

    if (cuerpo.accion === "cargar") {
      if (!perm.carga) return json({ error: "Cargar un acopio a mano lo hace quien administra los usuarios de Punto." });
      const c = limpiarCarga(cuerpo);
      if (typeof c === "string") return json({ error: c });
      const mal = deOtra(yo, c.sucursal);
      if (mal) return json({ error: mal });
      const r = await cargarAMano(c, quien);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(
          `Punto: cargó a mano el acopio ${r.acopio.numero}`,
          `${r.acopio.origen} · ${r.acopio.cliente} · ${NOMBRE_DEP[r.acopio.dep]} · ${resumen(r.acopio)}${c.descontar ? " · bajó el stock" : ""}`,
          quien,
        );
      return json({ ok: true, acopio: r.acopio, yaEstaba: r.yaEstaba, stock: r.stock });
    }

    if (cuerpo.accion === "retirar" || cuerpo.accion === "deshacer" || cuerpo.accion === "anular") {
      const id = idDe(cuerpo.id);
      const antes = id ? await acopioPorId(id) : null;
      if (!antes) return json({ error: "Ese acopio ya no está: recargá." });
      const mal = deOtra(yo, antes.sucursal);
      if (mal) return json({ error: mal });

      if (cuerpo.accion === "retirar") {
        if (!perm.retira) return json({ error: "Los retiros los anota el que despacha (le falta Despachar)." });
        const p = limpiarRetiro(cuerpo);
        if (typeof p === "string") return json({ error: p });
        const r = await retirar(p, { usuario: quien, nombre: yo.nombre || quien });
        if (typeof r === "string") return json({ error: r });
        if (!r.repetido)
          await registrar(
            `Punto: acopio ${r.acopio.numero} · retiro ${r.retiro.n}`,
            `${r.acopio.cliente} · se llevó ${r.retiro.renglones.map((x) => `${cantTxt(x.cant)} × ${x.cod}`).join(", ").slice(0, 300)}` +
              (r.acopio.estado === "completo" ? " · se llevó todo" : ` · le queda ${resumen(r.acopio)}`),
            quien,
          );
        return json({ ok: true, acopio: r.acopio, retiro: r.retiro, repetido: r.repetido });
      }

      if (cuerpo.accion === "deshacer") {
        if (!perm.retira) return json({ error: "Los retiros los anota el que despacha (le falta Despachar)." });
        const r = await deshacerRetiro(id, { usuario: quien, nombre: yo.nombre || quien, admin: yo.adminUsuarios });
        if (typeof r === "string") return json({ error: r });
        await registrar(`Punto: acopio ${r.numero} · deshizo el último retiro`, r.cliente, quien);
        return json({ ok: true, acopio: r });
      }

      if (!perm.anula) return json({ error: "Anular un acopio lo hace quien administra los usuarios de Punto." });
      const motivo = texto(cuerpo.motivo, 200);
      if (!motivo) return json({ error: "Escribí por qué se anula." });
      const devolver = cuerpo.devolver !== false;
      const r = await anularAcopio(id, quien, motivo, devolver);
      if (typeof r === "string") return json({ error: r });
      await registrar(
        `Punto: anuló el acopio ${r.acopio.numero}`,
        `${r.acopio.cliente} · ${motivo} · ${devolver ? "lo pendiente volvió al stock" : "sin mover el stock"}`,
        quien,
      );
      return json({ ok: true, acopio: r.acopio, stock: r.stock });
    }
    return json({ error: "No sé qué querés hacer con el acopio." });
  } catch {
    return json({ error: "No se pudo: probá de nuevo en un momento." });
  }
}

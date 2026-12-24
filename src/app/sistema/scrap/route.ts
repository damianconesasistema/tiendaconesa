import { prisma } from "@/lib/db";
import { registrar } from "@/lib/actividad";
import { emisorDe } from "@/lib/punto-emisor";
import { esSucursalPunto, fueraDeSucursal, nombreSucursalPunto, puedePunto } from "@/lib/punto-permisos";
import {
  anotarNC,
  anularDevolucion,
  armarDevolucion,
  cambiarRenglon,
  devolucionPorId,
  enScrap,
  listarScrap,
  pasarAScrap,
  renglonPorId,
  sacarDeScrap,
} from "@/lib/punto-scrap";
import { generarDevolucionPdf, nombreArchivoDevolucion } from "@/lib/punto-scrap-pdf";
import {
  type Dep,
  NOMBRE_DEP,
  depDeSucursal,
  depsDelUsuario,
  limpiarNC,
  limpiarPedidoScrap,
  nroDevolucion,
  permisosScrap,
} from "@/lib/punto-scrap-reglas";
import { type YoPunto, yoPunto } from "@/lib/punto-yo";
import { quienEntra } from "../clave";

// Scrap: lo roto o fallado, apartado para devolverlo al proveedor
// (V.0.12.39, docs/superpowers/specs/2026-12-03-scrap-devolucion-proveedor-
// design.md; reglas en src/lib/punto-scrap-reglas.ts). Damian: "se
// descuente del stock de venta pero siga contando, ¿entendes?".
//
// GET ?enScrap=1 -> {enScrap: {cod: {BA, TS}}}: lo que esta en scrap de cada
//   articulo, para que la pagina muestre lo que hay para vender. Cualquiera
//   de Punto.
// GET -> {pendientes, devoluciones, deps, puedeArticulos, puedeProveedores,
//   puedePasar, puedeCambiar, puedeCambiarArt, puedeRemito, veRemitos}: con Articulos,
//   Proveedores o el permiso Scrap (V.0.12.145); solo los depositos
//   de sus sucursales. El cajero (Caja sola) pasa a scrap pero no ve el
//   listado (V.0.12.44).
// GET ?pdf=ID -> el PDF del remito de devolucion. Articulos o Proveedores.
// POST {yo, accion}:
//   - "pasar" {idLocal, cod, dep, cant, proveedorId, proveedor, motivo}:
//     Articulos o Caja. No mas de lo que hay para vender en ese deposito.
//     Con sumar:true (Gerencia, V.0.12.144) la unidad que no figura se le
//     suma al stock y queda en scrap; en "cambiar" con otro cod, igual.
//   - "sacar" {id}: fue un error, vuelve a estar para vender. Articulos.
//   - "cambiar" {id, proveedorId, proveedor, motivo, cod?}: Articulos o
//     Proveedores. Con otro cod cambia el articulo: solo Gerencia (V.0.12.143).
//   - "remito" {idLocal, ids, sucursal, nota}: el remito de devolucion; las
//     unidades salen del stock. Proveedores o Scrap (V.0.12.146).
//   - "nc" {id, resolucion, numero, fecha, importe, nota}: la nota de
//     credito del proveedor. Proveedores.
//   - "anular" {id, motivo}: el remito; vuelve todo a scrap y al stock.
//     Proveedores.
// Los errores van con 200 y {error}: Cloudflare tapa los 5xx con su pagina.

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

/** Que hace con el scrap (src/lib/punto-scrap-reglas.ts, permisosScrap). */
const permisosDe = (yo: YoPunto) => permisosScrap((id) => puedePunto(yo.permisos, id));
const texto = (x: unknown, max: number) =>
  typeof x === "string" ? x.replace(/[<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
const idDe = (x: unknown) => (typeof x === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(x.trim()) ? x.trim() : "");
const cantTxt = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");
/** Para el Registro: la unidad no figuraba y se le sumo al stock. */
const seSumo = (r: { sumado?: number }) => (r.sumado ? ` · no figuraba: se sumó ${cantTxt(r.sumado)} al stock` : "");

async function nombreDe(usuario: string): Promise<string> {
  try {
    const u = await prisma.adminUser.findUnique({ where: { username: usuario }, select: { nombre: true } });
    return (u?.nombre || usuario).replace(/[<>]/g, "").trim() || usuario;
  } catch {
    return usuario;
  }
}

/** El proveedor elegido: si viene con id, el de la lista (que siga estando). */
async function proveedorElegido(o: Record<string, unknown>): Promise<{ proveedorId: string | null; proveedor: string } | string> {
  const id = idDe(o.proveedorId);
  if (!id) return { proveedorId: null, proveedor: texto(o.proveedor, 160) };
  const p = await prisma.puntoProveedor.findUnique({ where: { id }, select: { id: true, razonSocial: true, eliminadoEn: true } });
  if (!p || p.eliminadoEn) return "Ese proveedor ya no está en la lista: elegí otro.";
  return { proveedorId: p.id, proveedor: p.razonSocial };
}

/** Lo del proveedor que va en el remito (de su ficha, si tiene). */
async function datosProveedor(proveedorId: string | null, nombre: string) {
  if (!proveedorId) return { proveedor: nombre, cuit: "", domicilio: "" };
  const p = await prisma.puntoProveedor.findUnique({
    where: { id: proveedorId },
    select: { razonSocial: true, cuit: true, domicilio: true, localidad: true, provincia: true },
  });
  if (!p) return { proveedor: nombre, cuit: "", domicilio: "" };
  const domicilio = [p.domicilio, p.localidad, p.provincia].map((x) => String(x || "").trim()).filter(Boolean).join(", ");
  return { proveedor: p.razonSocial || nombre, cuit: p.cuit || "", domicilio };
}

export async function GET(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  const u = new URL(req.url);
  try {
    if (u.searchParams.get("enScrap")) return json({ enScrap: await enScrap() });
    const perm = permisosDe(yo);
    if (!perm.ve) return json({ error: "Tu usuario no ve el scrap: hace falta el permiso Scrap (o Artículos o Proveedores)." });
    const deps = depsDelUsuario(yo.sucursales);
    const pdf = idDe(u.searchParams.get("pdf"));
    if (pdf) {
      if (!perm.remitos) return json({ error: "Los remitos de devolución los ve el que tiene Scrap, Artículos o Proveedores." });
      const d = await devolucionPorId(pdf);
      if (!d) return json({ error: "No encontré ese remito." });
      if (!deps.includes(d.dep)) return json({ error: `Ese remito es del depósito de ${NOMBRE_DEP[d.dep]}.` });
      const archivo = await generarDevolucionPdf({ ...d, armo: await nombreDe(d.usuario), anulado: !!d.anuladoEn }, await emisorDe(d.sucursal));
      return new Response(new Uint8Array(archivo), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${nombreArchivoDevolucion(d.numero)}"`,
          "Cache-Control": "private, no-store, max-age=0",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      });
    }
    const l = await listarScrap(deps);
    return json({
      ...l,
      devoluciones: perm.remitos ? l.devoluciones : [],
      deps,
      puedeArticulos: perm.saca,
      puedeCambiar: perm.cambia,
      puedeCambiarArt: perm.articulo,
      puedeRemito: perm.arma,
      puedeProveedores: perm.devuelve,
      puedePasar: perm.pasa,
      veRemitos: perm.remitos,
    });
  } catch {
    return json({ error: "No pude leer el scrap: probá de nuevo en un momento." });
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
  const deps = depsDelUsuario(yo.sucursales);
  const perm = permisosDe(yo);
  const noEsSuyo = (d: Dep) => (deps.includes(d) ? "" : `Tu usuario no es de una sucursal del depósito de ${NOMBRE_DEP[d]}.`);
  try {
    if (cuerpo.accion === "pasar") {
      if (!perm.pasa) return json({ error: "Pasar a scrap lo hace el que tiene Scrap, Artículos o Caja." });
      const prv = await proveedorElegido(cuerpo);
      if (typeof prv === "string") return json({ error: prv });
      const p = limpiarPedidoScrap({ ...cuerpo, ...prv });
      if (typeof p === "string") return json({ error: p });
      const no = noEsSuyo(p.dep);
      if (no) return json({ error: no });
      const sumar = cuerpo.sumar === true;
      if (sumar && !perm.suma) return json({ error: "Dejar en scrap una unidad que no figura en el stock lo hace solo Gerencia." });
      const r = await pasarAScrap(p, quien, sumar);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(
          "Punto: pasó a scrap",
          `${cantTxt(r.renglon.cant)} × ${r.renglon.cod} ${r.renglon.tit.slice(0, 60)} · depósito ${NOMBRE_DEP[r.renglon.dep]} · ${r.renglon.proveedor || "proveedor a definir"} · ${r.renglon.motivo}${seSumo(r.renglon)}`,
          quien,
        );
      return json({ ok: true, ...r });
    }

    if (cuerpo.accion === "sacar" || cuerpo.accion === "cambiar") {
      const sacar = cuerpo.accion === "sacar";
      if (sacar ? !perm.saca : !perm.cambia)
        return json({ error: sacar ? "Sacar de scrap lo hace el que tiene Artículos." : "Cambiar el renglón lo hace el que tiene Scrap, Artículos o Proveedores." });
      const id = idDe(cuerpo.id);
      const antes = id ? await renglonPorId(id) : null;
      if (!antes) return json({ error: "Ese renglón ya no está: recargá la lista." });
      const no = noEsSuyo(antes.dep);
      if (no) return json({ error: no });
      if (sacar) {
        const r = await sacarDeScrap(id, quien);
        if (typeof r === "string") return json({ error: r });
        await registrar(
          "Punto: sacó de scrap",
          `${cantTxt(r.cant)} × ${r.cod} ${r.tit.slice(0, 60)} · depósito ${NOMBRE_DEP[r.dep]} · vuelve a estar para vender`,
          quien,
        );
        return json({ ok: true, renglon: r });
      }
      const prv = await proveedorElegido(cuerpo);
      if (typeof prv === "string") return json({ error: prv });
      const motivo = texto(cuerpo.motivo, 160);
      if (!motivo) return json({ error: "Decí el motivo." });
      const cod = texto(cuerpo.cod, 60);
      if (cod && cod !== antes.cod && !perm.articulo) return json({ error: "El artículo de un scrap lo cambia solo Gerencia." });
      const c = await cambiarRenglon(id, { ...prv, motivo, cod, sumar: cuerpo.sumar === true && perm.suma }, quien);
      if (typeof c === "string") return json({ error: c });
      const r = c.renglon;
      if (antes.cod !== r.cod)
        await registrar(
          "Punto: cambió el artículo de un scrap",
          `${cantTxt(r.cant)} × ${antes.cod} ${antes.tit.slice(0, 50)} → ${r.cod} ${r.tit.slice(0, 50)} · depósito ${NOMBRE_DEP[r.dep]} · ${antes.proveedor === r.proveedor ? r.proveedor || "proveedor a definir" : `${antes.proveedor || "a definir"} → ${r.proveedor || "a definir"}`} · ${r.motivo}${seSumo(r)}${antes.sumado ? ` · se le sacó al stock de ${antes.cod} lo que se le había sumado (${cantTxt(antes.sumado)})` : ""}`,
          quien,
        );
      else if (antes.proveedor !== r.proveedor || antes.motivo !== r.motivo)
        await registrar(
          "Punto: cambió un renglón de scrap",
          `${r.cod} ${r.tit.slice(0, 50)} · ${antes.proveedor || "a definir"} → ${r.proveedor || "a definir"} · ${r.motivo}`,
          quien,
        );
      return json({ ok: true, renglon: r, stock: c.stock });
    }

    if (cuerpo.accion === "remito") {
      if (!perm.arma) return json({ error: "El remito de devolución lo arma el que tiene Scrap o Proveedores." });
      const idLocal = typeof cuerpo.idLocal === "string" && /^[A-Za-z0-9_-]{8,60}$/.test(cuerpo.idLocal) ? cuerpo.idLocal : "";
      if (!idLocal) return json({ error: "Falta la marca del pedido: recargá la página." });
      const sucursal = typeof cuerpo.sucursal === "string" ? cuerpo.sucursal : "";
      if (!esSucursalPunto(sucursal)) return json({ error: "Elegí a nombre de qué razón social sale." });
      if (yo.sucursales && fueraDeSucursal(yo.sucursales, sucursal))
        return json({ error: `Tu usuario no trabaja en ${nombreSucursalPunto(sucursal)}.` });
      const dep = depDeSucursal(sucursal);
      const no = dep ? noEsSuyo(dep) : "Esa razón social no existe.";
      if (no) return json({ error: no });
      const ids = (Array.isArray(cuerpo.ids) ? cuerpo.ids : []).map(idDe).filter(Boolean).slice(0, 301);
      const r = await armarDevolucion({ idLocal, ids, sucursal, nota: texto(cuerpo.nota, 300) }, datosProveedor, quien);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(
          "Punto: remito de devolución",
          `${nroDevolucion(r.devolucion.numero)} (${nombreSucursalPunto(sucursal)}) · ${r.devolucion.proveedor} · ${cantTxt(r.devolucion.unidades)} unidades · depósito ${NOMBRE_DEP[r.devolucion.dep]}`,
          quien,
        );
      return json({ ok: true, ...r });
    }

    if (cuerpo.accion === "nc" || cuerpo.accion === "anular") {
      if (!perm.devuelve)
        return json({ error: cuerpo.accion === "nc" ? "La nota de crédito la anota el que tiene Proveedores." : "Anular el remito lo hace el que tiene Proveedores." });
      const id = idDe(cuerpo.id);
      const d = id ? await devolucionPorId(id) : null;
      if (!d) return json({ error: "Ese remito ya no está: recargá la lista." });
      const no = noEsSuyo(d.dep);
      if (no) return json({ error: no });
      if (cuerpo.accion === "nc") {
        const p = limpiarNC(cuerpo);
        if (typeof p === "string") return json({ error: p });
        const r = await anotarNC(p, quien);
        if (typeof r === "string") return json({ error: r });
        await registrar(
          "Punto: nota de crédito de devolución",
          `${nroDevolucion(d.numero)} · ${d.proveedor} · ${p.resolucion === "nc" ? `NC ${p.numero}${p.importe != null ? ` por $ ${p.importe}` : ""}` : `sin nota de crédito: ${p.nota}`}`,
          quien,
        );
        return json({ ok: true, devolucion: r });
      }
      const motivo = texto(cuerpo.motivo, 200);
      if (!motivo) return json({ error: "Decí por qué se anula." });
      const r = await anularDevolucion(id, quien, motivo);
      if (typeof r === "string") return json({ error: r });
      await registrar(
        "Punto: anuló un remito de devolución",
        `${nroDevolucion(d.numero)} · ${d.proveedor} · ${cantTxt(d.unidades)} unidades vuelven a scrap y al stock · ${motivo}`,
        quien,
      );
      return json({ ok: true, ...r });
    }
    return json({ error: "No entendí qué hacer." });
  } catch {
    return json({ error: "No pude guardar: probá de nuevo en un momento. Si se repite, avisá." });
  }
}

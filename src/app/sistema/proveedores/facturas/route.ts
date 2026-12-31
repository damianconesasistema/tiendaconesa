import { registrar } from "@/lib/actividad";
import { leerComprobante } from "@/lib/leer-comprobante";
import { limpiarAdjunto } from "@/lib/punto-cobranzas-reglas";
import {
  archivoDeFactura,
  borrarFacturaPrv,
  cargarFacturaPrv,
  lecturaDeFactura,
  listarFacturasPrv,
} from "@/lib/punto-facturas-prv";
import { conceptoDeFactura, limpiarFactura, limpiarLectura } from "@/lib/punto-facturas-prv-reglas";
import { puedePunto } from "@/lib/punto-permisos";
import { type YoPunto, yoPunto } from "@/lib/punto-yo";
import { quienEntra } from "../../clave";

// Las facturas de cada proveedor (V.0.11.285; reglas en
// src/lib/punto-facturas-prv-reglas.ts). Damián: "en cada proveedor podamos
// cargar el número de factura para tener en la agenda de pagos".
//
// GET ?proveedor=NOMBRE -> {facturas, notas, sinFactura, aFavor}: las cargadas y las
//   de compra subidas en Adjuntar, con cuánto está pagada cada una (V.0.12.74),
//   los pagos ya hechos sin factura y lo que quedó a favor.
// GET ?archivo=ID -> el archivo (PDF o foto) de la factura subida.
// GET ?lectura=ID -> {lectura}: lo que leyó la IA al subirla (los renglones).
// POST {yo, accion}:
//   - "cargar" {proveedor, proveedorId?, tipo, nro, fecha, vence, monto, dtoPago, nota}
//     V.0.12.203: con clase "NC" o "ND" y sucursal, una nota de crédito o débito.
//   - "leer" {tipo, nombre, datos}: V.0.12.74, la IA lee la factura (no guarda nada).
//   - "subir" {la factura revisada, adjunto: {tipo, nombre, datos}, lectura}:
//     V.0.12.74, la guarda con su archivo. La misma factura otra vez se completa.
//   - "borrar" {id} (también su archivo)
// Lo ve y lo carga el que tiene Proveedores o la Agenda de pagos.
// Los errores van con 200 y {error}: Cloudflare tapa los 5xx.

export const dynamic = "force-dynamic";
// La IA puede tardar con un PDF de varias hojas.
export const maxDuration = 60;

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

/** La pagina se abrio con otro usuario que el de la sesion de ahora. */
function deOtroUsuario(yo: unknown, quien: string): string | null {
  if (typeof yo !== "string" || !yo || yo === quien) return null;
  return `En esta compu ahora entró ${quien}: recargá la página para seguir con tu usuario. No se guardó nada.`;
}

const QUE = { "": "factura", NC: "nota de crédito", ND: "nota de débito" } as const;
const puede = (yo: YoPunto) => puedePunto(yo.permisos, "proveedores") || puedePunto(yo.permisos, "pagos");
const NO = "Las facturas de los proveedores las ve el que tiene Proveedores o la Agenda de pagos.";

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

export async function GET(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  if (!puede(yo)) return json({ error: NO });
  const q = new URL(req.url).searchParams;
  const idArchivo = (q.get("archivo") || "").slice(0, 60);
  if (idArchivo) {
    try {
      const a = await archivoDeFactura(idArchivo);
      if (!a) return json({ error: "Esa factura no tiene el archivo guardado." });
      const nombre = a.nombre.replace(/[^\w.\- ]+/g, "_").slice(0, 100) || "factura";
      return new Response(new Uint8Array(a.datos), {
        headers: {
          "Content-Type": a.tipo,
          "Content-Disposition": `inline; filename="${nombre}"`,
          "Cache-Control": "private, no-store, max-age=0",
          "X-Content-Type-Options": "nosniff",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      });
    } catch {
      return json({ error: "No pude leer el archivo: probá de nuevo en un momento." });
    }
  }
  const idLectura = (q.get("lectura") || "").slice(0, 60);
  if (idLectura) {
    try {
      return json({ lectura: await lecturaDeFactura(idLectura) });
    } catch {
      return json({ error: "No pude leer lo que había leído la IA: probá de nuevo en un momento." });
    }
  }
  const proveedor = (q.get("proveedor") || "").trim().slice(0, 120);
  if (!proveedor) return json({ facturas: [], notas: [], sinFactura: [], aFavor: [] });
  try {
    return json(await listarFacturasPrv(proveedor, { pagos: puedePunto(yo.permisos, "pagos"), sucursales: yo.sucursales }));
  } catch {
    return json({ error: "No pude leer las facturas del proveedor: probá de nuevo en un momento." });
  }
}

export async function POST(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  if (!puede(yo)) return json({ error: NO });
  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "No entendí lo que me mandaste." });
  }
  if (!cuerpo || typeof cuerpo !== "object") return json({ error: "No entendí lo que me mandaste." });
  const quien = yo.usuario;
  const otro = deOtroUsuario(cuerpo.yo, quien);
  if (otro) return json({ error: otro });
  try {
    if (cuerpo.accion === "cargar") {
      const p = limpiarFactura(cuerpo);
      if (typeof p === "string") return json({ error: p });
      const r = await cargarFacturaPrv(p, quien);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(
          `Punto: cargó una ${QUE[p.clase ?? ""]} de proveedor`,
          `${p.proveedor} · ${conceptoDeFactura(p)}${p.monto ? ` · ${p.moneda === "USD" ? "US" : ""}$${p.monto}` : ""}${p.dtoPago ? ` · ${p.dtoPago} % por pago en término` : ""}`,
          quien,
        );
      return json({ ok: true, ...r });
    }
    if (cuerpo.accion === "leer") {
      const a = limpiarAdjunto(cuerpo);
      if (typeof a === "string") return json({ error: a.replace("El comprobante", "La factura") });
      const r = await leerComprobante(a.base64, a.tipo, "renglones");
      if (r.error) return json({ error: r.error });
      return json({ ok: true, filas: r.filas || [], factura: r.factura || null });
    }
    if (cuerpo.accion === "subir") {
      const p = limpiarFactura(cuerpo);
      if (typeof p === "string") return json({ error: p });
      const a = limpiarAdjunto(cuerpo.adjunto);
      if (typeof a === "string") return json({ error: a.replace("El comprobante", "La factura") });
      const lectura = limpiarLectura(cuerpo.lectura);
      const r = await cargarFacturaPrv(p, quien, {
        pisar: true,
        archivo: { tipo: a.tipo, nombre: a.nombre, datos: Buffer.from(a.base64, "base64"), lectura },
      });
      if (typeof r === "string") return json({ error: r });
      await registrar(
        `Punto: subió una ${QUE[p.clase ?? ""]} de proveedor`,
        `${p.proveedor} · ${conceptoDeFactura(p)}${p.monto ? ` · ${p.moneda === "USD" ? "US" : ""}$${p.monto}` : ""} · ${a.nombre}${r.yaEstaba ? " (ya estaba cargada: se completó)" : ""}`,
        quien,
      );
      return json({ ok: true, ...r });
    }
    if (cuerpo.accion === "borrar") {
      const id = typeof cuerpo.id === "string" ? cuerpo.id.slice(0, 60) : "";
      if (!id) return json({ error: "No dice qué factura sacar." });
      const f = await borrarFacturaPrv(id);
      if (typeof f === "string") return json({ error: f });
      await registrar(`Punto: sacó una ${QUE[f.clase ?? ""]} de proveedor`, `${f.proveedor} · ${conceptoDeFactura(f)}`, quien);
      return json({ ok: true });
    }
    return json({ error: "No entendí qué hacer." });
  } catch {
    return json({ error: "No pude guardar: probá de nuevo en un momento." });
  }
}

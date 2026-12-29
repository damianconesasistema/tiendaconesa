import { registrar } from "@/lib/actividad";
import { cerrarCaja, desglosesDe, detalleCierre, eliminarCierre, estadoCaja, estadosDeCajas, listarCierres, resetearCaja, resumenDeDia } from "@/lib/punto-cierres";
import { emparejarConCierre } from "@/lib/punto-cierre-saldo";
import { generarCierrePdf, nombreArchivoCierre } from "@/lib/punto-cierre-pdf";
import { historialDeCaja } from "@/lib/punto-cajas-reglas";
import { emisorDe } from "@/lib/punto-emisor";
import { prisma } from "@/lib/db";
import { esSucursalPunto, fueraDeSucursal, nombreSucursalPunto, puedePunto } from "@/lib/punto-permisos";
import { type YoPunto, yoPunto } from "@/lib/punto-yo";
import { quienEntra } from "../clave";

// El cierre de la caja de efectivo (V.0.11.255). Ver src/lib/punto-cierres.ts.
//   GET  ?suc=tsl          -> { estado, cierres } como esta esa caja ahora
//                             (con cuanto abrio, cuanto tendria que haber) y
//                             sus ultimos cierres
//        &caja=ID          -> V.0.12.76: con dos cajas de efectivo, cual
//                             (sin ella, la de facturas); devuelve tambien
//                             { cajas } las de la sucursal, abiertas o no
//   GET                    -> { cierres } los ultimos de las que puede ver
//   POST {accion:"abrir"|"cerrar", sucursal, caja?, idLocal, billetes, retiro,
//         destino, nota, yo?} -> { ok, cierre }
//   POST {accion:"resetear", sucursal, yo?} -> { ok, reseteados } solo
//         gerencia ("gerencia" o "cuentas"): los cierres dejan de contar
//         (no se borran) y la caja vuelve a abrirse de cero
// Ver: "caja", "gerencia" o "cuentas"; el que no es de gerencia, solo sus
// sucursales. Abrir y cerrar: "caja" y "cobrar" (o "cuentas"), en su sucursal.
// Los errores van con 200 y {error}: Cloudflare tapa los 5xx.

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

const pesos = (n: number) => `$ ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const esGerencia = (yo: YoPunto) => puedePunto(yo.permisos, "gerencia") || puedePunto(yo.permisos, "cuentas");

async function quienSoy(): Promise<YoPunto | Response> {
  if ((await quienEntra()) !== "ok") return json({ error: "Se cerró tu sesión: entrá de nuevo con tu usuario." }, 401);
  let yo: YoPunto | null;
  try {
    yo = await yoPunto();
  } catch {
    return json({ error: "No pude leer los permisos de tu usuario: probá de nuevo en un momento." });
  }
  if (!yo) return json({ error: "Se cerró tu sesión: entrá de nuevo con tu usuario." }, 401);
  if (!esGerencia(yo) && !puedePunto(yo.permisos, "caja"))
    return json({ error: "Tu usuario no ve la caja. Pedíselo a quien administra los usuarios." }, 403);
  return yo;
}

/** Las sucursales que ve: gerencia todas; el cajero, las suyas. */
const lasQueVe = (yo: YoPunto): string[] | null => (esGerencia(yo) ? null : yo.sucursales);

export async function GET(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  const u = new URL(req.url);
  const suc = u.searchParams.get("suc") ?? "";
  // V.0.11.297: ?historial=1 trae tambien lo dado de baja (reset o eliminado).
  const historial = u.searchParams.get("historial") === "1";
  try {
    // V.0.12.15: ?pdf=ID -> el detalle impreso del cierre, para Gerencia.
    const pdfId = u.searchParams.get("pdf");
    if (pdfId) {
      const det = await detalleCierre(pdfId, { ocultarGerencia: !esGerencia(yo) });
      if (!det) return json({ error: "No encontré ese cierre." });
      const c = det.cierre;
      if (!esGerencia(yo) && fueraDeSucursal(yo.sucursales, c.sucursal))
        return json({ error: `Tu usuario no ve la caja de ${nombreSucursalPunto(c.sucursal)}.` }, 403);
      const u2 = await prisma.adminUser.findUnique({ where: { username: c.usuario }, select: { nombre: true } }).catch(() => null);
      const datos = {
        ...c,
        // V.0.12.76: con dos cajas, el PDF dice cuál.
        sucursalNombre: nombreSucursalPunto(c.sucursal) + (c.caja ? ` · ${c.caja}` : ""),
        billetes: c.billetes as Record<string, number>,
        cerro: (u2?.nombre || c.usuario).replace(/[<>]/g, ""),
        anulado: !!c.baja,
        ventasDetalle: det.ventas,
        movimientosDetalle: det.movimientos,
        // V.0.12.80: de dónde vino el efectivo (solo Gerencia; si no, null).
        desglose: det.desglose ?? null,
        dia: det.dia ?? null,
      };
      const pdf = await generarCierrePdf(datos, await emisorDe(c.sucursal));
      return new Response(new Uint8Array(pdf), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${nombreArchivoCierre(datos)}"`,
          "Cache-Control": "private, no-store, max-age=0",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      });
    }
    // V.0.12.80 (Damián: "Una caja, Gerencia desglosa"): ?desglose=1, solo
    // Gerencia, trae de dónde vino el efectivo de cada cierre.
    const conDesglose = u.searchParams.get("desglose") === "1" && esGerencia(yo);
    if (!suc) {
      const cierres = await listarCierres(lasQueVe(yo), historial);
      return json({ cierres, ...(conDesglose ? { desgloses: await desglosesDe(cierres) } : {}) });
    }
    if (!esSucursalPunto(suc)) return json({ error: "Esa sucursal no existe." }, 400);
    if (!esGerencia(yo) && fueraDeSucursal(yo.sucursales, suc))
      return json({ error: `Tu usuario no ve la caja de ${nombreSucursalPunto(suc)}.` }, 403);
    const pedida = u.searchParams.get("caja");
    const estado = await estadoCaja(suc, pedida);
    // V.0.12.188: ?dia=1 -> todo lo del día de esa sucursal, para la ventana de cerrar.
    if (u.searchParams.get("dia") === "1") {
      const abrio = estado.abierta && estado.desde ? new Date(estado.desde) : null;
      return json({ dia: await resumenDeDia(suc, abrio, new Date(), !esGerencia(yo)) });
    }
    // V.0.12.76: partida, la Caja ve el historial de la caja que mira;
    // Gerencia (sin pedir una) ve el de las dos.
    const [cierres, cajas] = await Promise.all([
      listarCierres([suc], historial, historialDeCaja(pedida, estado.caja)),
      estadosDeCajas(suc),
    ]);
    return json({ estado, cierres, cajas, ...(conDesglose ? { desgloses: await desglosesDe(cierres) } : {}) });
  } catch {
    return json({ error: "No pude leer la caja: probá de nuevo en un momento." });
  }
}

export async function POST(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  let c: Record<string, unknown>;
  try {
    c = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "No entendí lo que me mandaste." }, 400);
  }
  if (!c || typeof c !== "object") return json({ error: "No entendí lo que me mandaste." }, 400);
  if (typeof c.yo === "string" && c.yo && c.yo !== yo.usuario)
    return json({ error: `En esta compu ahora entró ${yo.usuario}: recargá la página para seguir con tu usuario. No se guardó nada.` });
  // V.0.11.256: el reset, solo gerencia ("solo en gerencia se pueda hacer").
  if (c.accion === "resetear") {
    if (!esGerencia(yo)) return json({ error: "El reset de la caja lo hace solo gerencia." }, 403);
    const sr = typeof c.sucursal === "string" ? c.sucursal : "";
    if (!esSucursalPunto(sr)) return json({ error: "Elegí de qué sucursal es la caja." }, 400);
    try {
      const cajaId = typeof c.caja === "string" && c.caja ? c.caja.slice(0, 40) : null;
      const n = await resetearCaja(sr, yo.usuario, cajaId);
      const cual = cajaId ? (await estadoCaja(sr, cajaId)).caja : null;
      await registrar(
        `Punto: reseteó la caja de efectivo ${cual && cual.clase !== "todo" ? cual.nombre + " " : ""}de ${nombreSucursalPunto(sr)}`,
        `${n} ${n === 1 ? "cierre queda" : "cierres quedan"} sin contar (no se borran); la caja vuelve a abrirse de cero.`,
        yo.usuario,
      );
      return json({ ok: true, reseteados: n });
    } catch {
      return json({ error: "No pude resetear la caja: probá de nuevo en un momento. No se cambió nada." });
    }
  }
  // V.0.11.264: eliminar la ultima apertura o cierre (una de prueba), solo gerencia.
  if (c.accion === "eliminar") {
    if (!esGerencia(yo)) return json({ error: "Eliminar una apertura o un cierre de caja lo hace solo gerencia." }, 403);
    const id = typeof c.id === "string" ? c.id.trim().slice(0, 40) : "";
    if (!id) return json({ error: "Falta cuál eliminar." }, 400);
    try {
      const r = await eliminarCierre(id, yo.usuario);
      if (typeof r === "string") return json({ error: r });
      await registrar(
        `Punto: eliminó ${r.tipo === "apertura" ? "una apertura" : "un cierre"} de la caja ${r.caja ? r.caja + " " : ""}de ${nombreSucursalPunto(r.sucursal)}`,
        `del ${new Date(r.hasta).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })} · contado $ ${r.contado.toLocaleString("es-AR", { minimumFractionDigits: 2 })} · hecho por ${r.usuario} (no se borra: deja de contar)`,
        yo.usuario,
      );
      return json({ ok: true, eliminado: r });
    } catch {
      return json({ error: "No pude eliminarlo: probá de nuevo en un momento. No se cambió nada." });
    }
  }
  const accion = c.accion === "abrir" ? "abrir" : c.accion === "cerrar" ? "cerrar" : null;
  if (!accion) return json({ error: "No sé qué querés hacer con la caja." }, 400);
  const puedeCerrar =
    puedePunto(yo.permisos, "cuentas") || (puedePunto(yo.permisos, "caja") && puedePunto(yo.permisos, "cobrar"));
  if (!puedeCerrar) return json({ error: "Tu usuario no abre ni cierra la caja: lo hace el que cobra." }, 403);
  const suc = typeof c.sucursal === "string" ? c.sucursal : "";
  if (!esSucursalPunto(suc)) return json({ error: "Elegí de qué sucursal es la caja." }, 400);
  if (fueraDeSucursal(yo.sucursales, suc))
    return json({ error: `Tu usuario no cierra la caja de ${nombreSucursalPunto(suc)}.` }, 403);
  try {
    const r = await cerrarCaja({
      accion,
      sucursal: suc,
      idLocal: c.idLocal,
      billetes: c.billetes,
      retiro: c.retiro,
      destino: c.destino,
      nota: c.nota,
      usuario: yo.usuario,
      usdContado: c.usdContado,
      usdRetiro: c.usdRetiro,
      cuentaId: c.caja,
    });
    if ("error" in r) return json({ error: r.error });
    const k = r.cierre;
    // V.0.12.189: el efectivo de Cuentas y gastos queda como la caja. Si falla,
    // el cierre vale igual y el próximo lo empareja (la diferencia es contra lo contado).
    await emparejarConCierre(k).catch((e) => console.error("[cierres] no pude emparejar la cuenta de efectivo:", e));
    if (!r.repetido)
      await registrar(
        `Punto: ${accion === "abrir" ? "abrió" : "cerró"} la caja ${k.caja ? k.caja + " " : ""}de ${nombreSucursalPunto(suc)}`,
        accion === "abrir"
          ? `Con ${pesos(k.contado)}`
          : `Contado ${pesos(k.contado)} · tendría que haber ${pesos(k.esperado)} · ` +
              (Math.abs(k.diferencia) < 0.005 ? "justo" : k.diferencia < 0 ? `faltan ${pesos(-k.diferencia)}` : `sobran ${pesos(k.diferencia)}`) +
              (k.retiro > 0 ? ` · retiró ${pesos(k.retiro)}${k.destino ? ` (${k.destino})` : ""}` : "") +
              (k.usd && k.usd.retiro > 0 ? ` · retiró US$ ${k.usd.retiro}${k.destino ? ` (${k.destino})` : ""}` : "") +
              ` · queda ${pesos(k.queda)}`,
        yo.usuario,
      );
    return json({ ok: true, cierre: k, repetido: r.repetido });
  } catch {
    return json({ error: "No pude guardar el cierre: probá de nuevo en un momento. No se guardó nada." });
  }
}

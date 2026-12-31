import { registrar } from "@/lib/actividad";
import { elegirAdelantos, leerAdelantos } from "@/lib/punto-adelantos";
import { limpiarAdelantos } from "@/lib/punto-adelantos-reglas";
import { limpiarAdjunto } from "@/lib/punto-cobranzas-reglas";
import { cuentaPorId, listarCuentas } from "@/lib/punto-cuentas";
import { type Cuenta, puedeMover } from "@/lib/punto-cuentas-reglas";
import { anularPago, deshacerPago, pagarPago } from "@/lib/punto-pagos";
import { hoyAR, limpiarPedidoPagar } from "@/lib/punto-pagos-reglas";
import { fueraDeSucursal, nombreSucursalPunto, nombresSucursales, puedePunto } from "@/lib/punto-permisos";
import { FALTA_PIN } from "@/lib/punto-pin-reglas";
import {
  asegurarSueldos,
  cambiarMonto,
  guardarCambio,
  guardarRecibo,
  leerPersonas,
  leerPlanilla,
  sueldoPorId,
  volverAPendiente,
} from "@/lib/punto-sueldos";
import { RUBRO_SUELDOS, cambiarPersona, esMes, esSucursalSueldo, fechasParaElegir, mesPorDefecto, sacarPersona } from "@/lib/punto-sueldos-reglas";
import { type YoPunto, yoPunto } from "@/lib/punto-yo";
import { quienEntra } from "../clave";

// Los sueldos (V.0.12.153, src/lib/punto-sueldos.ts). Solo Gerencia (el area
// "cuentas"). En la Actividad queda quien hizo que, sin los montos.
//
// GET ?suc=tsl&mes=2026-12 -> {planilla, personas, atrasado, fechas, cuentas,
//   hoy, mesHoy, adelantos}. Sin mes, el que toca pagar. fechas: {semanal, mensual}.
//   adelantos: los que falta descontar (null = no se pudieron leer).
// POST {yo, accion}:
//   - "persona" {id?, nombre, sucursal, modo, monto, desde}: agrega o cambia una
//     (modo: "semanal" o "mensual", V.0.12.175).
//   - "sacar" {id, hasta?}: deja de cobrar (ahora, o despues de esa fecha).
//   - "monto" {id, version, monto}: solo esa semana (o ese mes).
//   - "no-paga" / "si-paga" {id, version}: esa semana no se le paga (y volver).
//   - "pagar" {id, version, idLocal, cuentaId?, monto, dia?, adjunto?,
//     adelantos?}: de a uno. adelantos: los movimientos que se descuentan de monto. Lo que se paga es lo que le tocaba: si es menos, no queda un resto.
//   - "deshacer" {id, version, motivo}: vuelve a pendiente y anula el movimiento.
//   - "recibo" {id, adjunto}: el recibo de uno ya pagado de una cuenta.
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
  if (!puedePunto(yo.permisos, "cuentas")) return json({ error: "Esta parte la ve solo Gerencia." });
  if (yo.cerrada) return json(FALTA_PIN);
  return yo;
}
const otraSucursal = (yo: YoPunto, suc: string): string | null =>
  yo.sucursales && fueraDeSucursal(yo.sucursales, suc) ? `Tu usuario es de ${nombresSucursales(yo.sucursales)}: no ve lo de ${nombreSucursalPunto(suc)}.` : null;
const diaTxt = (d: string) => d.split("-").reverse().join("/");

export async function GET(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  const u = new URL(req.url);
  const suc = u.searchParams.get("suc");
  if (!esSucursalSueldo(suc)) return json({ error: "Elegí la razón social." });
  const mal = otraSucursal(yo, suc);
  if (mal) return json({ error: mal });
  const hoy = hoyAR();
  const mesHoy = mesPorDefecto(suc, hoy);
  const pide = u.searchParams.get("mes");
  try {
    await asegurarSueldos(hoy);
    const [r, cuentas] = await Promise.all([leerPlanilla(suc, esMes(pide) ? pide : mesHoy, hoy), listarCuentas()]);
    const adelantos = await leerAdelantos(suc, r.personas, hoy).catch((e: unknown) => {
      console.error("[sueldos] adelantos:", e);
      return null;
    });
    return json({
      ...r,
      adelantos,
      fechas: { semanal: fechasParaElegir(suc, hoy, "semanal"), mensual: fechasParaElegir(suc, hoy, "mensual") },
      cuentas: cuentas.filter((c) => c.sucursal === suc).map(({ id, tipo, nombre, activa }) => ({ id, tipo, nombre, activa })),
      hoy,
      mesHoy,
    });
  } catch (e) {
    console.error("[sueldos] leer:", e);
    return json({ error: "No pude leer los sueldos: probá de nuevo en un momento." });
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
  const hoy = hoyAR();

  try {
    if (cuerpo.accion === "persona" || cuerpo.accion === "sacar") {
      const lista = await leerPersonas();
      const saca = cuerpo.accion === "sacar";
      const c = saca
        ? sacarPersona(lista, cuerpo.id, cuerpo.hasta, hoy)
        : cambiarPersona(lista, cuerpo, hoy, "p" + crypto.randomUUID().replace(/-/g, "").slice(0, 12));
      if (typeof c === "string") return json({ error: c });
      const mal = otraSucursal(yo, c.persona.sucursal);
      if (mal) return json({ error: mal });
      await guardarCambio(c, hoy, quien);
      await registrar(
        `Punto: ${saca ? "sacó a una persona de" : c.antes ? "cambió a una persona en" : "agregó a una persona a"} los sueldos`,
        `${c.persona.nombre} · ${nombreSucursalPunto(c.persona.sucursal)}${saca && cuerpo.hasta ? ` · cobra hasta el ${diaTxt(String(c.persona.hasta))}` : ""}`,
        quien,
      );
      return json({ ok: true });
    }

    // Lo demas es sobre un sueldo de la agenda.
    const id = typeof cuerpo.id === "string" ? cuerpo.id.trim().slice(0, 40) : "";
    const version = Number(cuerpo.version);
    const p = id ? await sueldoPorId(id) : null;
    if (!p) return json({ error: "Ese sueldo ya no está: volvé a abrir la pantalla." });
    const mal = otraSucursal(yo, p.sucursal);
    if (mal) return json({ error: mal });
    const cual = `${p.proveedor} · ${p.concepto} · ${nombreSucursalPunto(p.sucursal)}`;

    if (cuerpo.accion === "recibo") {
      if (p.estado !== "pagado" || !p.marcaPago || !p.cuentaId)
        return json({ error: "El recibo se guarda con el movimiento de la cuenta: va en un sueldo pagado desde una cuenta." });
      const a = limpiarAdjunto(cuerpo.adjunto);
      if (typeof a === "string") return json({ error: `El recibo: ${a}` });
      await guardarRecibo(p.marcaPago, { tipo: a.tipo, nombre: a.nombre, datos: Buffer.from(a.base64, "base64") }, quien);
      await registrar("Punto: adjuntó un recibo de sueldo", cual, quien);
      return json({ ok: true });
    }

    if (!Number.isInteger(version) || version < 1) return json({ error: "Falta la versión de ese sueldo: volvé a abrir la pantalla." });

    if (cuerpo.accion === "monto") {
      const m = Number(cuerpo.monto);
      if (!Number.isFinite(m) || Math.round(m * 100) <= 0 || m > 1e10) return json({ error: "El monto tiene que ser mayor que cero." });
      const no = await cambiarMonto(id, version, Math.round(m * 100) / 100);
      if (no) return json({ error: no });
      await registrar("Punto: cambió el monto de un sueldo", cual, quien);
      return json({ ok: true });
    }

    if (cuerpo.accion === "no-paga") {
      const r = await anularPago(id, version, quien, "No se paga.");
      if (typeof r === "string") return json({ error: r });
      await registrar("Punto: marcó que un sueldo no se paga", cual, quien);
      return json({ ok: true });
    }
    if (cuerpo.accion === "si-paga") {
      const no = await volverAPendiente(id, version);
      if (no) return json({ error: no });
      await registrar("Punto: un sueldo volvió a pendiente", cual, quien);
      return json({ ok: true });
    }

    if (cuerpo.accion === "deshacer") {
      const motivo = typeof cuerpo.motivo === "string" ? cuerpo.motivo.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 200) : "";
      if (!motivo) return json({ error: "Decí por qué se deshace el pago." });
      const r = await deshacerPago(id, version, quien, motivo);
      if (typeof r === "string") return json({ error: r });
      await registrar("Punto: deshizo el pago de un sueldo", `${cual} · ${motivo}`, quien);
      return json({ ok: true });
    }

    if (cuerpo.accion === "pagar") {
      const pp = limpiarPedidoPagar({ ...cuerpo, iva: 0, cobro: null, partes: [] }, hoy);
      if (typeof pp === "string") return json({ error: pp });
      // V.0.12.205: los adelantos. El mismo pedido otra vez ya los tiene descontados.
      const ids = limpiarAdelantos(cuerpo.adelantos);
      if (typeof ids === "string") return json({ error: ids });
      const van = ids.length && !(p.estado === "pagado" && p.marcaPago === pp.idLocal)
        ? await elegirAdelantos(ids, pp.monto, p.sucursal, (await leerPersonas()).filter((x) => x.sucursal === p.sucursal), hoy)
        : null;
      if (typeof van === "string") return json({ error: van });
      if (van) pp.monto = van.neto;
      // Lo adelantado cubre todo el sueldo: no sale plata de ninguna cuenta.
      if (!pp.monto) pp.cuentaId = null;
      let cuenta: Cuenta | null = null;
      if (pp.cuentaId) {
        cuenta = await cuentaPorId(pp.cuentaId);
        if (!cuenta) return json({ error: "Esa cuenta ya no está: volvé a abrir la pantalla." });
        if (cuenta.sucursal !== p.sucursal) return json({ error: `Esa cuenta no es de ${nombreSucursalPunto(p.sucursal)}.` });
        // Las mismas reglas que anotar el gasto a mano.
        const no = puedeMover(
          yo,
          {
            idLocal: pp.idLocal, tipo: "gasto", cuentaId: cuenta.id, cuentaDestinoId: null, monto: pp.monto, sentido: null,
            rubro: RUBRO_SUELDOS, detalle: pp.detalle, iva: 0, reparto: null, fecha: pp.dia ? pp.dia + "T15:00:00.000Z" : null,
          },
          cuenta,
          null,
        );
        if (no) return json({ error: no });
      }
      const a = cuerpo.adjunto ? limpiarAdjunto(cuerpo.adjunto) : null;
      if (typeof a === "string") return json({ error: `El recibo: ${a}` });
      if (a && !cuenta) return json({ error: "El recibo se guarda con el movimiento de la cuenta: elegí de dónde salió la plata, o sacá el recibo." });
      const r = await pagarPago(pp, cuenta, quien, a ? { tipo: a.tipo, nombre: a.nombre, datos: Buffer.from(a.base64, "base64") } : null, [], true, van?.usados);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(
          "Punto: pagó un sueldo",
          `${cual} · ${cuenta ? `de ${cuenta.nombre}` : pp.monto ? "sin anotarlo en una cuenta" : "cubierto por lo adelantado"}${van?.usados.length ? " · con adelanto descontado" : ""}${pp.dia ? ` · con fecha ${diaTxt(pp.dia)}` : ""}${a ? " · con recibo" : ""}`,
          quien,
        );
      return json({ ok: true, yaEstaba: r.yaEstaba });
    }

    return json({ error: "No entendí qué hacer." });
  } catch (e) {
    console.error("[sueldos] guardar:", e);
    return json({ error: "No pude guardar: probá de nuevo en un momento. Fijate en Sueldos si quedó." });
  }
}

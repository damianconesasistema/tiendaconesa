import { prisma } from "@/lib/db";
import { registrar } from "@/lib/actividad";
import {
  adjuntoDe,
  anularCobranza,
  cobrar,
  cobranzaPorId,
  deudasCC,
  devolverSaldo,
  guardarAdjunto,
  listarCobranzas,
  pagarACuenta,
} from "@/lib/punto-cobranzas";
import { leerCuentaCC } from "@/lib/punto-cc";
import {
  NOMBRE_FORMA,
  type Pendiente,
  type SaldoCC,
  armarCobranza,
  deudaSinVenta,
  deudores,
  esDelCliente,
  limpiarAdjunto,
  limpiarPedidoACuenta,
  limpiarPedidoCobranza,
  limpiarPedidoDevolucion,
  nroRecibo,
  pesosTxt,
  revisarCuenta,
  ccEnSucursal,
  sucursalesPagoACuenta,
} from "@/lib/punto-cobranzas-reglas";
import { cuentaPorId, hoyAR, listarCuentas } from "@/lib/punto-cuentas";
import { type Cuenta, type PedidoMovimiento, cuentaParaElegir, diaAR, puedeMover } from "@/lib/punto-cuentas-reglas";
import { emisorDe } from "@/lib/punto-emisor";
import { esSucursalPunto, fueraDeSucursal, nombreSucursalPunto, nombresSucursales, puedePunto } from "@/lib/punto-permisos";
import { generarReciboPdf, nombreArchivoRecibo } from "@/lib/punto-recibo-pdf";
import { type YoPunto, yoPunto } from "@/lib/punto-yo";
import { quienEntra } from "../clave";

// La cuenta corriente de los clientes y sus cobranzas (V.0.11.289; reglas en
// src/lib/punto-cobranzas-reglas.ts). Damian, 27/11/2026: "nos pagaron la
// venta a cuenta corriente de ayer, ahora hay que confirmar el pago"; "la
// transferencia fue a banco santander"; "tambien deberiamos anotarlo".
//
// GET ?saldos=1 -> {saldos: [{clave, id, doc, debe}], docs: {docId: {debe,
//   total}}}: lo que debe cada cliente (para la venta) y cada venta en cuenta
//   corriente (para Comprobantes). Cualquiera de Punto.
// GET [?clave=&id=&doc=] -> sin cliente {deudores}; con cliente {pendientes,
//   cobranzas}. Siempre {cuentas, hoy, puedeTodo, puedeCobrar}. Con Caja,
//   Cuentas y gastos o Clientes. El que tiene sucursales fijas solo ve lo de
//   esas razones sociales.
// GET ?recibo=ID -> el PDF del recibo.
// GET ?adjunto=ID -> el comprobante de pago adjunto (V.0.11.292).
// POST {yo, accion}:
//   - "cobrar" {idLocal, forma, cuentaId, dia, operacion, nota,
//     imputaciones: [{docId, monto}]}: el recibo, la cobranza y la "cobranza"
//     en la cuenta. Con las mismas reglas que anotar el movimiento a mano:
//     Gerencia cualquier cuenta y fecha; el cajero el efectivo de su
//     sucursal, hoy.
//   - "anular" {id, motivo}: la venta vuelve a deberse y el movimiento se
//     anula. Gerencia, o el que lo cobro el mismo dia.
//   - "adjunto" {id, nombre, tipo, datos (base64)}: el comprobante de pago
//     (foto o PDF, hasta 6 MB). Uno por cobranza; cambiarlo es de Gerencia o
//     del que lo adjunto.
// V.0.12.10, saldo a favor (docs/superpowers/specs/2026-12-02-cuenta-
// corriente-saldo-a-favor-design.md):
//   - GET ?saldos=1 suma a cada cliente aFavor y porSuc {suc: {debe, aFavor}};
//     docs[docId] suma aCuenta (lo que pago el saldo a cuenta).
//   - GET ?aFavor=1 -> {aFavor: [{clienteId, cliente, sucursal, aFavor}]}.
//   - GET de un cliente suma saldos (sus SaldoCC). V.0.12.103: cada uno con
//     sinVenta (lo que debe y no es de una venta) y, con el id del cliente,
//     aCuentaEn (las sucursales donde puede dejar plata a cuenta) y deBaja.
//   - POST "a-cuenta" {idLocal, clienteId, sucursal, forma, cuentaId, dia,
//     operacion, nota, monto}: el cliente (habilitado) deja plata. Como cobrar.
//     Sin habilitar, solo hasta lo que debe y no es de una venta (V.0.12.104).
//   - POST "devolver" {idLocal, clienteId, sucursal, cuentaId, dia, nota,
//     monto}: se le devuelve lo que tiene a favor. Solo Gerencia.
//   - POST "anular" {.., confirmado}: un pago a cuenta ya usado contesta
//     {aviso} hasta que llega con confirmado: true.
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

const puedeTodo = (yo: YoPunto) => puedePunto(yo.permisos, "cuentas");
const puedeCobrar = (yo: YoPunto) => puedeTodo(yo) || puedePunto(yo.permisos, "caja");
const puedeVer = (yo: YoPunto) => puedeCobrar(yo) || puedePunto(yo.permisos, "clientes");
const NO_VE = "Tu usuario no ve la cuenta corriente de los clientes: hace falta Caja, Cuentas y gastos o Clientes.";

/** Lo que ese usuario puede ver: sin "Ver Recibo X" no ve lo vendido con
 *  Recibo X; con sucursales fijas, solo lo de esas. */
const visible = (yo: YoPunto, conSucursal: boolean) => (pend: readonly Pendiente[]): Pendiente[] => {
  const recibos = puedePunto(yo.permisos, "recibox");
  return pend.filter(
    (p) => (recibos || p.tipo !== "sin-comprobante") && (!conSucursal || !yo.sucursales || yo.sucursales.includes(p.sucursal)),
  );
};
/** A donde puede entrar la plata que cobra ese usuario. */
const cuentasPara = (yo: YoPunto, cuentas: Cuenta[]): Cuenta[] =>
  cuentas.filter(
    (c) =>
      c.activa &&
      (puedeTodo(yo) ||
        (puedePunto(yo.permisos, "caja") && c.tipo === "efectivo" && (!yo.sucursales || yo.sucursales.includes(c.sucursal)))),
  );
const motivoDe = (x: unknown) => (typeof x === "string" ? x.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 200) : "");
const soloNum = (x: unknown) => String(x ?? "").replace(/\D/g, "");

async function nombreDe(usuario: string): Promise<string> {
  try {
    const u = await prisma.adminUser.findUnique({ where: { username: usuario }, select: { nombre: true } });
    return (u?.nombre || usuario).replace(/[<>]/g, "").trim() || usuario;
  } catch {
    return usuario;
  }
}

/** V.0.12.10: lo que debe cada cliente (como antes) y lo que tiene a favor,
 *  en total y por razón social. Los que solo tienen saldo a favor también. */
function saldosPorCliente(pend: readonly Pendiente[], saldos: readonly SaldoCC[]) {
  type Fila = { clave: string; id: string; doc: string; debe: number; aFavor: number; porSuc: Record<string, { debe: number; aFavor: number }> };
  const c = (n: number) => Math.round(n * 100);
  const filas = new Map<string, Fila>();
  // El nombre y el documento de los que deben; lo que debe y lo que tiene a
  // favor, de los saldos (que tambien cuentan lo devuelto de mas), asi la
  // pantalla dice lo mismo que controla el servidor.
  for (const d of deudores(pend)) filas.set(d.clave, { clave: d.clave, id: d.clienteId, doc: d.clienteDoc, debe: 0, aFavor: 0, porSuc: {} });
  for (const x of saldos) {
    if (!(x.debe > 0) && !(x.aFavor > 0)) continue;
    let f = filas.get(x.clave);
    if (!f) filas.set(x.clave, (f = { clave: x.clave, id: x.clienteId, doc: "", debe: 0, aFavor: 0, porSuc: {} }));
    f.debe = (c(f.debe) + c(x.debe)) / 100;
    f.aFavor = (c(f.aFavor) + c(x.aFavor)) / 100;
    f.porSuc[x.sucursal] = { debe: x.debe, aFavor: x.aFavor };
  }
  return [...filas.values()];
}

export async function GET(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  const u = new URL(req.url);
  const hoy = hoyAR();
  try {
    if (u.searchParams.get("saldos")) {
      // Lo que debe cada cliente, de todas las razones sociales: el límite
      // de la cuenta corriente es uno solo. V.0.12.10: y lo que tiene a favor,
      // que es de cada razón social.
      const cc = await leerCuentaCC();
      const pend = visible(yo, false)(cc.pendientes);
      const docs: Record<string, { debe: number; total: number; aCuenta: number }> = {};
      for (const p of pend) docs[p.docId] = { debe: p.debe, total: p.total, aCuenta: p.aCuenta };
      return json({ saldos: saldosPorCliente(pend, cc.saldos), docs, hoy });
    }
    if (!puedeVer(yo)) return json({ error: NO_VE });
    // V.0.12.12: todo por sucursal. Damian: "no debes mostrar lo de otra
    // sucursal sino toda informacion por sucursal". Con ?suc= solo va lo de
    // esa razon social (lo que debe, lo cobrado, lo que tiene a favor y las
    // cuentas). Sin ?suc=, como antes.
    const sucQ = u.searchParams.get("suc") ?? "";
    if (sucQ && !esSucursalPunto(sucQ)) return json({ error: "Esa sucursal no existe." });
    if (sucQ && yo.sucursales && fueraDeSucursal(yo.sucursales, sucQ))
      return json({ error: `Tu usuario no trabaja en ${nombreSucursalPunto(sucQ)}.` });
    const deLaSuc = (s: string) => !sucQ || s === sucQ;

    if (u.searchParams.get("aFavor")) {
      const conSaldo = (await leerCuentaCC()).saldos.filter(
        (x) => x.aFavor > 0 && x.clienteId && deLaSuc(x.sucursal) && (!yo.sucursales || yo.sucursales.includes(x.sucursal)),
      );
      const nombres = new Map(
        (
          await prisma.puntoCliente.findMany({
            where: { id: { in: [...new Set(conSaldo.map((x) => x.clienteId))] } },
            select: { id: true, nombre: true },
          })
        ).map((c) => [c.id, c.nombre]),
      );
      return json({
        aFavor: conSaldo
          .map((x) => ({ clienteId: x.clienteId, cliente: nombres.get(x.clienteId) ?? "", sucursal: x.sucursal, aFavor: x.aFavor }))
          .sort((a, b) => b.aFavor - a.aFavor),
        hoy,
      });
    }

    const adj = u.searchParams.get("adjunto");
    if (adj) {
      const a = await adjuntoDe(adj);
      if (!a) return json({ error: "Esa cobranza no tiene comprobante adjunto." });
      if (yo.sucursales && fueraDeSucursal(yo.sucursales, a.sucursal))
        return json({ error: `Esa cobranza es de ${nombreSucursalPunto(a.sucursal)}.` });
      const nombre = a.nombre.replace(/[^A-Za-z0-9 _.-]/g, "_").slice(0, 100) || "comprobante";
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

    const recibo = u.searchParams.get("recibo");
    if (recibo) {
      const c = await cobranzaPorId(recibo);
      if (!c) return json({ error: "No encontré ese recibo." });
      if (yo.sucursales && fueraDeSucursal(yo.sucursales, c.sucursal))
        return json({ error: `Ese recibo es de ${nombreSucursalPunto(c.sucursal)}.` });
      const pdf = await generarReciboPdf({ ...c, cobro: await nombreDe(c.usuario) }, await emisorDe(c.sucursal));
      return new Response(new Uint8Array(pdf), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${nombreArchivoRecibo(c)}"`,
          "Cache-Control": "private, no-store, max-age=0",
          "X-Robots-Tag": "noindex, nofollow, noarchive",
        },
      });
    }

    const [cc, cuentas] = await Promise.all([leerCuentaCC(), listarCuentas()]);
    const pend = visible(yo, true)(cc.pendientes).filter((p) => deLaSuc(p.sucursal));
    const base = {
      hoy,
      puedeTodo: puedeTodo(yo),
      puedeCobrar: puedeCobrar(yo),
      // Solo lo que hace falta para elegir (sin saldos).
      cuentas: cuentasPara(yo, cuentas)
        .filter((c) => deLaSuc(c.sucursal))
        .map(cuentaParaElegir),
    };
    const clave = (u.searchParams.get("clave") ?? "").slice(0, 80);
    const id = (u.searchParams.get("id") ?? "").slice(0, 40);
    const doc = soloNum(u.searchParams.get("doc")).slice(0, 11);
    if (!clave && !id && doc.length < 7) {
      // V.0.12.104: tambien lo que deben y no es de una venta.
      const sueltas = cc.saldos
        .filter((x) => /^[A-Za-z0-9_-]{8,40}$/.test(x.clienteId) && deLaSuc(x.sucursal) && (!yo.sucursales || yo.sucursales.includes(x.sucursal)))
        .map((x) => ({ clienteId: x.clienteId, debe: deudaSinVenta(cc, x.clienteId, x.sucursal) }))
        .filter((x) => x.debe > 0);
      const fichas = new Map(
        sueltas.length
          ? (
              await prisma.puntoCliente.findMany({
                where: { id: { in: [...new Set(sueltas.map((x) => x.clienteId))] } },
                select: { id: true, nombre: true, cuit: true, dni: true },
              })
            ).map((c) => [c.id, c])
          : [],
      );
      return json({
        ...base,
        deudores: deudores(
          pend,
          sueltas.map((x) => {
            const f = fichas.get(x.clienteId);
            return { ...x, cliente: f?.nombre ?? "", clienteDoc: f ? f.cuit || f.dni : "" };
          }),
        ),
      });
    }
    const delCliente = pend.filter((p) => esDelCliente(p, { clave, id, doc }));
    const ids = new Set(delCliente.map((p) => p.clienteId).filter(Boolean));
    const docs = new Set(delCliente.map((p) => p.clienteDoc).filter((d) => d.length >= 7));
    if (/^[A-Za-z0-9_-]{8,40}$/.test(id)) ids.add(id);
    if (doc.length >= 7) docs.add(doc);
    const historia = (
      await Promise.all([
        ...[...ids].map((x) => listarCobranzas({ clienteId: x })),
        ...[...docs].map((x) => listarCobranzas({ clienteDoc: x })),
      ])
    ).flat();
    const vistas = new Set<string>();
    const cobranzas = historia
      .filter((c) => !vistas.has(c.id) && (vistas.add(c.id), true))
      .filter((c) => deLaSuc(c.sucursal) && (!yo.sucursales || yo.sucursales.includes(c.sucursal)))
      .sort((a, b) => (a.creadoEn < b.creadoEn ? 1 : -1));
    const saldos = cc.saldos
      .filter((x) => ids.has(x.clienteId) && deLaSuc(x.sucursal) && (!yo.sucursales || yo.sucursales.includes(x.sucursal)))
      .map((x) => ({ ...x, sinVenta: deudaSinVenta(cc, x.clienteId, x.sucursal) }));
    // V.0.12.103: el boton «Pago a cuenta» salia tambien para el que no tiene
    // la cuenta corriente habilitada, y el error aparecia recien al guardar.
    const ficha = /^[A-Za-z0-9_-]{8,40}$/.test(id)
      ? await prisma.puntoCliente.findUnique({ where: { id }, select: { ccHabilitada: true, inactivo: true, ccSucursales: true } })
      : null;
    const aCuentaEn = sucursalesPagoACuenta(ficha && { ...ficha, ccSucursales: ficha.ccSucursales ?? [] });
    return json({ ...base, pendientes: delCliente, cobranzas, saldos, aCuentaEn, deBaja: !!ficha?.inactivo });
  } catch {
    return json({ error: "No pude leer la cuenta corriente: probá de nuevo en un momento." });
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
    if (cuerpo.accion === "cobrar") {
      if (!puedeCobrar(yo)) return json({ error: "Cobrar la cuenta corriente lo hace el que tiene Caja o Cuentas y gastos." });
      const p = limpiarPedidoCobranza(cuerpo, hoy);
      if (typeof p === "string") return json({ error: p });
      const ve = visible(yo, true);
      const a = armarCobranza(p, ve(await deudasCC()));
      if (typeof a === "string") return json({ error: a });
      if (yo.sucursales && fueraDeSucursal(yo.sucursales, a.sucursal))
        return json({ error: `Tu usuario es de ${nombresSucursales(yo.sucursales)}: esa venta es de ${nombreSucursalPunto(a.sucursal)}.` });
      let cuenta: Cuenta | null = null;
      if (p.cuentaId) {
        cuenta = await cuentaPorId(p.cuentaId);
        if (!cuenta) return json({ error: "Esa cuenta ya no está: recargá la ventana." });
      }
      const mal = revisarCuenta(p.forma, cuenta, a.sucursal);
      if (mal) return json({ error: mal });
      if (cuenta) {
        // Las mismas reglas que anotar la cobranza a mano (Caja o Gerencia).
        const mov: PedidoMovimiento = {
          idLocal: p.idLocal,
          tipo: "cobranza",
          cuentaId: cuenta.id,
          cuentaDestinoId: null,
          monto: a.monto,
          sentido: null,
          rubro: "",
          detalle: "",
          iva: 0,
          reparto: null,
          fecha: p.dia ? p.dia + "T15:00:00.000Z" : null,
        };
        const no = puedeMover(yo, mov, cuenta, null);
        if (no) return json({ error: no });
      } else if (!puedeTodo(yo)) return json({ error: "Un cheque sin depositar lo anota Gerencia. Desde la caja, elegí la caja de efectivo." });
      const r = await cobrar(p, cuenta, quien, hoy, ve);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(
          "Punto: cobró cuenta corriente",
          `Recibo ${nroRecibo(r.cobranza.numero)} (${r.cobranza.sucursal}) · ${r.cobranza.cliente} · ${pesosTxt(r.cobranza.monto)} · ` +
            `${r.cobranza.imputaciones.map((i) => i.nro).join(", ")} · ${NOMBRE_FORMA[p.forma]}` +
            `${cuenta ? ` a ${cuenta.nombre}` : " sin depositar"}${p.dia ? ` · pagó el ${p.dia.split("-").reverse().join("/")}` : ""}`,
          quien,
        );
      return json({ ok: true, ...r });
    }

    if (cuerpo.accion === "a-cuenta" || cuerpo.accion === "devolver") {
      const devolver = cuerpo.accion === "devolver";
      if (devolver ? !puedeTodo(yo) : !puedeCobrar(yo))
        return json({
          error: devolver
            ? "Devolver el saldo a favor lo hace Gerencia (Cuentas y gastos)."
            : "Anotar un pago a cuenta lo hace el que tiene Caja o Cuentas y gastos.",
        });
      const sucursal = typeof cuerpo.sucursal === "string" ? cuerpo.sucursal : "";
      if (!esSucursalPunto(sucursal)) return json({ error: "No sé de qué razón social es: recargá la página." });
      if (yo.sucursales && fueraDeSucursal(yo.sucursales, sucursal))
        return json({ error: `Tu usuario es de ${nombresSucursales(yo.sucursales)}: no puede anotar en ${nombreSucursalPunto(sucursal)}.` });
      const p = devolver ? limpiarPedidoDevolucion(cuerpo, hoy) : limpiarPedidoACuenta(cuerpo, hoy);
      if (typeof p === "string") return json({ error: p });
      const cli = await prisma.puntoCliente.findUnique({
        where: { id: p.clienteId },
        select: { id: true, nombre: true, cuit: true, dni: true, ccHabilitada: true, inactivo: true, ccSucursales: true },
      });
      if (!cli) return json({ error: "Ese cliente ya no está." });
      // Devolver lo que tiene a favor se puede aunque ya no esté habilitado.
      // V.0.12.19: el pago a cuenta, solo en una sucursal donde la tiene.
      // V.0.12.104: si no la tiene pero debe algo que no es de una venta, el
      // pago a cuenta es la unica forma de cobrarlo: pagarACuenta lo deja
      // hasta ese monto (revisarPagoSinCC) y si no debe nada contesta esto.
      const sinCC =
        !cli.ccHabilitada || cli.inactivo
          ? `${cli.nombre} no tiene la cuenta corriente habilitada. La habilita el que tiene el permiso "Habilitar cuenta corriente".`
          : !ccEnSucursal({ ccHabilitada: cli.ccHabilitada, ccSucursales: cli.ccSucursales ?? [] }, sucursal)
            ? `${cli.nombre} tiene la cuenta corriente habilitada en ${(cli.ccSucursales ?? []).map(nombreSucursalPunto).join(", ")}, no en ${nombreSucursalPunto(sucursal)}.`
            : null;
      const cliente = { id: cli.id, nombre: cli.nombre, doc: cli.cuit || cli.dni };
      let cuenta: Cuenta | null = null;
      if (p.cuentaId) {
        cuenta = await cuentaPorId(p.cuentaId);
        if (!cuenta) return json({ error: "Esa cuenta ya no está: recargá la ventana." });
      }
      if ("forma" in p) {
        const mal = revisarCuenta(p.forma, cuenta, sucursal);
        if (mal) return json({ error: mal });
        if (cuenta) {
          const mov: PedidoMovimiento = {
            idLocal: p.idLocal,
            tipo: "cobranza",
            cuentaId: cuenta.id,
            cuentaDestinoId: null,
            monto: p.monto,
            sentido: null,
            rubro: "",
            detalle: "",
            iva: 0,
            reparto: null,
            fecha: p.dia ? p.dia + "T15:00:00.000Z" : null,
          };
          const no = puedeMover(yo, mov, cuenta, null);
          if (no) return json({ error: no });
        } else if (!puedeTodo(yo)) return json({ error: "Un cheque sin depositar lo anota Gerencia. Desde la caja, elegí la caja de efectivo." });
        const r = await pagarACuenta(p, cliente, sucursal, cuenta, quien, hoy, sinCC);
        if (typeof r === "string") return json({ error: r });
        if (!r.yaEstaba)
          await registrar(
            "Punto: pago a cuenta",
            `Recibo ${nroRecibo(r.cobranza.numero)} (${sucursal}) · ${cliente.nombre} · ${pesosTxt(r.cobranza.monto)} · ${NOMBRE_FORMA[p.forma]}` +
              `${cuenta ? ` a ${cuenta.nombre}` : " sin depositar"}${p.dia ? ` · pagó el ${p.dia.split("-").reverse().join("/")}` : ""}`,
            quien,
          );
        return json({ ok: true, ...r });
      }
      if (!cuenta || !cuenta.activa) return json({ error: "Elegí de qué cuenta sale la plata." });
      if (cuenta.sucursal !== sucursal) return json({ error: "La cuenta tiene que ser de la misma razón social." });
      const r = await devolverSaldo(p, cliente, sucursal, cuenta, quien, hoy);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(
          "Punto: devolvió saldo a favor",
          `Constancia ${nroRecibo(r.cobranza.numero)} (${sucursal}) · ${cliente.nombre} · ${pesosTxt(r.cobranza.monto)} de ${cuenta.nombre}`,
          quien,
        );
      return json({ ok: true, ...r });
    }

    if (cuerpo.accion === "anular") {
      const id = typeof cuerpo.id === "string" ? cuerpo.id.trim().slice(0, 40) : "";
      const motivo = motivoDe(cuerpo.motivo);
      if (!motivo) return json({ error: "Decí por qué se anula." });
      const c = await cobranzaPorId(id);
      if (!c) return json({ error: "Esa cobranza ya no está." });
      if (yo.sucursales && fueraDeSucursal(yo.sucursales, c.sucursal))
        return json({ error: `Esa cobranza es de ${nombreSucursalPunto(c.sucursal)}.` });
      if (!puedeTodo(yo) && (c.usuario !== quien || diaAR(c.creadoEn) !== hoy || !puedeCobrar(yo)))
        return json({ error: "Desde la caja solo se anula lo que cobraste vos hoy. Lo demás, desde Gerencia." });
      const r = await anularCobranza(c.id, quien, motivo, cuerpo.confirmado === true);
      if (typeof r === "string") return json({ error: r });
      if ("aviso" in r) return json({ aviso: r.aviso });
      if (!c.anulado)
        await registrar(
          c.tipo === "a-cuenta" ? "Punto: anuló un pago a cuenta" : c.tipo === "devolucion" ? "Punto: anuló una devolución de saldo" : "Punto: anuló una cobranza",
          `${c.tipo === "devolucion" ? "Constancia" : "Recibo"} ${nroRecibo(c.numero)} (${c.sucursal}) · ${c.cliente} · ${pesosTxt(c.monto)} · ${motivo}`,
          quien,
        );
      return json({ ok: true, cobranza: r });
    }
    if (cuerpo.accion === "adjunto") {
      if (!puedeCobrar(yo)) return json({ error: "Adjuntar el comprobante lo hace el que tiene Caja o Cuentas y gastos." });
      const id = typeof cuerpo.id === "string" ? cuerpo.id.trim().slice(0, 40) : "";
      const c = await cobranzaPorId(id);
      if (!c) return json({ error: "Esa cobranza ya no está." });
      if (yo.sucursales && fueraDeSucursal(yo.sucursales, c.sucursal))
        return json({ error: `Esa cobranza es de ${nombreSucursalPunto(c.sucursal)}.` });
      if (c.adjuntoTipo && !puedeTodo(yo) && c.adjuntoPor !== quien)
        return json({ error: "Esa cobranza ya tiene comprobante. Cambiarlo es de Gerencia o del que lo adjuntó." });
      const a = limpiarAdjunto(cuerpo);
      if (typeof a === "string") return json({ error: a });
      const r = await guardarAdjunto(c.id, { tipo: a.tipo, nombre: a.nombre, datos: Buffer.from(a.base64, "base64") }, quien);
      if (typeof r === "string") return json({ error: r });
      await registrar(
        c.adjuntoTipo ? "Punto: cambió el comprobante de una cobranza" : "Punto: adjuntó el comprobante de una cobranza",
        `Recibo ${nroRecibo(c.numero)} (${c.sucursal}) · ${c.cliente} · ${pesosTxt(c.monto)} · ${a.nombre} (${Math.round(a.bytes / 1024)} KB)`,
        quien,
      );
      return json({ ok: true, cobranza: r });
    }
    return json({ error: "No entendí qué hacer." });
  } catch {
    return json({ error: "No pude guardar: probá de nuevo en un momento. Si se repite, avisá." });
  }
}

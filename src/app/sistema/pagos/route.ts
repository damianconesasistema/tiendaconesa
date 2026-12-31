import { registrar } from "@/lib/actividad";
import { limpiarAdjunto } from "@/lib/punto-cobranzas-reglas";
import { cuentaPorId, guardarRubros, leerRubros, listarCuentas } from "@/lib/punto-cuentas";
import { type Cuenta, type PedidoMovimiento, esBilletes, esRubroDeGerencia, nombreRubro, puedeMover, sumarRubro } from "@/lib/punto-cuentas-reglas";
import { type NotasLibres, notasLibres } from "@/lib/punto-facturas-prv";
import { limpiarNotasElegidas, limpiarNros, montoSinNotas, notasTexto } from "@/lib/punto-facturas-prv-reglas";
import {
  anularDelGrupo,
  anularPago,
  aplicarExcelPagos,
  asociarFacturas,
  cambiarPago,
  cargarPagos,
  corregirPago,
  deshacerPago,
  guardarAvisarGeneral,
  guardarDestinos,
  leerAvisarGeneral,
  leerDestinos,
  listarPagos,
  ocultoPara,
  pagarPago,
  pagoPorId,
  pagosPorIds,
  pasarANota,
  pendientesParaAviso,
  ponerNotas,
  recordarDestinos,
} from "@/lib/punto-pagos";
import {
  type Pago,
  avisoPorSucursal,
  cambiarDestino,
  hoyAR,
  limpiarAvisarGeneral,
  limpiarCambioPago,
  limpiarCorreccion,
  limpiarDestino,
  limpiarExcelPagos,
  limpiarPedidoPagar,
  limpiarPedidoPago,
  tipoMovimientoDe,
  pesosTxt,
  plataTxt,
  queCambia,
  revisarExcelPagos,
} from "@/lib/punto-pagos-reglas";
import { fueraDeSucursal, nombreSucursalPunto, nombresSucursales, puedePunto } from "@/lib/punto-permisos";
import { sinGerencia } from "@/lib/punto-pin-reglas";
import { HORA_AVISO, borrarSuscripcion, clavesVapid, guardarSuscripcion, probarAviso, recibeAvisos } from "@/lib/punto-push";
import { conAdelantos, leerPersonas, sueldosAlDia } from "@/lib/punto-sueldos";
import { juntarSueldos, sueldosPrevistos } from "@/lib/punto-sueldos-reglas";
import { type YoPunto, yoPunto } from "@/lib/punto-yo";
import { limpiarSuscripcion } from "@/lib/web-push";
import { quienEntra } from "../clave";

// La agenda de pagos a proveedores (V.0.11.257, src/lib/punto-pagos.ts). Desde
// V.0.12.66 también gastos con vencimiento (tipo "gasto" + rubro): al pagarlos
// se anotan como gasto. Los de un rubro de Gerencia solo los ve Gerencia.
// Todo con el area "pagos" (src/lib/punto-permisos.ts). El que tiene
// sucursales fijas solo ve y carga lo de esas razones sociales.
//
// GET ?aviso=1 -> {aviso: {vencido, hoy, pronto, despues: {n, total}}, hoy}:
//   lo que muestra la franja de arriba al entrar. Sin el area, {aviso: null}.
// GET ?dias=60 -> {pagos, truncado, resumen, hoy, cuentas, puedeTodo}: todo
//   lo pendiente y lo pagado o anulado en esos dias. "cuentas" son de donde
//   puede pagar ese usuario: gerencia ("cuentas") todas las activas; el
//   cajero ("caja") el efectivo de su sucursal; el resto, ninguna (marca
//   pagado sin anotarlo en una cuenta).
// POST {yo, accion}:
//   - "cargar" + el pago (src/lib/punto-pagos-reglas.ts): uno o en cuotas.
//   - "cambiar" {id, version, ...}: solo uno pendiente. Con siguen: true,
//     también los que le siguen (por semana, o V.0.12.174 en cuotas, con las
//     fechas según "fechas": corre, mes o dias + cada). Igual en "anular".
//   - "excel-revisar" {filas}: V.0.12.85, los renglones del Excel de la agenda
//     -> la revisión (qué cambia, qué es nuevo, qué está mal). No guarda nada.
//   - "excel" {cambios, nuevos}: lo tildado de esa revisión, todo o nada.
//   - "destino" {antes, nuevo}: V.0.12.148, a quién se le pagan los gastos:
//     agrega (antes null), cambia o quita (nuevo null). Solo Gerencia.
//   - "anular" {id, version, motivo}: uno pendiente que no se va a pagar.
//   - "facturas" {id, version, facturas}: V.0.12.74, los números de las
//     facturas del proveedor que paga (pendiente o pagado; no mueve plata).
//   - "notas" {id, version, notas: [{id, dto}]}: V.0.12.203, las notas de
//     crédito (restan) y débito (suman) del proveedor en uno pendiente. Son
//     las que quedan: la que no viene, sale. "cargar" también las acepta.
//   - "pasar-nota" {id, version, a?: {id, version}}: una nota de crédito que
//     se agendó como algo a pagar pasa a ser nota y se resta de "a".
//   - "pagar" {id, version, idLocal, cuentaId?, monto, dia?, detalle, adjunto?}: lo
//     marca pagado y anota el "pago a proveedor" en la cuenta. Si se paga
//     menos, el resto queda pendiente.
//   - "deshacer" {id, version, motivo}: vuelve a pendiente y anula el
//     movimiento. Gerencia, o el que lo pago el mismo dia.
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

/** La pagina se abrio con otro usuario que el de la sesion de ahora. */
function deOtroUsuario(yo: unknown, quien: string): string | null {
  if (typeof yo !== "string" || !yo || yo === quien) return null;
  return `En esta compu ahora entró ${quien}: recargá la página para seguir con tu usuario. No se guardó nada.`;
}

/** V.0.12.161: sin el PIN de Gerencia ve la agenda de los proveedores, sin los
 *  sueldos, los gastos de Gerencia ni los personales, y paga igual. */
const conCuentas = (yo: YoPunto) => puedePunto(yo.permisos, "cuentas");
const puedeTodo = (yo: YoPunto) => conCuentas(yo) && !yo.cerrada;
/** De donde puede pagar ese usuario. */
const cuentasPara = (yo: YoPunto, cuentas: Cuenta[]): Cuenta[] =>
  cuentas.filter(
    (c) =>
      c.activa &&
      (conCuentas(yo) ||
        (puedePunto(yo.permisos, "caja") && c.tipo === "efectivo" && (!yo.sucursales || yo.sucursales.includes(c.sucursal)))),
  );
const otraSucursal = (yo: YoPunto, suc: string): string | null =>
  yo.sucursales && fueraDeSucursal(yo.sucursales, suc)
    ? `Tu usuario es de ${nombresSucursales(yo.sucursales)}: no ve los pagos de ${nombreSucursalPunto(suc)}.`
    : null;
/** V.0.12.174: un gasto lo ve y lo toca solo el que tiene Cuentas y gastos,
 *  con el PIN puesto si usa. */
const oculto = (yo: YoPunto, p: Pick<Pago, "tipo">) => ocultoPara(yo.cerrada ? sinGerencia(yo).permisos : yo.permisos, p);
const plano = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/** El rubro de un gasto agendado: uno de la lista (como está escrito ahí).
 *  V.0.12.152: los personales tienen la suya. */
const rubroValido = async (yo: YoPunto, d: { tipo: string; rubro: string }) =>
  rubroEnLista(yo, d.rubro, await leerRubros(d.tipo === "personal" ? "personal" : "gasto"));
function rubroEnLista(yo: YoPunto, rubro: string, rubros: readonly string[]): string | { error: string } {
  const r = rubros.find((x) => plano(x) === plano(nombreRubro(rubro)));
  if (!r) return { error: `El rubro "${rubro}" no está en la lista de rubros de gasto (Gerencia → Cuentas y gastos → Rubros de gasto).` };
  if (!puedeTodo(yo) && esRubroDeGerencia(r)) return { error: `Un gasto de ${r} lo agenda Gerencia.` };
  return r;
}
/** V.0.12.174: si puede tocar también los que le siguen al que cambia. */
const puedeTocar = (yo: YoPunto) => (p: Pago) => !otraSucursal(yo, p.sucursal) && !oculto(yo, p);
const queEs = (p: Pick<Pago, "tipo" | "rubro">) =>
  p.tipo === "gasto" ? `un gasto (${p.rubro})` : p.tipo === "personal" ? `un gasto personal${p.rubro ? ` (${p.rubro})` : ""}` : "un pago a proveedor";
const quePago = (p: Pick<Pago, "proveedor" | "concepto" | "cuota" | "cuotas" | "vence" | "semana">) =>
  `${p.proveedor}${p.concepto ? ` · ${p.concepto}` : ""}${p.semana || p.cuotas > 1 ? ` · ${p.semana ? "semana" : "cuota"} ${p.cuota}/${p.cuotas}` : ""} · vence ${p.vence.split("-").reverse().join("/")}`;
const motivoDe = (x: unknown) =>
  typeof x === "string" ? x.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 200) : "";
const idDe = (x: unknown) => (typeof x === "string" ? x.trim().slice(0, 40) : "");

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
  const u = new URL(req.url);
  const hoy = hoyAR();
  const tiene = puedePunto(yo.permisos, "pagos");
  try {
    if (u.searchParams.get("aviso")) {
      // V.0.11.284: el aviso lo ve Gerencia para arriba (Damián: "esas
      // notificaciones las ven los usuarios gerencia para arriba, el resto
      // no"); la agenda la sigue viendo el que tiene el permiso.
      if (!tiene || !puedePunto(yo.permisos, "gerencia")) return json({ avisos: null, hoy });
      await sueldosAlDia(hoy);
      const pend = juntarSueldos(await conAdelantos((await pendientesParaAviso(yo.sucursales)).filter((p) => !oculto(yo, p)), hoy));
      return json({ avisos: avisoPorSucursal(pend, hoy), hoy });
    }
    // V.0.12.72: la clave para prender los avisos en el celular.
    if (u.searchParams.get("push")) {
      if (!tiene || !recibeAvisos(yo.permisos)) return json({ error: "Los avisos de pagos al celular son para Gerencia." });
      return json({ clave: (await clavesVapid()).publica, hora: HORA_AVISO });
    }
    if (!tiene) return json({ error: "Tu usuario no tiene la agenda de pagos. Pedíselo a quien administra los usuarios." });
    const dias = Math.min(366, Math.max(1, Math.round(Number(u.searchParams.get("dias")) || 60)));
    await sueldosAlDia(hoy);
    const veGastos = !oculto(yo, { tipo: "gasto" });
    const [lista, cuentas, rubros, rubrosPersonales, avisarGeneral, destinos, cobran, libres] = await Promise.all([
      listarPagos({ sucursales: yo.sucursales, dias }), listarCuentas(), leerRubros(), leerRubros("personal"), leerAvisarGeneral(), leerDestinos(),
      veGastos ? leerPersonas() : [],
      // Si esto fallara, la agenda se ve igual, sin el aviso de la nota sin restar.
      notasLibres().catch((e): NotasLibres => (console.error("[pagos] notas:", e), {})),
    ]);
    // V.0.12.153: los sueldos de un mismo día, en un solo renglón. V.0.12.177:
    // en la agenda con el nombre de cada uno; en el aviso de arriba, sin nombres.
    // V.0.12.209: con el adelanto ya restado del sueldo que viene.
    const visibles = await conAdelantos(lista.pagos.filter((p) => !oculto(yo, p)), hoy);
    const pagos = juntarSueldos(visibles, true);
    return json({
      pagos,
      truncado: lista.truncado,
      avisos: avisoPorSucursal(juntarSueldos(visibles), hoy),
      // V.0.12.66: los rubros para agendar un gasto.
      rubros: puedeTodo(yo) ? rubros : rubros.filter((r) => !esRubroDeGerencia(r)),
      rubrosPersonales: puedeTodo(yo) ? rubrosPersonales : [],
      // V.0.12.148: a quién se le pagan los gastos, aparte de los proveedores
      // (con la misma regla: lo de Gerencia y lo de otra razón social, no).
      destinos: destinos.filter((d) => !oculto(yo, d) && !(d.sucursal && otraSucursal(yo, d.sucursal))),
      // Solo lo que hace falta para elegir (sin saldos).
      cuentas: cuentasPara(yo, cuentas).map(({ id, sucursal, tipo, nombre, banco }) => ({ id, sucursal, tipo, nombre, banco })),
      puedeTodo: puedeTodo(yo),
      // V.0.12.175: los sueldos de los meses que siguen, para el Calendario.
      sueldosPrevistos: sueldosPrevistos(cobran, hoy).filter((s) => !otraSucursal(yo, s.sucursal)),
      // V.0.12.69: cuántos días antes avisa, si no se elige otra cosa.
      avisarGeneral,
      // V.0.12.203: las notas de crédito sin restar, por proveedor.
      notasLibres: libres,
      hoy,
      dias,
    });
  } catch {
    return json({ error: "No pude leer la agenda de pagos: probá de nuevo en un momento." });
  }
}

export async function POST(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  if (!puedePunto(yo.permisos, "pagos"))
    return json({ error: "Tu usuario no tiene la agenda de pagos. Pedíselo a quien administra los usuarios." });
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
  const hoy = hoyAR();

  try {
    // V.0.12.69 (Damián: "que se pueda setear, que me avise tres, un día
    // antes, el mismo día"): el aviso general lo elige Gerencia; si se pide,
    // va también a todos los pagos pendientes.
    // V.0.12.72 (Damián eligió "Notificación de Punto" para los avisos):
    // prender, apagar y probar el aviso de pagos en este celular.
    if (cuerpo.accion === "push-prender" || cuerpo.accion === "push-apagar" || cuerpo.accion === "push-probar") {
      if (!recibeAvisos(yo.permisos)) return json({ error: "Los avisos de pagos al celular son para Gerencia." });
      if (cuerpo.accion === "push-prender") {
        const s = limpiarSuscripcion(cuerpo.sub);
        if (typeof s === "string") return json({ error: s });
        const aparato = String(req.headers.get("user-agent") || "").slice(0, 160);
        const nuevo = await guardarSuscripcion(quien, s, aparato);
        if (nuevo) await registrar("Punto: prendió el aviso de pagos en un celular", aparato.slice(0, 120), quien);
        return json({ ok: true, hora: HORA_AVISO });
      }
      const endpoint = typeof cuerpo.endpoint === "string" ? cuerpo.endpoint.slice(0, 1000) : "";
      if (!endpoint) return json({ error: "No sé de qué celular se trata: recargá la página." });
      if (cuerpo.accion === "push-apagar") {
        const n = await borrarSuscripcion(endpoint);
        if (n) await registrar("Punto: apagó el aviso de pagos en un celular", "", quien);
        return json({ ok: true });
      }
      const r = await probarAviso(endpoint, quien);
      return json(typeof r === "string" ? { error: r } : { ok: true, ...r });
    }

    if (cuerpo.accion === "avisar-general") {
      if (!puedeTodo(yo)) return json({ error: "El aviso general lo elige Gerencia." });
      const n = limpiarAvisarGeneral(cuerpo.dias);
      if (typeof n === "string") return json({ error: n });
      const r = await guardarAvisarGeneral(n, cuerpo.aplicar === true);
      await registrar(
        "Punto: cambió el aviso de la agenda de pagos",
        `${n === 0 ? "el mismo día" : n === 1 ? "1 día antes" : `${n} días antes`}${r.cambiados ? ` · también en ${r.cambiados} pagos pendientes` : ""}`,
        quien,
      );
      return json({ ok: true, ...r });
    }

    // V.0.12.148: Gerencia agrega, cambia o quita a quién se le pagan los
    // gastos. No toca ningún pago.
    if (cuerpo.accion === "destino") {
      if (!puedeTodo(yo)) return json({ error: "La lista de a quién se le pagan los gastos la cambia Gerencia." });
      const antes = cuerpo.antes == null ? null : limpiarDestino(cuerpo.antes);
      const nuevo = cuerpo.nuevo == null ? null : limpiarDestino(cuerpo.nuevo);
      if (typeof antes === "string") return json({ error: antes });
      if (typeof nuevo === "string") return json({ error: nuevo });
      if (nuevo?.rubro) {
        const rb = await rubroValido(yo, nuevo);
        if (typeof rb !== "string") return json(rb);
        nuevo.rubro = rb;
      }
      const l = cambiarDestino(await leerDestinos(), antes, nuevo);
      if (typeof l === "string") return json({ error: l });
      await guardarDestinos(l);
      const quienEs = (d: { nombre: string; rubro: string; sucursal: string }) =>
        [d.nombre, d.rubro, d.sucursal ? nombreSucursalPunto(d.sucursal) : ""].filter(Boolean).join(" · ");
      await registrar(
        `Punto: ${!antes ? "agregó" : nuevo ? "cambió" : "quitó"} a quién se le paga un gasto`,
        [antes ? quienEs(antes) : "", nuevo ? quienEs(nuevo) : ""].filter(Boolean).join(" → "),
        quien,
      );
      return json({ ok: true, destinos: l });
    }

    // V.0.12.152 (Damián: "poneme que se pueda agregar manualmente"): un rubro
    // nuevo, escrito al agendar un gasto.
    if (cuerpo.accion === "rubro") {
      if (!puedeTodo(yo)) return json({ error: "Los rubros los agrega Gerencia." });
      const de = cuerpo.tipo === "personal" ? "personal" : "gasto";
      const x = sumarRubro(await leerRubros(de), cuerpo.nombre);
      if (typeof x === "string") return json({ error: x });
      if (x.nuevo) {
        const l = await guardarRubros(x.rubros, de);
        if (typeof l === "string") return json({ error: l });
        await registrar(`Punto: agregó un rubro de ${de === "personal" ? "gastos personales" : "gasto"}`, x.rubro, quien);
      }
      return json({ ok: true, rubro: x.rubro, rubros: x.rubros });
    }

    if (cuerpo.accion === "cargar") {
      // V.0.12.69: sin decir cuándo avisar, el aviso general.
      if (cuerpo.avisar == null || cuerpo.avisar === "") cuerpo.avisar = await leerAvisarGeneral();
      const p = limpiarPedidoPago(cuerpo);
      if (typeof p === "string") return json({ error: p });
      const mal = otraSucursal(yo, p.sucursal);
      if (mal) return json({ error: mal });
      if (oculto(yo, p)) return json({ error: "Ese gasto lo agenda Gerencia, en Cuentas y gastos." });
      if (p.rubro) {
        const rb = await rubroValido(yo, p);
        if (typeof rb !== "string") return json(rb);
        p.rubro = rb;
      }
      const notas = limpiarNotasElegidas(cuerpo.notas);
      if (typeof notas === "string") return json({ error: notas });
      const r = await cargarPagos(p, quien, notas);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(
          `Punto: agendó ${queEs(p)}`,
          `${p.proveedor} · ${plataTxt(p.monto, p.moneda)}${p.semana ? ` por mes, en ${p.cuotas} pagos por semana` : p.cuotas > 1 ? ` en ${p.cuotas} cuotas cada ${p.cada} días` : ""}${p.repetir ? " · se repite todos los meses" : ""} · vence ${p.vence.split("-").reverse().join("/")}${p.vence2 ? ` (2º ${p.vence2.split("-").reverse().join("/")})` : ""}` +
            ` · ${nombreSucursalPunto(p.sucursal)}${p.concepto ? ` · ${p.concepto}` : ""}` +
            `${p.nrosCheque.some(Boolean) ? ` · ${p.forma === "echeq" ? "eCheq" : "cheque"} N° ${p.nrosCheque.filter(Boolean).join(", ")}` : ""}` +
            `${r.pagos[0].notas?.length ? ` · ${notasTexto(r.pagos[0].notas)}: quedan ${plataTxt(r.pagos.reduce((s, x) => s + Math.round(x.monto * 100), 0) / 100, p.moneda)}` : ""}`,
          quien,
        );
      if (!r.yaEstaba) await recordarDestinos([p]);
      return json({ ok: true, ...r });
    }

    if (cuerpo.accion === "cambiar") {
      const c = limpiarCambioPago(cuerpo);
      if (typeof c === "string") return json({ error: c });
      const antes = await pagoPorId(c.id);
      if (!antes) return json({ error: "Ese pago ya no está." });
      // V.0.12.157: una página abierta de antes no dice la moneda: queda la que tenía.
      if (cuerpo.moneda == null) c.moneda = antes.moneda;
      const mal = otraSucursal(yo, antes.sucursal) || otraSucursal(yo, c.sucursal);
      if (mal) return json({ error: mal });
      if (oculto(yo, antes) || oculto(yo, c)) return json({ error: "Ese pago lo maneja Gerencia." });
      // El que ya tenía queda, aunque lo hayan sacado de la lista.
      if (c.rubro && !(antes.tipo === c.tipo && antes.rubro === c.rubro)) {
        const rb = await rubroValido(yo, c);
        if (typeof rb !== "string") return json(rb);
        c.rubro = rb;
      }
      const x = await cambiarPago(c, quien, puedeTocar(yo));
      if (typeof x === "string") return json({ error: x });
      const r = x.pago;
      const cambios = [
        antes.vence !== r.vence ? `vence ${antes.vence.split("-").reverse().join("/")} → ${r.vence.split("-").reverse().join("/")}` : "",
        antes.vence2 !== r.vence2 ? (r.vence2 ? `2º vencimiento ${r.vence2.split("-").reverse().join("/")}` : "sin 2º vencimiento") : "",
        antes.monto !== r.monto || antes.moneda !== r.moneda ? `${plataTxt(antes.monto, antes.moneda)} → ${plataTxt(r.monto, r.moneda)}` : "",
        antes.proveedor !== r.proveedor ? `proveedor ${antes.proveedor} → ${r.proveedor}` : "",
        antes.nroCheque !== r.nroCheque ? `N° de cheque ${antes.nroCheque || "—"} → ${r.nroCheque || "—"}` : "",
        // V.0.12.162
        r.semana && (c.siguen || !antes.semana) ? `por semana: ${plataTxt(r.semana.total, r.moneda)} por mes, con ${x.otros} pagos más este mes` : "",
        antes.semana && !r.semana ? "se dejó de pagar por semana" : "",
        // V.0.12.174
        antes.rubro !== r.rubro ? `rubro ${antes.rubro || "—"} → ${r.rubro || "—"}` : "",
        c.siguen && !antes.semana && !r.semana ? (x.otros === 1 ? "también la cuota que falta" : `también las ${x.otros} cuotas que faltan`) : "",
      ].filter(Boolean);
      await registrar("Punto: cambió un pago agendado", `${quePago(r)}${cambios.length ? ` · ${cambios.join(" · ")}` : ""}`, quien);
      await recordarDestinos([c]);
      return json({ ok: true, pago: r, otros: x.otros });
    }

    // V.0.12.85 (Damián: "poder subir si modifico algo también"): el Excel de
    // la agenda, corregido. Primero la revisión; después, lo tildado.
    if (cuerpo.accion === "excel-revisar") {
      const [lista, rubros, rubrosPersonales, avisar] = await Promise.all([
        listarPagos({ sucursales: yo.sucursales, dias: 366 }), leerRubros(), leerRubros("personal"), leerAvisarGeneral(),
      ]);
      const r = revisarExcelPagos(cuerpo.filas, {
        pagos: lista.pagos.filter((p) => !oculto(yo, p)),
        rubros: puedeTodo(yo) ? rubros : rubros.filter((x) => !esRubroDeGerencia(x)),
        rubrosPersonales: puedeTodo(yo) ? rubrosPersonales : [],
        avisar,
        noPuede: (p) => otraSucursal(yo, p.sucursal) ?? (oculto(yo, p) ? "Ese pago lo maneja Gerencia." : null),
        nombreRubro,
      });
      return json(typeof r === "string" ? { error: r } : { ok: true, ...r });
    }

    if (cuerpo.accion === "excel") {
      const x = limpiarExcelPagos(cuerpo);
      if (typeof x === "string") return json({ error: x });
      const [antes, rubros, rubrosPersonales] = await Promise.all([pagosPorIds(x.cambios.map((c) => c.id)), leerRubros(), leerRubros("personal")]);
      for (const c of [...x.cambios, ...x.nuevos]) {
        const a = "id" in c ? antes.get(c.id) : undefined;
        if ("id" in c && !a) return json({ error: `${c.proveedor}: ese pago ya no está. No se cambió ninguno.` });
        const mal = (a && otraSucursal(yo, a.sucursal)) || otraSucursal(yo, c.sucursal);
        if (mal) return json({ error: `${c.proveedor}: ${mal}` });
        if ((a && oculto(yo, a)) || oculto(yo, c)) return json({ error: `${c.proveedor}: ese pago lo maneja Gerencia.` });
        // El rubro que ya tenía queda, aunque lo hayan sacado de la lista.
        if (c.rubro && !(a && a.tipo === c.tipo && a.rubro === c.rubro)) {
          const rb = rubroEnLista(yo, c.rubro, c.tipo === "personal" ? rubrosPersonales : rubros);
          if (typeof rb !== "string") return json({ error: `${c.proveedor}: ${rb.error}` });
          c.rubro = rb;
        }
      }
      const r = await aplicarExcelPagos(x.cambios, x.nuevos, quien);
      if (typeof r === "string") return json({ error: r });
      // Cada uno queda en la Actividad con lo de antes y lo de ahora.
      for (const c of x.cambios) {
        const a = antes.get(c.id) as Pago;
        await registrar(
          "Punto: cambió un pago agendado (por Excel)",
          `${quePago(a)} · ${queCambia(a, c).map((k) => `${k.campo}: ${k.antes || "—"} → ${k.ahora || "—"}`).join(" · ")}`,
          quien,
        );
      }
      if (r.agendados)
        for (const n of x.nuevos)
          await registrar(`Punto: agendó ${queEs(n)} (por Excel)`, `${quePago({ ...n, cuota: 1 })} · ${plataTxt(n.monto, n.moneda)} · ${nombreSucursalPunto(n.sucursal)}`, quien);
      await recordarDestinos([...x.cambios, ...x.nuevos]);
      return json({ ok: true, ...r });
    }

    if (cuerpo.accion === "anular") {
      const id = idDe(cuerpo.id);
      const version = Number(cuerpo.version);
      const motivo = motivoDe(cuerpo.motivo);
      if (!id || !Number.isInteger(version)) return json({ error: "Falta qué pago eliminar: recargá la agenda." });
      if (!motivo) return json({ error: "Decí por qué se elimina." });
      const antes = await pagoPorId(id);
      if (!antes) return json({ error: "Ese pago ya no está." });
      const mal = otraSucursal(yo, antes.sucursal);
      if (mal) return json({ error: mal });
      if (oculto(yo, antes)) return json({ error: "Ese pago lo maneja Gerencia." });
      // V.0.12.162: uno de los que van por semana (esa semana, o cortarlo).
      // V.0.12.174: una cuota y las que faltan.
      if (antes.semana || cuerpo.siguen === true) {
        const x = await anularDelGrupo(id, version, quien, motivo, cuerpo.siguen === true, puedeTocar(yo));
        if (typeof x === "string") return json({ error: x });
        await registrar(
          cuerpo.siguen === true && antes.semana ? "Punto: cortó un gasto que iba por semana" : "Punto: anuló un pago agendado",
          `${quePago(x.pago)} · ${plataTxt(x.pago.monto, x.pago.moneda)}${x.anulados > 1 ? ` y ${x.anulados - 1} más${antes.semana ? " del mes" : ""}` : ""} · ${motivo}`,
          quien,
        );
        return json({ ok: true, ...x });
      }
      const r = await anularPago(id, version, quien, motivo);
      if (typeof r === "string") return json({ error: r });
      await registrar("Punto: anuló un pago agendado", `${quePago(r)} · ${plataTxt(r.monto, r.moneda)} · ${motivo}`, quien);
      return json({ ok: true, pago: r });
    }

    if (cuerpo.accion === "facturas") {
      const id = idDe(cuerpo.id);
      const version = Number(cuerpo.version);
      if (!id || !Number.isInteger(version)) return json({ error: "Falta qué pago: recargá la agenda." });
      const nros = limpiarNros(cuerpo.facturas);
      if (typeof nros === "string") return json({ error: nros });
      const antes = await pagoPorId(id);
      if (!antes) return json({ error: "Ese pago ya no está." });
      const mal = otraSucursal(yo, antes.sucursal);
      if (mal) return json({ error: mal });
      if (oculto(yo, antes)) return json({ error: "Ese pago lo maneja Gerencia." });
      const r = await asociarFacturas(id, version, nros);
      if (typeof r === "string") return json({ error: r });
      await registrar(
        "Punto: asoció facturas a un pago",
        `${quePago(r)} · ${plataTxt(r.monto, r.moneda)} · ${nros.length ? nros.join(", ") : "sin facturas"}`,
        quien,
      );
      return json({ ok: true, pago: r });
    }

    // V.0.12.203 (Damián: "la de débito suma, la de crédito resta").
    if (cuerpo.accion === "notas" || cuerpo.accion === "pasar-nota") {
      const id = idDe(cuerpo.id);
      const version = Number(cuerpo.version);
      if (!id || !Number.isInteger(version)) return json({ error: "Falta qué pago: recargá la agenda." });
      const otroPago = cuerpo.accion === "pasar-nota" && cuerpo.a && typeof cuerpo.a === "object" ? (cuerpo.a as Record<string, unknown>) : null;
      const a = otroPago ? { id: idDe(otroPago.id), version: Number(otroPago.version) } : null;
      if (a && (!a.id || !Number.isInteger(a.version))) return json({ error: "Falta de qué pago se resta: recargá la agenda." });
      const [antes, de] = await Promise.all([pagoPorId(id), a ? pagoPorId(a.id) : null]);
      if (!antes || (a && !de)) return json({ error: "Ese pago ya no está." });
      for (const p of de ? [antes, de] : [antes]) {
        const mal = otraSucursal(yo, p.sucursal);
        if (mal) return json({ error: mal });
        if (oculto(yo, p)) return json({ error: "Ese pago lo maneja Gerencia." });
      }
      if (cuerpo.accion === "pasar-nota") {
        const r = await pasarANota(id, version, a, quien);
        if (typeof r === "string") return json({ error: r });
        await registrar(
          "Punto: pasó a nota de crédito un pago agendado",
          `${quePago(antes)} · ${plataTxt(antes.monto, antes.moneda)}` +
            (r.pago ? ` · se resta de ${quePago(r.pago)}: ${plataTxt(r.era, r.pago.moneda)} → ${plataTxt(r.pago.monto, r.pago.moneda)}` : " · queda a favor"),
          quien,
        );
        return json({ ok: true, ...r });
      }
      const notas = limpiarNotasElegidas(cuerpo.notas);
      if (typeof notas === "string") return json({ error: notas });
      const r = await ponerNotas(id, version, notas, quien);
      if (typeof r === "string") return json({ error: r });
      await registrar(
        "Punto: puso notas de crédito o débito en un pago",
        `${quePago(r.pago)} · ${r.pago.notas?.length ? `${plataTxt(montoSinNotas(r.pago.monto, r.pago.notas), r.pago.moneda)} ${notasTexto(r.pago.notas)}` : "sin notas"} · ` +
          `${plataTxt(r.era, r.pago.moneda)} → ${plataTxt(r.pago.monto, r.pago.moneda)}`,
        quien,
      );
      return json({ ok: true, ...r });
    }

    if (cuerpo.accion === "pagar") {
      const pp = limpiarPedidoPagar(cuerpo, hoy);
      if (typeof pp === "string") return json({ error: pp });
      const pago = await pagoPorId(pp.id);
      if (!pago) return json({ error: "Ese pago ya no está." });
      const mal = otraSucursal(yo, pago.sucursal);
      if (mal) return json({ error: mal });
      if (oculto(yo, pago)) return json({ error: "Ese pago lo maneja Gerencia." });
      let cuenta: Cuenta | null = null;
      if (pp.cuentaId) {
        cuenta = await cuentaPorId(pp.cuentaId);
        if (!cuenta) return json({ error: "Esa cuenta ya no está: recargá la agenda." });
        if ((pp.cobro || pp.partes.length) && esBilletes(cuenta.tipo))
          return json({ error: "Un eCheq o un cheque sale del banco: elegí la cuenta del banco, no el efectivo." });
        // Las mismas reglas que anotar el movimiento a mano (Caja o Gerencia).
        const mov: PedidoMovimiento = {
          idLocal: pp.idLocal,
          // V.0.12.66: un gasto agendado entra como gasto, con su rubro.
          // V.0.12.68: un gasto personal, como retiro.
          tipo: tipoMovimientoDe(pago.tipo),
          cuentaId: cuenta.id,
          cuentaDestinoId: null,
          // V.0.12.157: de uno en dólares, los pesos que salen de la cuenta.
          monto: pp.pesos ?? pp.monto,
          sentido: null,
          rubro: pago.tipo === "gasto" ? pago.rubro : "",
          detalle: pp.detalle,
          iva: pago.tipo === "gasto" ? pp.iva : 0,
          reparto: null,
          fecha: pp.dia ? pp.dia + "T15:00:00.000Z" : null,
        };
        const no = puedeMover(yo, mov, cuenta, null);
        if (no) return json({ error: no });
      }
      // V.0.12.65: el comprobante (foto, PDF o captura). Va con el movimiento
      // de la cuenta: sin cuenta no hay dónde guardarlo.
      const a = cuerpo.adjunto ? limpiarAdjunto(cuerpo.adjunto) : null;
      if (typeof a === "string") return json({ error: `El comprobante: ${a}` });
      if (a && !cuenta)
        return json({ error: "El comprobante se guarda con el movimiento de la cuenta: elegí de dónde salió la plata, o sacá el comprobante." });
      // V.0.12.71: el comprobante de cada eCheq (en el mismo orden que las partes).
      const crudos = Array.isArray(cuerpo.adjuntosPartes) ? cuerpo.adjuntosPartes : [];
      const ap: ({ tipo: string; nombre: string; datos: Buffer } | null)[] = [];
      let bytesPartes = 0;
      for (let i = 0; i < pp.partes.length; i++) {
        const q = crudos[i] ? limpiarAdjunto(crudos[i]) : null;
        if (typeof q === "string") return json({ error: `El comprobante del eCheq ${i + 1}: ${q}` });
        if (q) bytesPartes += q.bytes;
        ap.push(q ? { tipo: q.tipo, nombre: q.nombre, datos: Buffer.from(q.base64, "base64") } : null);
      }
      // El servidor web acepta hasta 20 MB por envío (en base64 pesa un tercio más).
      if (bytesPartes > 12 * 1024 * 1024)
        return json({ error: "Los comprobantes juntos pesan más de 12 MB: mandá PDFs o fotos más chicas." });
      const r = await pagarPago(
        pp, cuenta, quien,
        a && !pp.partes.length ? { tipo: a.tipo, nombre: a.nombre, datos: Buffer.from(a.base64, "base64") } : null,
        ap,
        // V.0.12.155: la boleta que vino con otro valor (la luz): sin resto.
        pp.final && pago.tipo !== "pago-proveedor",
      );
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(
          pago.tipo === "gasto" ? `Punto: pagó un gasto agendado (${pago.rubro})` : pago.tipo === "personal" ? "Punto: pagó un gasto personal agendado" : "Punto: pagó a un proveedor",
          `${quePago(pago)} · ${plataTxt(pp.monto, pago.moneda)}${r.pago.pesos ? ` (${pesosTxt(r.pago.pesos)})` : ""}` +
            `${cuenta ? ` · de ${cuenta.nombre} (${cuenta.sucursal})` : " · sin anotarlo en una cuenta"}` +
            `${pp.dia ? ` · con fecha ${pp.dia.split("-").reverse().join("/")}` : ""}` +
            `${pp.cobro ? ` · se debita el ${pp.cobro.split("-").reverse().join("/")}` : ""}` +
            `${pp.partes.length ? ` · en ${pp.partes.length} eCheq: ${pp.partes.map((x) => `${pesosTxt(x.monto)}${x.cobro ? ` el ${x.cobro.split("-").reverse().join("/")}` : ""}`).join(", ")}` : ""}` +
            `${ap.some(Boolean) ? ` · con ${ap.filter(Boolean).length} comprobantes de eCheq` : ""}` +
            `${a ? ` · con comprobante (${a.nombre}, ${Math.round(a.bytes / 1024)} KB)` : ""}` +
            `${r.resto ? ` · quedan ${plataTxt(r.resto.monto, r.resto.moneda)} pendientes` : ""}` +
            `${r.siguiente ? ` · ${r.siguientes ? `agendados los ${r.siguientes} del mes siguiente (el primero ` : "agendado el del mes siguiente ("}vence ${r.siguiente.vence.split("-").reverse().join("/")})` : ""}`,
          quien,
        );
      return json({ ok: true, ...r });
    }

    // V.0.12.155: el valor exacto de un gasto ya pagado (la luz).
    if (cuerpo.accion === "corregir") {
      const c = limpiarCorreccion(cuerpo);
      if (typeof c === "string") return json({ error: c });
      const antes = await pagoPorId(c.id);
      if (!antes) return json({ error: "Ese pago ya no está." });
      const mal = otraSucursal(yo, antes.sucursal);
      if (mal) return json({ error: mal });
      if (oculto(yo, antes)) return json({ error: "Ese pago lo maneja Gerencia." });
      if (!puedeTodo(yo) && !(antes.pagadoPor === quien && antes.pagadoDia === hoy))
        return json({ error: "Solo se corrige el pago que marcaste vos hoy. Lo demás, quien tiene Cuentas y gastos (Gerencia)." });
      const r = await corregirPago(c, quien);
      if (typeof r === "string") return json({ error: r });
      await registrar(
        antes.tipo === "gasto" ? `Punto: corrigió el monto de un gasto pagado (${antes.rubro})` : "Punto: corrigió el monto de un gasto personal pagado",
        `${quePago(r.pago)} · ${plataTxt(r.era, r.pago.moneda)} → ${plataTxt(c.monto, r.pago.moneda)}${r.pago.pesos ? ` (${pesosTxt(r.pago.pesos)})` : ""}${r.siguiente ? " · también el del mes que viene" : ""}`,
        quien,
      );
      return json({ ok: true, ...r });
    }

    if (cuerpo.accion === "deshacer") {
      const id = idDe(cuerpo.id);
      const version = Number(cuerpo.version);
      const motivo = motivoDe(cuerpo.motivo);
      if (!id || !Number.isInteger(version)) return json({ error: "Falta qué pago deshacer: recargá la agenda." });
      if (!motivo) return json({ error: "Decí por qué se deshace el pago." });
      const antes = await pagoPorId(id);
      if (!antes) return json({ error: "Ese pago ya no está." });
      const mal = otraSucursal(yo, antes.sucursal);
      if (mal) return json({ error: mal });
      if (oculto(yo, antes)) return json({ error: "Ese pago lo maneja Gerencia." });
      if (!puedeTodo(yo) && !(antes.pagadoPor === quien && antes.pagadoDia === hoy))
        return json({ error: "Solo se deshace el pago que marcaste vos hoy. Lo demás, quien tiene Cuentas y gastos (Gerencia)." });
      const r = await deshacerPago(id, version, quien, motivo);
      if (typeof r === "string") return json({ error: r });
      await registrar(
        antes.tipo === "gasto" ? "Punto: deshizo el pago de un gasto agendado" : "Punto: deshizo un pago a proveedor",
        `${quePago(r)} · ${plataTxt(antes.montoPagado ?? antes.monto, antes.moneda)} · ${motivo}`,
        quien,
      );
      return json({ ok: true, pago: r });
    }

    return json({ error: "No entendí qué hacer." });
  } catch {
    return json({ error: "No pude guardar: probá de nuevo en un momento. Fijate en la agenda si quedó." });
  }
}

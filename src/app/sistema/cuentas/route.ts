import { registrar } from "@/lib/actividad";
import { leerPagoConIA } from "@/lib/leer-comprobante";
import { limpiarAdjunto, notaAlAnular } from "@/lib/punto-cobranzas-reglas";
import {
  adjuntoDeMovimiento,
  anotarDescuentos,
  anotarMovimiento,
  anularMovimiento,
  cobranzaSinAnularDe,
  cuentaPorId,
  eliminarMovimiento,
  mostrarMovimiento,
  guardarCuenta,
  guardarRubros,
  hoyAR,
  leerRubros,
  listarCuentas,
  listarGastos,
  listarMovimientos,
  movimientoPorId,
  todosLosMovimientosDe,
  ventasCobradasPorCuenta,
} from "@/lib/punto-cuentas";
import {
  type Cuenta,
  DESCUENTOS_BANCO,
  ajusteParaEmparejar,
  anotadosPorDia,
  correccionArranque,
  diaAR,
  esRubroDeGerencia,
  limpiarCuenta,
  limpiarDescuentosBanco,
  limpiarDescuentosExtracto,
  limpiarPedidoMovimiento,
  ocultarRubrosDeGerencia,
  puedeMover,
  resumenGastos,
  saldoConVentas,
  ventasEntre,
  esBilletes,
} from "@/lib/punto-cuentas-reglas";
import { extractoDeIA, instruccionesExtracto } from "@/lib/punto-extracto-ia";
import { comoLaVezPasada, cuentaSugerida, gastoDeIA, instruccionesGasto } from "@/lib/punto-gasto-ia";
import { puedePunto } from "@/lib/punto-permisos";
import { sinGerencia } from "@/lib/punto-pin-reglas";
import { type YoPunto, yoPunto } from "@/lib/punto-yo";
import { quienEntra } from "../clave";

// Las cuentas y los movimientos de plata de Punto (Gerencia, parte 1: cuentas
// y gastos; docs/superpowers/specs/2026-11-24-gerencia-cuentas-gastos-design.md).
//
// GET ?desde=YYYY-MM-DD&hasta=YYYY-MM-DD -> {cuentas (con saldo), movimientos,
//   resumen, rubros, puedeTodo, hoy, destinos}.
//   - Con el permiso "cuentas" (gerencia): todas las cuentas y el periodo
//     pedido.
//   - Con "caja" sin "cuentas" (el cajero): solo el efectivo de su sucursal
//     (o de las tres si no tiene una fija) y solo lo de hoy. Sin resumen.
// GET ?adjunto=GRUPO -> el comprobante adjunto a ese movimiento (V.0.12.62).
// POST {yo, accion}:
//   - "movimiento" + el pedido (src/lib/punto-cuentas-reglas.ts): lo anota.
//     Con "adjunto" {tipo, nombre, datos}: el comprobante (foto o PDF).
//   - "leer-gasto" {tipo, nombre, datos} o {texto}, + {cuentaIds, sucursal}:
//     la IA lee el comprobante del pago y devuelve los datos para completar
//     el formulario (no guarda nada). Ver src/lib/punto-gasto-ia.ts.
//   - "leer-extracto" {cuentaId} + {tipo, nombre, datos} o {texto}: la IA saca
//     de la captura o del PDF del banco los impuestos, retenciones y
//     comisiones (no guarda nada). Ver src/lib/punto-extracto-ia.ts.
//   - "descuentos-banco" / "descuentos-extracto": los anota (solo gerencia).
//   - "anular" {id, motivo}: anula el movimiento (y su otra pata). El cajero,
//     solo lo suyo y de hoy.
//   - "cuenta" {id?, ...}: crea o cambia una cuenta (solo gerencia).
//   - "rubros" {rubros}: la lista de rubros de gasto (solo gerencia).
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

const pesos = (n: number) => `$ ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const esDia = (x: string | null): x is string => !!x && /^\d{4}-\d{2}-\d{2}$/.test(x) && diaAR(x + "T12:00:00Z") === x;
const NOMBRE_TIPO: Record<string, string> = {
  gasto: "un gasto", "pago-proveedor": "un pago a proveedor", retiro: "un retiro", cobranza: "una cobranza",
  sena: "una seña", transferencia: "un pase entre cuentas", ajuste: "un ajuste",
  devolucion: "una devolución a un cliente",
};

const puedeTodo = (yo: YoPunto) => puedePunto(yo.permisos, "cuentas");
const esCajero = (yo: YoPunto) => puedePunto(yo.permisos, "caja");
/** Las cuentas que ve ese usuario. */
const visibles = (yo: YoPunto, cuentas: Cuenta[]) =>
  puedeTodo(yo) ? cuentas : cuentas.filter((c) => c.tipo === "efectivo" && (!yo.sucursales || yo.sucursales.includes(c.sucursal)));

async function quienSoy(): Promise<YoPunto | Response> {
  if ((await quienEntra()) !== "ok") return json({ error: "Se cerró tu sesión: entrá de nuevo con tu usuario." }, 401);
  let yo: YoPunto | null;
  try {
    yo = await yoPunto();
  } catch {
    return json({ error: "No pude leer los permisos de tu usuario: probá de nuevo en un momento." });
  }
  if (!yo) return json({ error: "Se cerró tu sesión: entrá de nuevo con tu usuario." }, 401);
  // V.0.12.161: sin el PIN de Gerencia, lo mismo que ve el cajero (Caja sigue
  // andando).
  if (yo.cerrada) yo = sinGerencia(yo);
  if (!puedeTodo(yo) && !esCajero(yo))
    return json({ error: "Tu usuario no puede ver las cuentas. Pedíselo a quien administra los usuarios." });
  return yo;
}

export async function GET(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  const u = new URL(req.url);
  // V.0.12.62: el comprobante adjunto. Lo ve el que ve alguna de sus cuentas;
  // el de un gasto de Gerencia (sueldos, alquiler...), solo Gerencia.
  const adj = u.searchParams.get("adjunto");
  if (adj) {
    try {
      const a = await adjuntoDeMovimiento(adj);
      if (!a) return json({ error: "Ese movimiento no tiene comprobante adjunto." });
      const mias = new Set(visibles(yo, await listarCuentas()).map((c) => c.id));
      if (!a.movimientos.some((m) => mias.has(m.cuentaId)))
        return json({ error: "Ese comprobante es de una cuenta que tu usuario no ve." });
      if (!puedeTodo(yo) && a.movimientos.some((m) => m.tipo === "gasto" && esRubroDeGerencia(m.rubro)))
        return json({ error: "Ese comprobante es de un gasto de Gerencia." });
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
    } catch {
      return json({ error: "No pude leer el comprobante: probá de nuevo en un momento." });
    }
  }
  const hoy = hoyAR();
  let desde = u.searchParams.get("desde");
  let hasta = u.searchParams.get("hasta");
  if (!puedeTodo(yo) || !esDia(desde) || !esDia(hasta)) desde = hasta = hoy;
  if (desde > hasta) [desde, hasta] = [hasta, desde];
  try {
    const todas = await listarCuentas();
    const cuentas = visibles(yo, todas);
    const ids = cuentas.map((c) => c.id);
    const primerDia = cuentas.reduce((a, c) => (c.desde < a ? c.desde : a), hoy);
    const [lista, deSiempre, rubros, gastos, cobradas] = await Promise.all([
      listarMovimientos({ desdeDia: desde, hastaDia: hasta, cuentaIds: puedeTodo(yo) ? null : ids }),
      todosLosMovimientosDe(ids),
      leerRubros(),
      // Los totales salen de todos los gastos, no de la lista (que tiene tope).
      puedeTodo(yo) ? listarGastos(desde, hasta) : Promise.resolve([]),
      // V.0.12.60: las ventas cobradas suman en la cuenta donde entraron. Si
      // esto fallara, las cuentas se ven igual (sin las ventas, y avisando):
      // de aca salen las cajas para cobrar en la Venta.
      ventasCobradasPorCuenta(ids, primerDia).catch((e: unknown) => {
        console.error("[cuentas] ventas cobradas:", e);
        return null;
      }),
    ]);
    const { movimientos, truncado } = lista;
    return json({
      cuentas: cuentas.map((c) => {
        const s = saldoConVentas(c, deSiempre, cobradas ?? [], hoy);
        // V.0.12.179: las ventas de los dias pedidos, para ver cada caja en Caja.
        const per = ventasEntre(c, cobradas ?? [], desde, hasta);
        return { ...c, saldo: s.saldo, anotado: s.anotado, ventas: s.ventas, nVentas: s.n, aDebitar: s.aDebitar, ventasPer: per.monto, nVentasPer: per.n };
      }),
      sinVentas: cobradas === null,
      // El cajero deposita el efectivo en un banco de su sucursal: ve a donde
      // puede pasarlo (solo el nombre, sin saldo ni saldo inicial).
      destinos: puedeTodo(yo)
        ? []
        : todas
            .filter((c) => c.activa && !esBilletes(c.tipo) && (!yo.sucursales || yo.sucursales.includes(c.sucursal)))
            .map(({ id, sucursal, tipo, nombre, banco, clase, activa }) => ({ id, sucursal, tipo, nombre, banco, clase, activa })),
      // V.0.12.15: sueldos, alquiler, contador... el que no es Gerencia no los
      // ve ni los puede elegir (los ve como "Gasto de Gerencia", sin detalle).
      movimientos: puedeTodo(yo) ? movimientos : ocultarRubrosDeGerencia(movimientos),
      truncado,
      resumen: puedeTodo(yo) ? resumenGastos(gastos, todas, desde, hasta) : { porSucursal: {} },
      rubros: puedeTodo(yo) ? rubros : rubros.filter((r) => !esRubroDeGerencia(r)),
      rubrosPersonales: puedeTodo(yo) ? await leerRubros("personal") : [],
      descuentosBanco: puedeTodo(yo) ? DESCUENTOS_BANCO : [],
      puedeTodo: puedeTodo(yo),
      sucursal: yo.sucursal,
      hoy,
      desde,
      hasta,
    });
  } catch {
    return json({ error: "No pude leer las cuentas: probá de nuevo en un momento." });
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
  const otro = deOtroUsuario(cuerpo.yo, quien);
  if (otro) return json({ error: otro });

  try {
    if (cuerpo.accion === "movimiento") {
      const p = limpiarPedidoMovimiento(cuerpo);
      if (typeof p === "string") return json({ error: p });
      const origen = await cuentaPorId(p.cuentaId);
      if (!origen) return json({ error: "Esa cuenta ya no está: recargá la página." });
      const destino = p.cuentaDestinoId ? await cuentaPorId(p.cuentaDestinoId) : null;
      if (p.cuentaDestinoId && !destino) return json({ error: "La cuenta de destino ya no está: recargá la página." });
      const no = puedeMover(yo, p, origen, destino);
      if (no) return json({ error: no });
      // V.0.12.62: el comprobante, si vino (mismas reglas que el de las cobranzas).
      const a = cuerpo.adjunto ? limpiarAdjunto(cuerpo.adjunto) : null;
      if (typeof a === "string") return json({ error: `El comprobante: ${a}` });
      const r = await anotarMovimiento(
        p, origen, destino, quien,
        a ? { tipo: a.tipo, nombre: a.nombre, datos: Buffer.from(a.base64, "base64") } : null,
      );
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(
          `Punto: anotó ${NOMBRE_TIPO[p.tipo] ?? "un movimiento"}`,
          `${origen.nombre} (${origen.sucursal})${destino ? ` → ${destino.nombre} (${destino.sucursal})` : ""} · ${pesos(p.monto)}` +
            `${p.rubro ? ` · ${p.rubro}` : ""}${p.detalle ? ` · ${p.detalle}` : ""}` +
            `${a ? ` · con comprobante (${a.nombre}, ${Math.round(a.bytes / 1024)} KB)` : ""}`,
          quien,
        );
      return json({ ok: true, ...r });
    }

    // V.0.12.62. Damián: "que yo adjunte una foto y me lea los datos del
    // comprobante y me lo cargues automáticamente"; "o los datos de la
    // transferencia". La IA lee y la pantalla completa el formulario: no se
    // guarda nada acá. El que anota revisa y toca Guardar.
    if (cuerpo.accion === "leer-gasto") {
      const texto = typeof cuerpo.texto === "string" ? cuerpo.texto.replace(/[ \t]+/g, " ").trim().slice(0, 4000) : "";
      let entrada: { texto: string } | { base64: string; mime: string };
      if (texto) {
        if (texto.length < 8) return json({ error: "Pegá los datos del pago: ese texto es muy corto." });
        entrada = { texto };
      } else {
        const x = limpiarAdjunto(cuerpo);
        if (typeof x === "string") return json({ error: x });
        entrada = { base64: x.base64, mime: x.tipo };
      }
      const todos = await leerRubros();
      const rubros = puedeTodo(yo) ? todos : todos.filter((r) => !esRubroDeGerencia(r));
      const r = await leerPagoConIA(entrada, instruccionesGasto(rubros));
      if ("error" in r) return json({ error: r.error });
      const g = gastoDeIA(r.crudo, { rubros, hoy: hoyAR() });
      if (!g) return json({ ok: true, gasto: null });
      // La cuenta de donde salió, entre las que esa pantalla ofrece.
      const ids = Array.isArray(cuerpo.cuentaIds) ? cuerpo.cuentaIds.filter((x): x is string => typeof x === "string").slice(0, 200) : [];
      const cuentas = visibles(yo, await listarCuentas()).filter((c) => c.activa && ids.includes(c.id));
      const suc = typeof cuerpo.sucursal === "string" ? cuerpo.sucursal : "";
      // V.0.12.208: al que ya se le pagó desde estas cuentas, como la última
      // vez. Si no se puede mirar, queda lo que se leyó.
      let antes: ReturnType<typeof comoLaVezPasada> = null;
      if (g.aQuien) {
        try {
          const de = new Set(cuentas.map((c) => c.id)), hoy = hoyAR();
          const desde = new Date(Date.parse(hoy + "T12:00:00Z") - 366 * 864e5).toISOString().slice(0, 10);
          antes = comoLaVezPasada(g, (await listarGastos(desde, hoy)).filter((m) => de.has(m.cuentaId)), rubros);
        } catch {}
      }
      return json({ ok: true, gasto: { ...g, ...antes, comoAntes: !!antes && antes.rubro !== g.rubro, cuentaId: cuentaSugerida(g.banco, g.medio, cuentas, suc) } });
    }

    // V.0.12.196. Damián, 30/12/2026: "hay alguna forma de hacerlo más masivo?"
    // Lee la captura; con lo ya anotado, para no anotar dos veces lo mismo.
    if (cuerpo.accion === "leer-extracto") {
      if (!puedeTodo(yo)) return json({ error: "Los descuentos del banco los anota Gerencia." });
      const c = typeof cuerpo.cuentaId === "string" ? await cuentaPorId(cuerpo.cuentaId.trim().slice(0, 40)) : null;
      if (!c) return json({ error: "Esa cuenta ya no está: recargá la página." });
      const texto = typeof cuerpo.texto === "string" ? cuerpo.texto.replace(/[ \t]+/g, " ").trim().slice(0, 20_000) : "";
      let entrada: { texto: string } | { base64: string; mime: string };
      if (texto) {
        if (texto.length < 8) return json({ error: "Pegá los movimientos del banco: ese texto es muy corto." });
        entrada = { texto };
      } else {
        const x = limpiarAdjunto(cuerpo);
        if (typeof x === "string") return json({ error: x });
        entrada = { base64: x.base64, mime: x.tipo };
      }
      const hoy = hoyAR();
      const r = await leerPagoConIA(entrada, instruccionesExtracto(hoy), true);
      if ("error" in r) return json({ error: r.error });
      const e = extractoDeIA(r.crudo, hoy);
      if (!e) return json({ error: "La IA contestó algo que no pude entender: probá de nuevo." });
      const ya = anotadosPorDia(await todosLosMovimientosDe([c.id]), c.id);
      const de = new Set(e.filas.map((f) => f.fecha));
      return json({ ok: true, ...e, anotados: Object.fromEntries(Object.entries(ya).filter(([k]) => de.has(k.slice(0, 10)))) });
    }

    // V.0.12.181: los impuestos, retenciones y comisiones que descuenta el
    // banco (o Mercado Pago), copiados a mano del extracto. Solo Gerencia.
    // V.0.12.196: "descuentos-extracto" son los leídos de la captura, de varios días.
    if (cuerpo.accion === "descuentos-banco" || cuerpo.accion === "descuentos-extracto") {
      if (!puedeTodo(yo)) return json({ error: "Los descuentos del banco los anota Gerencia." });
      const ps = cuerpo.accion === "descuentos-extracto" ? limpiarDescuentosExtracto(cuerpo, hoyAR()) : limpiarDescuentosBanco(cuerpo);
      if (typeof ps === "string") return json({ error: ps });
      const c = await cuentaPorId(ps[0].cuentaId);
      if (!c) return json({ error: "Esa cuenta ya no está: recargá la página." });
      if (esBilletes(c.tipo)) return json({ error: "Esto es para un banco o Mercado Pago: en el efectivo no hay descuentos." });
      const no = puedeMover(yo, ps[0], c, null);
      if (no) return json({ error: no });
      // V.0.12.196: uno de antes del arranque se anota igual (es un gasto de ese
      // día); saldoDe no lo cuenta, porque el saldo que se cargó ya lo tenía.
      const dias = [...new Set(ps.map((p) => (p.fecha ? diaAR(p.fecha) : hoyAR())))].map((d) => d.split("-").reverse().join("/"));
      // V.0.12.197. Damián: "tiene que coincidir el saldo de la cuenta con
      // Punto". La página manda lo que dice el banco y cuánto corregir; la
      // cuenta se hace de nuevo acá. En un reintento ya se corrigió.
      let corregir = 0;
      if (cuerpo.corregir != null) {
        const hoy = hoyAR();
        const [movs, cobradas] = await Promise.all([todosLosMovimientosDe([c.id]), ventasCobradasPorCuenta([c.id], c.desde)]);
        if (!movs.some((m) => ps.some((p) => p.idLocal === m.grupo))) {
          const deAntes = (p: (typeof ps)[number]) => !!p.fecha && diaAR(p.fecha) < c.desde;
          const queda = saldoConVentas(c, movs, cobradas, hoy).saldo - ps.filter((p) => !deAntes(p)).reduce((a, p) => a + p.monto, 0);
          const x = correccionArranque(queda, ps.filter(deAntes).map((p) => p.monto), typeof cuerpo.banco === "number" ? cuerpo.banco : Number.NaN);
          if (!x || Math.round(x * 100) !== Math.round(Number(cuerpo.corregir) * 100))
            return json({ error: "El saldo de esa cuenta cambió mientras tanto: cerrá esta ventana y abrila de nuevo." });
          corregir = x;
        }
      }
      const r = await anotarDescuentos(ps, String(cuerpo.idLocal), c, quien, corregir);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(
          "Punto: anotó descuentos del banco",
          `${c.nombre} (${c.sucursal}) · ${dias.join(", ")} · ${corregir ? `saldo de arranque de ${pesos(c.saldoInicial)} a ${pesos(c.saldoInicial + corregir)}, el banco dice ${pesos(Number(cuerpo.banco))} · ` : ""}${ps.map((p) => `${p.detalle} ${pesos(p.monto)}`).join(" · ")}`,
          quien,
        );
      return json({ ok: true, ...r });
    }

    // V.0.12.60, "Emparejar con el banco": lo que dice el banco hoy. Se anota
    // un ajuste por la diferencia, para que Punto diga lo mismo y quede
    // registrado cuanto no coincidia. Solo Gerencia (el ajuste es de Gerencia).
    if (cuerpo.accion === "emparejar") {
      if (!puedeTodo(yo)) return json({ error: "Emparejar una cuenta con el banco lo hace Gerencia." });
      const id = typeof cuerpo.cuentaId === "string" ? cuerpo.cuentaId.trim().slice(0, 40) : "";
      const c = id ? await cuentaPorId(id) : null;
      if (!c) return json({ error: "Esa cuenta ya no está: recargá la página." });
      if (!c.activa) return json({ error: "Esa cuenta está dada de baja." });
      const real = typeof cuerpo.real === "number" ? cuerpo.real : Number.NaN;
      const [movs, cobradas] = await Promise.all([todosLosMovimientosDe([c.id]), ventasCobradasPorCuenta([c.id], c.desde)]);
      // V.0.12.67: lo que el banco todavía no debitó (eCheq a cobrar) no cuenta.
      const antes = saldoConVentas(c, movs, cobradas, hoyAR()).saldo;
      const aj = ajusteParaEmparejar(antes, real);
      if (typeof aj === "string") return json({ error: aj });
      if (!aj) return json({ ok: true, igual: true, saldo: antes });
      const p = limpiarPedidoMovimiento({
        idLocal: cuerpo.idLocal,
        tipo: "ajuste",
        cuentaId: c.id,
        monto: aj.monto,
        sentido: aj.sentido,
        detalle: `Emparejado con el banco: el banco decía ${pesos(real)} y Punto ${pesos(antes)}.`,
      });
      if (typeof p === "string") return json({ error: p });
      const no = puedeMover(yo, p, c, null);
      if (no) return json({ error: no });
      const r = await anotarMovimiento(p, c, null, quien);
      if (typeof r === "string") return json({ error: r });
      if (!r.yaEstaba)
        await registrar(
          "Punto: emparejó una cuenta con el banco",
          `${c.nombre} (${c.sucursal}) · el banco decía ${pesos(real)}, Punto ${pesos(antes)} · ajuste: ${aj.sentido === "entra" ? "entran" : "salen"} ${pesos(aj.monto)}`,
          quien,
        );
      return json({ ok: true, ...r, ajuste: aj, antes, saldo: real });
    }

    if (cuerpo.accion === "anular") {
      const id = typeof cuerpo.id === "string" ? cuerpo.id.trim().slice(0, 40) : "";
      const motivo = typeof cuerpo.motivo === "string" ? cuerpo.motivo.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 200) : "";
      if (!id) return json({ error: "Falta qué movimiento anular." });
      if (!motivo) return json({ error: "Decí por qué se anula." });
      const m = await movimientoPorId(id);
      if (!m) return json({ error: "Ese movimiento ya no está." });
      if (!puedeTodo(yo)) {
        const c = await cuentaPorId(m.cuentaId);
        if (!c || !visibles(yo, [c]).length || m.usuario !== quien || diaAR(m.fecha) !== hoyAR())
          return json({ error: "Desde la caja solo se anula lo que anotaste vos hoy. Lo demás, desde Gerencia." });
      }
      const cc = await cobranzaSinAnularDe(m);
      const nota = notaAlAnular(cc?.tipo ?? null, cc);
      const r = await anularMovimiento(id, quien, motivo);
      if (typeof r === "string") return json({ error: r });
      await registrar("Punto: anuló un movimiento de plata", `${NOMBRE_TIPO[m.tipo] ?? m.tipo} · ${pesos(Math.abs(m.monto))} · ${motivo}`, quien);
      return json({ ok: true, movimientos: r, nota });
    }

    // V.0.11.262: eliminar (sacarlo de la lista; si no estaba anulado, se anula
    // tambien) y volver a mostrarlo. Con las mismas reglas que anular.
    if (cuerpo.accion === "eliminar" || cuerpo.accion === "mostrar") {
      const id = typeof cuerpo.id === "string" ? cuerpo.id.trim().slice(0, 40) : "";
      const motivo = typeof cuerpo.motivo === "string" ? cuerpo.motivo.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 200) : "";
      if (!id) return json({ error: "Falta qué movimiento." });
      const m = await movimientoPorId(id);
      if (!m) return json({ error: "Ese movimiento ya no está." });
      if (cuerpo.accion === "mostrar") {
        if (!puedeTodo(yo)) return json({ error: "Volver a mostrar un eliminado se hace desde Gerencia." });
        const r = await mostrarMovimiento(id);
        if (typeof r === "string") return json({ error: r });
        await registrar("Punto: volvió a mostrar un movimiento eliminado", `${NOMBRE_TIPO[m.tipo] ?? m.tipo} · ${pesos(Math.abs(m.monto))}`, quien);
        return json({ ok: true, movimientos: r });
      }
      if (!m.anulado && !motivo) return json({ error: "Decí por qué se elimina (también se anula)." });
      if (!puedeTodo(yo)) {
        const c = await cuentaPorId(m.cuentaId);
        if (!c || !visibles(yo, [c]).length || m.usuario !== quien || diaAR(m.fecha) !== hoyAR())
          return json({ error: "Desde la caja solo se elimina lo que anotaste vos hoy. Lo demás, desde Gerencia." });
      }
      const cc = await cobranzaSinAnularDe(m);
      const nota = notaAlAnular(cc?.tipo ?? null, cc);
      const r = await eliminarMovimiento(id, quien, motivo);
      if (typeof r === "string") return json({ error: r });
      await registrar(
        "Punto: eliminó un movimiento de plata",
        `${NOMBRE_TIPO[m.tipo] ?? m.tipo} · ${pesos(Math.abs(m.monto))}${m.anulado ? " (ya estaba anulado)" : " · también quedó anulado"}${motivo ? ` · ${motivo}` : ""}`,
        quien,
      );
      return json({ ok: true, movimientos: r, nota });
    }

    if (cuerpo.accion === "cuenta") {
      if (!puedeTodo(yo)) return json({ error: "Las cuentas se cargan desde Gerencia → Cuentas y gastos." });
      const datos = limpiarCuenta(cuerpo);
      if (typeof datos === "string") return json({ error: datos });
      const id = typeof cuerpo.id === "string" && cuerpo.id ? cuerpo.id.slice(0, 40) : null;
      const c = await guardarCuenta(id, datos, quien);
      if (typeof c === "string") return json({ error: c });
      await registrar(
        id ? "Punto: cambió una cuenta" : "Punto: cargó una cuenta",
        `${c.nombre} (${c.sucursal}, ${c.tipo}${c.banco ? `, ${c.banco}` : ""}) · arranca con ${pesos(c.saldoInicial)} desde ${c.desde}${c.activa ? "" : " · dada de baja"}`,
        quien,
      );
      return json({ ok: true, cuenta: c });
    }

    if (cuerpo.accion === "rubros") {
      if (!puedeTodo(yo)) return json({ error: "Los rubros se cambian desde Gerencia → Cuentas y gastos." });
      if (!Array.isArray(cuerpo.rubros)) return json({ error: "No llegó la lista de rubros." });
      const personal = cuerpo.personal === true;
      const r = await guardarRubros(cuerpo.rubros, personal ? "personal" : "gasto");
      if (typeof r === "string") return json({ error: r });
      await registrar(personal ? "Punto: cambió los rubros de gastos personales" : "Punto: cambió los rubros de gasto", r.join(", ").slice(0, 400), quien);
      return json({ ok: true, rubros: r });
    }

    return json({ error: "No entendí qué hacer." });
  } catch {
    return json({ error: "No pude guardar: probá de nuevo en un momento." });
  }
}

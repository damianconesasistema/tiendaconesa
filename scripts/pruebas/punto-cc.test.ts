// node --test scripts/pruebas/punto-cc.test.ts
// Cuenta corriente con saldo a favor (V.0.12.10;
// docs/superpowers/specs/2026-12-02-cuenta-corriente-saldo-a-favor-design.md).
// Los nombres y montos son inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type CobranzaCC,
  type DocCC,
  type SaldoCC,
  avisoAnularACuenta,
  camposCCDelImport,
  ccEnSucursal,
  sucursalesCC,
  SUCURSALES_CC,
  cuentaCorriente,
  deudaSinVenta,
  deudores,
  efectoAnularCobranza,
  limpiarPedidoACuenta,
  motivoPorAnular,
  notaAlAnular,
  revisarDevolucion,
  revisarPagoSinCC,
  revisarVentaCC,
  saldoCCDe,
  sucursalesPagoACuenta,
} from "../../src/lib/punto-cobranzas-reglas.ts";
import { SUCURSALES_PUNTO } from "../../src/lib/punto-permisos.ts";

const CC = "08-Cuenta corriente 30 días";
const ID = "clienteAAAA1";
const cli = { id: ID, n: "CLIENTE DE PRUEBA", doc: "20111111112" };
const venta = (id: string, dia: string, total: number, sucursal = "srl", cliente = cli): DocCC => ({
  id, tipo: "factura", nro: "B " + id, sucursal, fecha: dia + "T15:00:00.000Z", total, forma: CC, cliente, facturaId: null,
});
const aCuenta = (monto: number, sucursal = "srl", anulado = false, clienteId = ID): CobranzaCC => ({
  imputaciones: [], anulado, tipo: "a-cuenta", monto, sucursal, clienteId,
});
const devolucion = (monto: number, sucursal = "srl"): CobranzaCC => ({
  imputaciones: [], anulado: false, tipo: "devolucion", monto, sucursal, clienteId: ID,
});
const pick = (s: SaldoCC) => ({ debe: s.debe, aFavor: s.aFavor });
const saldo = (sucursal: string, debe: number, aFavor: number): SaldoCC => ({ clave: ID, clienteId: ID, sucursal, debe, aFavor });
const habilitado = { id: ID, nombre: "CLIENTE DE PRUEBA", ccHabilitada: true, limite: 0, ccSucursales: ["srl", "cnc", "tsl"] };

test("el pago a cuenta salda primero la venta más vieja", () => {
  const r = cuentaCorriente([venta("v1aaaaaa", "2026-12-01", 300), venta("v2aaaaaa", "2026-12-02", 500)], [], [aCuenta(600)]);
  assert.deepEqual(r.pendientes.map((p) => [p.aCuenta, p.debe]), [[300, 0], [300, 200]]);
  assert.deepEqual(pick(saldoCCDe(r.saldos, ID, "srl")), { debe: 200, aFavor: 0 });
});

test("lo que sobra queda a favor", () => {
  const r = cuentaCorriente([venta("v1aaaaaa", "2026-12-01", 360_000)], [], [aCuenta(1_000_000)]);
  assert.equal(r.pendientes[0].debe, 0);
  assert.deepEqual(pick(saldoCCDe(r.saldos, ID, "srl")), { debe: 0, aFavor: 640_000 });
});

test("no se cruza entre razones sociales", () => {
  const r = cuentaCorriente([venta("v1aaaaaa", "2026-12-01", 400, "cnc")], [], [aCuenta(1000, "srl")]);
  assert.deepEqual(pick(saldoCCDe(r.saldos, ID, "cnc")), { debe: 400, aFavor: 0 });
  assert.deepEqual(pick(saldoCCDe(r.saldos, ID, "srl")), { debe: 0, aFavor: 1000 });
});

test("la devolución baja el saldo a favor", () => {
  const r = cuentaCorriente([], [], [aCuenta(1000), devolucion(300)]);
  assert.deepEqual(pick(saldoCCDe(r.saldos, ID, "srl")), { debe: 0, aFavor: 700 });
});

test("lo anulado no cuenta", () => {
  const r = cuentaCorriente([venta("v1aaaaaa", "2026-12-01", 500)], [], [aCuenta(500, "srl", true)]);
  assert.equal(r.pendientes[0].debe, 500);
  assert.deepEqual(pick(saldoCCDe(r.saldos, ID, "srl")), { debe: 500, aFavor: 0 });
});

test("anular el pago a cuenta después de una devolución: lo devuelto se debe", () => {
  // Se le devolvieron 300 de un pago de 1000 que después se anuló: debe los
  // 300 que se llevó, más la venta.
  const r = cuentaCorriente([venta("v1aaaaaa", "2026-12-01", 500)], [], [aCuenta(1000, "srl", true), devolucion(300)]);
  assert.deepEqual(pick(saldoCCDe(r.saldos, ID, "srl")), { debe: 800, aFavor: 0 });
});

test("nota de crédito sobre una venta cubierta con saldo", () => {
  const nc: DocCC = { ...venta("nc1aaaaa", "2026-12-03", 100), tipo: "nota-credito", facturaId: "v1aaaaaa" };
  const r = cuentaCorriente([venta("v1aaaaaa", "2026-12-01", 500)], [nc], [aCuenta(500)]);
  assert.equal(r.pendientes[0].debe, 0);
  assert.deepEqual(pick(saldoCCDe(r.saldos, ID, "srl")), { debe: 0, aFavor: 100 });
});

test("la venta sin cliente guardado no recibe saldo", () => {
  const aMano = { id: "", n: "OTRO A MANO", doc: "" };
  const r = cuentaCorriente([venta("v1aaaaaa", "2026-12-01", 500, "srl", aMano)], [], [aCuenta(500)]);
  assert.equal(r.pendientes[0].debe, 500);
  assert.deepEqual(pick(saldoCCDe(r.saldos, ID, "srl")), { debe: 0, aFavor: 500 });
});

test("CUIT repetido en dos fichas: la venta a mano no se junta", () => {
  const conId = venta("v1aaaaaa", "2026-12-01", 100);
  const aMano = venta("v2aaaaaa", "2026-12-02", 400, "srl", { id: "", n: "CLIENTE DE PRUEBA", doc: "20-11111111-2" });
  // Sin repetidos se junta con el cliente y el saldo la paga.
  const junta = cuentaCorriente([conId, aMano], [], [aCuenta(500)]);
  assert.equal(junta.pendientes[1].clave, ID);
  assert.equal(junta.pendientes[1].debe, 0);
  // Con el documento en dos fichas, queda aparte.
  const r = cuentaCorriente([conId, aMano], [], [aCuenta(500)], new Set(["20111111112"]));
  assert.equal(r.pendientes[1].clave, "doc:20111111112");
  assert.equal(r.pendientes[1].debe, 400);
  // Y si en las ventas aparece con dos clientes distintos, tampoco.
  const otro = venta("v3aaaaaa", "2026-12-01", 100, "srl", { id: "clienteBBBB2", n: "OTRO", doc: "20111111112" });
  const r2 = cuentaCorriente([conId, otro, aMano], [], [aCuenta(500)]);
  assert.equal(r2.pendientes.find((p) => p.docId === "v2aaaaaa")?.clave, "doc:20111111112");
});

test("revisarVentaCC: sin cliente y no habilitado", () => {
  assert.equal(revisarVentaCC(null, "srl", 100, []), "Para vender en cuenta corriente elegí un cliente guardado.");
  assert.equal(
    revisarVentaCC({ ...habilitado, ccHabilitada: false }, "srl", 100, []),
    'CLIENTE DE PRUEBA no tiene la cuenta corriente habilitada. La habilita el que tiene el permiso "Habilitar cuenta corriente".',
  );
});

test("revisarVentaCC: límite 0, solo gasta lo que dejó", () => {
  const saldos = [saldo("srl", 0, 640_000)];
  assert.equal(
    revisarVentaCC(habilitado, "srl", 700_000, saldos),
    "Le quedan $ 640.000,00 a favor y la venta es de $ 700.000,00. Anotá antes un pago a cuenta por $ 60.000,00, o cobrala con otra forma.",
  );
  assert.equal(revisarVentaCC(habilitado, "srl", 640_000, saldos), null);
});

test("revisarVentaCC: el límite es uno solo para las tres razones sociales", () => {
  const c = { ...habilitado, limite: 500_000 };
  assert.equal(revisarVentaCC(c, "srl", 400_000, []), null);
  assert.equal(
    revisarVentaCC(c, "srl", 300_000, [saldo("cnc", 300_000, 0)]),
    "Con esta venta debería $ 600.000,00 y su límite es $ 500.000,00. Anotá antes un pago a cuenta por $ 100.000,00, o cobrala con otra forma.",
  );
});

test("revisarVentaCC: el saldo a favor de una razón social no paga la otra", () => {
  const c = { ...habilitado, limite: 500_000 };
  assert.notEqual(revisarVentaCC(c, "cnc", 100_000, [saldo("srl", 0, 1_000_000), saldo("cnc", 450_000, 0)]), null);
  assert.equal(revisarVentaCC(c, "srl", 100_000, [saldo("srl", 0, 1_000_000), saldo("cnc", 450_000, 0)]), null);
});

test("revisarVentaCC: lo que debe en otra razón social ya pasa su límite", () => {
  // Si la compra entra en lo que dejó acá, no aumenta lo que debe: sale.
  assert.equal(revisarVentaCC(habilitado, "srl", 500, [saldo("srl", 0, 1000), saldo("cnc", 100, 0)]), null);
  assert.equal(revisarVentaCC(habilitado, "srl", 1000, [saldo("srl", 0, 1000), saldo("cnc", 100, 0)]), null);
  // Si pasa de eso, un pago a cuenta acá no paga lo de la otra: no se le puede pedir eso.
  assert.equal(
    revisarVentaCC(habilitado, "srl", 1500, [saldo("srl", 0, 1000), saldo("cnc", 100, 0)]),
    "Debe $ 100,00 en otra razón social y su límite es $ 0,00: primero hay que cobrar eso, o cobrá esta venta con otra forma.",
  );
});

// Revisión final: lo cobrado de más no se pierde: queda a favor.
const cobranza = (docId: string, monto: number, clienteId = ID): CobranzaCC => ({
  imputaciones: [{ docId, nro: "B " + docId, monto }], anulado: false, tipo: "cobranza", monto, sucursal: "srl", clienteId,
});

test("nota de crédito después de cobrar la venta: lo pagado de más queda a favor", () => {
  const nc: DocCC = { ...venta("nc1aaaaa", "2026-12-03", 200), tipo: "nota-credito", facturaId: "v1aaaaaa" };
  const r = cuentaCorriente([venta("v1aaaaaa", "2026-12-01", 1000)], [nc], [cobranza("v1aaaaaa", 1000)]);
  assert.equal(r.pendientes[0].debe, 0);
  assert.deepEqual(pick(saldoCCDe(r.saldos, ID, "srl")), { debe: 0, aFavor: 200 });
});

test("venta cobrada y después eliminada: lo pagado queda a favor y paga lo que debe", () => {
  // "vborrada" ya no está (se eliminó); lo cobrado de ella paga la venta nueva.
  const r = cuentaCorriente([venta("v2aaaaaa", "2026-12-05", 300)], [], [cobranza("vborrada", 500)]);
  assert.equal(r.pendientes[0].debe, 0);
  assert.deepEqual(pick(saldoCCDe(r.saldos, ID, "srl")), { debe: 0, aFavor: 200 });
  // Sin cliente guardado en la cobranza no hay a quién ponérselo.
  const r2 = cuentaCorriente([], [], [cobranza("vborrada", 500, "")]);
  assert.equal(r2.saldos.length, 0);
});

test("revisarDevolucion", () => {
  assert.equal(revisarDevolucion(701, saldo("srl", 0, 700)), "Tiene $ 700,00 a favor en esta razón social: no se puede devolver más.");
  assert.equal(revisarDevolucion(700, saldo("srl", 0, 700)), null);
});

test("limpiarPedidoACuenta", () => {
  const bien = { idLocal: "acuenta0001", clienteId: ID, forma: "efectivo", cuentaId: "cuenta0001", monto: 1000 };
  assert.equal(limpiarPedidoACuenta({ ...bien, clienteId: "" }, "2026-12-02"), "Elegí el cliente.");
  assert.equal(typeof limpiarPedidoACuenta({ ...bien, monto: 0 }, "2026-12-02"), "string");
  assert.equal(typeof limpiarPedidoACuenta({ ...bien, cuentaId: "" }, "2026-12-02"), "string");
  const p = limpiarPedidoACuenta(bien, "2026-12-02");
  assert.ok(typeof p === "object" && p.monto === 1000 && p.clienteId === ID && p.dia === null);
});

test("avisoAnularACuenta: lo que le queda a favor y lo que pasa a deber", () => {
  assert.equal(
    avisoAnularACuenta(1000, saldo("srl", 0, 700)),
    "Este pago a cuenta es de $ 1.000,00 y al cliente le quedan $ 700,00 a favor en CONESA SRL: lo demás ya se usó o se le devolvió. Si lo anulás, ahí queda debiendo $ 300,00.",
  );
  assert.equal(
    avisoAnularACuenta(1000, saldo("tsl", 0, 0)),
    "Este pago a cuenta es de $ 1.000,00 y al cliente no le queda nada a favor en TRASLASIERRA: ya se usó o se le devolvió. Si lo anulás, ahí queda debiendo $ 1.000,00.",
  );
  // Ya debía algo: se suma a eso.
  assert.match(avisoAnularACuenta(1000, saldo("srl", 250, 0))!, /Si lo anulás, ahí pasa a deber \$ 1\.250,00 \(hoy debe \$ 250,00\)\.$/);
  assert.equal(avisoAnularACuenta(1000, saldo("srl", 0, 1000)), null);
  assert.equal(avisoAnularACuenta(1000, saldo("srl", 0, 1800)), null);
});

// Lo que dice el aviso es lo que de verdad pasa: se compara con la cuenta
// hecha de nuevo sin ese pago (compras, devoluciones y otro pago a cuenta).
test("el aviso al anular un pago a cuenta coincide con la cuenta sin ese pago", () => {
  const casos: { ventas: DocCC[]; otras: CobranzaCC[] }[] = [
    { ventas: [venta("v1aaaaaa", "2026-12-01", 300)], otras: [] },
    { ventas: [], otras: [devolucion(400)] },
    { ventas: [], otras: [devolucion(1000)] },
    { ventas: [venta("v1aaaaaa", "2026-12-01", 800)], otras: [aCuenta(500)] },
    { ventas: [venta("v1aaaaaa", "2026-12-01", 1250)], otras: [] },
    { ventas: [venta("v1aaaaaa", "2026-12-01", 200)], otras: [aCuenta(5000), devolucion(100)] },
  ];
  for (const { ventas, otras } of casos) {
    const antes = saldoCCDe(cuentaCorriente(ventas, [], [...otras, aCuenta(1000)]).saldos, ID, "srl");
    const despues = saldoCCDe(cuentaCorriente(ventas, [], otras).saldos, ID, "srl");
    const aviso = avisoAnularACuenta(1000, antes);
    if (despues.debe === 0) {
      assert.equal(aviso, null);
      continue;
    }
    const dice = /(?:queda debiendo|pasa a deber) \$ ([0-9.]+,[0-9]{2})/.exec(aviso ?? "");
    assert.ok(dice, "falta el monto en: " + aviso);
    assert.equal(Number(dice[1].replace(/\./g, "").replace(",", ".")), despues.debe);
  }
});

// Se le devolvió el saldo y después se anuló el pago: lo debe, pero no es de
// ninguna venta, y la ventana decía "no debe nada".
test("deudaSinVenta: lo que debe y no es de una venta", () => {
  const debeDe = (ventas: DocCC[], cobs: CobranzaCC[], suc = "srl") => deudaSinVenta(cuentaCorriente(ventas, [], cobs), ID, suc);
  assert.equal(debeDe([], [aCuenta(1000, "srl", true), devolucion(1000)]), 1000);
  assert.equal(debeDe([venta("v1aaaaaa", "2026-12-01", 400)], [aCuenta(1000, "srl", true), devolucion(1000)]), 1000);
  assert.equal(debeDe([venta("v1aaaaaa", "2026-12-01", 400)], []), 0, "lo de las ventas no cuenta acá");
  assert.equal(debeDe([], [aCuenta(1000)]), 0);
  assert.equal(debeDe([], [aCuenta(1000, "srl", true), devolucion(1000)], "tsl"), 0, "es de cada razón social");
});

// Esa deuda no salía en «Todos los que deben»: nadie la iba a cobrar.
test("deudores: suma lo que deben y no es de una venta", () => {
  const OTRO = "clienteBBBB2";
  const pend = cuentaCorriente([venta("v1aaaaaa", "2026-12-01", 400), venta("v2aaaaaa", "2026-12-03", 100)], [], []).pendientes;
  const d = deudores(pend, [
    { clienteId: ID, cliente: "NO PISA EL NOMBRE", clienteDoc: "", debe: 1000 },
    { clienteId: OTRO, cliente: "OTRO CLIENTE", clienteDoc: "20222222223", debe: 700 },
    { clienteId: "clienteCCCC3", cliente: "NADA", clienteDoc: "", debe: 0 },
  ]);
  assert.deepEqual(
    d.map((x) => [x.clienteId, x.cliente, x.debe, x.ventas, x.sinVenta, x.desde.slice(0, 10)]),
    [
      [ID, "CLIENTE DE PRUEBA", 1500, 2, 1000, "2026-12-01"],
      [OTRO, "OTRO CLIENTE", 700, 0, 700, ""],
    ],
  );
  assert.equal(d[1].clave, OTRO, "con la clave se abre su cuenta");
  assert.deepEqual(deudores(pend).map((x) => [x.debe, x.sinVenta]), [[500, 0]]);
  // Una venta vieja con el cliente escrito a mano: sin el id, su cuenta se
  // abría sin el botón para cobrar.
  const aMano = pend.map((p) => ({ ...p, clienteId: "" }));
  assert.equal(deudores(aMano, [{ clienteId: ID, cliente: "X", clienteDoc: "", debe: 1 }])[0].clienteId, ID);
});

// Lo que ya debe se le cobra igual aunque no esté habilitado, pero nunca de
// más: no puede quedarle plata a favor.
test("revisarPagoSinCC: sin habilitar se cobra solo lo que debe", () => {
  const NO = "CLIENTE no tiene la cuenta corriente habilitada.";
  assert.equal(revisarPagoSinCC(100, 0, NO), NO + " Y fuera de sus ventas no debe nada: volvé a abrir su cuenta.");
  assert.equal(revisarPagoSinCC(1000, 1000, NO), null);
  assert.equal(revisarPagoSinCC(400, 1000, NO), null);
  assert.equal(revisarPagoSinCC(1000.01, 1000, NO), NO + " Se le puede cobrar lo que debe: hasta $ 1.000,00.");
});

test("al anular, cada cosa con su nombre", () => {
  assert.equal(motivoPorAnular("cobranza", "estaba mal"), "Se anuló la cobranza: estaba mal");
  assert.equal(motivoPorAnular("a-cuenta", "estaba mal"), "Se anuló el pago a cuenta: estaba mal");
  assert.equal(motivoPorAnular("devolucion", "estaba mal"), "Se anuló la devolución: estaba mal");
  assert.equal(motivoPorAnular("a-cuenta", "x".repeat(300)).length, 200);
});

// Lo que dice al anular una cobranza es lo que de verdad pasa: se compara
// con la cuenta hecha de nuevo sin esa cobranza.
test("anular una cobranza con plata a favor: lo que dice coincide con la cuenta", () => {
  const casos: [number, RegExp][] = [
    [0, /^la venta vuelve a deberse$/],
    [300, /^la venta vuelve a deberse: se usan los \$ 300,00 que tiene a favor en CONESA SRL y queda debiendo \$ 700,00$/],
    [1000, /^la venta se paga sola con los \$ 1\.000,00 que tiene a favor en CONESA SRL y no le queda nada a favor$/],
    [1500, /^la venta se paga sola con los \$ 1\.500,00 que tiene a favor en CONESA SRL: le quedan \$ 500,00 a favor$/],
  ];
  for (const [dejo, dice] of casos) {
    const v = [venta("v1aaaaaa", "2026-12-01", 1000)], otras = dejo ? [aCuenta(dejo)] : [];
    const antes = saldoCCDe(cuentaCorriente(v, [], [...otras, cobranza("v1aaaaaa", 1000)]).saldos, ID, "srl");
    const despues = saldoCCDe(cuentaCorriente(v, [], otras).saldos, ID, "srl");
    assert.equal(antes.aFavor, dejo);
    const t = efectoAnularCobranza(1000, antes);
    assert.match(t, dice);
    const debe = /queda debiendo \$ ([0-9.]+,[0-9]{2})/.exec(t), queda = /le quedan \$ ([0-9.]+,[0-9]{2}) a favor/.exec(t);
    const num = (x: RegExpExecArray | null) => (x ? Number(x[1].replace(/\./g, "").replace(",", ".")) : 0);
    assert.equal(despues.debe, dejo ? num(debe) : 1000, t);
    assert.equal(despues.aFavor, num(queda), t);
  }
});

// Desde Cuentas y gastos: un movimiento anotado a mano no es la cobranza de
// una venta, y un pago a cuenta no hace que una venta vuelva a deberse.
test("notaAlAnular: solo habla de la venta si era la cobranza de una venta", () => {
  assert.match(notaAlAnular("cobranza")!, /la venta vuelve a deberse/);
  assert.match(notaAlAnular("a-cuenta")!, /^El pago a cuenta también se anuló/);
  assert.match(notaAlAnular("devolucion")!, /^La devolución también se anuló/);
  for (const t of ["a-cuenta", "devolucion"] as const) assert.doesNotMatch(notaAlAnular(t)!, /venta|cobranza/);
  // La plata de la devolución primero paga lo que deba: puede no quedar nada a favor.
  assert.match(notaAlAnular("devolucion")!, /paga lo que debe y lo que sobre le queda a favor/);
  assert.equal(notaAlAnular(null), null);
  // Con plata a favor, la venta se paga sola con eso.
  assert.equal(
    notaAlAnular("cobranza", { monto: 1000, aFavor: 1500, sucursal: "srl" }),
    "La cobranza también se anuló: la venta se paga sola con los $ 1.500,00 que tiene a favor en CONESA SRL: le quedan $ 500,00 a favor.",
  );
  assert.match(notaAlAnular("cobranza", { monto: 1000, aFavor: 300, sucursal: "srl" })!, /queda debiendo \$ 700,00\. La podés cobrar de nuevo\.$/);
});

test("sucursalesPagoACuenta: solo donde tiene la cuenta corriente, y nunca dado de baja", () => {
  const c = { ccHabilitada: true, inactivo: false, ccSucursales: ["srl", "tsl"] };
  assert.deepEqual(sucursalesPagoACuenta(c), ["srl", "tsl"]);
  assert.deepEqual(sucursalesPagoACuenta({ ...c, ccHabilitada: false }), []);
  assert.deepEqual(sucursalesPagoACuenta({ ...c, inactivo: true }), []);
  assert.deepEqual(sucursalesPagoACuenta(null), []);
});

test("camposCCDelImport", () => {
  assert.deepEqual(camposCCDelImport({ limite: 500_000, ccHabilitada: true }, 0, false), { limite: 500_000, ccHabilitada: true });
  assert.deepEqual(camposCCDelImport(null, 50_000, true), { limite: 50_000, ccHabilitada: true });
  assert.deepEqual(camposCCDelImport(null, 50_000, false), { limite: 0, ccHabilitada: false });
});

// V.0.12.19. Damián: "tiene que haber un botón que se pueda habilitar por
// sucursal: puedo hacerlo para CONESA SRL o SANITARIOS CNC o TRASLASIERRA;
// eso debería setearse y no cambiarse, salvo Gerencia".
test("revisarVentaCC: solo en las sucursales donde está habilitada", () => {
  const soloSrl = { ...habilitado, limite: 500_000, ccSucursales: ["srl"] };
  assert.equal(revisarVentaCC(soloSrl, "srl", 100, []), null);
  assert.equal(
    revisarVentaCC(soloSrl, "cnc", 100, []),
    "CLIENTE DE PRUEBA tiene la cuenta corriente habilitada en CONESA SRL, no en SANITARIOS CNC.",
  );
});

test("ccEnSucursal", () => {
  assert.equal(ccEnSucursal({ ccHabilitada: true, ccSucursales: ["srl", "cnc"] }, "cnc"), true);
  assert.equal(ccEnSucursal({ ccHabilitada: true, ccSucursales: ["srl"] }, "tsl"), false);
  assert.equal(ccEnSucursal({ ccHabilitada: false, ccSucursales: ["srl"] }, "srl"), false);
});

test("sucursalesCC: se eligen la primera vez y después solo Gerencia", () => {
  const encargado = { gerencia: false, sucursales: ["srl", "cnc"] };
  const gerencia = { gerencia: true, sucursales: null };
  // La primera vez, el encargado elige entre las suyas (ordenadas, sin repetir).
  assert.deepEqual(sucursalesCC(["cnc", "srl", "cnc"], [], encargado, true), { sucursales: ["srl", "cnc"] });
  assert.deepEqual(sucursalesCC(["tsl"], [], encargado, true), { error: "Solo la podés habilitar en tus sucursales: CONESA SRL y SANITARIOS CNC." });
  assert.deepEqual(sucursalesCC([], [], encargado, true), { error: "Elegí en qué sucursal tiene cuenta corriente." });
  assert.deepEqual(sucursalesCC(["xx"], [], encargado, true), { error: "Esa sucursal no existe." });
  // Ya puestas: el encargado no las cambia (sí el límite: lo que no manda, queda).
  assert.deepEqual(sucursalesCC(["srl", "cnc"], ["srl"], encargado, true), { error: "Las sucursales de la cuenta corriente ya están puestas: las cambia Gerencia." });
  assert.deepEqual(sucursalesCC(["srl"], ["srl"], encargado, true), { sucursales: ["srl"] });
  assert.deepEqual(sucursalesCC(undefined, ["srl"], encargado, true), { sucursales: ["srl"] });
  // Deshabilitar no las borra: si la vuelve a habilitar, siguen las mismas.
  assert.deepEqual(sucursalesCC(undefined, ["srl"], encargado, false), { sucursales: ["srl"] });
  // Gerencia cambia lo que quiera.
  assert.deepEqual(sucursalesCC(["tsl", "srl"], ["srl"], gerencia, true), { sucursales: ["srl", "tsl"] });
  // V.0.12.21: Gerencia la borra (queda como si nunca se hubiera habilitado); el encargado no.
  assert.deepEqual(sucursalesCC([], ["srl", "cnc"], gerencia, false), { sucursales: [] });
  assert.deepEqual(sucursalesCC([], ["srl"], encargado, false), { error: "Las sucursales de la cuenta corriente ya están puestas: las cambia Gerencia." });
});

test("SUCURSALES_CC son las de SUCURSALES_PUNTO", () => {
  assert.deepEqual(SUCURSALES_CC, SUCURSALES_PUNTO);
});

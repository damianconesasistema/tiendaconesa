// node --test scripts/pruebas/punto-cajas.test.ts
// Dos cajas de efectivo por razón social (V.0.12.76): las facturas y sus
// notas a una, el Recibo X y los pedidos internos a la otra.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type CajaEfe,
  type DocPlata,
  cajaDelDoc,
  cajaDeVentaEfectivo,
  cajaPrincipal,
  cambiaElArmado,
  cajasDeCierre,
  cajasPartidas,
  claseDeDoc,
  historialDeCaja,
  limpiarComprobantes,
  partidasDeCaja,
  plataDeCaja,
  repartirCobranza,
} from "../../src/lib/punto-cajas-reglas.ts";

const caja = (id: string, comprobantes: "" | "arca" | "x", o: Partial<CajaEfe> = {}): CajaEfe => ({
  id, sucursal: "tsl", tipo: "efectivo", activa: true, nombre: "Caja " + id, comprobantes, ...o,
});
const A = caja("A", "arca");
const X = caja("X", "x");
const P = { arca: A, x: X };
const doc = (o: Partial<DocPlata>): DocPlata => ({
  tipo: "factura", total: 0, cajaId: null, facturaTipo: null, facturaCajaId: null, dolares: null, ...o,
});

test("la factura y sus notas son de la caja de facturas; el Recibo X y el pedido, de la otra", () => {
  assert.equal(claseDeDoc("factura"), "arca");
  assert.equal(claseDeDoc("sin-comprobante"), "x");
  assert.equal(claseDeDoc("pedido-interno"), "x");
  assert.equal(claseDeDoc("nota-credito", "factura"), "arca");
  assert.equal(claseDeDoc("nota-credito", "sin-comprobante"), "x");
  assert.equal(claseDeDoc("nota-debito", null), "arca");
});

test("una razón social está partida solo con las dos cajas activas y suyas", () => {
  assert.equal(cajasPartidas([A], "tsl"), null);
  assert.equal(cajasPartidas([A, caja("X", "x", { activa: false })], "tsl"), null);
  assert.equal(cajasPartidas([A, caja("X", "x", { sucursal: "srl" })], "tsl"), null);
  assert.equal(cajasPartidas([A, caja("X", "x", { tipo: "banco" })], "tsl"), null);
  assert.deepEqual(cajasPartidas([caja("V", ""), A, X], "tsl"), { arca: A, x: X });
});

test("la caja principal es la primera de efectivo activa de esa razón social", () => {
  assert.equal(cajaPrincipal([caja("B", "", { tipo: "banco" }), caja("V", "", { activa: false }), A, X], "tsl"), A);
  assert.equal(cajaPrincipal([A], "srl"), null);
});

test("las cajas que se cierran: una sola sin partir, dos partida", () => {
  assert.deepEqual(cajasDeCierre([caja("V", "")], "tsl"), [{ cuentaId: "V", clase: "todo", nombre: "Caja V" }]);
  assert.deepEqual(cajasDeCierre([X, A], "tsl"), [
    { cuentaId: "A", clase: "arca", nombre: "Caja A" },
    { cuentaId: "X", clase: "x", nombre: "Caja X" },
  ]);
  assert.deepEqual(cajasDeCierre([], "tsl"), [{ cuentaId: null, clase: "todo", nombre: "Efectivo" }]);
});

test("cada comprobante cuenta en la caja donde entró la plata", () => {
  assert.equal(cajaDelDoc(doc({ tipo: "factura", cajaId: "A" }), P), "A");
  // Cobrado antes de partir, cuando A era la única: entró en A.
  assert.equal(cajaDelDoc(doc({ tipo: "sin-comprobante", cajaId: "A" }), P), "A");
  assert.equal(cajaDelDoc(doc({ tipo: "sin-comprobante", cajaId: null }), P), "X");
  assert.equal(cajaDelDoc(doc({ tipo: "sin-comprobante", cajaId: "V" }), P), "X");
  assert.equal(cajaDelDoc(doc({ tipo: "nota-credito", cajaId: "A", facturaTipo: "sin-comprobante", facturaCajaId: "X" }), P), "X");
  assert.equal(cajaDelDoc(doc({ tipo: "nota-credito", facturaTipo: "factura", facturaCajaId: null }), P), "A");
});

test("lo de cada caja: la nota de crédito resta y en dólares cuenta lo que dio en pesos", () => {
  const docs = [
    doc({ tipo: "factura", total: 1000, cajaId: "A" }),
    doc({ tipo: "sin-comprobante", total: 500, cajaId: "X" }),
    doc({ tipo: "nota-credito", total: 200, facturaTipo: "factura", facturaCajaId: "A" }),
    doc({ tipo: "sin-comprobante", total: 10000, cajaId: "X", dolares: { pesos: 10000, vuelto: 500, usd: 10 } }),
  ];
  assert.deepEqual(plataDeCaja(docs, "A", P), { pesos: 800, usd: 0 });
  assert.deepEqual(plataDeCaja(docs, "X", P), { pesos: 10000, usd: 10 });
});

test("el recibo se reparte por lo que cancela; lo que queda a favor, a la caja elegida", () => {
  assert.deepEqual(
    repartirCobranza([{ monto: 300, tipo: "factura" }, { monto: 200, tipo: "sin-comprobante" }], 600, P, "A"),
    [{ cuentaId: "A", monto: 400 }, { cuentaId: "X", monto: 200 }],
  );
  assert.deepEqual(repartirCobranza([{ monto: 200, tipo: "sin-comprobante" }], 200, P, "A"), [{ cuentaId: "X", monto: 200 }]);
  assert.deepEqual(repartirCobranza([{ monto: 120, tipo: "pedido-interno" }], 150, P, "A"), [
    { cuentaId: "A", monto: 30 },
    { cuentaId: "X", monto: 120 },
  ]);
  assert.deepEqual(repartirCobranza([], 150, P, "X"), [{ cuentaId: "X", monto: 150 }]);
  assert.deepEqual(repartirCobranza([{ monto: 0.1, tipo: "factura" }, { monto: 0.2, tipo: "factura" }], 0.3, P, "X"), [
    { cuentaId: "A", monto: 0.3 },
  ]);
});

test("la marca de la caja: arca, x o nada", () => {
  assert.equal(limpiarComprobantes("arca"), "arca");
  assert.equal(limpiarComprobantes("x"), "x");
  assert.equal(limpiarComprobantes("X"), "");
  assert.equal(limpiarComprobantes(undefined), "");
});

test("el detalle de un cierre sabe qué es suyo aunque no se sepa cuál es la otra caja", () => {
  const deA = partidasDeCaja("A", "arca", null);
  const deX = partidasDeCaja("X", "x", null);
  assert.equal(cajaDelDoc(doc({ tipo: "sin-comprobante", cajaId: "A" }), deA), "A");
  assert.notEqual(cajaDelDoc(doc({ tipo: "sin-comprobante", cajaId: "X" }), deA), "A");
  assert.notEqual(cajaDelDoc(doc({ tipo: "sin-comprobante", cajaId: null }), deA), "A");
  assert.equal(cajaDelDoc(doc({ tipo: "factura", cajaId: null }), deA), "A");
  assert.equal(cajaDelDoc(doc({ tipo: "sin-comprobante", cajaId: null }), deX), "X");
  // Desde X, lo anotado en A solo se distingue si se sabe que A es la otra.
  assert.equal(cajaDelDoc(doc({ tipo: "sin-comprobante", cajaId: "A" }), partidasDeCaja("X", "x", "A")), "A");
  // Con la otra conocida, es lo mismo que las dos cajas.
  assert.deepEqual(partidasDeCaja("X", "x", "A"), { arca: { id: "A" }, x: { id: "X" } });
});

test("la venta en efectivo va sola a la caja de su comprobante", () => {
  assert.equal(cajaDeVentaEfectivo("01-Efectivo", "factura", P), A);
  assert.equal(cajaDeVentaEfectivo("01-Efectivo", "sin-comprobante", P), X);
  assert.equal(cajaDeVentaEfectivo("Efectivo", "sin-comprobante", P), X);
  // Lo que no es efectivo, o sin partir, queda la caja que eligió el que cobró.
  assert.equal(cajaDeVentaEfectivo("05-Mercado Pago", "factura", P), null);
  assert.equal(cajaDeVentaEfectivo("01-Efectivo", "factura", null), null);
  // Presupuesto, remito o pedido interno no son cobros: sin caja.
  assert.equal(cajaDeVentaEfectivo("01-Efectivo", "pedido-interno", P), null);
  assert.equal(cajaDeVentaEfectivo("01-Efectivo", "presupuesto", P), null);
});

test("el historial de una caja partida es suyo solo si se pidió esa caja (Gerencia ve las dos)", () => {
  const deA = { cuentaId: "A", clase: "arca" as const, nombre: "Caja A" };
  assert.equal(historialDeCaja("A", deA), "A");
  assert.equal(historialDeCaja(null, deA), null);
  assert.equal(historialDeCaja("", deA), null);
  assert.equal(historialDeCaja("A", { cuentaId: "A", clase: "todo", nombre: "Caja A" }), null);
});

test("partir, juntar o cambiar una caja de la razón social cambia el armado; renombrar no", () => {
  const sola = caja("A", "");
  // Marcar la caja actual sola todavía no parte; crear la segunda, sí.
  assert.equal(cambiaElArmado([sola], caja("A", "arca"), "tsl"), false);
  assert.equal(cambiaElArmado([A], caja("(nueva)", "x"), "tsl"), true);
  // Partida: renombrar o tocar otra razón social no cambia nada.
  assert.equal(cambiaElArmado([A, X], caja("X", "x", { nombre: "EFECTIVO 2" }), "tsl"), false);
  assert.equal(cambiaElArmado([A, X], caja("(nueva)", "x", { sucursal: "cnc" }), "tsl"), false);
  // Desmarcar, dar de baja o pasarla a banco junta la razón social.
  assert.equal(cambiaElArmado([A, X], caja("X", ""), "tsl"), true);
  assert.equal(cambiaElArmado([A, X], caja("X", "x", { activa: false }), "tsl"), true);
  assert.equal(cambiaElArmado([A, X], caja("X", "x", { tipo: "banco" }), "tsl"), true);
  // Cambiar cuál es la de facturas también.
  assert.equal(cambiaElArmado([A, X, caja("B", "")], caja("B", "arca"), "tsl"), false);
  assert.equal(cambiaElArmado([caja("A", "arca", { activa: false }), X, caja("B", "")], caja("B", "arca"), "tsl"), true);
});

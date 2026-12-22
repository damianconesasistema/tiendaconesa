import { test } from "node:test";
import assert from "node:assert/strict";

import { asuntoVentaInterna, avisosDesde, type PedidoAviso } from "../../src/lib/aviso-ventas.ts";

// V.0.12.127 (Damian, 22/12/2026: "figura como pagado en mercadopago y en la
// tienda no"): el cartel de venta nueva sonaba al crearse el pedido, antes de
// que el cliente pagara. Uno de Mercado Pago avisa cuando se paga. Inventado.
const desde = new Date("2026-12-22T13:00:00Z");
const p = (x: Partial<PedidoAviso> = {}): PedidoAviso => ({
  number: 50, total: 120000, cliente: "Juan Prueba", paymentMethod: "mp_cuotas_3", mpStatus: null,
  createdAt: new Date("2026-12-22T13:10:00Z"), paidAt: null, updatedAt: new Date("2026-12-22T13:10:00Z"), ...x,
});

test("un pedido de Mercado Pago sin pagar no avisa", () => {
  assert.deepEqual(avisosDesde([p()], desde), []);
});

test("un pedido de Mercado Pago avisa cuando se paga, con esa hora", () => {
  const [a] = avisosDesde([p({ paidAt: new Date("2026-12-22T13:12:00Z"), mpStatus: "approved" })], desde);
  assert.equal(a.number, 50);
  assert.equal(a.fecha, "2026-12-22T13:12:00.000Z");
  assert.equal(a.pago, "Pagado con Mercado Pago");
});

test("uno que no es de Mercado Pago avisa al crearse", () => {
  const [a] = avisosDesde([p({ paymentMethod: "whatsapp" })], desde);
  assert.equal(a.fecha, "2026-12-22T13:10:00.000Z");
  assert.equal(a.pago, "");
});

test("lo que ya se aviso no vuelve a sonar", () => {
  assert.deepEqual(avisosDesde([p({ paidAt: new Date("2026-12-22T12:59:00Z") })], desde), []);
  assert.deepEqual(avisosDesde([p({ paymentMethod: "whatsapp", createdAt: new Date("2026-12-22T12:00:00Z") })], desde), []);
});

test("aprobado pero a revisar tambien avisa, para que alguien lo mire", () => {
  const [a] = avisosDesde([p({ mpStatus: "approved", updatedAt: new Date("2026-12-22T13:13:00Z") })], desde);
  assert.equal(a.fecha, "2026-12-22T13:13:00.000Z");
  assert.equal(a.pago, "Mercado Pago lo aprobó: a revisar");
});

test("van del mas nuevo al mas viejo", () => {
  const r = avisosDesde([
    p({ number: 1, paymentMethod: "whatsapp", createdAt: new Date("2026-12-22T13:05:00Z") }),
    p({ number: 2, paidAt: new Date("2026-12-22T13:20:00Z") }),
  ], desde);
  assert.deepEqual(r.map((a) => a.number), [2, 1]);
});

test("el mail de un pedido de Mercado Pago dice que espera el pago", () => {
  assert.equal(asuntoVentaInterna({ numero: 50, total: "$ 120.000", nombre: "Juan Prueba", esperaPago: true }),
    "PEDIDO #50 · ESPERANDO EL PAGO · $ 120.000 · Juan Prueba");
  assert.equal(asuntoVentaInterna({ numero: 50, total: "$ 120.000", nombre: "Juan Prueba", esperaPago: false }),
    "VENTA #50 · $ 120.000 · Juan Prueba");
});

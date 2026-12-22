// node --test scripts/pruebas/mp-pago.test.ts
// V.0.11.303: el pago de MercadoPago tiene que respetar el plan del pedido.
import { test } from "node:test";
import assert from "node:assert/strict";
import { controlarPago, esPedidoParaMp, estadoAlPagar, motivoDeRevision, problemaDelPagoMp, type PagoMp } from "../../src/lib/mp-detalle.ts";

test("solo los pedidos hechos para MercadoPago arman un pago", () => {
  assert.equal(esPedidoParaMp("mp_1pago"), true);
  assert.equal(esPedidoParaMp("mp_cuotas_6"), true);
  assert.equal(esPedidoParaMp("mp_cuotas"), true);
  // Transferencia, efectivo, tarjeta: van a precio de contado o por otro lado.
  assert.equal(esPedidoParaMp("whatsapp"), false);
  assert.equal(esPedidoParaMp("efectivo_local"), false);
  assert.equal(esPedidoParaMp("tarjeta"), false);
  // El que antes quedaba pisado: ya no se sabe el plan, no se arma otro pago.
  assert.equal(esPedidoParaMp("mercadopago"), false);
  assert.equal(esPedidoParaMp(null), false);
  assert.equal(esPedidoParaMp("mp_cuotas_6x"), false);
});

test("el pago que cubre el pedido no se revisa", () => {
  assert.equal(problemaDelPagoMp({ transaction_amount: 100000, installments: 1 }, 100000, "mp_1pago"), null);
  assert.equal(problemaDelPagoMp({ transaction_amount: 100000, installments: 6 }, 100000, "mp_cuotas_6"), null);
  // Menos cuotas que las pagadas: le conviene al negocio.
  assert.equal(problemaDelPagoMp({ transaction_amount: 100000, installments: 3 }, 100000, "mp_cuotas_6"), null);
  // Un peso de diferencia por redondeo, no.
  assert.equal(problemaDelPagoMp({ transaction_amount: 99999.5, installments: 1 }, 100000, "mp_1pago"), null);
  // Un cupón de MercadoPago cuenta como pagado.
  assert.equal(problemaDelPagoMp({ transaction_amount: 90000, coupon_amount: 10000, installments: 1 }, 100000, "mp_1pago"), null);
  // Plan sin número (pedidos viejos): solo se mira el monto.
  assert.equal(problemaDelPagoMp({ transaction_amount: 100000, installments: 12 }, 100000, "mp_cuotas"), null);
});

test("pagó menos, o en más cuotas de las que pagó el recargo: a revisar", () => {
  assert.match(problemaDelPagoMp({ transaction_amount: 50000, installments: 1 }, 100000, "mp_1pago") ?? "", /entraron \$50000 de \$100000/);
  assert.match(problemaDelPagoMp({ transaction_amount: 100000, installments: 6 }, 100000, "mp_1pago") ?? "", /6 cuotas.*era de 1/);
  assert.match(problemaDelPagoMp({ transaction_amount: 100000, installments: 12 }, 100000, "mp_cuotas_6") ?? "", /12 cuotas.*era de 6/);
  assert.ok(problemaDelPagoMp(null, 100000, "mp_1pago"));
});

// V.0.12.123: el motivo estaba guardado pero el pedido no lo mostraba.
test("el pedido muestra por qué hay que revisar un pago aprobado", () => {
  const guardado = (raw: unknown, medio: string) => `REVISAR: ${problemaDelPagoMp(raw, 100000, medio)}`;
  assert.equal(
    motivoDeRevision("approved", guardado({ transaction_amount: 50000.5, installments: 1 }, "mp_1pago")),
    "entraron $50.000,5 de $100.000",
  );
  assert.equal(
    motivoDeRevision("approved", guardado({ transaction_amount: 100000, installments: 6 }, "mp_1pago")),
    "pagó en 6 cuotas y el pedido era de 1",
  );
});

test("un pago aprobado sin problemas, o uno que no se aprobó, no lleva motivo", () => {
  assert.equal(motivoDeRevision("approved", "accredited"), null);
  assert.equal(motivoDeRevision("approved", null), null);
  assert.equal(motivoDeRevision("rejected", "cc_rejected_other_reason"), null);
});

// V.0.12.125: cada pedido se compara con lo que dice Mercado Pago (Damian,
// 21/12/2026: "siempre chequea contra mercadopago"). Todo inventado.
const pedido = { number: 90, total: 100000, paymentMethod: "mp_cuotas_6", createdAt: new Date("2026-12-21T13:00:00Z") };
const pago = (x: Partial<PagoMp> = {}): PagoMp => ({
  id: 1, status: "approved", external_reference: "90", transaction_amount: 100000, installments: 6,
  date_created: "2026-12-21T13:05:00Z", ...x,
});

test("sin ningun pago en Mercado Pago: sin pagar", () => {
  const c = controlarPago([], pedido);
  assert.equal(c.estado, "sin_pago");
  assert.equal(c.id, null);
});

test("un pago aprobado por el total: pagado, con su operacion y su monto", () => {
  const c = controlarPago([pago({ id: 777 })], pedido);
  assert.deepEqual([c.estado, c.id, c.monto], ["pagado", "777", 100000]);
});

test("primero lo rechazaron y despues pago: vale el aprobado, venga en el orden que venga", () => {
  const r = pago({ id: 1, status: "rejected" });
  const a = pago({ id: 2, date_created: "2026-12-21T13:09:00Z" });
  assert.equal(controlarPago([r, a], pedido).id, "2");
  assert.equal(controlarPago([a, r], pedido).estado, "pagado");
});

test("aprobado por menos plata, en mas cuotas o cobrado dos veces: a revisar", () => {
  assert.equal(controlarPago([pago({ transaction_amount: 50000 })], pedido).estado, "revisar");
  assert.equal(controlarPago([pago({ installments: 12 })], pedido).estado, "revisar");
  const dos = controlarPago([pago({ id: 1 }), pago({ id: 2 })], pedido);
  assert.equal(dos.estado, "revisar");
  assert.match(dos.texto, /2 pagos aprobados/);
});

test("en proceso, rechazado y devuelto no son un pago", () => {
  assert.equal(controlarPago([pago({ status: "in_process" })], pedido).estado, "espera");
  assert.equal(controlarPago([pago({ status: "pending" })], pedido).estado, "espera");
  assert.equal(controlarPago([pago({ status: "rejected" })], pedido).estado, "rechazado");
  assert.equal(controlarPago([pago({ status: "refunded" })], pedido).estado, "devuelto");
  assert.equal(controlarPago([pago({ status: "charged_back" })], pedido).estado, "devuelto");
});

test("no toma pagos de otro pedido, ni de uno viejo que tuvo el mismo numero", () => {
  assert.equal(controlarPago([pago({ external_reference: "9" })], pedido).estado, "sin_pago");
  assert.equal(controlarPago([pago({ external_reference: null })], pedido).estado, "sin_pago");
  assert.equal(controlarPago([pago({ date_created: "2026-10-01T10:00:00Z" })], pedido).estado, "sin_pago");
});

test("al entrar el pago se confirma, pero no vuelve atras uno que ya se esta preparando", () => {
  assert.equal(estadoAlPagar("pendiente"), "confirmado");
  // Cancelado y pago igual (con el link viejo): hay plata, hay que mirarlo.
  assert.equal(estadoAlPagar("cancelado"), "confirmado");
  assert.equal(estadoAlPagar("en_preparacion"), "en_preparacion");
  assert.equal(estadoAlPagar("en_entrega"), "en_entrega");
});

// V.0.12.127 (Damian, 22/12/2026: "figura como pagado en mercadopago y en la
// tienda no"): mientras el cliente todavia esta en Mercado Pago, el pedido no
// es "sin pagar": esta esperando el pago. Sin pagar recien a la media hora.
test("un pedido recien hecho y sin pago esta esperando el pago, no sin pagar", () => {
  const t = pedido.createdAt.getTime();
  const a2 = controlarPago([], pedido, t + 2 * 60_000);
  assert.equal(a2.estado, "esperando");
  assert.match(a2.texto, /se marca solo/);
  assert.equal(controlarPago([], pedido, t + 29 * 60_000).estado, "esperando");
  assert.equal(controlarPago([], pedido, t + 31 * 60_000).estado, "sin_pago");
});

test("recien hecho pero rechazado o ya pagado: lo dice igual", () => {
  const t = pedido.createdAt.getTime() + 2 * 60_000;
  assert.equal(controlarPago([pago({ status: "rejected" })], pedido, t).estado, "rechazado");
  assert.equal(controlarPago([pago()], pedido, t).estado, "pagado");
});

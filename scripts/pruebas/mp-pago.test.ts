// node --test scripts/pruebas/mp-pago.test.ts
// V.0.11.303: el pago de MercadoPago tiene que respetar el plan del pedido.
import { test } from "node:test";
import assert from "node:assert/strict";
import { esPedidoParaMp, problemaDelPagoMp } from "../../src/lib/mp-detalle.ts";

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

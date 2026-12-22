// El atajo "Marcar entregado" de la lista de pedidos. Damián, 22/12/2026:
// "porque figura eso de entregado confunde, los mismos están en preparación y
// después pasa a camino". En un envío solo aparece cuando ya está en camino;
// en un retiro, desde que se confirmó (para eso se hizo el atajo).
import test from "node:test";
import assert from "node:assert/strict";
import { atajoEntregado } from "../../src/lib/order.ts";

test("un envío en preparación no muestra el atajo: primero pasa a en camino", () => {
  assert.equal(atajoEntregado({ status: "en_preparacion", shipping: "envio" }), false);
  assert.equal(atajoEntregado({ status: "confirmado", shipping: "envio" }), false);
  assert.equal(atajoEntregado({ status: "en_entrega", shipping: "envio" }), true);
});

test("un retiro en el local lo muestra desde que se confirmó", () => {
  assert.equal(atajoEntregado({ status: "confirmado", shipping: "retiro" }), true);
  assert.equal(atajoEntregado({ status: "en_preparacion", shipping: "retiro" }), true);
  assert.equal(atajoEntregado({ status: "en_entrega", shipping: "retiro" }), true);
});

test("ni pendiente (sin pago confirmado), ni entregado, ni cancelado", () => {
  for (const shipping of ["envio", "retiro"]) {
    assert.equal(atajoEntregado({ status: "pendiente", shipping }), false);
    assert.equal(atajoEntregado({ status: "entregado", shipping }), false);
    assert.equal(atajoEntregado({ status: "cancelado", shipping }), false);
  }
});

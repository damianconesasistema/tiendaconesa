// El atajo "Marcar entregado" de la lista de pedidos. Damián, 22/12/2026:
// "porque figura eso de entregado confunde, los mismos están en preparación y
// después pasa a camino". En un envío solo aparece cuando ya está en camino;
// en un retiro, desde que se confirmó (para eso se hizo el atajo).
import test from "node:test";
import assert from "node:assert/strict";
import { atajoEntregado, fechaDePagoAlCambiarEstado } from "../../src/lib/order.ts";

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

// Marcar entregado no pisa la fecha del pago. Damián, 22/12/2026: "Sí,
// arreglalo". Un pedido pagado con Mercado Pago el 21 sigue diciendo "Pago
// confirmado el 21" aunque se entregue después. Solo si no tenía pago
// confirmado (un retiro que se paga en el local) se toma la entrega como pago.
test("entregar un pedido ya pagado deja la fecha del pago como estaba", () => {
  const pagado = new Date("2026-03-10T10:57:00-03:00");
  const ahora = new Date("2026-03-14T16:00:00-03:00");
  assert.equal(fechaDePagoAlCambiarEstado("entregado", pagado, ahora), undefined);
});

test("entregar un pedido sin pago confirmado toma la entrega como pago", () => {
  const ahora = new Date("2026-03-14T16:00:00-03:00");
  assert.equal(fechaDePagoAlCambiarEstado("entregado", null, ahora), ahora);
});

test("los otros estados no tocan la fecha del pago", () => {
  const ahora = new Date("2026-03-14T16:00:00-03:00");
  for (const status of ["pendiente", "confirmado", "en_preparacion", "en_entrega", "cancelado"])
    assert.equal(fechaDePagoAlCambiarEstado(status, null, ahora), undefined);
});

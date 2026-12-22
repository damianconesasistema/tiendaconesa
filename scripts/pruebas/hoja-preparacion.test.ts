// La hoja para preparar un pedido de la tienda (Damian, 21/12/2026: "hay forma
// de exportar el detalle de la venta para prepararlo"). Todo inventado.
import test from "node:test";
import assert from "node:assert/strict";
import { avisoDePago, datosDeLaVenta, renglonesParaPreparar } from "../../src/lib/hoja-preparacion-reglas.ts";
import { fechaHoraPedido } from "../../src/lib/order.ts";
import { piezasParaBuscar, skuParaMostrar } from "../../src/lib/sku.ts";

const punto = new Map([
  ["90001", { tit: "DEPOSITO DE PRUEBA", fab: "D-1" }],
  ["90002", { tit: "INODORO DE PRUEBA", fab: "I-1" }],
  ["90010", { tit: "CANILLA DE PRUEBA", fab: "C-1" }],
  ["90020", { tit: "JUEGO DE PRUEBA", combo: { piezas: [{ cod: "90001", cant: 1 }, { cod: "90010", cant: 2 }] } }],
]);
const item = (qty: number, title: string, p: { sku?: string | null; itemId: string; codigoSistema?: string | null }) => {
  const product = { sku: null, codigoSistema: null, ...p };
  return { qty, title, sku: skuParaMostrar(product), piezas: piezasParaBuscar(product), product };
};

test("un articulo suelto lleva cantidad, SKU, titulo y el codigo de fabrica de Punto", () => {
  const [r] = renglonesParaPreparar([item(3, "Canilla web", { sku: "90010", itemId: "MAN-AAAA-1" })], punto);
  assert.deepEqual(r, { cant: 3, sku: "90010", titulo: "Canilla web", fab: "C-1", piezas: [], importe: null });
});

test("el combo se abre en sus piezas, por la cantidad vendida", () => {
  const [r] = renglonesParaPreparar([item(2, "Combo", { sku: "COMBO-PRU-90001-90002", itemId: "90001+90002" })], punto);
  assert.equal(r.sku, "90001 + 90002");
  assert.deepEqual(r.piezas, [
    { cant: 2, cod: "90001", titulo: "DEPOSITO DE PRUEBA", fab: "D-1" },
    { cant: 2, cod: "90002", titulo: "INODORO DE PRUEBA", fab: "I-1" },
  ]);
});

test("el combo con los codigos corregidos en el SKU se abre con esos", () => {
  const [r] = renglonesParaPreparar([item(1, "Combo", { sku: "90001+90010", itemId: "90001+77777" })], punto);
  assert.equal(r.sku, "90001 + 90010");
  assert.deepEqual(r.piezas.map((p) => [p.cod, p.titulo]), [["90001", "DEPOSITO DE PRUEBA"], ["90010", "CANILLA DE PRUEBA"]]);
});

test("una pieza que no esta en Punto se avisa, no se calla", () => {
  const [r] = renglonesParaPreparar([item(1, "Combo", { itemId: "90001+77777" })], punto);
  assert.deepEqual(r.piezas[1], { cant: 1, cod: "77777", titulo: null, fab: null });
});

test("la misma pieza dos veces en el combo suma", () => {
  const [r] = renglonesParaPreparar([item(1, "Combo", { itemId: "90001+90001" })], punto);
  assert.deepEqual(r.piezas.map((p) => [p.cod, p.cant]), [["90001", 2]]);
});

test("un combo armado en Punto tambien se abre", () => {
  const [r] = renglonesParaPreparar([item(2, "Juego", { itemId: "90020" })], punto);
  assert.deepEqual(r.piezas.map((p) => [p.cod, p.cant]), [["90001", 2], ["90010", 4]]);
});

const pedido = { status: "pendiente", paidAt: null as Date | null, mpStatus: null as string | null, paywayStatus: null as string | null };
test("dice si esta pago o no", () => {
  assert.equal(avisoDePago({ ...pedido, paidAt: new Date(), mpStatus: "approved" }).tono, "ok");
  assert.equal(avisoDePago({ ...pedido, paywayStatus: "approved" }).tono, "ok");
  assert.equal(avisoDePago(pedido).tono, "ojo");
});
test("aprobado por Mercado Pago pero sin confirmar (falto plata o cuotas): a revisar", () => {
  const a = avisoDePago({ ...pedido, mpStatus: "approved" });
  assert.equal(a.tono, "ojo");
  assert.match(a.texto, /REVISAR/);
});
test("cancelado o devuelto: no preparar, aunque se haya pagado", () => {
  assert.equal(avisoDePago({ ...pedido, status: "cancelado", paidAt: new Date() }).tono, "mal");
  assert.equal(avisoDePago({ ...pedido, paidAt: new Date(), mpStatus: "refunded" }).tono, "mal");
  assert.equal(avisoDePago({ ...pedido, paidAt: new Date(), mpStatus: "charged_back" }).tono, "mal");
});

// Damián, 22/12/2026, sobre la nota de pedido: "los datos del comprador,
// además de quién recibe. Quiero que estén todos los datos de la venta".
const venta = {
  customer: { firstName: "Ana", lastName: "Prueba", dni: "30111222", phone: "11 5555-0000", email: "ana@example.com" },
  // El nombre del medio sale de nombreMedioDePago (mp-detalle.ts), como en el panel.
  medio: "MercadoPago · 6 cuotas",
  shipping: "envio",
  envioGratis: true,
  subtotal: 300000,
  shippingCost: 0,
  surcharge: 0,
  total: 300000,
  paidAt: new Date("2026-12-21T13:57:00Z"),
  mpPaymentId: "123",
  paywayCardBrand: null,
  paywayCardLast4: null,
  paywayCardInstallments: null,
  paywayAuthCode: null,
};

test("la nota de pedido trae todos los datos de quien compró, aunque reciba otro", () => {
  assert.deepEqual(datosDeLaVenta(venta, null).compro, {
    nombre: "Ana Prueba",
    dni: "30111222",
    telefono: "11 5555-0000",
    email: "ana@example.com",
  });
});

test("el pago: medio, tarjeta, cuotas, titular, operación y cuándo se confirmó", () => {
  const mp = { tipo: "credit_card", metodo: "visa", ultimos4: "0000", cuotas: 6, titular: "ANA PRUEBA", pagado: 300000, idOperacion: "123" };
  assert.deepEqual(datosDeLaVenta(venta, mp).pago, [
    "MercadoPago · 6 cuotas",
    "Tarjeta de crédito · VISA ···· 0000 · 6 cuotas",
    "Titular: ANA PRUEBA",
    "Operación de Mercado Pago: 123",
    `Pago confirmado el ${fechaHoraPedido(venta.paidAt)}`,
  ]);
  assert.deepEqual(datosDeLaVenta({ ...venta, medio: "Transferencia · a coordinar", mpPaymentId: null, paidAt: null }, null).pago, [
    "Transferencia · a coordinar",
    "Pago sin confirmar",
  ]);
});

test("los montos: subtotal, envío, recargo si hay, y total", () => {
  assert.deepEqual(datosDeLaVenta(venta, null).totales, [
    { titulo: "Subtotal", monto: "$ 300.000" },
    { titulo: "Envío", monto: "Gratis" },
    { titulo: "Total", monto: "$ 300.000" },
  ]);
  // El recargo de la forma de pago ya está en el precio de cada artículo
  // (checkout/actions.ts): no se suma aparte, se dice en el pago.
  const conRecargo = datosDeLaVenta({ ...venta, shipping: "retiro", envioGratis: false, surcharge: 15000 }, null);
  assert.deepEqual(conRecargo.totales, [
    { titulo: "Subtotal", monto: "$ 300.000" },
    { titulo: "Retira en el local", monto: "Sin cargo" },
    { titulo: "Total", monto: "$ 300.000" },
  ]);
  assert.ok(conRecargo.pago.includes("Recargo por la forma de pago, ya incluido en los precios: $ 15.000"));
  assert.deepEqual(datosDeLaVenta({ ...venta, envioGratis: false }, null).totales[1], { titulo: "Envío", monto: "A coordinar" });
  assert.deepEqual(datosDeLaVenta({ ...venta, envioGratis: false, shippingCost: 9000 }, null).totales[1], {
    titulo: "Envío",
    monto: "$ 9.000",
  });
});

test("cada artículo lleva su importe (precio por cantidad)", () => {
  const [r] = renglonesParaPreparar([{ ...item(3, "Canilla web", { sku: "90010", itemId: "MAN-AAAA-1" }), price: 1000 }], punto);
  assert.equal(r.importe, 3000);
  const [sin] = renglonesParaPreparar([item(1, "Canilla web", { sku: "90010", itemId: "MAN-AAAA-1" })], punto);
  assert.equal(sin.importe, null);
});

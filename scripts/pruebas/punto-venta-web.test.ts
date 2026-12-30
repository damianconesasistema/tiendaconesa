// node --test scripts/pruebas/punto-venta-web.test.ts
// Las ventas de la tienda web entran solas en CONESA SRL (V.0.12.192).
// Todo inventado: ni pedidos ni precios de verdad.
import { test } from "node:test";
import assert from "node:assert/strict";
import { codigoWeb, comisionWeb, deAntes, firmaWeb, queHacer, QUIEN_WEB, renglonesWeb, sumaWeb } from "../../src/lib/punto-venta-web-reglas.ts";
import { costoDeCodigo, costoDePunto } from "../../src/lib/punto-precio-reglas.ts";

const DESDE = new Date("2026-12-29T03:00:00Z");
const pedido = (x: object = {}) => ({
  status: "confirmado", paidAt: new Date("2026-12-30T15:00:00Z"), paymentMethod: "mp_1pago", mpStatus: "approved", sucursal: "bsas", ...x,
});
const doc = (x: object = {}) => ({ eliminado: false, eliminadoPor: null, firma: "F", ...x });

test("la venta entra cuando Mercado Pago aprueba el pago, una sola vez", () => {
  assert.equal(queHacer(pedido(), null, "F", DESDE), "crear");
  assert.equal(queHacer(pedido({ paymentMethod: "mp_cuotas_6", sucursal: null }), null, "F", DESDE), "crear");
  assert.equal(queHacer(pedido(), doc(), "F", DESDE), null);
});

test("lo que no está cobrado por Mercado Pago no entra", () => {
  for (const x of [
    { paidAt: null }, { mpStatus: "pending" }, { mpStatus: null }, { status: "cancelado" }, { mpStatus: "refunded" },
    { paymentMethod: "whatsapp" }, { paymentMethod: "efectivo_local" }, { sucursal: "traslasierra" },
  ])
    assert.equal(queHacer(pedido(x), null, "F", DESDE), null, JSON.stringify(x));
});

test("las de antes no se cargan", () => {
  assert.equal(queHacer(pedido({ paidAt: new Date("2026-12-28T20:00:00Z") }), null, "F", DESDE), null);
});

// V.0.12.194: "Sí, cargalos" (los pagados antes de que entraran solas).
test("las de antes que pidió cargar entran, aunque el medio sea del formato viejo", () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(deAntes), [true, false, true, true, false]);
  const viejo = { deAntes: true, paidAt: new Date("2026-10-16T01:00:00Z"), paymentMethod: "mercadopago", sucursal: null };
  assert.equal(queHacer(pedido(viejo), null, "F", DESDE), "crear");
  assert.equal(queHacer(pedido({ ...viejo, sucursal: "traslasierra" }), null, "F", DESDE), "crear");
  assert.equal(queHacer(pedido(viejo), doc(), "F", DESDE), null);
});

test("las de antes, solo si Mercado Pago las aprobó; la que eliminó una persona no vuelve", () => {
  for (const x of [{ mpStatus: "pending" }, { mpStatus: null }, { mpStatus: "refunded" }, { paidAt: null }, { status: "cancelado" }])
    assert.equal(queHacer(pedido({ deAntes: true, ...x }), null, "F", DESDE), null, JSON.stringify(x));
  assert.equal(queHacer(pedido({ deAntes: true }), doc({ eliminado: true, eliminadoPor: "damian" }), "F", DESDE), null);
  assert.equal(queHacer(pedido({ deAntes: true, status: "cancelado" }), doc(), "F", DESDE), "deshacer");
});

test("cancelada, devuelta o borrada: se deshace sola", () => {
  for (const x of [{ status: "cancelado" }, { mpStatus: "refunded" }, { mpStatus: "charged_back" }, { mpStatus: "cancelled" }])
    assert.equal(queHacer(pedido(x), doc(), "F", DESDE), "deshacer", JSON.stringify(x));
  assert.equal(queHacer(null, doc(), "F", DESDE), "deshacer");
  assert.equal(queHacer(null, doc({ eliminado: true, eliminadoPor: QUIEN_WEB }), "F", DESDE), null);
  // Un reclamo abierto no es una devolución.
  assert.equal(queHacer(pedido({ mpStatus: "in_mediation" }), doc(), "F", DESDE), null);
});

test("si se cancela por error y vuelve, vuelve la venta; la que eliminó una persona no", () => {
  assert.equal(queHacer(pedido(), doc({ eliminado: true, eliminadoPor: QUIEN_WEB }), "F", DESDE), "rehacer");
  assert.equal(queHacer(pedido(), doc({ eliminado: true, eliminadoPor: "damian" }), "F", DESDE), null);
});

test("si cambia un artículo del pedido, cambia la venta", () => {
  const p = { subtotal: 300, shippingCost: 0, surcharge: 0, total: 300 };
  const a = [{ productId: "p1", skuManual: null, title: "Canilla", price: 100, qty: 3 }];
  const f = firmaWeb(p, a);
  assert.equal(firmaWeb(p, [{ ...a[0] }]), f);
  assert.notEqual(firmaWeb(p, [{ ...a[0], productId: "p2" }]), f);
  assert.notEqual(firmaWeb(p, [{ ...a[0], skuManual: "77" }]), f);
  assert.notEqual(firmaWeb({ ...p, total: 310 }, a), f);
  assert.equal(queHacer(pedido(), doc(), "OTRA", DESDE), "cambiar");
  assert.equal(queHacer(pedido({ status: "cancelado" }), doc(), "OTRA", DESDE), "deshacer");
});

test("el código es el de Punto; el combo, el de sus piezas", () => {
  const hay = (c: string) => ["10", "20", "30"].includes(c);
  const p = { itemId: "MARCA-10", sku: null, codigoSistema: null };
  assert.equal(codigoWeb({ skuManual: null, piezas: null, product: p }, hay), "10");
  assert.equal(codigoWeb({ skuManual: null, piezas: null, product: { ...p, codigoSistema: "20" } }, hay), "20");
  assert.equal(codigoWeb({ skuManual: null, piezas: ["10", "30"], product: { ...p, itemId: "10+30" } }, hay), "10+30");
  // Escrito a mano al cambiarlo: el que se escribió, no el de la ficha.
  assert.equal(codigoWeb({ skuManual: "10 + 20", piezas: null, product: p }, hay), "10+20");
  assert.equal(codigoWeb({ skuManual: "", piezas: null, product: p }, hay), "WEB");
  assert.equal(codigoWeb({ skuManual: null, piezas: null, product: { ...p, itemId: "X-99", sku: "ABC" } }, hay), "ABC");
});

const item = (x: object = {}) => ({ cod: "10", tit: "Canilla inventada", price: 1000, qty: 2, iva: 21, costo: 600, ...x });

test("en un pago: lo vendido es lo cobrado", () => {
  const r = renglonesWeb({ subtotal: 2000, shippingCost: 0, surcharge: 0, total: 2000 }, [item()]);
  assert.deepEqual(r, [{ cod: "10", tit: "Canilla inventada", cant: 2, contado: 1000, unPago: 1000, costo: 600, iva: 21 }]);
  assert.deepEqual(sumaWeb(r, 2000), { bruto: 2000, descuento: 0, recargo: 1 });
});

test("en cuotas: el recargo no cuenta como ganancia", () => {
  const r = renglonesWeb({ subtotal: 2400, shippingCost: 0, surcharge: 400, total: 2400 }, [item({ price: 1200 })]);
  assert.equal(r[0].contado, 1000);
  assert.deepEqual(sumaWeb(r, 2400), { bruto: 2000, descuento: 0, recargo: 1.2 });
});

test("el envío cobrado va en su renglón y no deja ganancia", () => {
  const r = renglonesWeb({ subtotal: 2000, shippingCost: 500, surcharge: 0, total: 2500 }, [item()]);
  assert.equal(r.length, 2);
  assert.equal(r[1].tit, "Envío");
  assert.equal(r[1].contado, 500);
  assert.equal(r[1].costo, 500);
  assert.deepEqual(sumaWeb(r, 2500), { bruto: 2500, descuento: 0, recargo: 1 });
});

test("si cobró de menos, la diferencia es un descuento", () => {
  const r = renglonesWeb({ subtotal: 2000, shippingCost: 0, surcharge: 0, total: 1900 }, [item()]);
  assert.deepEqual(sumaWeb(r, 1900), { bruto: 2000, descuento: 100, recargo: 1 });
});

test("sin costo conocido no inventa ganancia; al cambiar, el costo de antes queda", () => {
  const p = { subtotal: 2000, shippingCost: 0, surcharge: 0, total: 2000 };
  assert.equal(renglonesWeb(p, [item({ costo: null })])[0].costo, 1000);
  assert.equal(renglonesWeb(p, [item({ costo: 700 })], [{ cod: "10", costo: 600 }])[0].costo, 600);
  assert.equal(renglonesWeb(p, [item({ cod: "20", costo: 700 })], [{ cod: "10", costo: 600 }])[0].costo, 700);
});

test("la comisión es lo que Mercado Pago no deja en la cuenta", () => {
  assert.equal(comisionWeb({ pagado: 1000, neto: 935.5, comision: 60 }), 64.5);
  assert.equal(comisionWeb({ pagado: 1000, comision: 60.123 }), 60.12);
  assert.equal(comisionWeb({ pagado: 1000 }), 0);
  assert.equal(comisionWeb({ pagado: 1000, neto: 0 }), 0);
  assert.equal(comisionWeb({ pagado: 1000, neto: 1000 }), 0);
  assert.equal(comisionWeb(null), 0);
});

const ctx = { blue: 1655, bna: 1550, formador: 1600, fletePct: () => 0 };
test("el costo con IVA de un artículo, en el servidor", () => {
  assert.equal(costoDePunto({ cod: "D", lista: 100000, dtos: [40], recs: [], lista1: 90000, lista2: 110000, iva: 21, otroCosto: 7260 }, ctx), 79860);
  assert.equal(costoDePunto({ cod: "F", lista1: 100000, lista2: 125000, iva: 21, flete: 4000 }, ctx), 84840);
});

test("el costo de un combo es el de sus piezas", () => {
  const m = new Map([
    ["10", { cod: "10", lista1: 1250, lista2: 2000 }],
    ["20", { cod: "20", lista1: 2500, lista2: 4000 }],
    ["C1", { cod: "C1", combo: { piezas: [{ cod: "10", cant: 2 }, { cod: "20", cant: 1 }] } }],
  ]);
  assert.equal(costoDeCodigo("10", m, ctx), 1000);
  assert.equal(costoDeCodigo("10+20", m, ctx), 3000);
  assert.equal(costoDeCodigo("C1", m, ctx), 4000);
  assert.equal(costoDeCodigo("10+99", m, ctx), null);
  assert.equal(costoDeCodigo("99", m, ctx), null);
});

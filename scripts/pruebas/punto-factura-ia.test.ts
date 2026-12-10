// node --test scripts/pruebas/punto-factura-ia.test.ts
// La cabecera de una factura de compra leída con la IA (V.0.12.55): el
// número, los dos CUIT y los descuentos que valen para toda la factura.
// Los CUIT de acá son de prueba: tienen el dígito verificador bien, nada más.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cuitValido, diaDeIA, facturaDeIA, montoDeIA, numeroComprobante } from "../../src/lib/punto-factura-ia.ts";

test("CUIT: once números con el verificador bien; si no, vacío", () => {
  assert.equal(cuitValido("30-12345678-1"), "30123456781");
  assert.equal(cuitValido("20 11111111 2"), "20111111112");
  assert.equal(cuitValido("30-12345678-2"), "");
  assert.equal(cuitValido("30-1234567-1"), "");
  assert.equal(cuitValido(30123456781), "30123456781");
  assert.equal(cuitValido(null), "");
});

test("número de comprobante: punto de venta y número, con los ceros", () => {
  assert.equal(numeroComprobante("0003-00001234"), "0003-00001234");
  assert.equal(numeroComprobante("3 - 1234"), "0003-00001234");
  assert.equal(numeroComprobante("00012-00000077"), "00012-00000077");
  assert.equal(numeroComprobante("Nº 0003-00001234"), "0003-00001234");
  assert.equal(numeroComprobante("1234"), "");
  assert.equal(numeroComprobante(""), "");
});

test("la factura: lo que vale se queda, lo inventado o roto se va", () => {
  const f = facturaDeIA({
    numero: "0003-00001234",
    cuit_emisor: "30-12345678-1",
    cuit_cliente: "20-11111111-2",
    descuentos: [
      { detalle: "Descuento del 10% por Condición de Pago Contado Efectivo", porcentaje: "10" },
      { detalle: "Descuento del 3% por Retiro de fábrica", porcentaje: "3,00" },
      { detalle: "Cualquier cosa", porcentaje: "150" },
      { detalle: "Sin número", porcentaje: "" },
    ],
  });
  assert.deepEqual(f, {
    numero: "0003-00001234",
    cuitEmisor: "30123456781",
    cuitCliente: "20111111112",
    descuentos: [
      { detalle: "Descuento del 10% por Condición de Pago Contado Efectivo", pct: 10 },
      { detalle: "Descuento del 3% por Retiro de fábrica", pct: 3 },
    ],
  });
});

test("el porcentaje que falta se saca del detalle", () => {
  const f = facturaDeIA({ descuentos: [{ detalle: "Bonificación 12,5 % pronto pago" }] });
  assert.deepEqual(f && f.descuentos, [{ detalle: "Bonificación 12,5 % pronto pago", pct: 12.5 }]);
});

test("sin nada que sirva no hay factura (una lista de precios, un presupuesto)", () => {
  assert.equal(facturaDeIA(undefined), null);
  assert.equal(facturaDeIA({}), null);
  assert.equal(facturaDeIA({ numero: "", cuit_emisor: "123", descuentos: [] }), null);
  assert.equal(facturaDeIA("factura"), null);
});

test("el emisor y el cliente no pueden ser el mismo CUIT", () => {
  const f = facturaDeIA({ cuit_emisor: "30-12345678-1", cuit_cliente: "30-12345678-1" });
  assert.deepEqual(f, { cuitEmisor: "30123456781", descuentos: [] });
});

test("como mucho seis descuentos, y el detalle corto", () => {
  const muchos = Array.from({ length: 9 }, (_, i) => ({ detalle: "D".repeat(300), porcentaje: String(i + 1) }));
  const f = facturaDeIA({ descuentos: muchos });
  assert.equal(f && f.descuentos.length, 6);
  assert.equal(f && f.descuentos[0].detalle.length, 120);
});

// V.0.12.74: la cabecera completa, para subir la factura en la ficha del proveedor.
test("montos de la IA: con punto o con coma, con $ o sin", () => {
  assert.equal(montoDeIA("1234.56"), 1234.56);
  assert.equal(montoDeIA("1.234.567,89"), 1234567.89);
  assert.equal(montoDeIA("$ 1,234,567.89"), 1234567.89);
  assert.equal(montoDeIA("15000"), 15000);
  assert.equal(montoDeIA(321.5), 321.5);
  assert.ok(Number.isNaN(montoDeIA("")));
  assert.ok(Number.isNaN(montoDeIA("abc")));
});

test("fechas de la IA: AAAA-MM-DD o DD/MM/AAAA, si existen", () => {
  assert.equal(diaDeIA("2026-12-05"), "2026-12-05");
  assert.equal(diaDeIA("05/12/2026"), "2026-12-05");
  assert.equal(diaDeIA("5-12-26"), "2026-12-05");
  assert.equal(diaDeIA("31/02/2026"), "");
  assert.equal(diaDeIA("mañana"), "");
});

test("la cabecera completa: tipo, fechas, neto, IVA, total y descuento por pago", () => {
  const f = facturaDeIA({ numero: "4-9427", tipo: "a", fecha: "05/12/2026", vence: "2026-12-20",
    neto: "100.000,00", iva: "21000", total: "121.000,00", dto_pago: "5" });
  assert.deepEqual(f, { numero: "0004-00009427", tipo: "A", fecha: "2026-12-05", vence: "2026-12-20",
    neto: 100000, iva: 21000, total: 121000, dtoPago: 5, descuentos: [] });
});

test("lo que no cierra no está: tipo raro, montos negativos, descuento de 100", () => {
  const f = facturaDeIA({ numero: "1-1", tipo: "Z", total: "-5", neto: "x", dto_pago: "100" });
  assert.deepEqual(f, { numero: "0001-00000001", descuentos: [] });
});

test("solo con el total ya es una factura", () => {
  assert.deepEqual(facturaDeIA({ total: "50000" }), { total: 50000, descuentos: [] });
});

test("montos sin centavos como en el papel: 121.000 son ciento veintiún mil", () => {
  assert.equal(montoDeIA("121.000"), 121000);
  assert.equal(montoDeIA("$ 121.000"), 121000);
  assert.equal(montoDeIA("1,234"), 1234);
  assert.equal(montoDeIA("121000.00"), 121000);
  assert.equal(montoDeIA("1234.5"), 1234.5);
  assert.equal(montoDeIA("12.50"), 12.5);
  assert.equal(montoDeIA("0,50"), 0.5);
});

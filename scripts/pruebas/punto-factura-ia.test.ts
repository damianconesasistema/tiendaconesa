// node --test scripts/pruebas/punto-factura-ia.test.ts
// La cabecera de una factura de compra leída con la IA (V.0.12.55): el
// número, los dos CUIT y los descuentos que valen para toda la factura.
// Los CUIT de acá son de prueba: tienen el dígito verificador bien, nada más.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cuitValido, facturaDeIA, numeroComprobante } from "../../src/lib/punto-factura-ia.ts";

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

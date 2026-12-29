import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { conceptoPago } from "../../src/lib/punto-cuentas-reglas.ts";

// V.0.12.169. Damián: "fijate de poner todo en minúscula siempre y si hay un
// error ortográfico arreglalo"; los conceptos de los pagos: "Sí, pasalos".
test("un concepto en mayúsculas queda en minúscula y con sus tildes", () => {
  assert.equal(conceptoPago("CARGA DE MATAFUEGO"), "Carga de matafuego");
  assert.equal(conceptoPago("PRESTAMO FINANCIERO"), "Préstamo financiero");
  assert.equal(conceptoPago("REFINANCIACION DE TARJETAS"), "Refinanciación de tarjetas");
  assert.equal(conceptoPago("PERIODO ENERO"), "Período enero");
  assert.equal(conceptoPago("LUZ E INTERNET, PAGO A CUENTA"), "Luz e internet, pago a cuenta");
  assert.equal(conceptoPago("factura 645"), "Factura 645");
  assert.equal(conceptoPago("CREDIDTO"), "Crédito");
});

test("los nombres quedan con mayúscula, y las siglas como están", () => {
  assert.equal(conceptoPago("CREDITO BANCO INVENTADO"), "Crédito banco Inventado");
  assert.equal(conceptoPago("AGUINALDO FULANA"), "Aguinaldo Fulana");
  assert.equal(conceptoPago("OSDE MENGANO"), "OSDE Mengano");
  assert.equal(conceptoPago("CAÑOS PVC FV"), "Caños PVC FV");
  assert.equal(conceptoPago("Alquiler de Juan Pérez"), "Alquiler de Juan Pérez");
  assert.equal(conceptoPago("PAGO CON ECHEQ N° 4512"), "Pago con eCheq N° 4512");
});

test("el número y la letra de la factura no se tocan", () => {
  assert.equal(conceptoPago("FACTURA A 0004-00009427"), "Factura A 0004-00009427");
  assert.equal(conceptoPago("Factura C 0002-00000777"), "Factura C 0002-00000777");
  assert.equal(conceptoPago("FACTURAS 7500/7580/4806/145"), "Facturas 7500/7580/4806/145");
  assert.equal(conceptoPago("FACTURA A"), "Factura A");
  assert.equal(conceptoPago("4TO VENCIMIENTO"), "4to vencimiento");
});

test("lo que arma Punto queda igual, y pasarlo dos veces no cambia nada", () => {
  for (const c of ["", "Sueldo de la semana", "Sueldo de diciembre", "Factura B 0001-00000012", "Carga de matafuego", "Crédito banco Inventado", "Pago con eCheq N° 4512", "OSDE Mengano", "Caños PVC FV"])
    assert.equal(conceptoPago(c), c);
});

test("así se lee de la agenda y así se guarda", () => {
  const lee = (p: string) => readFileSync(new URL(`../../src/lib/${p}`, import.meta.url), "utf8");
  const pagos = lee("punto-pagos.ts");
  assert.doesNotMatch(pagos, /concepto: (p|c|este|antes)\.concepto,/);
  assert.ok((pagos.match(/concepto: conceptoPago\(/g) ?? []).length >= 6);
  assert.match(lee("punto-facturas-prv.ts"), /concepto: conceptoPago\(p\.concepto\)/);
});

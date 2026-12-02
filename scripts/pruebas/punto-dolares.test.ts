// node --test scripts/pruebas/punto-dolares.test.ts
// Cobro en dólares en efectivo (V.0.12.25). Damián, 2/12/2026: "que aparezca
// la opción de dólares, tildarlo, y que me tome el tipo de cambio Banco Nación
// venta [...] que quede a cuánto lo tomo en el momento y que haga la
// conversión para saber cuántos dólares son, y la diferencia se da en pesos,
// el vuelto, y que quede asentado". Los montos son inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cuentaCierreUsd, limpiarPagoDolares } from "../../src/lib/punto-dolares.ts";

test("limpiarPagoDolares: sin dólares no hay nada", () => {
  assert.equal(limpiarPagoDolares(undefined, 1000, 1640), null);
  assert.equal(limpiarPagoDolares(null, 1000, 1640), null);
});

test("limpiarPagoDolares: paga en dólares al BNA venta y el vuelto es en pesos", () => {
  // $ 163.819,33 con US$ 100 a $ 1.640: entran $ 164.000, vuelto $ 180,67.
  const r = limpiarPagoDolares({ usd: 100, cotizacion: 1640, pesos: 0 }, 163819.33, 1640);
  assert.deepEqual(r, { dolares: { usd: 100, cotizacion: 1640, fuente: "BNA venta", enPesos: 164000, pesos: 0, vuelto: 180.67 } });
});

test("limpiarPagoDolares: una parte en dólares y el resto en pesos", () => {
  const r = limpiarPagoDolares({ usd: 50, cotizacion: 1640, pesos: 100000 }, 180000, 1640);
  assert.deepEqual(r, { dolares: { usd: 50, cotizacion: 1640, fuente: "BNA venta", enPesos: 82000, pesos: 100000, vuelto: 2000 } });
});

test("limpiarPagoDolares: si no alcanza, dice cuánto falta", () => {
  assert.deepEqual(limpiarPagoDolares({ usd: 50, cotizacion: 1640, pesos: 0 }, 100000, 1640),
    { error: "No alcanza: faltan $ 18.000,00." });
});

test("limpiarPagoDolares: la cotización tiene que ser la del BNA venta de ahora", () => {
  assert.deepEqual(limpiarPagoDolares({ usd: 100, cotizacion: 2000, pesos: 0 }, 1000, 1640),
    { error: "La cotización cambió: el BNA venta está en $ 1.640,00. Volvé a cobrar." });
  // Sin cotización del servidor (no se pudo leer), se acepta la de la pantalla.
  assert.ok("dolares" in (limpiarPagoDolares({ usd: 1, cotizacion: 1700, pesos: 0 }, 1000, null) ?? {}));
});

test("limpiarPagoDolares: datos que no sirven", () => {
  assert.deepEqual(limpiarPagoDolares({ usd: 0, cotizacion: 1640 }, 1000, 1640), { error: "Poné cuántos dólares paga." });
  assert.deepEqual(limpiarPagoDolares({ usd: "x", cotizacion: 1640 }, 1000, 1640), { error: "Poné cuántos dólares paga." });
  assert.deepEqual(limpiarPagoDolares({ usd: 10, cotizacion: 0 }, 1000, 1640), { error: "Falta la cotización del dólar." });
  assert.deepEqual(limpiarPagoDolares({ usd: 10, cotizacion: 1640, pesos: -5 }, 1000, 1640), { error: "Lo que paga en pesos no es un monto." });
});

test("cuentaCierreUsd: lo que tendría que haber, la diferencia y lo que queda", () => {
  assert.deepEqual(cuentaCierreUsd({ apertura: 200, ventas: 150, contado: 340, retiro: 300 }), { esperado: 350, diferencia: -10, queda: 40 });
  assert.deepEqual(cuentaCierreUsd({ apertura: 0, ventas: 0, contado: 0, retiro: 0 }), { esperado: 0, diferencia: 0, queda: 0 });
  assert.deepEqual(cuentaCierreUsd({ apertura: 0, ventas: 100, contado: 100, retiro: 120 }), { error: "No se pueden retirar más dólares de los que se contaron." });
  assert.deepEqual(cuentaCierreUsd({ apertura: 0, ventas: 0, contado: -1, retiro: 0 }), { error: "Los dólares contados no son un número válido." });
});

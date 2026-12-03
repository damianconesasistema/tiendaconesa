// node --test scripts/pruebas/punto-redondeo.test.ts
// El total, al peso (V.0.12.29). Damián, 3/12/2026: "necesito que el total
// siempre redondee para abajo si es por debajo de 0,50 centavos, y si es más
// arriba que suba para arriba el total".
import { test } from "node:test";
import assert from "node:assert/strict";
import { limpiarRedondeo, redondearAlPeso } from "../../src/lib/punto-redondeo.ts";

test("redondearAlPeso: menos de 50 centavos baja, 50 o más sube", () => {
  assert.equal(redondearAlPeso(475.05), 475);
  assert.equal(redondearAlPeso(475.49), 475);
  assert.equal(redondearAlPeso(475.5), 476);
  assert.equal(redondearAlPeso(475.99), 476);
  assert.equal(redondearAlPeso(475), 475);
  assert.equal(redondearAlPeso(0.49), 0);
  // Los centavos que salen de multiplicar no engañan (0,1 + 0,2...).
  assert.equal(redondearAlPeso(163819.33 + 0.17), 163820);
});

test("limpiarRedondeo: lo que redondeó, entre −0,50 y 0,50", () => {
  assert.equal(limpiarRedondeo(-0.05), -0.05);
  assert.equal(limpiarRedondeo(0.5), 0.5);
  assert.equal(limpiarRedondeo(undefined), 0);
  assert.equal(limpiarRedondeo("x"), 0);
  assert.equal(limpiarRedondeo(0.51), 0);
  assert.equal(limpiarRedondeo(-3), 0);
});

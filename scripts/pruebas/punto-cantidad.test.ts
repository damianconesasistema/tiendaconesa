// node --test scripts/pruebas/punto-cantidad.test.ts
// Cantidades con decimales (V.0.12.26). Damián, 3/12/2026: "en la pantalla de
// venta los vendedores necesitan vender en fracciones, es decir 1 caño poner
// 0.5 en cantidad y debería poner la mitad del valor".
import { test } from "node:test";
import assert from "node:assert/strict";
import { cantidadDe } from "../../src/lib/punto-cantidad.ts";

test("cantidadDe: enteras y con decimales, hasta 3", () => {
  assert.equal(cantidadDe(1), 1);
  assert.equal(cantidadDe(0.5), 0.5);
  assert.equal(cantidadDe(2.25), 2.25);
  assert.equal(cantidadDe(0.3333), 0.333);
  assert.equal(cantidadDe("1.5"), 1.5);
});

test("cantidadDe: lo que no es una cantidad", () => {
  for (const v of [0, -1, Number.NaN, "x", null, undefined, 0.0001, 1_000_001]) assert.equal(cantidadDe(v), null, String(v));
});

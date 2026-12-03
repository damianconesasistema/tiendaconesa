// node --test scripts/pruebas/punto-depositos.test.ts
// V.0.12.45. Damián, 3/12/2026: "los que tienen de sucursales CONESA SRL y
// SANITARIOS CNC, solo ven depósito Buenos Aires y venden depósito Buenos
// Aires".
import { test } from "node:test";
import assert from "node:assert/strict";
import { depositoDeVenta } from "../../src/lib/punto-depositos.ts";

test("CONESA SRL y SANITARIOS CNC venden siempre del depósito de Buenos Aires", () => {
  assert.deepEqual(depositoDeVenta("srl", "TS", true), { deposito: "BA", traida: false });
  assert.deepEqual(depositoDeVenta("cnc", "TS", true), { deposito: "BA", traida: false });
  assert.deepEqual(depositoDeVenta("cnc", "", false), { deposito: "BA", traida: false });
  assert.deepEqual(depositoDeVenta("srl", "BA", false), { deposito: "BA", traida: false });
});

test("Traslasierra sigue como estaba: lo suyo o lo de Buenos Aires que le llevan", () => {
  assert.deepEqual(depositoDeVenta("tsl", "TS", false), { deposito: "TS", traida: false });
  assert.deepEqual(depositoDeVenta("tsl", "BA", true), { deposito: "BA", traida: true });
});

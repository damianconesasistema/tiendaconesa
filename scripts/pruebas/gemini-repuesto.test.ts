// node --test scripts/pruebas/gemini-repuesto.test.ts
// V.0.12.63: cuando el modelo de Google contesta "saturado" (503), la lectura
// del comprobante prueba con otro modelo en vez de rendirse.
import { test } from "node:test";
import assert from "node:assert/strict";
import { modelosDeRepuesto, ordenDeModelos, pideOtroModelo, topeDeIntento } from "../../src/lib/gemini-repuesto.ts";

const LISTA = [
  { name: "models/gemini-3.5-flash", supportedGenerationMethods: ["generateContent"] },
  { name: "models/gemini-3.5-flash-lite", supportedGenerationMethods: ["generateContent"] },
  { name: "models/gemini-3.0-flash", supportedGenerationMethods: ["generateContent"] },
  { name: "models/gemini-3.0-flash-lite", supportedGenerationMethods: ["generateContent"] },
  { name: "models/gemini-3.5-pro", supportedGenerationMethods: ["generateContent"] },
  { name: "models/gemini-3.6-flash-preview", supportedGenerationMethods: ["generateContent"] },
  { name: "models/gemini-3.5-flash-image", supportedGenerationMethods: ["generateContent"] },
  { name: "models/gemini-3.5-flash-tts", supportedGenerationMethods: ["generateContent"] },
  { name: "models/text-embedding-9", supportedGenerationMethods: ["embedContent"] },
  { name: "models/gemini-3.9-flash", supportedGenerationMethods: ["countTokens"] },
];

test("modelosDeRepuesto da un flash y un flash-lite distintos del que falló", () => {
  assert.deepEqual(modelosDeRepuesto(LISTA, "gemini-3.5-flash"), ["gemini-3.0-flash", "gemini-3.5-flash-lite"]);
  assert.deepEqual(modelosDeRepuesto(LISTA, "gemini-3.5-flash-lite"), ["gemini-3.5-flash", "gemini-3.0-flash-lite"]);
});

test("modelosDeRepuesto no propone los que no leen comprobantes", () => {
  const r = modelosDeRepuesto(LISTA, "gemini-3.5-flash");
  for (const m of r) assert.match(m, /^gemini-[\d.]+-flash(-lite)?$/);
});

test("modelosDeRepuesto con una lista vacía o rara no se rompe", () => {
  assert.deepEqual(modelosDeRepuesto([], "gemini-3.5-flash"), []);
  assert.deepEqual(modelosDeRepuesto(null, "gemini-3.5-flash"), []);
  assert.deepEqual(modelosDeRepuesto([{ name: 7 }, {}, null], "gemini-3.5-flash"), []);
  assert.deepEqual(
    modelosDeRepuesto([{ name: "models/gemini-3.5-flash", supportedGenerationMethods: ["generateContent"] }], "gemini-3.5-flash"),
    [],
  );
});

test("pideOtroModelo: saturado, error de Google o modelo que no existe", () => {
  assert.equal(pideOtroModelo(503, ""), true);
  assert.equal(pideOtroModelo(500, ""), true);
  assert.equal(pideOtroModelo(429, "The model is overloaded. Please try again later."), true);
  // El cupo es por modelo: si a uno se le acabó, otro puede tener.
  assert.equal(pideOtroModelo(429, "Resource has been exhausted (e.g. check quota)."), true);
  assert.equal(pideOtroModelo(400, "This model is currently experiencing high demand"), true);
  assert.equal(pideOtroModelo(404, "models/gemini-9-flash is not found for API version v1beta"), true);
});

test("pideOtroModelo: lo que otro modelo no arregla", () => {
  assert.equal(pideOtroModelo(400, "API key not valid. Please pass a valid API key."), false);
  assert.equal(pideOtroModelo(413, "Request payload size exceeds the limit"), false);
  assert.equal(pideOtroModelo(200, ""), false);
});

// V.0.12.198. El 30/12/2026 el modelo de Google no contestaba nada: ni la
// lectura ni un error. Se esperaban 80 s y se cortaba sin probar con otro.
test("pideOtroModelo: el que se quedó mudo (504)", () => {
  assert.equal(pideOtroModelo(504, ""), true);
});

test("ordenDeModelos: el que se colgó hace poco va último", () => {
  const colgados = new Map([["a", 1_000]]);
  assert.deepEqual(ordenDeModelos("a", ["b", "c"], new Map(), 5_000), ["a", "b", "c"]);
  assert.deepEqual(ordenDeModelos("a", ["b", "c"], colgados, 5_000), ["b", "c", "a"]);
  assert.deepEqual(ordenDeModelos("a", ["b", "c"], colgados, 1_000 + 11 * 60_000), ["a", "b", "c"], "a los 10 minutos se vuelve a probar");
  assert.deepEqual(ordenDeModelos("a", [], colgados, 5_000), ["a"], "sin otro, es el que hay");
  assert.deepEqual(ordenDeModelos("a", ["b"], new Map([["a", 1_000], ["b", 2_000]]), 5_000), ["a", "b"], "todos colgados: el orden de siempre");
});

test("topeDeIntento deja tiempo para el que sigue", () => {
  assert.equal(topeDeIntento(90_000, 80_000, 2), 45_000);
  assert.equal(topeDeIntento(45_000, 80_000, 1), 22_500);
  assert.equal(topeDeIntento(22_000, 80_000, 0), 22_000, "el último usa lo que queda");
  assert.equal(topeDeIntento(90_000, 30_000, 2), 30_000, "nunca más que su tope");
  assert.equal(topeDeIntento(200, 30_000, 0), 1_000);
  // AbortSignal.timeout no acepta decimales: con 39.001 se salteaba el modelo.
  assert.equal(topeDeIntento(39_001, 90_000, 1), 19_500);
});

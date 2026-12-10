// node --test scripts/pruebas/gemini-repuesto.test.ts
// V.0.12.63: cuando el modelo de Google contesta "saturado" (503), la lectura
// del comprobante prueba con otro modelo en vez de rendirse.
import { test } from "node:test";
import assert from "node:assert/strict";
import { modelosDeRepuesto, pideOtroModelo } from "../../src/lib/gemini-repuesto.ts";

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

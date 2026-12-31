// node --test scripts/pruebas/leer-pago-reintento.test.ts
// V.0.12.208: si la IA contesta algo cortado o que no se entiende, se prueba
// con otro modelo en vez de rendirse. Google es de mentira y los datos,
// inventados: no sale nada a internet.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";

registerHooks({ resolve: (q, ctx, sigue) => sigue(/^\.\/[a-z-]+$/.test(q) ? q + ".ts" : q, ctx) });
process.env.GEMINI_API_KEY = "de-mentira";
process.env.GEMINI_MODEL_VISION = "gemini-3.5-flash";
const { leerPagoConIA } = await import("../../src/lib/leer-comprobante.ts");

const modelo = (n: string) => ({ name: "models/" + n, supportedGenerationMethods: ["generateContent"] });
const BUENA = '{"monto":"1500.00","a_quien":"Beto Inventado"}';
const CORTADA = '{"monto":"1500.00","a_quien":"Beto Inv';
let pedidos: { modelo: string; tokens: number }[] = [];
let contesta: Record<string, { texto: string; motivo?: string }> = {};
beforeEach(() => { pedidos = []; contesta = {}; });
globalThis.fetch = (async (url: string, op?: { body?: string }) => {
  if (!op?.body) return Response.json({ models: [modelo("gemini-3.5-flash"), modelo("gemini-3.4-flash"), modelo("gemini-3.5-flash-lite")] });
  const m = /models\/([^:]+):/.exec(url)![1];
  pedidos.push({ modelo: m, tokens: JSON.parse(op.body).generationConfig.maxOutputTokens });
  const c = contesta[m] ?? { texto: "" };
  return Response.json({ candidates: [{ finishReason: c.motivo ?? "STOP", content: { parts: [{ text: c.texto }] } }] });
}) as typeof fetch;

test("una respuesta cortada: la lee otro modelo", async () => {
  contesta = { "gemini-3.5-flash": { texto: CORTADA, motivo: "MAX_TOKENS" }, "gemini-3.4-flash": { texto: BUENA } };
  const r = await leerPagoConIA({ texto: "pago" }, "instrucciones");
  assert.deepEqual(r, { crudo: { monto: "1500.00", a_quien: "Beto Inventado" } });
  assert.deepEqual(pedidos.map((p) => p.modelo), ["gemini-3.5-flash", "gemini-3.4-flash"]);
});

test("si no contestó nada, también prueba con otro", async () => {
  contesta = { "gemini-3.4-flash": { texto: "" }, "gemini-3.5-flash-lite": { texto: BUENA } };
  const r = await leerPagoConIA({ texto: "pago" }, "instrucciones");
  assert.ok("crudo" in r);
  assert.equal(pedidos.length, 3);
});

test("si ninguno contesta algo que sirva, lo dice", async () => {
  for (const m of ["gemini-3.5-flash", "gemini-3.4-flash", "gemini-3.5-flash-lite"]) contesta[m] = { texto: CORTADA };
  const r = await leerPagoConIA({ texto: "pago" }, "instrucciones");
  assert.match("error" in r ? r.error : "", /no pude entender/);
  assert.equal(pedidos.length, 3);
});

test("si la primera sirve, no se pide otra; el gasto suelto dentro de una lista también vale", async () => {
  contesta = { "gemini-3.5-flash": { texto: "```json\n[" + BUENA + "]\n```" } };
  const r = await leerPagoConIA({ texto: "pago" }, "instrucciones");
  assert.deepEqual(r, { crudo: { monto: "1500.00", a_quien: "Beto Inventado" } });
  assert.equal(pedidos.length, 1);
});

test("hay lugar de sobra para la respuesta: el que piensa antes de escribir gasta del mismo tope", async () => {
  contesta = { "gemini-3.5-flash": { texto: BUENA } };
  await leerPagoConIA({ texto: "pago" }, "instrucciones");
  assert.ok(pedidos[0].tokens >= 8192);
});

// V.0.12.203. Damián, 31/12/2026: "si cargaste un producto y cambiás de
// sucursal, cambia automáticamente, no te pregunta; debería, por las dudas".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync("src/app/sistema/punto.ts", "utf8");

/** pideCambioSuc con lo de la página inventado. "dice" es lo que contesta. */
function armar(linea: number, dice: boolean, cobrando = false) {
  const m = /\/\* \[sucpreg:ini\] \*\/([\s\S]*?)\/\* \[sucpreg:fin\] \*\//.exec(src);
  assert.ok(m, "faltan las marcas [sucpreg]");
  const js = m[1].replace(/\\\\/g, "\\"), sel = { selSuc: { value: "cnc" }, vtaSuc: { value: "cnc" } } as Record<string, { value: string }>;
  const preguntas: string[][] = [];
  const pide = new Function("S", "VSRV", "sucDe", "DEPOSITOS", "document", "preguntar", js + "; return pideCambioSuc;")(
    { suc: "srl", linea: Array(linea).fill({}) }, { caja: cobrando ? {} : null },
    (id: string) => ({ srl: { n: "CONESA SRL", dep: "BA" }, cnc: { n: "SANITARIOS CNC", dep: "BA" }, tsl: { n: "TRASLASIERRA", dep: "TS" } })[id],
    { BA: "Buenos Aires", TS: "Córdoba" }, { getElementById: (id: string) => sel[id] },
    async (...a: string[]) => (preguntas.push(a), dice),
  ) as (s: string) => Promise<boolean>;
  return { pide, sel, preguntas };
}

test("sin artículos cargados cambia sin preguntar", async () => {
  const a = armar(0, false);
  assert.equal(await a.pide("tsl"), true);
  assert.equal(a.preguntas.length, 0);
});

test("con artículos pregunta, y dice de cuál a cuál y de qué depósito sale", async () => {
  const a = armar(3, true);
  assert.equal(await a.pide("tsl"), true);
  assert.equal(a.preguntas.length, 1);
  const [titulo, texto, si, no] = a.preguntas[0];
  assert.match(titulo, /sucursal/);
  assert.match(texto, /3 artículos cargados para CONESA SRL[\s\S]*TRASLASIERRA[\s\S]*depósito de Córdoba/);
  assert.deepEqual([si, no], ["Cambiar a TRASLASIERRA", "Seguir en CONESA SRL"]);
});

test("si dice que no, los dos selectores vuelven a la que estaba", async () => {
  const a = armar(1, false);
  assert.equal(await a.pide("cnc"), false);
  assert.match(a.preguntas[0][1], /1 artículo cargado /);
  assert.deepEqual([a.sel.selSuc.value, a.sel.vtaSuc.value], ["srl", "srl"]);
});

test("cobrando un ticket, avisa que la mercadería no cambia de depósito", async () => {
  const a = armar(2, true, true);
  await a.pide("tsl");
  assert.match(a.preguntas[0][1], /se cobra como TRASLASIERRA[\s\S]*mismo depósito/);
});

test("los dos lugares donde se elige la sucursal preguntan antes de cambiarla", () => {
  assert.equal(src.split("await pideCambioSuc(").length - 1, 2);
});

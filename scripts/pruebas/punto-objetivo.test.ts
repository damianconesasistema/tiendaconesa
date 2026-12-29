// El margen objetivo de Rentabilidad. Damián, 29/12/2026: "el margen objetivo
// le puse 25 y no toma el cambio". Rentabilidad no leía el casillero (pintaba
// siempre con 35) y al recargar volvía a 35.
// Correr: node --test scripts/pruebas/punto-objetivo.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { limpiarObjetivo } from "../../src/lib/punto-objetivo-reglas.ts";

const PUNTO = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
const CASOS: [unknown, number | null][] = [
  ["25", 25], [25, 25], ["27,5", 27.5], ["27.55", 27.6], ["0", 0], [90, 90], [" 30 ", 30],
  ["", null], [null, null], [undefined, null], ["-1", null], ["91", null], ["abc", null], [NaN, null], [Infinity, null], [{}, null], [true, null],
];

test("el objetivo va de 0 a 90, con un decimal", () => {
  for (const [x, da] of CASOS) assert.equal(limpiarObjetivo(x), da, String(x));
});

function bloque() {
  const m = /\/\* \[objetivo:ini\][\s\S]*?\/\* \[objetivo:fin\] \*\//.exec(PUNTO);
  assert.ok(m, "falta la marca objetivo en punto.ts");
  return m[0].replace(/\\\\/g, "\\");
}

test("al escribir 25, Rentabilidad se pinta con 25", () => {
  const S = { objetivo: 35 };
  const pintadas: number[] = [];
  const p = new Function("S", "pintarRenta", bloque() + "; return { objetivoLeido, ponerObjetivo };")(S, () => pintadas.push(S.objetivo));
  for (const [x, da] of CASOS) assert.equal(p.objetivoLeido(x), da, "página: " + String(x));
  assert.equal(p.ponerObjetivo("25"), true);
  assert.equal(S.objetivo, 25);
  assert.deepEqual(pintadas, [25]);
  // Cero es un objetivo; vacío (a medio escribir) deja el que estaba.
  p.ponerObjetivo("0");
  assert.equal(S.objetivo, 0);
  assert.equal(p.ponerObjetivo(""), false);
  assert.equal(S.objetivo, 0);
  assert.deepEqual(pintadas, [25, 0]);
});

test("ninguna pantalla vuelve a poner el 35 por su cuenta", () => {
  assert.equal(PUNTO.split('getElementById("fObj").value || 35').length - 1, 0);
});

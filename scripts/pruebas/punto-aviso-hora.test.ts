/* V.0.12.94: el aviso de pagos al celular sale a las 7 de la mañana (Damián,
   11/12/2026: "a las 7am que avise"), y la pantalla dice la misma hora a la
   que sale de verdad. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const leer = (r: string) => readFileSync(new URL("../../" + r, import.meta.url), "utf8");

test("el aviso de pagos sale a las 7 y Punto dice esa hora", () => {
  const hora = /export const HORA_AVISO = (\d+);/.exec(leer("src/lib/punto-push.ts"))?.[1];
  assert.equal(hora, "7");
  const dichas = [...leer("src/app/sistema/punto.ts").matchAll(/[Cc]ada mañana a las (\d+)/g)].map((m) => m[1]);
  assert.ok(dichas.length >= 2, "la pantalla tiene que decir la hora");
  assert.deepEqual([...new Set(dichas)], [hora]);
});

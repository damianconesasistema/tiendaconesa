import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// V.0.12.168. Damián: "si quiero eliminar uno, ¿por qué no me figura para
// eliminar?" (el botón decía Anular) y, por los del Excel de la agenda,
// "hacemelo en rojo para que se vea mejor".
const lee = (p: string) => readFileSync(new URL(`../../src/${p}`, import.meta.url), "utf8");
const fuente = lee("app/sistema/punto.ts");
const desde = (a: string, b: string) => {
  const i = fuente.indexOf(a), f = fuente.indexOf(b, i);
  assert.ok(i > 0 && f > i, `falta ${a}`);
  return fuente.slice(i, f);
};

test("en la agenda de pagos el botón dice Eliminar, y ya nada dice Anular", () => {
  assert.match(fuente, /data-pg-anu="' \+ id \+ '"[^>]*>Eliminar<\/button>/);
  assert.match(fuente, /<option value="anulados">Lo eliminado \(120 días\)<\/option>/);
  const ventanas = desde("function anularSemanaPg(p)", "/** V.0.12.155");
  const visible = ventanas.replace(/accion:"anular"|anularSemanaPg|anularPg/g, "");
  assert.doesNotMatch(visible, /[Aa]nul[aáo]/);
});

test("no se borra: queda en «Lo eliminado» con quién y por qué", () => {
  assert.match(fuente, /p\.estado === "anulado" \? "Eliminó " \+ txt\(p\.anuladoPor/);
});

test("el Excel de la agenda reconoce los eliminados, también los de un Excel viejo", () => {
  assert.match(lee("lib/punto-pagos-reglas.ts"), /\^\(anulad\|eliminad\)/);
});

test("los botones de Excel de la agenda van en rojo", () => {
  for (const id of ["pgXlsx", "pgCal", "pgPdf"]) assert.match(fuente, new RegExp(`<button class="b3 b3-rojo" id="${id}"`));
  assert.match(fuente, /<button class="b1" id="pgSubir"/);
});

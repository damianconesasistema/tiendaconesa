// node --test scripts/pruebas/punto-nota-pie.test.ts
// Las anotaciones que salen al pie del PDF (V.0.12.36). Damián, 3/12/2026:
// "en los recibos y facturas agregame en el panel cuando es vendedor y
// cuando se va a cobrar la posibilidad de hacer unas anotaciones para que
// salgan en el pie del PDF".
import { test } from "node:test";
import assert from "node:assert/strict";
import { limpiarNotaPie, NOTA_PIE_MAX } from "../../src/lib/punto-nota-pie.ts";

test("limpiarNotaPie: el texto tal cual, sin espacios de más en las puntas", () => {
  assert.equal(limpiarNotaPie("  Garantía de 6 meses.  "), "Garantía de 6 meses.");
  assert.equal(limpiarNotaPie("Retira el lunes.\nPagó con transferencia."), "Retira el lunes.\nPagó con transferencia.");
});

test("limpiarNotaPie: lo que no es texto queda vacío", () => {
  assert.equal(limpiarNotaPie(undefined), "");
  assert.equal(limpiarNotaPie(null), "");
  assert.equal(limpiarNotaPie(123), "");
  assert.equal(limpiarNotaPie({ a: 1 }), "");
  assert.equal(limpiarNotaPie("   \n  \n "), "");
});

test("limpiarNotaPie: sin < > ni caracteres de control; el tab es un espacio", () => {
  assert.equal(limpiarNotaPie("<b>ojo</b>"), "bojo/b");
  assert.equal(limpiarNotaPie("a\u0000b\u0007c"), "abc");
  assert.equal(limpiarNotaPie("a\tb"), "a b");
  // El renglón de Windows es un renglón.
  assert.equal(limpiarNotaPie("uno\r\ndos\rtres"), "uno\ndos\ntres");
});

test("limpiarNotaPie: a lo sumo un renglón en blanco seguido y 6 renglones", () => {
  assert.equal(limpiarNotaPie("uno\n\n\n\ndos"), "uno\n\ndos");
  assert.equal(limpiarNotaPie("1\n2\n3\n4\n5\n6\n7\n8"), "1\n2\n3\n4\n5\n6");
  // Los espacios del final de cada renglón no cuentan.
  assert.equal(limpiarNotaPie("uno   \ndos  "), "uno\ndos");
});

test("limpiarNotaPie: hasta NOTA_PIE_MAX letras, sin mitades de emoji", () => {
  assert.equal(NOTA_PIE_MAX, 300);
  assert.equal(limpiarNotaPie("x".repeat(500)).length, 300);
  // Un emoji que queda cortado al medio no deja una mitad suelta (Postgres
  // no la acepta en un JSONB).
  const r = limpiarNotaPie("x".repeat(299) + "😀");
  assert.equal(r.isWellFormed(), true);
});

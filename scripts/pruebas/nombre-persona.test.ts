// node --test scripts/pruebas/nombre-persona.test.ts
// V.0.12.05: el nombre de los usuarios queda con mayuscula inicial, se
// escriba como se escriba.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nombrePropio } from "../../src/lib/nombre-persona.ts";

test("todo en mayuscula o en minuscula queda con mayuscula inicial", () => {
  assert.equal(nombrePropio("FREDY LOPEZ"), "Fredy Lopez");
  assert.equal(nombrePropio("horacio varela"), "Horacio Varela");
  assert.equal(nombrePropio("pAtRiCiA cArRiZo"), "Patricia Carrizo");
});

test("los que ya estan bien no cambian", () => {
  for (const n of ["Carlos Conesa", "Damian Gonzalez", "Daniel Conesa", "Mariano Alvarez", "Mauro Melian"])
    assert.equal(nombrePropio(n), n);
});

test("tildes y eñe", () => {
  assert.equal(nombrePropio("JOSÉ MUÑOZ"), "José Muñoz");
  assert.equal(nombrePropio("ángela núñez"), "Ángela Núñez");
});

test("de, del, la van en minuscula salvo al principio", () => {
  assert.equal(nombrePropio("MARIA DE LA PAZ"), "Maria de la Paz");
  assert.equal(nombrePropio("de la fuente juan"), "De la Fuente Juan");
});

test("guiones, apostrofes, iniciales y siglas", () => {
  assert.equal(nombrePropio("MARIA-JOSE O'BRIEN"), "Maria-Jose O'Brien");
  assert.equal(nombrePropio("juan j. perez"), "Juan J. Perez");
  assert.equal(nombrePropio("caja cnc"), "Caja CNC");
});

test("limpia espacios de mas y los < >", () => {
  assert.equal(nombrePropio("  fredy    lopez  "), "Fredy Lopez");
  assert.doesNotMatch(nombrePropio("<b>fredy</b>"), /[<>]/);
  assert.equal(nombrePropio(""), "");
  assert.equal(nombrePropio("x".repeat(80)).length, 60);
});

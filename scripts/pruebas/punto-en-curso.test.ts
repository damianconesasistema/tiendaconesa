// node --test scripts/pruebas/punto-en-curso.test.ts
// Quién está subiendo un Excel o cambiando artículos en masa (V.0.12.89).
// Damián, 11/12/2026: "cuando alguien esté subiendo un Excel o aplicando
// cambios, que se diga: se está subiendo un Excel, para que no se pise
// información".
import { test } from "node:test";
import assert from "node:assert/strict";
import { anotarEnCurso, limpiarEnCurso, sacarEnCurso, VIGENCIA_MS, vigentesEnCurso } from "../../src/lib/punto-en-curso.ts";

const T = Date.parse("2026-12-11T13:00:00.000Z");
const quien = (usuario: string) => ({ usuario, nombre: usuario.toUpperCase() });
const aviso = (ventana: string, mas = {}) => {
  const a = limpiarEnCurso({ ventana, que: "excel", detalle: "lista de prueba.xlsx", n: 8, fase: "revisando", ...mas });
  assert.ok(a);
  return a;
};

test("limpiarEnCurso: solo lo que se entiende, y sin etiquetas", () => {
  assert.deepEqual(aviso("ventana-1"), { ventana: "ventana-1", que: "excel", detalle: "lista de prueba.xlsx", n: 8, fase: "revisando" });
  assert.equal(aviso("ventana-1", { que: "masivo" }).que, "masivo");
  assert.equal(aviso("ventana-1", { fase: "aplicando" }).fase, "aplicando");
  assert.equal(aviso("ventana-1", { detalle: "<b>lista</b>" }).detalle, "blista/b");
  assert.equal(aviso("ventana-1", { n: -3 }).n, 0);
  assert.equal(aviso("ventana-1", { n: "x" }).n, 0);
  assert.equal(limpiarEnCurso({ que: "excel", fase: "revisando" }), null);
  assert.equal(limpiarEnCurso({ ventana: "corta", que: "excel", fase: "revisando" }), null);
  assert.equal(limpiarEnCurso({ ventana: "ventana-1", que: "otra", fase: "revisando" }), null);
  assert.equal(limpiarEnCurso({ ventana: "ventana-1", que: "excel", fase: "fin" }), null);
  assert.equal(limpiarEnCurso(null), null);
});

test("anotarEnCurso: una vez por ventana, y se acuerda desde cuándo", () => {
  let l = anotarEnCurso([], aviso("ventana-1"), quien("ana"), T);
  l = anotarEnCurso(l, aviso("ventana-2", { que: "masivo" }), quien("beto"), T + 1000);
  l = anotarEnCurso(l, aviso("ventana-1", { fase: "aplicando", n: 5 }), quien("ana"), T + 20_000);
  assert.equal(l.length, 2);
  const ana = l.find((x) => x.ventana === "ventana-1");
  assert.equal(ana?.desde, new Date(T).toISOString());
  assert.equal(ana?.visto, new Date(T + 20_000).toISOString());
  assert.equal(ana?.fase, "aplicando");
  assert.equal(ana?.n, 5);
  assert.equal(ana?.nombre, "ANA");
});

test("vigentesEnCurso: la compu que se apagó o cerró la pestaña deja de figurar", () => {
  const l = anotarEnCurso([], aviso("ventana-1"), quien("ana"), T);
  assert.equal(vigentesEnCurso(l, T + VIGENCIA_MS).length, 1);
  assert.equal(vigentesEnCurso(l, T + VIGENCIA_MS + 1).length, 0);
  assert.deepEqual(vigentesEnCurso("cualquier cosa", T), []);
  assert.deepEqual(vigentesEnCurso([null, { ventana: 3 }], T), []);
});

test("sacarEnCurso: al cerrar la ventana se va, y solo la saca quien la abrió", () => {
  const l = anotarEnCurso([], aviso("ventana-1"), quien("ana"), T);
  assert.equal(sacarEnCurso(l, "ventana-1", "beto", T).length, 1);
  assert.equal(sacarEnCurso(l, "ventana-1", "ana", T).length, 0);
});

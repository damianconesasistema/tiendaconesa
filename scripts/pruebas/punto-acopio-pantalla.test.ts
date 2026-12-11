// node --test scripts/pruebas/punto-acopio-pantalla.test.ts
// V.0.12.95, revisión final: lo que se manda al hacer una nota. Con el acopio
// la nota de crédito común (sin acopio) se trababa sin avisar. El código vive
// en la página (src/app/sistema/punto.ts): se saca de ahí, entre marcas.
// Datos inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const FUENTE = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function trozo(marca: string): string {
  const a = FUENTE.indexOf("/* [" + marca + ":ini]"), b = FUENTE.indexOf("/* [" + marca + ":fin]");
  assert.ok(a > 0 && b > a, "falta la marca " + marca + " en punto.ts");
  return new Function("return `" + FUENTE.slice(a, b) + "`;")() as string;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { cuerpoNota } = new Function(trozo("notaCuerpo") + "; return { cuerpoNota };")() as { cuerpoNota: (o: any) => any };
const base = { facturaId: "fac00001", clase: "credito", idLocal: "nota-1", motivo: "x", yo: "ana" };

test("nota de crédito sin acopio: va con las cantidades, sin monto ni casilla", () => {
  assert.deepEqual(cuerpoNota({ nc: true, ac: false, cants: [1, 0], base }), { cuerpo: { ...base, cants: [1, 0] } });
  assert.deepEqual(cuerpoNota({ nc: true, ac: false, cants: [0, 0], base }), { error: "Marcá cuántos de cada artículo se devuelven." });
});

test("nota de crédito con acopio abierto: dice si sale de lo pendiente, y frena si se pasa", () => {
  assert.deepEqual(cuerpoNota({ nc: true, ac: true, cants: [2], acopioPend: true, base }), { cuerpo: { ...base, cants: [2], acopioPendiente: true } });
  assert.deepEqual(cuerpoNota({ nc: true, ac: true, cants: [2], acopioPend: false, base }), { cuerpo: { ...base, cants: [2], acopioPendiente: false } });
  assert.deepEqual(cuerpoNota({ nc: true, ac: true, cants: [9], exceso: "Ojo: se pasa", base }), { error: "Ojo: se pasa" });
});

test("nota de débito: pide el monto y el motivo", () => {
  assert.deepEqual(cuerpoNota({ nc: false, monto: 500, motivo: "flete", base }), { cuerpo: { ...base, monto: 500 } });
  assert.deepEqual(cuerpoNota({ nc: false, monto: 0, motivo: "flete", base }), { error: "Poné el monto de la nota de débito.", foco: "ndMonto" });
  assert.deepEqual(cuerpoNota({ nc: false, monto: 500, motivo: "", base }), { error: "Poné el motivo de la nota de débito.", foco: "notaMotivo" });
});

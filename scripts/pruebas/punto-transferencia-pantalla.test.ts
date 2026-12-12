// node --test scripts/pruebas/punto-transferencia-pantalla.test.ts
// Envíos a Córdoba: las cuentas que hace la página (src/app/sistema/punto.ts,
// entre marcas) tienen que dar lo mismo que las reglas del servidor, y lo que
// se escribe al recibir no se puede perder en silencio. Datos inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type Movido, type Resolucion, faltaDe, faltaTotal, totalDe, unidadesDe } from "../../src/lib/punto-transferencia-reglas.ts";

const FUENTE = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function trozo(marca: string): string {
  const a = FUENTE.indexOf("/* [" + marca + ":ini]"), b = FUENTE.indexOf("/* [" + marca + ":fin]");
  assert.ok(a > 0 && b > a, "falta la marca " + marca + " en punto.ts");
  return new Function("return `" + FUENTE.slice(a, b) + "`;")() as string;
}
const cantTxt = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");
const cantDe = (v: string) => {
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : 0;
};
const esEntera = (n: number) => Math.abs(n - Math.round(n)) < 0.0005;
/* eslint-disable @typescript-eslint/no-explicit-any */
const P = new Function("cantTxt", "cantDe", "esEntera", trozo("envios") + "; return { tfFalta, tfFaltaTotal, tfTotal, tfUnidades, tfAvisoStock, tfLlegada, tfBorradorLeido };")(
  cantTxt, cantDe, esEntera,
) as Record<string, (...a: any[]) => any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

const ren = [
  { cod: "A", fab: "", tit: "Canilla", cant: 3, costo: 100.1 },
  { cod: "B", fab: "", tit: "Caño", cant: 1.5, costo: 33.33, fr: true as const },
];
const res = (i: number, cant: number): Resolucion => ({ idLocal: "r" + i + cant, i, cod: "", cant, que: "llego", motivo: "", por: "", nombre: "", en: "" });

test("lo que falta da lo mismo que en el servidor", () => {
  const casos: Movido[] = [
    { renglones: ren, recibido: null, resoluciones: [], anulado: false },
    { renglones: ren, recibido: [3, 1.5], resoluciones: [], anulado: false },
    { renglones: ren, recibido: [1, 0.2], resoluciones: [res(0, 1), res(1, 0.3)], anulado: false },
    { renglones: ren, recibido: [0, 0], resoluciones: [res(0, 3)], anulado: true },
  ];
  for (const m of casos) {
    const e = { ...m, estado: m.anulado ? "anulado" : "x" };
    ren.forEach((_r, i) => assert.equal(P.tfFalta(e, i), faltaDe(m, i)));
    assert.equal(P.tfFaltaTotal(e), faltaTotal(m));
  }
});

test("unidades y total, como en el servidor", () => {
  assert.equal(P.tfTotal(ren), totalDe(ren));
  assert.equal(P.tfUnidades(ren), unidadesDe(ren));
});

test("avisa si en Buenos Aires no alcanza, y deja seguir", () => {
  assert.equal(P.tfAvisoStock(5, 5), "");
  assert.match(P.tfAvisoStock(2, 5), /hay 2.*faltan 3/i);
  assert.match(P.tfAvisoStock(0, 5), /no hay/i);
});

test("lo que llegó: hay que decir algo de cada uno, y no más de lo que salió", () => {
  assert.deepEqual(P.tfLlegada(ren, ["3", "1,2"]), { llego: [{ i: 0, cant: 3 }, { i: 1, cant: 1.2 }] });
  assert.deepEqual(P.tfLlegada(ren, ["0", "0,0"]), { llego: [{ i: 0, cant: 0 }, { i: 1, cant: 0 }] });
  for (const [v, i] of [[["", "1"], 0], [["tres", "1"], 0], [["4", "1"], 0], [["2,5", "1"], 0], [["3", "-1"], 1], [["3", "2"], 1]] as const) {
    const r = P.tfLlegada(ren, v);
    assert.equal(r.i, i, JSON.stringify(v));
    assert.ok(r.error);
  }
});

test("el borrador: solo lo que sirve, y nunca se abre el de otro formato", () => {
  const ok = { idLocal: "abcdefgh-1", ren: [{ cod: "A", cant: 2 }, { cod: "", cant: 1 }, { cod: "B", cant: "x" }], lleva: "Beto", patente: "AB", nota: "n" };
  assert.deepEqual(P.tfBorradorLeido(JSON.stringify(ok)), { idLocal: "abcdefgh-1", ren: [{ cod: "A", cant: 2 }, { cod: "B", cant: 0 }], lleva: "Beto", patente: "AB", nota: "n" });
  for (const malo of [null, "", "{", "[]", "3", JSON.stringify({ ren: [] }), JSON.stringify({ ...ok, idLocal: 4 })]) assert.equal(P.tfBorradorLeido(malo), null, String(malo));
});

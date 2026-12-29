// node --test scripts/pruebas/punto-rentabilidad.test.ts
// V.0.12.186 (Damián, 29/12/2026: "dice 135 vendido y cuando en realidad
// 108.000"). Rentabilidad por rubro, marca y artículo mostraba el precio de
// lista: el descuento de la venta no se restaba. Datos inventados.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

type L = { cod: string; cant: number; contado: number; costo: number };
type V = { linea: L[]; base?: number };
type G = { vend: number; costo: number; un: number };
const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
const bloque = /\/\* \[rentalin:ini\] \*\/([\s\S]*?)\/\* \[rentalin:fin\] \*\//.exec(fuente);
const f = () => {
  assert.ok(bloque, "falta el bloque [rentalin]");
  return new Function("pdl", "ventaBase", `${bloque[1].replace(/\\\\/g, "\\")}; return { vendidos: vendidosDe, agrupar };`)(
    (l: L) => ({ ...l, rub: l.cod[0] }),
    (v: V) => (v.base != null ? v.base : v.linea.reduce((a, l) => a + l.contado * l.cant, 0)),
  ) as { vendidos: (v: V) => number[]; agrupar: (vs: V[], clave: (p: { rub: string }, v: V) => string) => Record<string, G> };
};
const l = (cod: string, cant: number, contado: number, costo: number): L => ({ cod, cant, contado, costo });
const cent = (n: number) => Math.round(n * 100) / 100;

test("un artículo con 20 % de descuento: lo vendido es lo que se cobró", () => {
  assert.deepEqual(f().vendidos({ linea: [l("A1", 1, 5000, 3000)], base: 4000 }).map(cent), [4000]);
});

test("con varios renglones, el descuento se reparte y suma lo mismo que la venta", () => {
  const v = { linea: [l("A1", 2, 1000, 700), l("B1", 1, 333.33, 100), l("A2", 3, 10.01, 5)], base: 1890.69 };
  const r = f().vendidos(v);
  assert.equal(cent(r.reduce((a, x) => a + x, 0)), 1890.69);
  assert.ok(r[0] > r[1] && r[1] > r[2], "en proporción a cada renglón");
});

test("sin descuento, el precio de siempre", () => {
  assert.deepEqual(f().vendidos({ linea: [l("A1", 2, 1000, 700)] }), [2000]);
  assert.deepEqual(f().vendidos({ linea: [l("A1", 1, 0, 0)], base: 0 }), [0], "en cero no divide por cero");
  assert.deepEqual(f().vendidos({ linea: [], base: 500 }), []);
});

test("por rubro: vendido, costo y unidades, con el descuento de cada venta", () => {
  const g = f().agrupar([{ linea: [l("A1", 1, 5000, 3000)], base: 4000 }, { linea: [l("A2", 2, 100, 50), l("B1", 1, 800, 500)] }], (p) => p.rub);
  assert.deepEqual({ vend: cent(g.A.vend), costo: g.A.costo, un: g.A.un }, { vend: 4200, costo: 3100, un: 3 });
  assert.equal(cent(g.B.vend), 800);
});

test("artículo por artículo usa lo mismo, no el precio de lista", () => {
  const renta = fuente.slice(fuente.indexOf("function pintarRenta()"), fuente.indexOf("function pintarContable()"));
  assert.match(renta, /vendidosDe\(v\)/);
  assert.doesNotMatch(renta, /p\.contado\s*\*/, "no vuelve a multiplicar el precio de lista");
});

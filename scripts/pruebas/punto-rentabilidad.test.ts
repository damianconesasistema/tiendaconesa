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

/* V.0.12.193 (Damián, 29/12/2026, "ESO ESTA MAL", sobre «Lo que más margen
   dejó» de Gerencia): seguía restándole el costo al precio de lista, y la
   barra salía vacía. */
type M = { cod: string; tit: string; deja: number };
const masMargen = (vs: V[]): M[] => {
  assert.ok(bloque, "falta el bloque [rentalin]");
  return new Function("pdl", "ventaBase", `${bloque[1].replace(/\\\\/g, "\\")}; return masMargen;`)(
    (l: L) => ({ ...l, tit: "ART " + l.cod }),
    (v: V) => (v.base != null ? v.base : v.linea.reduce((a, l) => a + l.contado * l.cant, 0)),
  )(vs);
};

test("lo que más margen dejó: con el descuento de la venta restado", () => {
  assert.deepEqual(masMargen([{ linea: [l("A1", 1, 5000, 3000)], base: 4000 }]).map((x) => [x.tit, cent(x.deja)]), [["ART A1", 1000]]);
});

test("lo que más margen dejó: junta el mismo artículo, el que más dejó primero, y no pone lo que dio pérdida", () => {
  const r = masMargen([
    { linea: [l("A1", 1, 1000, 700), l("B1", 2, 900, 400)] },
    { linea: [l("A1", 1, 1000, 700), l("C1", 1, 500, 450)], base: 1200 },
  ]);
  assert.deepEqual(r.map((x) => [x.cod, cent(x.deja)]), [["B1", 1000], ["A1", 400]]);
});

test("Gerencia usa esa cuenta y las barras se ven (el relleno tiene ancho)", () => {
  const ger = fuente.slice(fuente.indexOf("function pintarGerencia()"), fuente.indexOf("PEDIDOS\n   Tomado de"));
  assert.match(ger, /masMargen\(vs\)/);
  assert.doesNotMatch(ger, /p\.contado-p\.costo\)\*l\.cant/);
  assert.match(fuente, /\.barra \.fill\{[^}]*display:block/);
});

test("una barra en cero va vacía, y una chica se alcanza a ver", () => {
  const b = /function barra\(et, v, max, f2\)\{[\s\S]*?\n\}/.exec(fuente);
  assert.ok(b);
  const barra = new Function("fmt", `${b[0]}; return barra;`)(String) as (et: string, v: number, max: number) => string;
  const ancho = (v: number, max: number) => /width:([\d.]+)%/.exec(barra("x", v, max))?.[1];
  assert.deepEqual([ancho(0, 100), ancho(-5, 100), ancho(0.1, 100), ancho(50, 100), ancho(100, 100), ancho(0, 0)], ["0.0", "0.0", "2.0", "50.0", "100.0", "0.0"]);
});

test("Gerencia: las ventas de la tienda web no cuentan como «sin factura»", () => {
  const ger = fuente.slice(fuente.indexOf("function pintarGerencia()"), fuente.indexOf("PEDIDOS\n   Tomado de"));
  assert.match(ger, /const sinFact = vs\.filter\(v=>!v\.facturada && !v\.web\)/);
  assert.match(ger, /barra\("Tienda web"/);
});

// node --test scripts/pruebas/menus-en-orden.test.ts
// V.0.12.174. Damián, 29/12/2026, con el menú de rubros de la agenda: "ordená
// siempre alfabéticamente por favor los menús, siempre". Quedan arriba el
// "Elegí…" o el "Todos", y abajo el "Otro" y el "+ Agregar…".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { RUBROS_BASE, RUBROS_PERSONALES_BASE, rubrosEnOrden } from "../../src/lib/punto-cuentas-reglas.ts";

const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
const es = new Intl.Collator("es");
const enOrden = (l: string[], que: string) => assert.deepEqual(l, [...l].sort((a, b) => es.compare(a, b)), `${que}: no está en orden alfabético`);
/** Los que tienen su propio orden: períodos, estados, y las listas de precios por número. */
const CON_SU_ORDEN = new Set(["cpDias", "pgVer", "ncVer", "scVer", "cnLista", "pgfRep"]);

test("los menús escritos en la página están en orden alfabético", () => {
  let vistos = 0;
  for (const m of fuente.matchAll(/<select id="(\w+)"[^>]*>((?:\s*<option[^>]*>[^<]*<\/option>)+)\s*<\/select>/g)) {
    const nombres = [...m[2].matchAll(/<option([^>]*)>([^<]*)<\/option>/g)]
      .filter((o) => !/value=""/.test(o[1]) && !/^(\+|Otr[oa]$)/.test(o[2])).map((o) => o[2]);
    if (nombres.length < 3 || CON_SU_ORDEN.has(m[1])) continue;
    vistos++;
    enOrden(nombres, m[1]);
  }
  assert.ok(vistos >= 4, "no encontré los menús de la página: " + vistos);
});

test("las listas que llenan menús están en orden alfabético", () => {
  const lista = (n: string) => {
    const m = new RegExp(`\\nconst ${n} = ([\\[{].*?[\\]}]);`).exec(fuente);
    assert.ok(m, "falta " + n);
    const v = new Function(`return (${m[1]});`)() as string[] | Record<string, string>;
    return (Array.isArray(v) ? v : Object.entries(v).filter(([k]) => k && k !== "otro").map(([, t]) => t));
  };
  for (const n of ["PG_FORMAS", "CB_FORMAS", "IVA_CLS", "SC_MOTIVOS", "EM_SANCION"]) enOrden(lista(n), n);
});

test("enOrden acomoda por el nombre, con tildes y mayúsculas, sin tocar la lista", () => {
  const m = /\/\* \[enorden:ini\] \*\/([\s\S]*?)\/\* \[enorden:fin\] \*\//.exec(fuente);
  assert.ok(m, "falta el bloque [enorden]");
  const f = new Function(`${m[1]}; return enOrden;`)() as <T>(l: T[], n?: (x: T) => string) => T[];
  const l = ["Zapallo", "eCheq", "Ágil", "Débito", "Efectivo", "agua"];
  assert.deepEqual(f(l), ["Ágil", "agua", "Débito", "eCheq", "Efectivo", "Zapallo"]);
  assert.equal(l[0], "Zapallo");
  assert.deepEqual(f([{ n: "B" }, { n: "A" }], (x) => x.n).map((x) => x.n), ["A", "B"]);
});

test("los rubros salen en orden alfabético, también los agregados a mano", () => {
  const r = rubrosEnOrden([...RUBROS_BASE, "Crédito financiero", "Matafuego", "Aguinaldo"]);
  enOrden(r, "rubros");
  assert.deepEqual(r.slice(0, 3), ["Agua", "Aguinaldo", "Alquiler"]);
  assert.equal(r.length, RUBROS_BASE.length + 3);
  enOrden(rubrosEnOrden(RUBROS_PERSONALES_BASE), "personales");
  // La base los lee y los guarda así: es de donde salen todos los menús de rubros.
  const base = readFileSync(new URL("../../src/lib/punto-cuentas.ts", import.meta.url), "utf8");
  assert.ok(base.split("rubrosEnOrden(").length >= 5, "leerRubros y guardarRubros tienen que ordenar");
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// V.0.12.157 (Damián, 28/12/2026: "cuando se busca un proveedor podés asociar
// la razón social con la marca, por ejemplo si pongo bosca como marca que me
// traiga la razón social"). Nombres inventados.
const plano = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
const m = /\/\* \[marcaprv:ini\] \*\/([\s\S]*?)\/\* \[marcaprv:fin\] \*\//.exec(fuente);
const { marcasPorPrv, marcaQueTrae } = m
  ? new Function("plano", "clavePrv", `${m[1].replace(/\\\\/g, "\\")}; return { marcasPorPrv, marcaQueTrae };`)(plano, (s: unknown) => plano(String(s || "")).replace(/\s+/g, " ").trim())
  : { marcasPorPrv: null, marcaQueTrae: null };

test("cada razón social con las marcas de sus artículos, la que más tiene primero", () => {
  assert.ok(m, "falta el bloque [marcaprv]");
  const r = marcasPorPrv([
    { cat: "Hogares Inventados S.A.", prov: "LEÑOSA" }, { cat: "HOGARES  INVENTADOS S.A.", prov: "Leñosa" }, { cat: "Hogares Inventados S.A.", prov: "Brasita" },
    { cat: "", prov: "SUELTA" }, { cat: "Caños Inventados SRL", prov: "" }, { cat: "Caños Inventados SRL", prov: "Caños Inventados SRL" },
  ]) as Map<string, string[]>;
  assert.deepEqual(r.get("hogares inventados s.a."), ["LEÑOSA", "Brasita"]);
  // Sin marca, o con la marca igual al nombre, no agrega nada.
  assert.equal(r.get("canos inventados srl"), undefined);
  assert.equal(r.size, 1);
});

test("se busca por la razón social, por la marca, o por las dos", () => {
  const de = (q: string, base: string, marcas: string[]) => marcaQueTrae(plano(q).split(/\s+/).filter(Boolean), plano(base), marcas);
  const H = "Hogares Inventados S.A. 30-11111111-1", M = ["LEÑOSA", "Brasa Larga", "Brasita"];
  // Por el nombre: aparece, sin decir ninguna marca. Sin escribir nada, también.
  assert.equal(de("hogares", H, M), "");
  assert.equal(de("", H, M), "");
  // Por la marca, aun a medio escribir y sin la ñ: aparece y dice por cuál.
  assert.equal(de("lenos", H, M), "LEÑOSA");
  assert.equal(de("bras", H, M), "Brasa Larga, Brasita");
  assert.equal(de("brasa larga", H, M), "Brasa Larga");
  // Un poco de cada una.
  assert.equal(de("hogares brasita", H, M), "Brasita");
  // Lo que no es de ninguno, no.
  assert.equal(de("brasita larga", H, M), null);
  assert.equal(de("otra", H, M), null);
  assert.equal(de("lenosa", "Caños Inventados SRL", []), null);
});

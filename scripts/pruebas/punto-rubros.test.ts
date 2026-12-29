import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { nombreRubro, RUBROS_BASE, RUBROS_PERSONALES_BASE, sumarRubro } from "../../src/lib/punto-cuentas-reglas.ts";

// V.0.12.167. Damián, con la lista de rubros abierta: "fijate de poner todo en
// minúscula siempre y si hay un error ortográfico arreglalo, como crédito".
test("un rubro escrito en mayúsculas queda como los demás", () => {
  assert.equal(nombreRubro("MATAFUEGO"), "Matafuego");
  assert.equal(nombreRubro("SEGUROS"), "Seguros");
  assert.equal(nombreRubro("LUZ Y GAS"), "Luz y gas");
  assert.equal(nombreRubro("  seguro   DEL local "), "Seguro del local");
  assert.equal(nombreRubro("Crédito Financiero"), "Crédito financiero");
});

test("los errores de ortografía y las tildes que faltan se corrigen solos", () => {
  assert.equal(nombreRubro("CREDIDTO FINANCIERO"), "Crédito financiero");
  assert.equal(nombreRubro("credito financiero"), "Crédito financiero");
  assert.equal(nombreRubro("PRESTAMO"), "Préstamo");
  assert.equal(nombreRubro("Libreria"), "Librería");
  assert.equal(nombreRubro("alqiuler"), "Alquiler");
  assert.equal(nombreRubro("mantenimeinto"), "Mantenimiento");
});

test("no toca las siglas, los nombres propios ni lo que no conoce", () => {
  assert.equal(nombreRubro("IVA"), "IVA");
  assert.equal(nombreRubro("impuesto IIBB"), "Impuesto IIBB");
  assert.equal(nombreRubro("Banco Santander"), "Banco Santander");
  assert.equal(nombreRubro("Financieras"), "Financieras", "el plural no es un error");
  assert.equal(nombreRubro("Yerba y café"), "Yerba y café");
  assert.equal(nombreRubro(""), "");
});

test("los rubros de arranque quedan igual, y pasarlo dos veces no cambia nada", () => {
  for (const r of [...RUBROS_BASE, ...RUBROS_PERSONALES_BASE, "Crédito financiero", "Matafuego", "Impuesto IIBB"]) assert.equal(nombreRubro(r), r);
});

test("al agregar uno entra corregido, y si ya estaba bien escrito no se repite", () => {
  assert.deepEqual(sumarRubro(["Luz"], "CREDIDTO FINANCIERO"), { rubro: "Crédito financiero", rubros: ["Luz", "Crédito financiero"], nuevo: true });
  assert.deepEqual(sumarRubro(["Luz", "Crédito financiero"], "CREDIDTO FINANCIERO"), { rubro: "Crédito financiero", rubros: ["Luz", "Crédito financiero"], nuevo: false });
});

test("la lista entera, el gasto suelto, la agenda y el Excel pasan por la misma regla", () => {
  const lee = (p: string) => readFileSync(new URL(`../../src/${p}`, import.meta.url), "utf8");
  assert.match(lee("lib/punto-cuentas.ts"), /nombreRubro\(x/);
  assert.match(lee("lib/punto-cuentas-reglas.ts"), /tipo === "gasto" \? nombreRubro\(/);
  assert.match(lee("app/sistema/pagos/route.ts"), /plano\(nombreRubro\(rubro\)\)/);
  assert.match(lee("lib/punto-pagos-reglas.ts"), /ctx\.nombreRubro\(rubro\)/);
});

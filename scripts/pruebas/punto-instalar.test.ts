// node --test scripts/pruebas/punto-instalar.test.ts
// V.0.12.195 (Damián, 30/12/2026: "que el sistema se instale con un acceso
// directo en la pc ... para que ingresen haciendo doble click y ya cargue el
// login"). Desde la V.0.12.61 se ofrecía solo en el celular.
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { pasosInstalar } from "../../src/lib/punto-instalar.ts";

const de = (r: string) => new URL("../../" + r, import.meta.url);
const fuente = readFileSync(de("src/app/sistema/punto.ts"), "utf8");
type O = { instalada?: boolean; cerrado?: boolean; celu?: boolean; ios?: boolean; pc?: boolean; evento?: boolean };
const que = (o: O) => {
  const b = /\/\* \[instalar:ini\] \*\/([\s\S]*?)\/\* \[instalar:fin\] \*\//.exec(fuente);
  assert.ok(b, "falta el bloque [instalar]");
  return (new Function(`${b[1].replace(/\\\\/g, "\\")}; return queInstalar;`)() as (o: O) => string | null)(o);
};

test("en la compu se ofrece cuando el navegador lo permite", () => {
  assert.equal(que({ pc: true, evento: true }), "pc");
  assert.equal(que({ pc: true }), null, "sin permiso del navegador no hay nada que ofrecer");
});

test("en el celular, como siempre", () => {
  assert.equal(que({ celu: true, evento: true }), "celu");
  assert.equal(que({ celu: true }), null);
  assert.equal(que({ celu: true, ios: true }), "ios", "el iPhone no avisa: van los pasos");
  assert.equal(que({ evento: true }), null, "una tablet grande: ni compu ni celular");
});

test("instalado, o si dijo «Ahora no», no insiste", () => {
  for (const o of [{ pc: true }, { celu: true }, { celu: true, ios: true }]) {
    assert.equal(que({ ...o, evento: true, instalada: true }), null);
    assert.equal(que({ ...o, evento: true, cerrado: true }), null);
  }
});

test("el ícono abre Punto, que sin sesión manda al ingreso", () => {
  const m = JSON.parse(readFileSync(de("public/punto-manifest.json"), "utf8"));
  assert.equal(m.start_url, "/sistema");
  assert.equal(m.display, "standalone");
  assert.ok("/sistema/entrar".startsWith(m.scope), "el ingreso se abre en la misma ventana");
  for (const t of ["192x192", "512x512"]) {
    const i = m.icons.find((x: { sizes: string }) => x.sizes === t);
    assert.ok(i && existsSync(de("public" + i.src)), "falta el ícono " + t);
  }
});

test("si el navegador no lo ofrece solo, los pasos son los de ese navegador", () => {
  assert.match(pasosInstalar("chrome").join(" "), /Instalar página como app/);
  assert.match(pasosInstalar("edge").join(" "), /barra de direcciones/);
  assert.match(pasosInstalar("edge").join(" "), /escritorio/);
  assert.match(pasosInstalar("otro").join(" "), /Chrome o Edge/);
});

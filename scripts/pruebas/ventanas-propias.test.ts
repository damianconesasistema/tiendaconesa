import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// Damián, 29/12/2026: "podemos cambiar esa alerta y todas las que tengas así
// con cuadro de windows que sea una ventana del sistema, con el diseño".

const NATIVO = /(^|[^A-Za-z0-9_.$])(window\.)?(alert|confirm|prompt)\(/;
const sinComentarios = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).replace(/(^|\s)\/\/ .*$/gm, "$1");
const archivos = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? archivos(join(dir, d.name)) : /\.tsx?$/.test(d.name) ? [join(dir, d.name)] : []));

test("no queda ningún cuadro del navegador (alert, confirm, prompt)", () => {
  const quedan = archivos("src").flatMap((f) =>
    sinComentarios(readFileSync(f, "utf8")).split("\n").flatMap((l, i) => (NATIVO.test(l) ? [`${f}:${i + 1} ${l.trim().slice(0, 90)}`] : [])),
  );
  assert.deepEqual(quedan, []);
});

// Sin el await, la respuesta es siempre "sí": borraría sin esperar.
test("toda pregunta se espera antes de seguir", () => {
  const sueltas = archivos("src").flatMap((f) =>
    sinComentarios(readFileSync(f, "utf8")).split("\n").flatMap((l, i) =>
      [...l.matchAll(/\b(preguntar|pedirTexto)\(/g)]
        .filter((m) => !/(await|return|function) $/.test(l.slice(0, m.index)))
        .map(() => `${f}:${i + 1} ${l.trim().slice(0, 90)}`),
    ),
  );
  assert.deepEqual(sueltas, []);
});

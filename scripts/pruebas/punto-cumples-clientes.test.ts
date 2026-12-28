// node --test scripts/pruebas/punto-cumples-clientes.test.ts
// El cumpleaños de los clientes (docs/superpowers/specs/2026-12-14-cumples-clientes-design.md):
// que el campo viaje entero, que el aviso salga aparte de los otros y que lo
// vea solo quien tiene Clientes. Las cuentas están en punto-empleados.test.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sinCumple } from "../../src/lib/punto-empleados-reglas.ts";

const leer = (r: string) => readFileSync(new URL("../../" + r, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const CAMPOS = ["cumpleDia", "cumpleMes", "nacAnio"];
const entre = (t: string, a: string, b: string) => {
  const i = t.indexOf(a), f = t.indexOf(b, i + a.length);
  assert.ok(i >= 0 && f > i, "no encuentro " + a);
  return t.slice(i, f);
};

// Si falta en uno de los dos lados, la ficha dice que guardó y no guardó nada.
test("el cumpleaños se lee, se limpia y se guarda", () => {
  const lib = leer("src/lib/punto-clientes.ts");
  const cambiar = entre(lib, "export async function cambiarCliente(", "export const SIN_PERMISO_LIMITE");
  for (const k of CAMPOS) {
    assert.ok(entre(lib, "const CAMBIABLES = [", "] as const").includes(`"${k}"`), k + " en CAMBIABLES");
    assert.ok(cambiar.includes(`${k}: n.${k}`), k + " en lo que se guarda");
    assert.ok(entre(lib, "export function aGuardado(", "\n}").includes(`${k}: c.${k}`), k + " en lo que se lee");
    assert.match(entre(leer("prisma/schema.prisma"), "model PuntoCliente {", "\n}"), new RegExp(`${k}\\s+Int\\?`));
    assert.match(leer("prisma/migrations/80_cumples_clientes/migration.sql"), new RegExp(`ADD COLUMN IF NOT EXISTS "${k}" INTEGER`));
  }
  assert.match(entre(lib, "export function limpiarCliente(", "\n}"), /leerCumple\(o\.cumpleDia, o\.cumpleMes, o\.nacAnio\)/);
  // Los dados de baja no cuentan.
  assert.match(entre(lib, "export async function cumplesDeClientes(", "\n}"), /inactivo: false/);
});

test("la ficha manda el cumpleaños solo si cambió", () => {
  const p = leer("src/app/sistema/punto.ts");
  const campos = entre(p, "const CS_CAMPOS = [", "];");
  for (const k of CAMPOS) {
    assert.ok(campos.includes(`"${k}"`), k + " en CS_CAMPOS");
    assert.ok(entre(p, "function valoresCls(c){", "\n}").includes(k + ":"), k + " en valoresCls");
  }
  for (const id of ["csCumD", "csCumM", "csCumA"]) {
    assert.ok(entre(p, "function leerFormCls(){", "\n}").includes(`"${id}"`), id + " se lee");
    assert.ok(entre(p, "function abrirFormCls(c){", "\n}").includes(`"${id}"`), id + " se llena al abrir");
  }
});

test("los cumpleaños de clientes son de quien tiene Clientes", () => {
  const ruta = leer("src/app/sistema/clientes/route.ts");
  const get = entre(ruta, 'u.searchParams.get("cumples")', "\n  }\n");
  assert.match(get, /puedePunto\(yo\.permisos, "clientes"\)/);
  const push = leer("src/lib/punto-push.ts");
  const arma = entre(push, "async function cumplesDeClientesHoy(", "\n}");
  assert.match(arma, /!puedePunto\(yo\.permisos, "clientes"\)\) return "sin permiso"/);
});

// Revisión del 14/12/2026: la búsqueda de la venta, que no pide Clientes,
// traía también la fecha de nacimiento.
test("el cumpleaños no viaja a quien no tiene Clientes", () => {
  const c = { id: "c1", nombre: "Ana Prueba", telefono: "351", cumpleDia: 5, cumpleMes: 3, nacAnio: 1985 };
  assert.deepEqual(sinCumple(c), { id: "c1", nombre: "Ana Prueba", telefono: "351" });
  assert.equal(c.cumpleDia, 5, "no toca el original");
  const ruta = leer("src/app/sistema/clientes/route.ts");
  for (const f of ["clientesPorIds(", "buscarClientes("]) {
    const linea = ruta.split("\n").find((l) => l.includes("await " + f));
    assert.match(linea ?? "", /\.map\(sinCumple\)/, f);
  }
  // Los que contestan la ficha sin pedir Clientes: el alta y la cuenta corriente.
  for (const [m, hasta] of [["export async function POST(", "const NOMBRE_CAMPO"], ["export async function PATCH(", "No pude guardar: probá"]])
    assert.match(entre(ruta, m, hasta), /cliente: puedePunto\(yo\.permisos, "clientes"\) \? cliente : sinCumple\(cliente\)/, m);
});

test("cada aviso del celular toma su propio día y abre su pantalla", () => {
  const push = leer("src/lib/punto-push.ts");
  const claves = [...push.matchAll(/const CLAVE_DIA\w* = "([^"]+)"/g)].map((m) => m[1]);
  assert.equal(claves.length, 3);
  assert.equal(new Set(claves).size, 3, "dos avisos con la misma clave: sale uno solo");
  const tags = [...push.matchAll(/tag: "([^"]+)"/g)].map((m) => m[1]);
  // El cuarto es el del PIN de Gerencia (V.0.12.161): sale en el momento, sin día.
  assert.equal(tags.length, 4);
  assert.equal(new Set(tags).size, tags.length, "con el mismo tag uno tapa al otro");
  const pagina = leer("src/app/sistema/punto.ts");
  for (const m of push.matchAll(/ir: "([^"]+)"/g)) assert.ok(pagina.includes(`e.data.ir === "${m[1]}"`), "la página no sabe ir a " + m[1]);
  const reloj = leer("src/instrumentation.ts");
  for (const f of ["avisosDelDia", "avisosCumplesDelDia", "avisosClientesDelDia"]) assert.ok(reloj.includes(f), "nadie arranca " + f);
});

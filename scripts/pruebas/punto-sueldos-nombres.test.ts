// V.0.12.176 (Damián, 29/12/2026: "debería cargar los empleados"): a quién se
// puede elegir en Sueldos, Personas y montos. Gente inventada.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";

type Item = { v: string; d: string };
const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
const m = /\/\* \[sunom:ini\] \*\/([\s\S]*?)\/\* \[sunom:fin\] \*\//.exec(fuente);
assert.ok(m, "falta el bloque [sunom]");
const nombres = new Function("plano", "COLL_ES", `${m[1].replace(/\\\\/g, "\\")}; return suNombres;`)(
  (s: string) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, ""),
  new Intl.Collator("es", { sensitivity: "base", numeric: true }),
) as (empleados: object[] | undefined, destinos: object[] | undefined, usuarios: object[] | undefined, suc: string, ya?: string[]) => Item[];

const EMPLEADOS = [
  { nombre: "Zoe Prueba", sucursal: "tsl", puesto: "Depósito" },
  { nombre: "Ana  Paz", sucursal: "srl,tsl", puesto: "" },
  { nombre: "Baja Prueba", sucursal: "tsl", bajaEn: "2026-10-01" },
  { nombre: "Otra Sucursal", sucursal: "cnc" },
];

test("los empleados de esa sucursal, en orden alfabético, con su puesto", () => {
  assert.deepEqual(nombres(EMPLEADOS, [], [], "tsl"), [{ v: "Ana Paz", d: "Empleado" }, { v: "Zoe Prueba", d: "Depósito" }]);
});

test("con el fichero vacío: los de la agenda por un sueldo y los usuarios de esa sucursal", () => {
  const destinos = [
    { nombre: "LEO INVENTADO", tipo: "gasto", rubro: "Sueldos", sucursal: "tsl" },
    { nombre: "MIA INVENTADA", tipo: "gasto", rubro: "Aguinaldo", sucursal: null },
    { nombre: "LOCADOR", tipo: "gasto", rubro: "Alquiler", sucursal: "tsl" },
    { nombre: "DE OTRA", tipo: "gasto", rubro: "Sueldos", sucursal: "srl" },
    { nombre: "DE LA CASA", tipo: "personal", rubro: "Sueldos", sucursal: "tsl" },
  ];
  const usuarios = [{ nombre: "Caja Prueba", sucursal: "tsl" }, { nombre: "Gerente Prueba", sucursal: null }, { nombre: "De Buenos Aires", sucursal: "srl" }];
  assert.deepEqual(nombres([], destinos, usuarios, "tsl").map((x) => x.v), ["Caja Prueba", "Gerente Prueba", "LEO INVENTADO", "MIA INVENTADA"]);
  assert.deepEqual(nombres(undefined, undefined, undefined, "tsl"), []);
});

test("no repite a nadie: ni el usuario con un solo nombre, ni los que ya cobran", () => {
  const destinos = [{ nombre: "ana páz", tipo: "gasto", rubro: "Sueldos", sucursal: "tsl" }];
  const usuarios = [{ nombre: "Ana", sucursal: "tsl" }, { nombre: "Zoe", sucursal: "tsl" }];
  assert.deepEqual(nombres(EMPLEADOS, destinos, usuarios, "tsl").map((x) => x.v), ["Ana Paz", "Zoe Prueba"]);
  assert.deepEqual(nombres(EMPLEADOS, destinos, usuarios, "tsl", ["ZOE PRUEBA"]).map((x) => x.v), ["Ana Paz"]);
  // El mismo nombre de pila no tapa a otra persona.
  assert.deepEqual(nombres(EMPLEADOS, [], [], "tsl", ["Zoe"]).map((x) => x.v), ["Ana Paz", "Zoe Prueba"]);
});

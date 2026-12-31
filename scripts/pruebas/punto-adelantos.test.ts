// node --test scripts/pruebas/punto-adelantos.test.ts
// V.0.12.205: los adelantos de sueldo, la caja fuerte y eliminar un retiro.
// Gente, montos y nombres inventados.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve: (q, ctx, sigue) => (q.startsWith("@/") ? { url: new URL("../../src/" + q.slice(2) + ".ts", import.meta.url).href, shortCircuit: true } : sigue(q, ctx)),
});
const A = await import("../../src/lib/punto-adelantos-reglas.ts");
const C = await import("../../src/lib/punto-cuentas-reglas.ts");
const src = readFileSync("src/app/sistema/punto.ts", "utf8");

const gente = [{ id: "a", nombre: "Ana Inventada Paz" }, { id: "b", nombre: "Beto Inventado Luna" }, { id: "c", nombre: "Ana Otra Sosa" }];
const mov = (x: object = {}) => ({ id: "m1", grupo: "g1", dia: "2026-12-30", tipo: "retiro", rubro: "", detalle: "ADELANTO BETO", monto: -20, ...x });

test("qué movimiento es un adelanto de sueldo", () => {
  assert.equal(A.esAdelanto(mov()), true);
  assert.equal(A.esAdelanto(mov({ detalle: "Anticipo para Beto" })), true);
  assert.equal(A.esAdelanto(mov({ tipo: "gasto", rubro: "Sueldos" })), true);
  assert.equal(A.esAdelanto(mov({ tipo: "gasto", rubro: "Alquiler", detalle: "anticipo alquiler" })), false);
  assert.equal(A.esAdelanto(mov({ tipo: "pago-proveedor" })), false);
  assert.equal(A.esAdelanto(mov({ detalle: "nafta" })), false);
  assert.equal(A.esAdelanto(mov({ monto: 20 })), false, "si entró plata no es un adelanto");
  assert.equal(A.esAdelanto(mov({ grupo: "cierrecaja-x-retiro" })), false, "el retiro del cierre es toda la caja");
  assert.equal(A.esAdelanto(mov({ tipo: "gasto", rubro: "Sueldos", detalle: A.textoAdelantos([{ id: "m1", dia: "2026-12-30", monto: 20, tipo: "retiro", rubro: "" }]) })), false, "el pago del sueldo no se toma como otro");
});

test("de quién es: por el nombre; si no alcanza, lo eligen", () => {
  assert.deepEqual(A.deQuienEs("ADELANTO BETO", gente), ["b"]);
  assert.deepEqual(A.deQuienEs("adelanto ana", gente), ["a", "c"]);
  assert.deepEqual(A.deQuienEs("adelanto ana sosa", gente), ["c"]);
  assert.deepEqual(A.deQuienEs("adelanto", gente), []);
});

test("lo pendiente: del más viejo al más nuevo, sin lo ya descontado ni lo muy viejo", () => {
  const u = (id: string, monto: number) => ({ id, dia: "2026-12-30", monto, tipo: "retiro", rubro: "" });
  const l = A.adelantosPendientes(
    [mov(), mov({ id: "m2", dia: "2026-12-01", monto: -50.5 }), mov({ id: "m3" }), mov({ id: "m4", dia: "2026-11-01", detalle: "adelanto" }), mov({ id: "m5", dia: "2026-08-01" })],
    [u("m2", 10.25), u("m3", 20)], gente, "2026-12-31",
  );
  assert.deepEqual(l.map((x) => [x.id, x.saldo]), [["m2", 40.25], ["m1", 20]]);
});

test("descontar: hasta el sueldo, y lo guardado se vuelve a leer igual", () => {
  const r = A.descontar(100, [{ id: "x", dia: "2026-12-30", saldo: 80 }, { id: "y", dia: "2026-12-02", saldo: 30.1 }]);
  assert.deepEqual(r, { usados: [{ id: "y", dia: "2026-12-02", monto: 30.1 }, { id: "x", dia: "2026-12-30", monto: 69.9 }], neto: 0 });
  const g = r.usados.map((x) => ({ ...x, tipo: "retiro", rubro: "" }));
  assert.deepEqual(A.adelantosGuardados([...A.paraGuardar(g), { id: "n", clase: "NC", monto: 5 }, null]), g);
  assert.deepEqual(A.adelantosGuardados(null), []);
  assert.equal(typeof A.limpiarAdelantos("x"), "string");
  assert.equal(typeof A.limpiarAdelantos(["a", "a"]), "string");
  assert.deepEqual(A.limpiarAdelantos(undefined), []);
});

test("la pantalla hace la misma cuenta que el servidor", () => {
  const m = /\/\* \[suade:ini\][\s\S]*?\*\/([\s\S]*?)\/\* \[suade:fin\] \*\//.exec(src);
  assert.ok(m, "faltan las marcas [suade]");
  const { suNeto, suAdelantosDe } = new Function(m[1] + "; return { suNeto, suAdelantosDe };")();
  for (const [s, l] of [[100, [20]], [100, [80, 30.1]], [0, [5]], [1000.55, []]] as [number, number[]][]) {
    const ades = l.map((saldo, i) => ({ id: "m" + i, dia: "2026-12-0" + (i + 1), saldo }));
    assert.equal(suNeto(s, ades).neto, A.descontar(s, ades).neto);
  }
  const l = [{ id: "1", dia: "d", saldo: 1, detalle: "", de: ["b"] }, { id: "2", dia: "d", saldo: 1, detalle: "", de: [] }, { id: "3", dia: "d", saldo: 1, detalle: "", de: ["a", "c"] }];
  assert.deepEqual(suAdelantosDe(l, "b").map((x: { id: string; suyo: boolean }) => [x.id, x.suyo]), [["1", true], ["2", false]]);
  assert.deepEqual(suAdelantosDe(l, "a").map((x: { id: string }) => x.id), ["2", "3"]);
  assert.deepEqual(suAdelantosDe(null, "a"), []);
});

test("la caja fuerte: se puede cargar, no se cobra en ella y el cajero no paga desde ahí", () => {
  const c = C.limpiarCuenta({ sucursal: "tsl", tipo: "fuerte", nombre: "CAJA FUERTE", saldoInicial: 100, desde: "2026-12-31", comprobantes: "arca" });
  assert.ok(typeof c !== "string", String(c));
  assert.deepEqual([c.tipo, c.comprobantes, c.banco], ["fuerte", "", ""]);
  for (const f of ["01-Efectivo", "02-Transferencia"]) assert.match(String(C.cajaParaCobro({ ...c, sucursal: "tsl" }, "tsl", f)), /caja/);
  const pide = { idLocal: "x", tipo: "retiro", cuentaId: "k", cuentaDestinoId: null, monto: 1, sentido: null, rubro: "", detalle: "", iva: 0, reparto: null, fecha: null } as const;
  assert.match(String(C.puedeMover({ permisos: ["caja"], sucursales: ["tsl"] }, pide, { ...c, id: "k" }, null)), /efectivo/);
  assert.equal(C.puedeMover({ permisos: ["cuentas"], sucursales: null }, pide, { ...c, id: "k" }, null), null);
});

test("eliminar un retiro: desde lo que se debe, con motivo, y queda en los eliminados", () => {
  assert.match(src, /data-de-elim="/);
  assert.match(src, /id="deVerElim"> ver los eliminados/);
  assert.match(src, /tfAbrir\(x\.dataset\.deElim, true\)/);
});

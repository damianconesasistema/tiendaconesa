// node --test scripts/pruebas/punto-pagos-cuotas.test.ts
// V.0.12.174. Damián, 29/12/2026: al editar o eliminar una cuota, elegir "esta
// y las que faltan" para no hacerlas de a una. Datos inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cuotaQueSigue, type DatosPago, fechasQueSiguen, limpiarCambioPago, mesSiguiente } from "../../src/lib/punto-pagos-reglas.ts";

const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
const BASE = { id: "abc123", version: 2, proveedor: "PERSONA INVENTADA", sucursal: "tsl", monto: 100, vence: "2027-01-01", tipo: "gasto", rubro: "Varios", avisar: 3 };
const dato = (x: Partial<DatosPago> = {}): DatosPago => ({
  proveedorId: null, proveedor: "PERSONA INVENTADA", sucursal: "tsl", concepto: "Algo en cuotas", monto: 100, moneda: "ARS", vence: "2027-06-30", vence2: "",
  forma: "", nroCheque: "", tipo: "gasto", rubro: "Sueldos", repetir: false, avisar: 3, nota: "", ...x,
});

test("las fechas de las que faltan: se corren igual, una por mes, o cada tantos días", () => {
  const siguen = ["2027-08-29", "2027-09-28"];
  assert.deepEqual(fechasQueSiguen("2027-06-30", "2027-07-05", siguen, "corre", 30), ["2027-09-03", "2027-10-03"]);
  assert.deepEqual(fechasQueSiguen("2027-06-30", "2027-06-30", siguen, "corre", 30), siguen, "sin tocar la fecha quedan como estaban");
  assert.deepEqual(fechasQueSiguen("2027-06-30", "2027-01-01", siguen, "mes", 30), ["2027-02-01", "2027-03-01"]);
  assert.deepEqual(fechasQueSiguen("2027-06-30", "2027-01-31", [...siguen, "x"], "mes", 30), ["2027-02-28", "2027-03-31", "2027-04-30"], "un mes corto no arrastra el día");
  assert.deepEqual(fechasQueSiguen("2027-06-30", "2027-12-20", siguen, "dias", 15), ["2028-01-04", "2028-01-19"]);
  assert.equal(mesSiguiente("2027-12-31"), "2028-01-31");
  assert.equal(mesSiguiente("2028-01-31"), "2028-02-29");
});

test("a las que faltan les va el rubro y a quién; lo demás, solo si se cambió", () => {
  const antes = dato(), f = dato({ monto: 100.04, forma: "echeq", nroCheque: "77", nota: "la última", vence: "2027-08-29" });
  const a = cuotaQueSigue(antes, dato({ rubro: "Aguinaldo", proveedor: "OTRA PERSONA", sucursal: "srl", vence: "2027-01-01", nroCheque: "1" }), f, "2027-02-01");
  assert.deepEqual(a, { ...f, rubro: "Aguinaldo", proveedor: "OTRA PERSONA", sucursal: "srl", vence: "2027-02-01" });
  // Aunque la cuota que se edita ya tuviera el rubro nuevo de antes.
  assert.equal(cuotaQueSigue(dato({ rubro: "Aguinaldo" }), dato({ rubro: "Aguinaldo" }), f, f.vence).rubro, "Aguinaldo");
  const b = cuotaQueSigue(antes, dato({ monto: 250, forma: "efectivo", nota: "nueva", avisar: 7, concepto: "Otro" }), f, f.vence);
  assert.deepEqual([b.monto, b.moneda, b.forma, b.nroCheque, b.nota, b.avisar, b.concepto], [250, "ARS", "efectivo", "", "nueva", 7, "Otro"]);
  // La moneda y el monto van juntos: nunca $ 100 pasan a ser US$ 100.
  const c = cuotaQueSigue(antes, dato({ moneda: "USD" }), dato({ monto: 5000 }), f.vence);
  assert.deepEqual([c.monto, c.moneda], [100, "USD"]);
  // El 2º vencimiento se corre con su cuota.
  const luz = cuotaQueSigue(dato({ rubro: "Luz" }), dato({ rubro: "Luz" }), dato({ rubro: "Luz", vence: "2027-03-10", vence2: "2027-03-20" }), "2027-03-15");
  assert.deepEqual([luz.vence, luz.vence2], ["2027-03-15", "2027-03-25"]);
});

test("lo que llega de la página: el alcance y las fechas", () => {
  const solo = limpiarCambioPago(BASE);
  assert.ok(typeof solo !== "string" && !solo.siguen && solo.fechas === undefined);
  const a = limpiarCambioPago({ ...BASE, siguen: true, fechas: "mes" });
  assert.ok(typeof a !== "string" && a.siguen === true && a.fechas === "mes");
  const b = limpiarCambioPago({ ...BASE, siguen: true, fechas: "dias", cada: "15" });
  assert.ok(typeof b !== "string" && b.fechas === "dias" && b.cada === 15);
  const c = limpiarCambioPago({ ...BASE, siguen: true });
  assert.ok(typeof c !== "string" && c.fechas === undefined, "una página abierta de antes: las fechas se corren igual");
  for (const cada of [0, 367, "x", 1.5]) assert.match(limpiarCambioPago({ ...BASE, siguen: true, fechas: "dias", cada }) as string, /cada cuántos días/i);
  assert.match(limpiarCambioPago({ ...BASE, siguen: true, fechas: "otra" }) as string, /fechas/);
});

test("la ventana muestra las mismas fechas que guarda el servidor", () => {
  const i = fuente.indexOf("/* [pgcuo:ini] */"), f = fuente.indexOf("/* [pgcuo:fin] */");
  assert.ok(i > 0 && f > i, "falta el bloque de la pantalla");
  const js = new Function("return `" + fuente.slice(i, f) + "`;")() as string;
  const x = new Function("pgSumarDias", "PG", js + "return { pgFechasSiguen, pgFaltan };")(
    (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10),
    { d: { pagos: [
      { id: "e", grupo: "g", cuota: 5, estado: "pendiente" }, { id: "a", grupo: "g", cuota: 1, estado: "pendiente" }, { id: "c", grupo: "g", cuota: 3, estado: "pendiente" },
      { id: "b", grupo: "g", cuota: 2, estado: "anulado" }, { id: "d", grupo: "g", cuota: 4, estado: "pagado" }, { id: "z", grupo: "otro", cuota: 6, estado: "pendiente" },
    ] } },
  ) as { pgFechasSiguen: typeof fechasQueSiguen; pgFaltan: (p: object | null) => { id: string }[] };
  const siguen = ["2027-08-29", "2027-09-28", "2027-10-28", "2027-11-27"];
  for (const antes of ["2027-06-30", "2028-02-29"]) for (const ahora of ["2027-01-01", "2027-01-31", "2027-12-30", "2028-02-29"])
    for (const modo of ["corre", "mes", "dias"] as const) for (const cada of [1, 15, 30])
      assert.deepEqual(x.pgFechasSiguen(antes, ahora, siguen, modo, cada), fechasQueSiguen(antes, ahora, siguen, modo, cada));
  // Las que faltan: pendientes y con número más alto, en orden.
  assert.deepEqual(x.pgFaltan({ id: "a", grupo: "g", cuota: 1, cuotas: 5 }).map((p) => p.id), ["c", "e"]);
  assert.deepEqual(x.pgFaltan({ id: "e", grupo: "g", cuota: 5, cuotas: 5 }), []);
  assert.deepEqual(x.pgFaltan({ id: "a", grupo: "g", cuota: 1, cuotas: 5, semana: {} }), [], "por semana tiene lo suyo");
  assert.deepEqual(x.pgFaltan(null), []);
});

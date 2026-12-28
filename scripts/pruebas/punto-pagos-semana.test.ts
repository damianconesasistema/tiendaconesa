// node --test scripts/pruebas/punto-pagos-semana.test.ts
// V.0.12.162. Damián, 28/12/2026: "daniel ... tiene ese gasto que el quiere
// hacerlo en 4 cuotas o mas y que sea semanal". Eligió: el total del mes es
// siempre el mismo, repartido en los sábados que tenga (4 o 5).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  armarCuotas, FORMAS_PAGO, limpiarCambioPago, limpiarPedidoPago, planSemanas, revisarExcelPagos, semanasDelMes, semanasDesde, type Pago,
} from "../../src/lib/punto-pagos-reglas.ts";

const leer = (f: string) => readFileSync(new URL("../../" + f, import.meta.url), "utf8");
const BASE = { idLocal: "prueba-0001", proveedor: "GASTO INVENTADO", sucursal: "tsl", monto: 80000, vence: "2027-01-02", tipo: "gasto", rubro: "Varios", forma: "efectivo", avisar: 3 };

test("los sábados de cada mes: 5 en enero de 2027, 4 en febrero", () => {
  assert.deepEqual(semanasDelMes("2027-01", 6), ["2027-01-02", "2027-01-09", "2027-01-16", "2027-01-23", "2027-01-30"]);
  assert.deepEqual(semanasDelMes("2027-02", 6), ["2027-02-06", "2027-02-13", "2027-02-20", "2027-02-27"]);
  assert.deepEqual(semanasDesde("2027-01-16"), ["2027-01-16", "2027-01-23", "2027-01-30"]);
  assert.deepEqual(semanasDesde("2026-12-30"), ["2026-12-30"], "no se pasa al mes que viene");
  for (let m = 1; m <= 12; m++) for (let d = 0; d < 7; d++) {
    const l = semanasDelMes(`2028-${String(m).padStart(2, "0")}`, d);
    assert.ok(l.length === 4 || l.length === 5);
    assert.ok(l.every((x) => x.startsWith(`2028-${String(m).padStart(2, "0")}`) && new Date(x + "T12:00:00Z").getUTCDay() === d));
  }
});

test("el mes suma siempre el total, al centavo", () => {
  for (const [mes, total] of [["2027-01", 80000], ["2027-02", 80000], ["2027-01", 100000.01], ["2027-05", 33333.33]] as const) {
    const p = planSemanas(total, semanasDelMes(mes, 6), [], 1, "ARS");
    assert.ok(typeof p !== "string");
    assert.equal(p.reduce((s, x) => s + Math.round(x.monto * 100), 0), Math.round(total * 100));
    assert.deepEqual(p.map((x) => x.cuota), p.map((_, i) => i + 1));
  }
  const e = planSemanas(80000, semanasDelMes("2027-01", 6), [], 1, "ARS");
  assert.ok(typeof e !== "string" && e.every((x) => x.monto === 16000));
});

test("si ya se pagó algo del mes, se reparte lo que falta", () => {
  const otros = [{ cuota: 1, monto: 16000, vence: "2027-01-02" }, { cuota: 2, monto: 16000, vence: "2027-01-09" }];
  const p = planSemanas(110000, semanasDesde("2027-01-16"), otros, 3, "ARS");
  assert.deepEqual(p, [
    { cuota: 3, monto: 26000, vence: "2027-01-16" }, { cuota: 4, monto: 26000, vence: "2027-01-23" }, { cuota: 5, monto: 26000, vence: "2027-01-30" },
  ]);
  assert.match(planSemanas(32000, semanasDesde("2027-01-16"), otros, 3, "ARS") as string, /ya hay/);
  // El último ya pagado por adelantado: ni se pisa el día ni el número.
  assert.deepEqual(planSemanas(80000, semanasDesde("2027-01-16"), [...otros, { cuota: 5, monto: 16000, vence: "2027-01-30" }], 3, "ARS"), [
    { cuota: 3, monto: 16000, vence: "2027-01-16" }, { cuota: 4, monto: 16000, vence: "2027-01-23" },
  ]);
});

test("agendar uno nuevo por semana: las cuotas salen solas de la fecha", () => {
  const p = limpiarPedidoPago({ ...BASE, repetir: true, porSemana: true });
  assert.ok(typeof p !== "string", String(p));
  assert.equal(p.cuotas, 5);
  assert.equal(p.cada, 7);
  assert.equal(p.repetir, true);
  assert.deepEqual(p.semana, { mes: "2027-01", dia: 6, total: 80000 });
  assert.deepEqual(armarCuotas(p).map((c) => c.vence), semanasDelMes("2027-01", 6));
  const sin = limpiarPedidoPago({ ...BASE, repetir: true });
  assert.ok(typeof sin !== "string" && sin.semana === undefined && sin.cuotas === 1);
  // Las cuotas de siempre siguen igual, y con "todos los meses" siguen sin ir juntas.
  assert.match(limpiarPedidoPago({ ...BASE, repetir: true, cuotas: 4, cada: 7 }) as string, /una sola cuota/);
  const una = limpiarPedidoPago({ ...BASE, cuotas: 4, cada: 7, porSemana: true });
  assert.ok(typeof una !== "string" && una.semana === undefined && una.cuotas === 4, "por semana va solo con «se repite»");
});

test("cambiar: se dice si es por semana y si va a los que siguen", () => {
  const c = { ...BASE, id: "abc123", version: 2 };
  const a = limpiarCambioPago({ ...c, repetir: true, porSemana: true });
  assert.ok(typeof a !== "string" && a.porSemana === true && !a.siguen);
  const b = limpiarCambioPago({ ...c, repetir: true, porSemana: true, siguen: true });
  assert.ok(typeof b !== "string" && b.siguen === true);
  const d = limpiarCambioPago({ ...c, repetir: false, porSemana: true });
  assert.ok(typeof d !== "string" && !d.porSemana);
});

test("la ventana muestra las mismas fechas y montos que guarda el servidor", () => {
  const src = leer("src/app/sistema/punto.ts");
  const i = src.indexOf("/* [pgsem:ini] */"), f = src.indexOf("/* [pgsem:fin] */");
  assert.ok(i > 0 && f > i, "falta el bloque de la pantalla");
  const js = new Function("return `" + src.slice(i, f) + "`;")() as string;
  const x = new Function("pgSumarDias", js + "return { pgSemanas, pgSemanasMes, pgPlanSem };")(
    (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10),
  ) as { pgSemanas: (d: string) => string[]; pgSemanasMes: (m: string, d: number) => string[]; pgPlanSem: (t: number, f: string[], o: unknown[]) => { monto: number; vence: string }[] | null };
  for (let m = 1; m <= 12; m++) for (let d = 0; d < 7; d++) {
    const mes = `2027-${String(m).padStart(2, "0")}`;
    assert.deepEqual(x.pgSemanasMes(mes, d), semanasDelMes(mes, d));
  }
  for (const d of ["2027-01-02", "2027-01-16", "2027-01-31", "2026-12-30", "2028-02-01"]) assert.deepEqual(x.pgSemanas(d), semanasDesde(d));
  const otros = [{ cuota: 1, monto: 16000, vence: "2027-01-02" }, { cuota: 5, monto: 16000.5, vence: "2027-01-30" }];
  for (const t of [80000, 100000.01, 33333.33, 20]) for (const o of [[], otros]) {
    const s = planSemanas(t, semanasDesde("2027-01-09"), o, 2, "ARS");
    const p = x.pgPlanSem(t, semanasDesde("2027-01-09"), o);
    if (typeof s === "string") assert.equal(p, null);
    else assert.deepEqual(p, s.map(({ monto, vence }) => ({ monto, vence })));
  }
});

test("el Excel no corta ni revive el reparto por semana", () => {
  const p = (x: object) => ({ ...BASE, id: "abc123", version: 2, grupo: "g", cuota: 2, cuotas: 5, estado: "pendiente", moneda: "ARS", nota: "", concepto: "", nroCheque: "", proveedorId: null, monto: 16000, vence: "2027-01-09",
    semana: { mes: "2027-01", dia: 6, total: 80000 }, repetir: true, ...x }) as unknown as Pago;
  const subir = (pago: Pago, monto: number, repite: string) => {
    const r = revisarExcelPagos([["Vence", "A quién", "Monto", "Se repite", "Código"], ["09/01/2027", "GASTO INVENTADO", monto, repite, "abc123.2"]],
      { pagos: [pago], rubros: ["Varios"], rubrosPersonales: [], avisar: 3, noPuede: () => null });
    assert.ok(typeof r !== "string", String(r));
    return r;
  };
  assert.equal(subir(p({}), 16000, "sí").iguales, 1);
  const x = subir(p({}), 17000, "sí").renglones[0];
  assert.deepEqual(x.cambios.map((k) => k.campo), ["Monto"]);
  assert.match(subir(p({}), 16000, "no").renglones[0].error ?? "", /por semana/);
  assert.equal(subir(p({ repetir: false }), 16000, "").iguales, 1, "uno que se cortó no molesta");
  assert.match(subir(p({ repetir: false }), 16000, "sí").renglones[0].error ?? "", /por semana/);
});

test("débito automático es una forma de pago, y en el Excel también", () => {
  const p = limpiarPedidoPago({ ...BASE, forma: "debito" });
  assert.ok(typeof p !== "string" && p.forma === "debito" && p.nroCheque === "");
  const src = leer("src/app/sistema/punto.ts");
  const enPantalla = /const PG_FORMAS = (\{.*\});/.exec(src);
  assert.ok(enPantalla);
  assert.deepEqual(Object.keys(new Function("return " + enPantalla[1])()).sort(), ["", ...FORMAS_PAGO].sort(), "la pantalla y el servidor tienen las mismas formas");
  const r = revisarExcelPagos(
    [["Vence", "A quién", "Monto", "Paga", "Forma", "Código"], ["15/02/2027", "PRUEBA SA", 1000, "TRASLASIERRA", "Débito automático", ""], ["16/02/2027", "PRUEBA SA", 1000, "TRASLASIERRA", "debito", ""]],
    { pagos: [], rubros: [], rubrosPersonales: [], avisar: 3, noPuede: () => null },
  );
  assert.ok(typeof r !== "string", String(r));
  assert.deepEqual(r.renglones.map((x) => x.datos?.forma ?? x.error), ["debito", "debito"]);
});

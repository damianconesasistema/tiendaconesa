// V.0.12.175 (Damián, 29/12/2026: "puede ser que en calendario los gastos
// personales en el Excel que arma no figuran?"). Lo que se repite todos los
// meses está agendado una sola vez: el calendario arma lo que viene, con las
// mismas fechas y montos que después agenda el servidor.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mesSiguiente, planSemanas, semanasDelMes } from "../../src/lib/punto-pagos-reglas.ts";

type P = Record<string, unknown> & { vence: string; monto: number; previsto?: boolean };
type Mes = { titulo: string; n: number; total: number; usd: number; prev: number; prevUsd: number };
const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
const m = /\/\* \[calpg:ini\] \*\/([\s\S]*?)\/\* \[calpg:fin\] \*\//.exec(fuente);
assert.ok(m, "falta el bloque [calpg]");
const f = new Function(`${m[1].replace(/\\\\/g, "\\")}; return { prev: pgPrevistos, cal: pgCalendario, tot: pgTotalMeses };`)() as {
  prev: (pagos: P[], todos: P[], hoy: string, sueldos?: object[]) => P[];
  cal: (pagos: P[], hoy: string, pag: boolean) => Mes[];
  tot: (meses: Mes[]) => { n: number; total: number; prev: number; prevUsd: number; tipos: string[]; filas: Mes[] };
};
const HOY = "2026-12-29";
const LUZ: P = { id: "p1", grupo: "g1", tipo: "personal", rubro: "Luz", proveedor: "Luz (prueba)", concepto: "Luz de la casa", sucursal: "tsl", moneda: "ARS",
  forma: "efectivo", nroCheque: "", monto: 100.5, vence: "2027-01-10", vence2: "", cuota: 1, cuotas: 1, repetir: true, semana: null, estado: "pendiente", marcaPago: null };
const prev = (l: P[], todos = l) => f.prev(l, todos, HOY);

test("lo que se repite sale en cada mes, hasta el mismo mes del año que viene", () => {
  const l = prev([LUZ]);
  assert.equal(l.length, 11);
  assert.deepEqual([l[0].vence, l[10].vence], ["2027-02-10", "2027-12-10"]);
  assert.ok(l.every((p) => p.previsto === true && p.monto === 100.5 && p.tipo === "personal" && p.concepto === "Luz de la casa"));
  assert.equal(LUZ.previsto, undefined, "lo agendado no se toca");
});

test("solo lo pendiente que se repite: ni cuotas, ni una vez, ni pagado, ni sueldos", () => {
  assert.deepEqual(prev([{ ...LUZ, repetir: false }, { ...LUZ, repetir: false, cuotas: 6 }, { ...LUZ, estado: "pagado" }, { ...LUZ, estado: "anulado" }, { ...LUZ, sueldos: true }]), []);
});

test("las fechas son las que pone el servidor, también desde un 31", () => {
  let v = "2026-12-31";
  const espera: string[] = [];
  while (espera.length < 12) espera.push((v = mesSiguiente(v)));
  assert.deepEqual(prev([{ ...LUZ, vence: "2026-12-31" }]).map((p) => p.vence), espera);
});

test("el concepto que nombra un mes no se repite en los otros, ni el N° de cheque", () => {
  const [p] = prev([{ ...LUZ, concepto: "Factura Enero", forma: "echeq", nroCheque: "123", vence2: "2027-01-20" }]);
  assert.deepEqual([p.concepto, p.nroCheque, p.vence2], ["", "", ""]);
});

test("por semana: los del mes salen una vez, con el total repartido como el servidor", () => {
  const semana = { mes: "2027-01", dia: 6, total: 1000 }, fechas = semanasDelMes("2027-01", 6);
  const ene = fechas.map((vence, i): P => ({ ...LUZ, id: `s${i}`, grupo: "sem", tipo: "gasto", vence, monto: 200, cuota: i + 1, cuotas: fechas.length, semana }));
  const l = prev(ene);
  for (const mes of ["2027-02", "2027-05", "2027-12"]) {
    const plan = planSemanas(1000, semanasDelMes(mes, 6), [], 1, "ARS");
    assert.ok(typeof plan === "object");
    assert.deepEqual(l.filter((p) => p.vence.startsWith(mes)).map((p) => ({ cuota: p.cuota, monto: p.monto, vence: p.vence })), plan);
  }
  // Si los del mes que viene ya están agendados, sigue solo desde esos.
  const pagada: P = { ...ene[4], estado: "pagado", marcaPago: "marca-1" };
  const feb = semanasDelMes("2027-02", 6).map((vence, i): P => ({ ...ene[0], id: `f${i}`, grupo: "m-marca-1", vence, monto: 250, cuota: i + 1, cuotas: 4, semana: { ...semana, mes: "2027-02" } }));
  const con = prev([...ene.slice(0, 4), ...feb], [...ene.slice(0, 4), pagada, ...feb]);
  assert.equal(con.filter((p) => p.vence.startsWith("2027-02")).length, 0);
  assert.equal(con.filter((p) => p.vence.startsWith("2027-03")).length, semanasDelMes("2027-03", 6).length);
});

test("suma en el mes y en la solapa Total, y se sabe cuánto es previsto", () => {
  const usd: P = { ...LUZ, id: "p2", grupo: "g2", tipo: "gasto", moneda: "USD", monto: 10 };
  const meses = f.cal([LUZ, usd, ...prev([LUZ, usd])], HOY, false), t = f.tot(meses);
  assert.deepEqual(meses.map((x) => x.n), [0, ...Array(12).fill(2)]);
  assert.deepEqual([meses[1].total, meses[1].prev, meses[1].prevUsd], [100.5, 0, 0], "enero está agendado");
  assert.deepEqual([meses[2].total, meses[2].usd, meses[2].prev, meses[2].prevUsd], [100.5, 10, 100.5, 10]);
  assert.deepEqual([t.n, t.total, t.prev, t.prevUsd, t.tipos], [24, 1206, 1105.5, 110, ["gasto", "personal"]]);
  // Sin nada que se repita, queda como estaba.
  assert.equal(f.tot(f.cal([{ ...LUZ, repetir: false }], HOY, false)).prev, 0);
});

test("los sueldos que arma el servidor, si en lo que se mira hay sueldos de esa sucursal", () => {
  const sueldos = [{ sucursal: "tsl", vence: "2027-02-06", monto: 300, personas: 2 }, { sucursal: "srl", vence: "2027-02-10", monto: 900, personas: 1 }];
  const ene: P = { ...LUZ, id: "s", tipo: "gasto", rubro: "Sueldos", vence: "2027-01-02", repetir: false, sueldos: 2 };
  const l = f.prev([ene], [ene], HOY, sueldos);
  assert.deepEqual(l.map((p) => [p.proveedor, p.vence, p.monto, p.previsto]), [["Sueldos · 2 personas", "2027-02-06", 300, true]]);
  assert.deepEqual(f.prev([{ ...ene, sueldos: 0 }], [ene], HOY, sueldos), []);
});

// "el sueldo debería estar en verde": en el Calendario los sueldos son un tipo aparte.
test("V.0.12.178: en el total, los sueldos van aparte de los gastos", () => {
  const sec = /\/\* \[secpg:ini\] \*\/([\s\S]*?)\/\* \[secpg:fin\] \*\//.exec(fuente);
  assert.ok(sec, "falta el bloque [secpg]");
  const tipoP = new Function("COLL_ES", `${sec[1].replace(/\\\\/g, "\\")}; return pgSecDe;`)(new Intl.Collator("es")) as (p: unknown) => string;
  const sueldo = { ...LUZ, id: "s", tipo: "gasto", rubro: "Sueldos", vence: "2027-01-02", monto: 300, repetir: false, sueldos: 2 };
  const meses = f.cal([{ ...LUZ, tipo: "gasto", vence: "2027-01-05", monto: 100 }, sueldo], HOY, false);
  const t = (f.tot as unknown as (m: unknown, tipo: typeof tipoP) => { tipos: string[]; total: number; por: Record<string, number> })(meses, tipoP);
  assert.deepEqual(t.tipos, ["sueldos", "gasto"]);
  assert.deepEqual(t.por, { sueldos: 300, gasto: 100 });
  assert.equal(t.total, 400);
  // Cada tipo que puede salir tiene su color, también el previsto.
  for (const k of ["pago-proveedor", "sueldos", "gasto", "personal"]) assert.match(fuente, new RegExp(`"prev-${k}":\\["FF`));
});

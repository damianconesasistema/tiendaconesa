// V.0.12.163 (Damián: "debería ser independiente por sucursal la parte de
// Gerencia"): la agenda de pagos, su aviso, Rentabilidad y Empleados muestran
// solo lo de la sucursal elegida arriba. Datos inventados.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { avisoPorSucursal, type Pago } from "../../src/lib/punto-pagos-reglas.ts";

const HOY = "2026-12-28";
const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
const bloque = (n: string) => {
  const m = new RegExp(`/\\* \\[${n}:ini\\] \\*/([\\s\\S]*?)/\\* \\[${n}:fin\\] \\*/`).exec(fuente);
  assert.ok(m, `falta el bloque [${n}]`);
  return m[1].replace(/\\\\/g, "\\");
};
const pg = (sucursal: string, proveedor: string, vence: string, monto: number, estado = "pendiente") =>
  ({ sucursal, proveedor, vence, monto, estado, avisar: 3, moneda: "ARS" }) as unknown as Pago;
const PAGOS = [
  pg("tsl", "Luz inventada", "2026-12-20", 1000),
  pg("tsl", "Agua inventada", "2026-12-28", 500),
  pg("tsl", "Paga ya", "2026-12-20", 9000, "pagado"),
  pg("srl", "Gas inventado", "2026-12-30", 300),
];

test("el aviso de pagos se cuenta por sucursal, sin mezclar montos ni nombres", () => {
  const a = avisoPorSucursal(PAGOS, HOY);
  assert.deepEqual(Object.keys(a).sort(), ["srl", "tsl"]);
  assert.equal(a.tsl.resumen.vencido.n, 1);
  assert.equal(a.tsl.resumen.vencido.total, 1000);
  assert.equal(a.tsl.resumen.hoy.total, 500);
  assert.equal(a.srl.resumen.vencido.n, 0);
  assert.equal(a.srl.resumen.pronto.total, 300);
  assert.deepEqual(a.srl.quienes.pronto.lista.map((x) => x.proveedor), ["Gas inventado"]);
  assert.deepEqual(a.srl.quienes.vencido.lista, []);
  assert.deepEqual(avisoPorSucursal([], HOY), {});
});

test("la agenda muestra solo los pagos de la sucursal de arriba", () => {
  const de = new Function(`${bloque("sucagenda")}; return pgDeSuc;`)() as (l: Pago[] | undefined, s: string) => Pago[];
  assert.deepEqual(de(PAGOS, "srl").map((p) => p.proveedor), ["Gas inventado"]);
  assert.equal(de(PAGOS, "cnc").length, 0);
  assert.equal(de(PAGOS, "tsl").length, 3);
  assert.deepEqual(de(undefined, "tsl"), []);
});

// V.0.12.166 (Damián, en CONESA SRL con "En TRASLASIERRA hay 4 pagos
// vencidos…" arriba): "no debería ver eso de los vencimientos de Traslasierra".
test("el aviso de arriba: en CONESA SRL no aparece nada de Traslasierra", () => {
  const f = /\nfunction pintarAvisoPagos\(\)\{[\s\S]*?\n\}/.exec(fuente);
  assert.ok(f, "falta pintarAvisoPagos");
  const pintar = (suc: string) => {
    const b = { hidden: false, className: "", innerHTML: "", dataset: {} as Record<string, string> };
    let nav = -1;
    new Function("document", "PG", "pgPuede", "puede", "marcarNavPg", "sucDeTrabajo", "pgHoy", "sessionStorage", "PG_AVISO_KEY", "pgTot", "pgQuienesTxt", "txt", "sucDe",
      `${f[0].replace(/\\\\/g, "\\")}; pintarAvisoPagos();`)(
      { getElementById: () => b }, { avisos: { d: avisoPorSucursal(PAGOS.slice(0, 3), HOY), hoy: HOY } }, () => true, () => true, (n: number) => { nav = n; },
      () => suc, () => HOY, { getItem: () => null }, "k", (n: number) => "$" + n, () => "", (t: string) => t, (id: string) => ({ n: id === "tsl" ? "TRASLASIERRA" : "CONESA SRL" }),
    );
    return { ...b, nav };
  };
  const srl = pintar("srl");
  assert.equal(srl.hidden, true);
  assert.equal(srl.innerHTML, "");
  assert.equal(srl.nav, 0);
  const tsl = pintar("tsl");
  assert.equal(tsl.hidden, false);
  assert.match(tsl.innerHTML, /TRASLASIERRA/);
  assert.equal(tsl.nav, 2);
});

test("al agendar en Buenos Aires se elige entre las dos de ahí, sin Traslasierra", () => {
  const f = new Function(`${bloque("sucpago")}; return sucsDePago;`)() as
    (sucs: { id: string }[], actual: string, p: { sucursal: string } | null) => { id: string }[];
  const todas = [{ id: "srl" }, { id: "cnc" }, { id: "tsl" }], ids = (l: { id: string }[]) => l.map((s) => s.id).join();
  assert.equal(ids(f(todas, "srl", null)), "srl,cnc");
  assert.equal(ids(f(todas, "cnc", { sucursal: "srl" })), "srl,cnc");
  assert.equal(ids(f(todas, "srl", { sucursal: "tsl" })), "srl,cnc,tsl", "cambiar uno de Traslasierra no se lo pasa a otra");
  assert.equal(ids(f([{ id: "tsl" }], "srl", null)), "tsl", "el que solo tiene Traslasierra");
});

test("la lista de a quién se le paga no ofrece los de la otra zona", () => {
  const f = new Function("COLL_ES", "sucDe", `${bloque("destinos")}; return pgAQuien;`)(
    new Intl.Collator("es"), (id: string) => ({ n: id }),
  ) as (tipo: string, rubro: string, prvs: string[], destinos: unknown[], sucs?: { id: string }[]) => { v: string }[];
  const dest = [
    { nombre: "Dueño del local", tipo: "gasto", rubro: "Alquiler", sucursal: "tsl" },
    { nombre: "El contador", tipo: "gasto", rubro: "", sucursal: "" },
    { nombre: "Portería", tipo: "gasto", rubro: "", sucursal: "cnc" },
  ];
  assert.deepEqual(f("gasto", "", [], dest, [{ id: "srl" }, { id: "cnc" }]).map((x) => x.v), ["El contador", "Portería"]);
  assert.deepEqual(f("gasto", "", [], dest, [{ id: "tsl" }]).map((x) => x.v), ["Dueño del local", "El contador"]);
  assert.equal(f("gasto", "", [], dest).length, 3);
});

test("en Empleados, la gente de la sucursal de arriba (el que está en dos sale en las dos)", () => {
  const m = /const emDeSuc = .*;/.exec(fuente), s = /function emSucs\(e\)\{.*\}/.exec(fuente);
  assert.ok(m && s, "falta emDeSuc");
  const f = new Function(`${s[0]}; ${m[0]}; return emDeSuc;`)() as (l: unknown[], suc: string) => { nombre: string }[];
  const l = [{ nombre: "Ana", sucursal: "tsl" }, { nombre: "Beto", sucursal: "srl,cnc" }];
  assert.deepEqual(f(l, "tsl").map((e) => e.nombre), ["Ana"]);
  assert.deepEqual(f(l, "cnc").map((e) => e.nombre), ["Beto"]);
});

test("Gastos por día: solo los de la sucursal de arriba, del más nuevo al más viejo", () => {
  const f = new Function(`${bloque("ctadias")}; return ctaPorDia;`)() as (ps: unknown, suc: string) => { dia: string; monto: number }[];
  const ps = { tsl: { total: 30, porDia: { "2026-12-01": 10, "2026-12-05": 20 } }, srl: { total: 7, porDia: { "2026-12-03": 7, "2026-12-04": 0 } } };
  assert.deepEqual(f(ps, "tsl"), [{ dia: "2026-12-05", monto: 20 }, { dia: "2026-12-01", monto: 10 }]);
  assert.deepEqual(f(ps, "srl"), [{ dia: "2026-12-03", monto: 7 }]);
  assert.deepEqual(f(ps, "cnc"), []);
});

test("no queda ningún «Todas» en Gerencia: ni en la agenda ni en Empleados", () => {
  assert.doesNotMatch(fuente, /Todas las razones sociales<\/option>/);
  assert.doesNotMatch(fuente, /id="pgSuc"|PG\.suc\b|id="emSuc"|EM\.suc\b/);
});

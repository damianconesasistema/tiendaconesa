// node --test scripts/pruebas/punto-pagos-dolares.test.ts
// V.0.12.157 (Damián: "se puede agendar pagos en dólares si hay deuda en
// dólares"): un pago lleva su moneda. Todo inventado.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  type Pago, avisoPush, cotizacionDe, dolaresTxt, limpiarCambioPago, limpiarCorreccion, limpiarExcelPagos, limpiarPedidoPagar, limpiarPedidoPago,
  numeroDeExcel, plataTxt, queCambia, quienesAviso, resumenAgenda, revisarExcelPagos,
} from "../../src/lib/punto-pagos-reglas.ts";
import { type PagoParaReparto, agendaDeFactura, limpiarFactura, repartirPagos } from "../../src/lib/punto-facturas-prv-reglas.ts";

const BASE = { idLocal: "carga-123456", proveedor: "Proveedor Importador", sucursal: "srl", monto: 1500.5, vence: "2027-01-10" };
const HOY = "2026-12-28";

test("agendar: sin decir la moneda es en pesos; en dólares queda en dólares, también en cuotas", () => {
  const p = limpiarPedidoPago(BASE), u = limpiarPedidoPago({ ...BASE, moneda: "USD", cuotas: 3 });
  assert.equal(typeof p === "object" && p.moneda, "ARS");
  assert.equal(typeof u === "object" && u.moneda, "USD");
  assert.equal(typeof u === "object" && u.monto, 1500.5);
  assert.match(String(limpiarPedidoPago({ ...BASE, moneda: "EUR" })), /pesos o en dólares/);
  const c = limpiarCambioPago({ ...BASE, id: "p1", version: 2, moneda: "USD" });
  assert.equal(typeof c === "object" && c.moneda, "USD");
});

test("cómo se escribe cada moneda", () => {
  assert.equal(plataTxt(1500.5, "USD"), "US$ 1.500,50");
  assert.equal(plataTxt(1500.5, "ARS"), "$ 1.500,50");
  assert.equal(cotizacionDe(1_500_000, 1000), 1500);
  assert.equal(dolaresTxt(1000, 1_500_000), "US$ 1.000,00 a $ 1.500,00");
});

const PAGAR = { id: "p1", version: 1, idLocal: "pagar-123456", cuentaId: "c1", monto: 1000 };
test("pagar en dólares: lleva los pesos que salen de la cuenta", () => {
  const r = limpiarPedidoPagar({ ...PAGAR, pesos: 1_500_000 }, HOY);
  assert.deepEqual(typeof r === "object" && [r.monto, r.pesos], [1000, 1_500_000]);
  const sin = limpiarPedidoPagar(PAGAR, HOY);
  assert.equal(typeof sin === "object" ? sin.pesos : "x", null);
  // Los pesos nunca pueden ser menos que los dólares.
  assert.match(String(limpiarPedidoPagar({ ...PAGAR, pesos: 1000 }, HOY)), /pesos/);
  assert.match(String(limpiarPedidoPagar({ ...PAGAR, pesos: "mil" }, HOY)), /pesos/);
});

test("pagar en dólares: el IVA y los varios eCheq son en pesos", () => {
  const iva = limpiarPedidoPagar({ ...PAGAR, pesos: 1_500_000, iva: 210_000 }, HOY);
  assert.equal(typeof iva === "object" && iva.iva, 210_000);
  const e = limpiarPedidoPagar({ ...PAGAR, pesos: 1_500_000, partes: [{ monto: 900_000 }, { monto: 600_000, cobro: "2027-01-20" }] }, HOY);
  assert.equal(typeof e === "object" && e.partes.length, 2);
  assert.match(String(limpiarPedidoPagar({ ...PAGAR, pesos: 1_500_000, partes: [{ monto: 400 }, { monto: 600 }] }, HOY)), /no coincide/);
});

test("corregir un gasto en dólares: los dólares y los pesos", () => {
  const c = limpiarCorreccion({ id: "p1", version: 2, monto: 120, pesos: 180_000, iva: 1000 });
  assert.deepEqual(c, { id: "p1", version: 2, monto: 120, iva: 1000, pesos: 180_000 });
  assert.match(String(limpiarCorreccion({ id: "p1", version: 2, monto: 120, pesos: 100 })), /pesos/);
});

const P = (proveedor: string, monto: number, moneda: "ARS" | "USD", vence = HOY) =>
  ({ proveedor, monto, moneda, vence, estado: "pendiente" as const, avisar: 3 });
test("los totales nunca mezclan pesos con dólares", () => {
  const l = [P("Uno", 1000, "ARS"), P("Dos", 500, "USD"), P("Dos", 250.5, "USD"), P("Tres", 100, "ARS", "2026-12-20")];
  const r = resumenAgenda(l, HOY);
  assert.deepEqual(r.hoy, { n: 3, total: 1000, usd: 750.5 });
  assert.deepEqual(r.vencido, { n: 1, total: 100 });
  assert.deepEqual(quienesAviso(l, HOY).hoy.lista.map((x) => [x.proveedor, x.n, x.total, x.usd]), [["Uno", 1, 1000, undefined], ["Dos", 2, 0, 750.5]]);
});

test("el aviso al celular dice los dólares como dólares", () => {
  const a = avisoPush([P("Uno", 1000, "USD"), P("Dos", 2000, "ARS"), P("Dos", 30, "USD")], HOY);
  assert.equal(a?.cuerpo, "Hoy: Dos $ 2.000 + US$ 30 · Uno US$ 1.000");
});

// ---- El Excel
const PAGO: Pago = {
  id: "p1", grupo: "g1", cuota: 1, cuotas: 1, proveedorId: null, proveedor: "Proveedor Importador", sucursal: "srl", concepto: "Griferías",
  monto: 1000, moneda: "USD", pesos: null, vence: "2027-01-15", forma: "", tipo: "pago-proveedor", rubro: "", repetir: false, avisar: 3, nota: "",
  nroCheque: "", estado: "pendiente", version: 4, creadoPor: "prueba", creadoEn: "2026-12-01T12:00:00Z", pagadoDia: null, pagadoPor: null,
  montoPagado: null, cuentaId: null, marcaPago: null, anuladoPor: null, motivo: null, facturas: [],
};
const CTX = { pagos: [PAGO], rubros: [], rubrosPersonales: [], avisar: 3, noPuede: () => null };
const revisar = (tit: string[], ...filas: unknown[][]) => {
  const r = revisarExcelPagos([tit, ...filas], CTX);
  assert.ok(typeof r === "object", String(r));
  return r as Exclude<typeof r, string>;
};
const TIT = ["Vence", "A quién", "Monto", "Moneda", "Paga", "Código (no tocar)"];

test("Excel: con la columna Moneda se puede cambiar; vacía o sin la columna queda la que tenía", () => {
  const f = (monto: unknown, moneda: unknown) => ["15/01/2027", PAGO.proveedor, monto, moneda, "CONESA SRL", "p1.4"];
  assert.equal(revisar(TIT, f(1000, "dólares")).iguales, 1);
  assert.equal(revisar(TIT, f(1000, "")).iguales, 1);
  assert.equal(revisar(TIT, f("US$ 1.000,00", "")).iguales, 1);
  const c = revisar(TIT, f(1000, "pesos")).renglones[0];
  assert.deepEqual(c.cambios, [{ campo: "Monto", antes: "US$ 1.000,00", ahora: "$ 1.000,00" }]);
  assert.equal(c.datos?.moneda, "ARS");
  assert.match(String(revisar(TIT, f(1000, "euros")).renglones[0].error), /moneda/i);
  assert.match(String(revisar(TIT, f("US$ 1.000", "pesos")).renglones[0].error), /moneda/i);
  // Bajado antes de V.0.12.157: no tiene la columna.
  const viejo = revisarExcelPagos([["Vence", "Monto", "Código"], ["15/01/2027", 1200, "p1.4"]], CTX);
  assert.ok(typeof viejo === "object");
  assert.equal(viejo.renglones[0].datos?.moneda, "USD");
});

test("Excel: uno nuevo en dólares, y no confunde uno de igual número en pesos", () => {
  const n = (moneda: string, monto: unknown = 1000) => ["15/01/2027", PAGO.proveedor, monto, moneda, "CONESA SRL", ""];
  const r = revisar(TIT, n("USD"), n("pesos"), n("", "U$S 50"));
  assert.deepEqual(r.renglones.map((x) => [x.que, x.datos?.moneda, x.dudoso]), [["nuevo", "USD", true], ["nuevo", "ARS", false], ["nuevo", "USD", false]]);
  assert.equal(r.renglones[0].cambios[1].ahora, "US$ 1.000,00");
  assert.equal(numeroDeExcel("USD 1.234,50"), 1234.5);
  const x = limpiarExcelPagos({ nuevos: [{ ...r.renglones[0].datos, idLocal: "xl-1234567" }] });
  assert.equal(typeof x === "object" && x.nuevos[0].moneda, "USD");
  assert.equal(queCambia(PAGO, { ...PAGO, moneda: "ARS" }).length, 1);
});

// ---- Las facturas del proveedor
const F = (nro: string, monto: number, moneda?: "USD") => ({ nro, fecha: "2026-12-01", creado: "", monto, dtoPago: 0, ...(moneda ? { moneda } : {}) });
const R = (id: string, estado: string, monto: number, nros: string[], x: Partial<PagoParaReparto> = {}): PagoParaReparto => ({
  id, version: 1, estado, monto, montoPagado: null, pagadoDia: "2026-12-10", vence: "2026-12-20", forma: "", concepto: "", facturas: nros, sucursal: "srl", ...x,
});

test("factura en dólares pagada en dólares: se cuenta en dólares", () => {
  const r = repartirPagos([F("0001-00000001", 1000, "USD")], [R("a", "pagado", 400, ["1-1"], { moneda: "USD", pesos: 600_000 }), R("b", "pendiente", 600, ["1-1"], { moneda: "USD" })]);
  const e = r.porNro["0001-00000001"];
  assert.deepEqual([e.pagado, e.agendado, e.falta], [400, 600, 600]);
  assert.deepEqual(e.pagos.map((p) => [p.monto, p.moneda]), [[400, "USD"], [600, "USD"]]);
  // Un dólar no es un peso: por US$ 0,90 no queda pagada.
  assert.equal(repartirPagos([F("0001-00000001", 1000, "USD")], [R("a", "pagado", 999.1, ["1-1"], { moneda: "USD" })]).porNro["0001-00000001"].falta, 0.9);
});

test("factura en pesos pagada con dólares: cubre los pesos a los que se tomó", () => {
  const r = repartirPagos([F("0001-00000001", 1_200_000)], [R("a", "pagado", 1000, ["1-1"], { moneda: "USD", montoPagado: 1000, pesos: 1_500_000 })]);
  assert.equal(r.porNro["0001-00000001"].falta, 0);
  assert.deepEqual(r.porNro["0001-00000001"].pagos.map((p) => [p.monto, p.moneda]), [[1_200_000, undefined]]);
  // Lo que sobró queda a favor en dólares, como el pago.
  assert.equal(r.aFavor.a, 200);
});

test("monedas distintas sin saber a cuánto: el pago se ve, pero no descuenta números que no son", () => {
  const r = repartirPagos([F("0001-00000001", 1_200_000), F("0001-00000002", 500, "USD")],
    [R("a", "pendiente", 1000, ["1-1"], { moneda: "USD" }), R("b", "pagado", 750_000, ["1-2"])]);
  const uno = r.porNro["0001-00000001"], dos = r.porNro["0001-00000002"];
  assert.deepEqual([uno.pagado, uno.agendado, uno.falta], [0, 0, 1_200_000]);
  assert.deepEqual(uno.pagos.map((p) => [p.monto, p.moneda, p.aparte]), [[1000, "USD", true]]);
  assert.deepEqual([dos.pagado, dos.falta, dos.pagos[0].monto, dos.pagos[0].moneda, dos.pagos[0].aparte], [0, 500, 750_000, undefined, true]);
  assert.deepEqual(r.aFavor, {});
  assert.equal(agendaDeFactura(uno, [{ estado: "pendiente" }]), "pendiente");
});

test("cargar una factura: en pesos salvo que diga dólares", () => {
  const f = { proveedor: "Proveedor Importador", nro: "1-1", monto: 100 };
  const p = limpiarFactura(f), u = limpiarFactura({ ...f, moneda: "USD" });
  assert.equal(typeof p === "object" && p.moneda, "ARS");
  assert.equal(typeof u === "object" && u.moneda, "USD");
  assert.match(String(limpiarFactura({ ...f, moneda: "EUR" })), /pesos o en dólares/);
});

// ---- La página: las cuentas que hace la pantalla y el calendario
const bloque = (nombre: string, dar: string, ...args: [string, unknown][]) => {
  const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
  const m = new RegExp(`/\\* \\[${nombre}:ini\\] \\*/([\\s\\S]*?)/\\* \\[${nombre}:fin\\] \\*/`).exec(fuente);
  assert.ok(m, `falta el bloque [${nombre}]`);
  return new Function(...args.map((a) => a[0]), `${m[1].replace(/\\\\/g, "\\")}; return ${dar};`)(...args.map((a) => a[1]));
};

test("pantalla: un total con las dos monedas las dice aparte", () => {
  const { pl, tot } = bloque("monpg", "{ pl: pgPl, tot: pgTot }", ["fmt2", (n: number) => "$" + n]);
  assert.equal(pl({ monto: 5, moneda: "USD" }), "US$5");
  assert.equal(pl({ monto: 5, moneda: "ARS" }, 7), "$7");
  assert.deepEqual([tot(10, 0), tot(0, 3), tot(10, 3), tot(0, 0)], ["$10", "US$3", "$10 + US$3", "$0"]);
});

test("pantalla: cada parte de la agenda suma sus pesos y sus dólares", () => {
  const partes = bloque("secpg", "pgSecciones", ["COLL_ES", new Intl.Collator("es")]);
  const l = [{ tipo: "gasto", rubro: "Alquiler", monto: 100, moneda: "USD" }, { tipo: "gasto", rubro: "Luz", monto: 50.5, moneda: "ARS" }, { tipo: "gasto", rubro: "Luz", monto: 1 }];
  const r = partes(l, (p: { monto: number }) => p.monto, false, "gasto")[0];
  assert.deepEqual([r.n, r.tot, r.usd], [3, 51.5, 100]);
  assert.deepEqual(r.grupos.map((g: { n: string; tot: number; usd: number }) => [g.n, g.tot, g.usd]), [["Alquiler", 0, 100], ["Luz", 51.5, 0]]);
});

test("calendario: la semana, el mes y el total de los meses separan los dólares", () => {
  const { cal, tot } = bloque("calpg", "{ cal: pgCalendario, tot: pgTotalMeses }");
  const PC = { proveedor: "Importador", tipo: "pago-proveedor", estado: "pendiente", monto: 100, moneda: "USD", vence: "2027-01-05" };
  const m = cal([PC, { ...PC, moneda: "ARS", monto: 200.2 }, { ...PC, monto: 1.5, vence: "2027-01-20" }], "2027-01-01", false);
  assert.deepEqual([m[0].n, m[0].total, m[0].usd], [3, 200.2, 101.5]);
  assert.deepEqual(m[0].semanas.map((s: { total: number; usd: number }) => [s.total, s.usd]).slice(0, 4), [[0, 0], [200.2, 100], [0, 0], [0, 1.5]]);
  const t = tot(m);
  assert.deepEqual([t.total, t.usd, t.por], [200.2, 101.5, { "pago-proveedor": 200.2 }]);
  assert.deepEqual(t.filas.map((f: { total: number; usd: number }) => [f.total, f.usd]), [[200.2, 101.5]]);
});

test("pagar una deuda en dólares con pesos: al dólar del día, y si se cambian los pesos se acomoda", () => {
  const de = bloque("dolpg", "pgDolar");
  // Cambian los dólares o la cotización: se calculan los pesos.
  assert.deepEqual(de("usd", 1000, 1500, 0), { usd: 1000, cot: 1500, pesos: 1_500_000 });
  assert.deepEqual(de("cot", 33.33, 1499.99, 5), { usd: 33.33, cot: 1499.99, pesos: 49994.67 });
  // Cambian los pesos y da un dólar parecido: se pagó todo, a esa cotización.
  assert.deepEqual(de("pesos", 1000, 1500, 1_523_400), { usd: 1000, cot: 1523.4, pesos: 1_523_400 });
  // Muchos menos pesos: es una parte, al dólar del día.
  assert.deepEqual(de("pesos", 1000, 1500, 750_000), { usd: 500, cot: 1500, pesos: 750_000 });
  // Sin la cotización del día sale de los pesos; sin nada, no inventa.
  assert.deepEqual(de("pesos", 1000, 0, 1_500_000), { usd: 1000, cot: 1500, pesos: 1_500_000 });
  assert.deepEqual(de("usd", 1000, 0, 0), { usd: 1000, cot: 0, pesos: 0 });
  assert.deepEqual(de("pesos", 1000, 1500, 0), { usd: 1000, cot: 1500, pesos: 0 });
});

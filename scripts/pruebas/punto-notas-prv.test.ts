// node --test scripts/pruebas/punto-notas-prv.test.ts
// V.0.12.203: las notas de crédito y débito de un proveedor en la agenda de
// pagos. Damián, 31/12/2026: "cuando el proveedor le hace la factura y después
// le manda la nota de crédito, no puede cargarla, no está restando", "la de
// débito suma, la de crédito resta". Números inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ajusteNotas,
  aplicarNotas,
  clavePrv,
  conceptoDeFactura,
  facturaParaCompletar,
  facturasDelPago,
  limpiarFactura,
  limpiarNotasElegidas,
  mismaFactura,
  montoSinNotas,
  notasGuardadas,
  notasTexto,
  nroEnTexto,
  type NotaDePago,
  type PagoParaReparto,
  repartirPagos,
  saldoDeNota,
  soloNotaDeCredito,
} from "../../src/lib/punto-facturas-prv-reglas.ts";
import { trabaPorNotas } from "../../src/lib/punto-pagos-reglas.ts";
import { facturaDeIA } from "../../src/lib/punto-factura-ia.ts";

const nc = (saldo: number, dto = 0, id = "n1") => ({ id, clase: "NC" as const, tipo: "A", nro: "0001-00000055", saldo, dto });
const nd = (saldo: number, dto = 0, id = "d1") => ({ id, clase: "ND" as const, tipo: "A", nro: "0001-00000007", saldo, dto });

test("la de crédito resta y la de débito suma", () => {
  const a = aplicarNotas(1000, [nc(200)]);
  assert.equal(a.monto, 800);
  assert.deepEqual(a.notas, [{ id: "n1", clase: "NC", tipo: "A", nro: "0001-00000055", dto: 0, monto: 200, usa: 200 }]);
  assert.equal(aplicarNotas(1000, [nd(50)]).monto, 1050);
  assert.equal(aplicarNotas(1000, [nc(200), nd(50)]).monto, 850);
  assert.equal(aplicarNotas(1000, []).monto, 1000);
});

test("con el descuento por pago en término, la nota resta con el mismo descuento", () => {
  const a = aplicarNotas(900, [nc(200, 10)]);
  assert.equal(a.monto, 720);
  assert.deepEqual([a.notas[0].monto, a.notas[0].usa, a.notas[0].dto], [180, 200, 10]);
});

test("una nota más grande que el pago: lo que sobra queda para otro", () => {
  const a = aplicarNotas(300, [nc(500)]);
  assert.equal(a.monto, 0);
  assert.deepEqual([a.notas[0].monto, a.notas[0].usa], [300, 300]);
  assert.equal(a.sobra, 200);
  // Con descuento: usa de la nota lo que hace falta para bajar 90.
  const b = aplicarNotas(90, [nc(500, 10)]);
  assert.deepEqual([b.monto, b.notas[0].monto, b.notas[0].usa, b.sobra], [0, 90, 100, 400]);
  // Primero suma el débito: así el crédito tiene más de dónde restar.
  assert.equal(aplicarNotas(300, [nc(400), nd(100)]).monto, 0);
  // La segunda nota ya no tiene de dónde restar: no se usa.
  const c = aplicarNotas(100, [nc(100), nc(70, 0, "n2")]);
  assert.deepEqual([c.notas.length, c.sobra], [1, 70]);
});

test("ida y vuelta: sin las notas, el monto de antes", () => {
  for (const base of [1000, 0.03, 123456.78, 90]) {
    const a = aplicarNotas(base, [nc(33.33, 10), nd(7.77)]);
    assert.equal(montoSinNotas(a.monto, a.notas), base);
  }
  assert.equal(ajusteNotas([]), 0);
});

test("lo guardado en la base se lee aunque venga mal", () => {
  assert.deepEqual(notasGuardadas(null), []);
  assert.deepEqual(notasGuardadas([{ id: "", clase: "NC", monto: 5 }, { id: "x", clase: "Z", monto: 5 }, 8]), []);
  const n = aplicarNotas(1000, [nc(200)]).notas;
  assert.deepEqual(notasGuardadas(JSON.parse(JSON.stringify(n))), n);
});

test("cuánto queda de una nota", () => {
  const usa = (id: string, estado: string, u: number, nota = "n1"): { id: string; estado: string; notas: NotaDePago[] } =>
    ({ id, estado, notas: [{ id: nota, clase: nota === "n1" ? "NC" : "ND", tipo: "A", nro: "1", dto: 0, monto: u, usa: u }] });
  const n = { id: "n1", clase: "NC" as const, monto: 500 };
  assert.equal(saldoDeNota(n, []), 500);
  assert.equal(saldoDeNota(n, [usa("p1", "pendiente", 200), usa("p2", "pagado", 100)]), 200);
  // Un pago eliminado la suelta; el que se está cambiando no cuenta.
  assert.equal(saldoDeNota(n, [usa("p1", "anulado", 200)]), 500);
  assert.equal(saldoDeNota(n, [usa("p1", "pendiente", 200)], "p1"), 500);
  // La de débito va entera en un solo pago (aunque sea el resto, en 0).
  const d = { id: "d1", clase: "ND" as const, monto: 80 };
  assert.equal(saldoDeNota(d, [usa("p1", "pendiente", 0, "d1")]), 0);
  assert.equal(saldoDeNota(d, [usa("p1", "anulado", 80, "d1")]), 80);
});

test("lo que elige la página", () => {
  assert.deepEqual(limpiarNotasElegidas(undefined), []);
  assert.deepEqual(limpiarNotasElegidas([{ id: "n1", dto: 10 }, { id: "n1" }, { id: "d1" }]), [{ id: "n1", dto: 10 }, { id: "d1", dto: 0 }]);
  assert.equal(typeof limpiarNotasElegidas("x"), "string");
  assert.equal(typeof limpiarNotasElegidas([{ id: "n1", dto: 100 }]), "string");
  assert.equal(typeof limpiarNotasElegidas([{ id: "" }]), "string");
  assert.equal(typeof limpiarNotasElegidas(Array.from({ length: 21 }, (_, i) => ({ id: "n" + i }))), "string");
});

test("cargar una nota: lleva importe, sin descuento ni vencimiento", () => {
  const f = limpiarFactura({ proveedor: "INVENTADO SA", clase: "NC", tipo: "A", nro: "1-55", monto: 200, dtoPago: 10, vence: "2027-01-05" });
  assert.ok(typeof f !== "string");
  assert.deepEqual([f.clase, f.nro, f.monto, f.dtoPago, f.vence], ["NC", "0001-00000055", 200, 0, ""]);
  assert.equal(typeof limpiarFactura({ proveedor: "INVENTADO SA", clase: "NC", nro: "1-55" }), "string");
  assert.equal(typeof limpiarFactura({ proveedor: "INVENTADO SA", clase: "ZZ", nro: "1-55", monto: 5 }), "string");
  // La de débito es algo que se debe: puede traer vencimiento.
  const d = limpiarFactura({ proveedor: "INVENTADO SA", clase: "ND", nro: "1-7", monto: 50, vence: "2027-01-05" });
  assert.ok(typeof d !== "string" && d.vence === "2027-01-05");
  const c = limpiarFactura({ proveedor: "INVENTADO SA", nro: "1-7" });
  assert.ok(typeof c !== "string" && !("clase" in c));
});

test("una nota y una factura con el mismo número son cosas distintas", () => {
  const f = { proveedor: "X", tipo: "A", nro: "0001-00000055" };
  assert.equal(mismaFactura(f, { ...f, clase: "NC" }), false);
  assert.equal(mismaFactura({ ...f, clase: "NC" }, { ...f, clase: "NC" }), true);
  assert.equal(facturaParaCompletar([f], { ...f, tipo: "B", clase: "NC" }, true), undefined);
  assert.equal(conceptoDeFactura({ ...f, clase: "NC" }), "Nota de crédito A 0001-00000055");
  assert.equal(conceptoDeFactura({ ...f, clase: "ND" }), "Nota de débito A 0001-00000055");
});

test("en el concepto, el número de una nota no es el de una factura", () => {
  for (const t of ["Nota de crédito 0001-00000055", "N. de crédito 0001-00000055", "NC A 0001-00000055", "nota de debito n° 0001-00000055", "N/C 1-55"])
    assert.equal(nroEnTexto(t), "", t);
  assert.equal(nroEnTexto("Factura 0001-00000100 nota de crédito 0001-00000055"), "0001-00000100");
  assert.equal(nroEnTexto("NC 0001-00000055 de la factura A 0001-00000100"), "0001-00000100");
  assert.deepEqual(facturasDelPago({ concepto: "Nota de crédito 0001-00000055", facturas: [] }), []);
  assert.equal(soloNotaDeCredito("Nota de crédito 0001-00000055"), true);
  assert.equal(soloNotaDeCredito("N. de crédito 0001-00000055"), true);
  assert.equal(soloNotaDeCredito("Factura 0001-00000100 nota de crédito 0001-00000055"), false);
  assert.equal(soloNotaDeCredito("Facturas 100/1 NC 55"), false);
  assert.equal(soloNotaDeCredito("Nota de débito 0001-00000007"), false);
  assert.equal(soloNotaDeCredito("saldo de diciembre"), false);
});

const pago = (x: Partial<PagoParaReparto>): PagoParaReparto => ({
  id: "p1", version: 1, estado: "pendiente", monto: 0, montoPagado: null, pagadoDia: null, vence: "2027-01-10",
  forma: "echeq", concepto: "", facturas: [], sucursal: "cnc", ...x,
});
const fact = (monto: number, x = {}) => ({ id: "f1", nro: "0001-00000100", fecha: "2026-12-01", creado: "", monto, dtoPago: 0, ...x });
const con = (base: number, l: Parameters<typeof aplicarNotas>[1]) => { const a = aplicarNotas(base, l); return { monto: a.monto, notas: a.notas }; };

test("la factura queda pagada con el pago más la nota", () => {
  const p = pago({ estado: "pagado", pagadoDia: "2027-01-10", facturas: ["0001-00000100"], ...con(1000, [nc(200)]) });
  const r = repartirPagos([fact(1000)], [{ ...p, montoPagado: p.monto }]);
  const f = r.porNro["0001-00000100"];
  assert.deepEqual([f.pagado, f.falta], [1000, 0]);
  // Se ve cada parte: lo que se restó con la nota y lo que salió de verdad.
  assert.deepEqual(f.pagos.map((x) => [x.nota ?? "", x.monto]), [["Nota de crédito A 0001-00000055", 200], ["", 800]]);
  assert.deepEqual(r.aFavor, {});
});

test("con 10 % por pago en término también cierra", () => {
  const p = pago({ facturas: ["0001-00000100"], ...con(900, [nc(200, 10)]) });
  const f = repartirPagos([fact(1000, { dtoPago: 10 })], [p]).porNro["0001-00000100"];
  assert.deepEqual([f.aPagar, f.agendado, f.falta], [900, 900, 900]);
});

test("la de débito es algo más que se debe, y el pago la cubre", () => {
  const d = { id: "d1", clase: "ND" as const, nro: "0001-00000007", fecha: "2026-12-05", creado: "", monto: 50, dtoPago: 0 };
  const p = pago({ estado: "pagado", pagadoDia: "2027-01-10", facturas: ["0001-00000100"], ...con(1000, [nd(50)]) });
  const r = repartirPagos([fact(1000), d], [{ ...p, montoPagado: 1050 }]);
  assert.equal(r.porNro["0001-00000100"].falta, 0);
  assert.equal(r.porNota.d1.falta, 0);
  assert.deepEqual(r.aFavor, {});
  // Pagado una parte: el resto sigue siendo de la factura y de la nota.
  const parte = { ...p, montoPagado: 30 };
  const resto = pago({ id: "p2", monto: 1020, facturas: ["0001-00000100"], notas: [{ ...p.notas![0], monto: 0, usa: 0 }] });
  const r2 = repartirPagos([fact(1000), d], [parte, resto]);
  assert.deepEqual([r2.porNro["0001-00000100"].pagado, r2.porNro["0001-00000100"].agendado, r2.porNota.d1.agendado], [30, 970, 50]);
});

test("cubierto entero con la nota: sin plata de por medio", () => {
  const p = pago({ estado: "pagado", pagadoDia: "2027-01-02", facturas: ["0001-00000100"], ...con(1000, [nc(1500)]) });
  const r = repartirPagos([fact(1000)], [{ ...p, montoPagado: 0 }]);
  assert.equal(r.porNro["0001-00000100"].falta, 0);
  assert.deepEqual(r.aFavor, {});
});

test("sin notas, el reparto es el de siempre", () => {
  const p = pago({ estado: "pagado", montoPagado: 400, pagadoDia: "2027-01-02", monto: 400, facturas: ["0001-00000100"] });
  const f = repartirPagos([fact(1000)], [p]).porNro["0001-00000100"];
  assert.deepEqual([f.pagado, f.falta, f.pagos], [400, 600, [{ id: "p1", estado: "pagado", dia: "2027-01-02", forma: "echeq", monto: 400 }]]);
});

test("en palabras, para la cuenta y la Actividad", () => {
  const n = aplicarNotas(1000, [nc(200), nd(50)]).notas;
  assert.equal(notasTexto(n), "más nota de débito A 0001-00000007, menos nota de crédito A 0001-00000055");
  assert.equal(notasTexto([]), "");
});

test("la IA dice si es una factura o una nota", () => {
  assert.equal(facturaDeIA({ clase: "nota de crédito", numero: "1-55" })?.clase, "NC");
  assert.equal(facturaDeIA({ clase: "Nota de Debito", numero: "1-55" })?.clase, "ND");
  assert.equal(facturaDeIA({ clase: "factura", numero: "1-55" })?.clase, undefined);
  assert.match(readFileSync("src/lib/leer-comprobante.ts", "utf8"), /"clase"/);
});

// La página hace la misma cuenta que el servidor antes de guardar.
test("la cuenta de la página es la del servidor", () => {
  const src = readFileSync("src/app/sistema/punto.ts", "utf8");
  const m = /\/\* \[notaspg:ini\] \*\/([\s\S]*?)\/\* \[notaspg:fin\] \*\//.exec(src);
  assert.ok(m, "faltan las marcas [notaspg]");
  const js = m[1].replace(/\\\\/g, "\\");
  const pg = new Function(js + "; return { pgConNotas, pgSinNotas, nroFactTxt, soloNotaTxt, conceptoFact };")() as {
    pgConNotas: typeof aplicarNotas; pgSinNotas: typeof montoSinNotas; nroFactTxt: (t: string) => string; soloNotaTxt: (t: string) => boolean;
    conceptoFact: typeof conceptoDeFactura;
  };
  const casos: [number, Parameters<typeof aplicarNotas>[1]][] = [
    [1000, [nc(200)]], [900, [nc(200, 10), nd(33.33)]], [90, [nc(500, 10)]], [100, [nc(100), nc(70, 0, "n2")]], [0, [nd(50)]], [123456.78, [nc(9876.54, 12.5)]],
  ];
  for (const [b, l] of casos) {
    const s = aplicarNotas(b, l), g = pg.pgConNotas(b, l);
    assert.deepEqual([g.monto, g.sobra, g.notas.map((x) => [x.id, x.monto, x.usa])], [s.monto, s.sobra, s.notas.map((x) => [x.id, x.monto, x.usa])]);
    assert.equal(pg.pgSinNotas(g.monto, g.notas), b);
  }
  for (const t of ["Nota de crédito 0001-00000055", "N. de crédito 1-55", "Factura A 1-100 nota de crédito 1-55", "NC 1-55 de la factura 1-100", "Factura A 0001-00001234, saldo", "saldo", "Facturas 100/1 NC 55"]) {
    assert.equal(pg.nroFactTxt(t), nroEnTexto(t), t);
    assert.equal(pg.soloNotaTxt(t), soloNotaDeCredito(t), t);
  }
  for (const clase of [undefined, "NC", "ND"] as const)
    assert.equal(pg.conceptoFact({ tipo: "A", nro: "0001-00000055", clase }), conceptoDeFactura({ tipo: "A", nro: "0001-00000055", clase }));
});

// El aviso «sin restar» busca por la clave que arma el servidor.
test("la clave del proveedor es la misma en la página y en el servidor", () => {
  const src = readFileSync("src/app/sistema/punto.ts", "utf8");
  const linea = (n: string) => new RegExp(`^const ${n} = .*$`, "m").exec(src)![0].replace(/\\\\/g, "\\");
  const clave = new Function(`${linea("plano")}\n${linea("claveNotas")}\nreturn claveNotas;`)() as (s: string) => string;
  for (const s of ["FV S.A.", "Piñón y Cía. S.R.L.", "  CAÑOS   DEL SUR 2000 ", "", "Áéíóú-Ñ/ü"]) assert.equal(clave(s), clavePrv(s), s);
});

test("con notas puestas no se cambia el monto, la moneda, el proveedor ni quién paga; lo demás sí", () => {
  const base = { monto: 800, moneda: "ARS" as const, proveedor: "PRUEBA SA", tipo: "pago-proveedor" as const, sucursal: "cnc" as const };
  const con = { ...base, notas: aplicarNotas(1000, [nc(200)]).notas };
  assert.equal(trabaPorNotas(con, base), null);
  for (const c of [{ monto: 900 }, { moneda: "USD" as const }, { proveedor: "OTRO" }, { tipo: "gasto" as const }, { sucursal: "srl" as const }, { porSemana: true as const }])
    assert.match(trabaPorNotas(con, { ...base, ...c }) ?? "", /notas de crédito o débito/);
  assert.equal(trabaPorNotas({ ...base, notas: [] }, { ...base, monto: 900 }), null);
});

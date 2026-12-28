// node --test scripts/pruebas/punto-facturas-prv.test.ts
// Las facturas de cada proveedor (V.0.11.285).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  clavePrv,
  conDescuentoPago,
  agendaDeFactura,
  conceptoDeFactura,
  facturaParaCompletar,
  facturasDelPago,
  limpiarFactura,
  limpiarLectura,
  limpiarNros,
  mismaFactura,
  nroEnTexto,
  nroFactura,
  type PagoParaReparto,
  repartirPagos,
  tipoEnTexto,
} from "../../src/lib/punto-facturas-prv-reglas.ts";

test("el número de factura, como lo escriben las facturas", () => {
  assert.equal(nroFactura("0001-00001234"), "0001-00001234");
  assert.equal(nroFactura("1-1234"), "0001-00001234");
  assert.equal(nroFactura(" 0110 - 891348 "), "0110-00891348");
  assert.equal(nroFactura("00012-00000045"), "00012-00000045");
  assert.equal(nroFactura("000100001234"), "0001-00001234");
  assert.equal(nroFactura("rem 55"), "REM 55");
  assert.equal(nroFactura(""), "");
});

test("en el concepto: el número y el tipo", () => {
  assert.equal(nroEnTexto("Factura A 0001-00001234, saldo de la cuenta"), "0001-00001234");
  assert.equal(nroEnTexto("cheque 30 días"), "");
  assert.equal(tipoEnTexto("Factura A 0001-00001234"), "A");
  assert.equal(tipoEnTexto("FC B 3-55"), "B");
  assert.equal(tipoEnTexto("saldo"), "");
  assert.equal(conceptoDeFactura({ tipo: "A", nro: "0001-00001234" }), "Factura A 0001-00001234");
  assert.equal(conceptoDeFactura({ tipo: "", nro: "0001-00001234" }), "Factura 0001-00001234");
});

test("el mismo proveedor aunque se escriba distinto", () => {
  assert.equal(clavePrv("FV S.A."), clavePrv("fv sa"));
  assert.equal(clavePrv("Cerámica Cortines SA"), clavePrv("CERAMICA CORTINES S.A."));
  assert.equal(mismaFactura({ proveedor: "FV S.A.", tipo: "A", nro: "0001-00000001" }, { proveedor: "fv sa", tipo: "", nro: "0001-00000001" }), true);
  assert.equal(mismaFactura({ proveedor: "FV S.A.", tipo: "A", nro: "0001-00000001" }, { proveedor: "FV S.A.", tipo: "B", nro: "0001-00000001" }), false);
});

test("limpiar: lo que hace falta y lo que no se entiende", () => {
  const f = limpiarFactura({ proveedor: " FV S.A. ", tipo: "a", nro: "1-1234", fecha: "2026-11-20", vence: "2026-12-20", monto: 1850000.555, dtoPago: 5 });
  assert.deepEqual(f, { proveedorId: null, proveedor: "FV S.A.", tipo: "A", nro: "0001-00001234", fecha: "2026-11-20", vence: "2026-12-20", monto: 1850000.56, moneda: "ARS", dtoPago: 5, nota: "", neto: 0, iva: 0, cuitEmisor: "", cuitCliente: "" });
  assert.equal(typeof limpiarFactura({ proveedor: "", nro: "1-1" }), "string");
  assert.equal(typeof limpiarFactura({ proveedor: "FV", nro: "" }), "string");
  assert.equal(typeof limpiarFactura({ proveedor: "FV", nro: "1-1", tipo: "Z" }), "string");
  assert.equal(typeof limpiarFactura({ proveedor: "FV", nro: "1-1", vence: "20/12/2026" }), "string");
  assert.equal(typeof limpiarFactura({ proveedor: "FV", nro: "1-1", dtoPago: 100 }), "string");
  assert.equal(typeof limpiarFactura({ proveedor: "FV", nro: "1-1", monto: -5 }), "string");
});

test("el descuento por pago en término, al centavo", () => {
  assert.equal(conDescuentoPago(1000, 5), 950);
  assert.equal(conDescuentoPago(1850000.55, 3), 1794500.53);
  assert.equal(conDescuentoPago(1000, 0), 1000);
});

// V.0.12.74: la factura subida con su archivo, unida a los pagos de la agenda.
// Proveedores, números y montos inventados.
const F = (nro: string, fecha: string, monto: number, dtoPago = 0) => ({ nro, fecha, creado: fecha + "T12:00:00Z", monto, dtoPago });
const P = (id: string, estado: string, monto: number, facturas: string[], extra: Partial<PagoParaReparto> = {}): PagoParaReparto => ({
  id, version: 1, estado, monto, montoPagado: null, pagadoDia: null, vence: "2026-12-31", forma: "transferencia",
  concepto: "", facturas, sucursal: "tsl", ...extra,
});

test("un pago cubre sus facturas de la más vieja a la más nueva y lo que sobra queda a favor", () => {
  const r = repartirPagos([F("0001-00000002", "2026-12-05", 100000), F("0001-00000001", "2026-12-01", 50000)],
    [P("e1", "pagado", 180000, ["1-2", "1-1"], { pagadoDia: "2026-12-06" })]);
  assert.equal(r.porNro["0001-00000001"].pagado, 50000);
  assert.equal(r.porNro["0001-00000002"].pagado, 100000);
  assert.equal(r.porNro["0001-00000002"].falta, 0);
  assert.equal(r.aFavor.e1, 30000);
});

test("lo pendiente es agendado, no pagado; el pagado cuenta lo que se pagó", () => {
  const r = repartirPagos([F("0001-00000001", "2026-12-01", 100000)], [
    P("a", "pagado", 60000, ["0001-00000001"], { montoPagado: 40000, pagadoDia: "2026-12-02" }),
    P("b", "pendiente", 60000, [], { concepto: "Factura A 0001-00000001 saldo", vence: "2026-12-20" }),
  ]);
  const e = r.porNro["0001-00000001"];
  assert.deepEqual([e.pagado, e.agendado, e.falta], [40000, 60000, 60000]);
});

test("con descuento por pago en término alcanza el total con descuento; $ 1 de diferencia es pagada", () => {
  const r = repartirPagos([F("0001-00000001", "2026-12-01", 100000, 5)], [P("a", "pagado", 94999.5, ["1-1"], { pagadoDia: "2026-12-03" })]);
  assert.equal(r.porNro["0001-00000001"].aPagar, 95000);
  assert.equal(r.porNro["0001-00000001"].falta, 0);
});

test("factura sin total: recibe lo que queda del pago y no figura pagada", () => {
  const r = repartirPagos([F("0001-00000001", "2026-12-01", 0), F("0001-00000002", "2026-12-02", 30000)],
    [P("a", "pagado", 50000, ["1-1", "1-2"], { pagadoDia: "2026-12-03" })]);
  assert.equal(r.porNro["0001-00000002"].pagado, 30000);
  assert.equal(r.porNro["0001-00000001"].pagado, 20000);
  assert.equal(r.porNro["0001-00000001"].falta, null);
  assert.equal(r.aFavor.a, undefined);
});

test("dos pagos con la misma factura: el primero cubre, el segundo completa y sobra a favor", () => {
  const r = repartirPagos([F("0001-00000001", "2026-12-01", 100000)], [
    P("y", "pagado", 70000, ["1-1"], { pagadoDia: "2026-12-09" }),
    P("x", "pagado", 70000, ["1-1"], { pagadoDia: "2026-12-02" }),
  ]);
  assert.deepEqual(r.porNro["0001-00000001"].pagos.map((p) => [p.id, p.monto]), [["x", 70000], ["y", 30000]]);
  assert.equal(r.aFavor.y, 40000);
});

test("pagos sin factura: los pagados sin ningún número; los anulados no cuentan", () => {
  const r = repartirPagos([F("0001-00000001", "2026-12-01", 100000)], [
    P("s", "pagado", 500000, [], { pagadoDia: "2026-12-05", forma: "echeq" }),
    P("n", "anulado", 100000, ["1-1"]),
    P("p", "pendiente", 10000, []),
  ]);
  assert.deepEqual(r.sinFactura, ["s"]);
  assert.equal(r.porNro["0001-00000001"].pagos.length, 0);
});

test("un pago con un número que no está cargado no es 'sin factura' ni cubre otra", () => {
  const r = repartirPagos([F("0001-00000001", "2026-12-01", 100000)], [P("z", "pagado", 80000, ["9-9"], { pagadoDia: "2026-12-05" })]);
  assert.deepEqual(r.sinFactura, []);
  assert.equal(r.porNro["0001-00000001"].pagado, 0);
  assert.equal(r.aFavor.z, undefined);
});

test("facturasDelPago junta las elegidas y la del concepto, sin repetir", () => {
  assert.deepEqual(facturasDelPago({ concepto: "Factura A 0001-00000001", facturas: ["1-1", "2-7"] }), ["0001-00000001", "0002-00000007"]);
});

test("limpiarNros y limpiarLectura", () => {
  assert.deepEqual(limpiarNros(["1-1", "", "0001-00000001", "2-2"]), ["0001-00000001", "0002-00000002"]);
  assert.equal(typeof limpiarNros(Array.from({ length: 21 }, (_, i) => "1-" + (i + 1))), "string");
  assert.equal(typeof limpiarNros("1-1"), "string");
  assert.equal(limpiarLectura({ filas: [] }), null);
  assert.deepEqual(limpiarLectura({ filas: [["A", 2, null]], factura: { numero: "1" } }), { filas: [["A", "2", ""]], factura: { numero: "1" } });
});

test("limpiarFactura toma neto, IVA y CUIT (inventados)", () => {
  const f = limpiarFactura({ proveedor: "PROVEEDOR DE PRUEBA", nro: "1-1", neto: 100, iva: 21, cuitEmisor: "30-12345678-1", cuitCliente: "123" });
  assert.ok(typeof f !== "string");
  assert.deepEqual([f.neto, f.iva, f.cuitEmisor, f.cuitCliente], [100, 21, "30123456781", ""]);
  assert.equal(typeof limpiarFactura({ proveedor: "X", nro: "1-1", iva: -1 }), "string");
});

test("la agenda de una factura: pagada solo si no falta nada", () => {
  const e = (falta: number | null, pagado = 0, agendado = 0) => ({ aPagar: 1000000, pagado, agendado, falta, pagos: [] });
  assert.equal(agendaDeFactura(e(500000, 500000), [{ estado: "pagado" }]), "");
  assert.equal(agendaDeFactura(e(0, 1000000), [{ estado: "pagado" }]), "pagado");
  assert.equal(agendaDeFactura(e(500000, 500000, 500000), [{ estado: "pagado" }, { estado: "pendiente" }]), "pendiente");
  assert.equal(agendaDeFactura(e(null, 300000), [{ estado: "pagado" }]), "pagado");
  assert.equal(agendaDeFactura(e(null), []), "");
});

test("subir completa la del mismo número aunque se haya cargado con otro tipo", () => {
  const lista = [{ proveedor: "PROVEEDOR DE PRUEBA", tipo: "A", nro: "0001-00000001" }];
  assert.equal(facturaParaCompletar(lista, { proveedor: "proveedor de prueba", tipo: "B", nro: "0001-00000001" }, true), lista[0]);
  assert.equal(facturaParaCompletar(lista, { proveedor: "proveedor de prueba", tipo: "B", nro: "0001-00000001" }, false), undefined);
  assert.equal(facturaParaCompletar(lista, { proveedor: "PROVEEDOR DE PRUEBA", tipo: "", nro: "0001-00000001" }, false), lista[0]);
  assert.equal(facturaParaCompletar(lista, { proveedor: "OTRO DE PRUEBA", tipo: "A", nro: "0001-00000001" }, true), undefined);
});

// Con qué pagos se pagó estaba solo en el cartelito del mouse: en el celular
// no se veía.
test("la factura muestra sus pagos a la vista", () => {
  const p = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const a = p.indexOf("const pagoCorto = "), b = p.indexOf("function blobDeBase64(", a);
  assert.ok(a > 0 && b > a);
  const f = new Function("txt", "pgPl", "pgDia", "atrib", "PG_FORMAS", (new Function("return `" + p.slice(a, b) + "`;")() as string) + "; return { pagosDeFact, sinFactTxt };")(
    (x: string) => x, (o: { monto?: number; moneda?: string }, n?: number) => (o.moneda === "USD" ? "US$ " : "$ ") + (n ?? o.monto), (d: string) => d, (x: string) => x, { echeq: "eCheq" },
  ) as { pagosDeFact: (f: object) => string; sinFactTxt: (l: object[]) => string };
  const visible = (r: object) => f.pagosDeFact({ reparto: r }).replace(/title="[^"]*"/g, "");
  const pago = (estado: string, monto: number, dia: string) => ({ id: "x", estado, monto, dia, forma: "echeq" });
  const paga = visible({ falta: 0, pagado: 300, agendado: 0, pagos: [pago("pagado", 100, "2026-12-01"), pago("pagado", 200, "2026-12-05")] });
  for (const que of ["pagada", "eCheq $ 100 el 2026-12-01", "eCheq $ 200 el 2026-12-05"]) assert.ok(paga.includes(que), que + "\n" + paga);
  const parte = visible({ falta: 50, pagado: 100, agendado: 50, pagos: [pago("pagado", 100, "2026-12-01"), pago("pendiente", 50, "2026-12-20")] });
  for (const que of ["falta $ 50", "Pagado: eCheq $ 100", "Agendado: eCheq $ 50 el 2026-12-20"]) assert.ok(parte.includes(que), que + "\n" + parte);
  assert.ok(visible({ falta: null, pagado: 0, agendado: 0, pagos: [] }).includes("sin pagos"));
  // Con sucursales fijas no se le mandan los pagos de las otras: queda el total.
  assert.ok(visible({ falta: 50, pagado: 0, agendado: 80, pagos: [] }).includes("agendado $ 80"));
  // Y si viene uno propio y hay más de otras, también: si no, parece que hay
  // agendado menos de lo que hay.
  const mixta = visible({ falta: 100, pagado: 0, agendado: 80, pagos: [pago("pendiente", 30, "2026-12-20")] });
  for (const que of ["Agendado: eCheq $ 30", "en total hay agendado $ 80"]) assert.ok(mixta.includes(que), que + "\n" + mixta);
  const sinTotal = visible({ falta: null, pagado: 200, agendado: 0, pagos: [pago("pagado", 50, "2026-12-01")] });
  for (const que of ["sin total", "Pagado: eCheq $ 50", "en total hay pagado $ 200"]) assert.ok(sinTotal.includes(que), que + "\n" + sinTotal);
  assert.ok(!parte.includes("en total"), "si están todos no hace falta");
  // V.0.12.157: un pago en dólares sin saber a cuánto está a la vista, pero no descuenta de los pesos.
  const dolar = visible({ falta: 100, pagado: 0, agendado: 0, pagos: [{ ...pago("pagado", 40, "2026-12-20"), moneda: "USD", aparte: true }] });
  for (const que of ["Pagado: eCheq US$ 40", "sin descontar", "falta $ 100"]) assert.ok(dolar.includes(que), que + "\n" + dolar);
  assert.ok(!paga.includes("sin descontar"));
  // Los pagos sin factura se juntan con los meses: los últimos, y cuántos más.
  const muchos = f.sinFactTxt(Array.from({ length: 9 }, (_, i) => pago("pagado", i + 1, "d" + (i + 1))));
  assert.ok(muchos.startsWith("eCheq $ 9 el d9 · "), muchos);
  assert.ok(muchos.includes("$ 4 el d4") && !muchos.includes("$ 3 el d3") && muchos.endsWith(" · y 3 anteriores"), muchos);
  assert.equal(f.sinFactTxt([pago("pagado", 1, "d1")]), "eCheq $ 1 el d1");
});

// node --test scripts/pruebas/punto-extracto-ia.test.ts
// V.0.12.196 (Damián, 30/12/2026, con una captura de los movimientos del
// banco: "tenemos esos impuestos que se debitaron cuando se cobró el cheque,
// hay alguna forma de hacerlo más masivo?"). Datos inventados.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { claseDescuento, extractoDeIA, instruccionesExtracto } from "../../src/lib/punto-extracto-ia.ts";
import { type Movimiento, anotadosPorDia, limpiarDescuentosExtracto, partesDescuento } from "../../src/lib/punto-cuentas-reglas.ts";

const HOY = "2026-12-30";

test("reconoce cada descuento por cómo lo escribe el banco", () => {
  for (const [t, que] of [
    ["Impuesto sobre operaciones d...", "cheque"],
    ["IMP.LEY 25413 DEB.GRAL", "cheque"],
    ["Impuesto s/débitos y créditos", "cheque"],
    ["Impuesto sobre operaciones de credito", "cheque"],
    ["IMP.S/OPER.DEBITOS", "cheque"],
    ["Recaudación SIRCREB Córdoba", "iibb"],
    ["Retención Ing. Brutos", "iibb"],
    ["Percepción IIBB CABA", "iibb"],
    ["I.V.A. 21% s/comisión", "iva"],
    ["Comisión mantenimiento cuenta", "comision"],
    ["Comisión cheque rechazado", "comision"],
  ]) assert.equal(claseDescuento(t, "otro"), que, t);
});

test("un cheque o una transferencia no son un descuento, diga lo que diga la IA", () => {
  assert.equal(claseDescuento("DEBITO CHEQUE CAMARA RE...", "impuesto_cheque"), null);
  assert.equal(claseDescuento("CH.CAM.RECIB.ACH.ECH", "impuesto_cheque"), null);
  assert.equal(claseDescuento("Transferencia inmediata", "comision"), null);
  assert.equal(claseDescuento("Pago de servicios", "no"), null);
  assert.equal(claseDescuento("Importe debitado por eCheq", "otro"), null);
  assert.equal(claseDescuento("Sellado de contrato", "otro"), "otro");
  assert.equal(claseDescuento("Retención IVA", "iva"), "otro", "no es el IVA de la comisión");
});

test("de la captura salen solo los descuentos, cada uno con su día", () => {
  const r = extractoDeIA({
    filas: [
      { fecha: "2026-12-29", detalle: "Impuesto sobre operaciones d...", monto: "-3.21", tipo: "impuesto_cheque" },
      { fecha: "2026-12-29", detalle: "Recaudación SIRCREB Córdoba", monto: "-1.234,50", tipo: "iibb" },
      { fecha: "2026-12-29", detalle: "Crédito Transferencia Cajero", monto: "9000", tipo: "otro" },
      { fecha: "2026-12-28", detalle: "DEBITO CHEQUE CAMARA", monto: "-50000", tipo: "impuesto_cheque" },
      { fecha: "2026-12-28", detalle: "Impuesto sobre operaciones d...", monto: -300, tipo: "impuesto_cheque" },
    ],
    otros: 2,
  }, HOY);
  assert.deepEqual(r?.filas.map((f) => [f.fecha, f.que, f.monto]), [
    ["2026-12-29", "cheque", 3.21], ["2026-12-29", "iibb", 1234.5], ["2026-12-28", "cheque", 300],
  ]);
  assert.equal(r?.otros, 4);
  assert.equal(r?.sinLeer, 0);
});

test("lo que no se lee bien no se inventa: se cuenta aparte", () => {
  const r = extractoDeIA({ filas: [
    { fecha: "", detalle: "Comisión", monto: "-10", tipo: "comision" },
    { fecha: "2027-03-01", detalle: "Comisión", monto: "-10", tipo: "comision" },
    { fecha: "2026-02-31", detalle: "Comisión", monto: "-10", tipo: "comision" },
    { fecha: "2026-12-29", detalle: "Comisión", monto: "", tipo: "comision" },
    { fecha: "2026-12-29", detalle: "Comisión <b>x</b>", monto: "-10", tipo: "comision" },
  ] }, HOY);
  assert.equal(r?.sinLeer, 4);
  assert.deepEqual(r?.filas.map((f) => f.texto), ["Comisión bx/b"]);
  assert.equal(extractoDeIA({}, HOY), null);
  assert.equal(extractoDeIA([], HOY), null);
});

test("un impuesto que el banco devolvió no se anota como gasto", () => {
  const r = extractoDeIA({ filas: [{ fecha: "2026-12-29", detalle: "Impuesto sobre operaciones", monto: "15.00", tipo: "impuesto_cheque" }] }, HOY);
  assert.deepEqual([r?.filas.length, r?.otros], [0, 1]);
});

test("a la IA se le dice qué día es hoy y que no invente", () => {
  const t = instruccionesExtracto(HOY);
  assert.match(t, /2026-12-30/);
  assert.match(t, /PROHIBIDO inventar/);
  assert.match(t, /Detalles? del movimiento[\s\S]*una sola vez/, "la ventana del detalle repite un renglón de la lista");
});

const L = (fecha: string, que: string, monto: unknown, nombre?: string) => ({ fecha, que, monto, ...(nombre ? { nombre } : {}) });
const guardar = (lineas: unknown, x: Record<string, unknown> = {}) => limpiarDescuentosExtracto({ idLocal: "0f8fad5b-d9cb-469f-a165-70867728950e", cuentaId: "b1", lineas, ...x }, HOY);
const ok = (lineas: unknown) => { const r = guardar(lineas); assert.ok(typeof r !== "string", String(r)); return r; };

test("se guardan juntos por día y por tipo, con cada monto a la vista", () => {
  const r = ok([L("2026-12-29", "cheque", 3.21), L("2026-12-29", "iibb", 1234.5), L("2026-12-29", "cheque", 1300.1), L("2026-12-28", "cheque", 300)]);
  assert.deepEqual(r.map((p) => [p.fecha, p.rubro, p.monto]), [
    ["2026-12-28T15:00:00.000Z", "Impuestos", 300],
    ["2026-12-29T15:00:00.000Z", "Impuestos", 1303.31],
    ["2026-12-29T15:00:00.000Z", "Retenciones", 1234.5],
  ]);
  assert.match(r[1].detalle, /· 2 débitos: 3,21 \+ 1\.300,10$/);
  assert.equal(r[0].detalle, "Impuesto al cheque (débitos y créditos)");
  assert.equal(new Set(r.map((p) => p.idLocal)).size, 3);
  assert.ok(r.every((p) => p.idLocal.length <= 64 && p.tipo === "gasto"));
});

test("los de hoy van con la hora de ahora; otro va con su nombre", () => {
  const r = ok([L(HOY, "otro", 50, "Sellado"), L(HOY, "otro", 20, "Percepción IVA"), L(HOY, "otro", 5, "Sellado")]);
  assert.deepEqual(r.map((p) => [p.fecha, p.monto]), [[null, 20], [null, 55]]);
  assert.match(r[1].detalle, /^Sellado · 2 débitos/);
  assert.match(String(guardar([L(HOY, "otro", 50)])), /qué es/i);
});

test("muchos débitos no se cortan: van en más de un renglón y suman lo mismo", () => {
  const montos = Array.from({ length: 40 }, (_, i) => 12345.67 + i);
  const r = ok(montos.map((m) => L("2026-12-15", "cheque", m)));
  assert.ok(r.length > 1);
  assert.ok(r.every((p) => p.detalle.length <= 200));
  assert.equal(new Set(r.map((p) => p.idLocal)).size, r.length);
  const partes = r.flatMap((p) => partesDescuento(p.detalle, -p.monto));
  assert.deepEqual(partes.sort((a, b) => a - b), montos.map((m) => Math.round(m * 100)));
});

test("si una línea está mal no se guarda ninguna", () => {
  for (const mal of [L("2026-12-29", "cheque", -5), L("2026-12-29", "cheque", "x"), L("2026-12-31", "cheque", 5), L("2025-01-01", "cheque", 5), L("ayer", "cheque", 5), L("2026-12-29", "inventado", 5), null])
    assert.equal(typeof guardar([L("2026-12-29", "iibb", 10), mal]), "string", JSON.stringify(mal));
  assert.match(String(guardar([])), /al menos uno/i);
  assert.match(String(guardar("x")), /al menos uno/i);
  assert.equal(typeof guardar([L(HOY, "iibb", 1)], { idLocal: "" }), "string");
  assert.equal(typeof guardar([L(HOY, "iibb", 1)], { cuentaId: "" }), "string");
});

test("sabe cuáles ya están anotados, uno por uno", () => {
  const mov = (x: Partial<Movimiento>) => ({ cuentaId: "b1", tipo: "gasto", anulado: false, fecha: "2026-12-29T15:00:00.000Z", detalle: "", monto: -1, ...x }) as Movimiento;
  assert.deepEqual(anotadosPorDia([
    mov({ detalle: "Impuesto · 3 débitos: 3,21 + 1.300,10 + 3,21", monto: -1306.52 }),
    mov({ detalle: "Impuesto al cheque · 350", monto: -77 }),
    mov({ monto: -500, anulado: true }), mov({ monto: -600, tipo: "retiro" }), mov({ monto: -700, cuentaId: "b2" }),
  ], "b1"), { "2026-12-29|321": 2, "2026-12-29|130010": 1, "2026-12-29|7700": 1 });
  assert.deepEqual(partesDescuento("x · 2 débitos: 1,00 + 2,00", -9), [900], "si no suma, vale el total");
});

const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
const bloque = /\/\* \[descbanco:ini\] \*\/([\s\S]*?)\/\* \[descbanco:fin\] \*\//.exec(fuente);
const marcar = (filas: { foto: number; fecha: string; monto: number }[], anotados: Record<string, number>) => {
  assert.ok(bloque, "falta el bloque [descbanco]");
  const f = new Function(`${bloque[1].replace(/\\\\/g, "\\")}; return marcarExtracto;`)() as (a: unknown, b: unknown) => string[];
  return f(filas, anotados);
};
const F = (foto: number, monto: number, fecha = "2026-12-29") => ({ foto, fecha, monto });

test("dos capturas que se pisan no lo cuentan dos veces; dos iguales en la misma, sí", () => {
  assert.deepEqual(marcar([F(0, 10), F(0, 20), F(1, 20), F(1, 30)], {}), ["", "", "foto", ""]);
  assert.deepEqual(marcar([F(0, 10), F(0, 10)], {}), ["", ""]);
  assert.deepEqual(marcar([F(0, 10), F(1, 10), F(1, 10)], {}), ["", "foto", ""]);
  assert.deepEqual(marcar([F(0, 10), F(1, 10, "2026-12-28")], {}), ["", ""]);
});

test("los que ya estaban anotados quedan sin tildar", () => {
  assert.deepEqual(marcar([F(0, 3.21), F(0, 3.21), F(0, 5)], { "2026-12-29|321": 1 }), ["ya", "", ""]);
  assert.deepEqual(marcar([F(0, 3.21), F(1, 3.21), F(1, 3.21)], { "2026-12-29|321": 1 }), ["ya", "ya", ""]);
});

// V.0.12.199. En las capturas de Damián con «Detalles del movimiento» abierto,
// el modelo de repuesto contó dos veces el mismo débito: el de la lista y el
// de la ventana. Se hubiera anotado de más.
const conVentana = (filas: unknown[], ventana?: unknown) => extractoDeIA({ filas, otros: 0, ventana }, "2026-12-30")!.filas.map((f) => !!f.rep);
const V = (detalle: string, monto = "-12.34", fecha = "2026-12-29") => ({ fecha, detalle, monto, tipo: "impuesto_cheque" });

test("el del detalle abierto, contado dos veces, queda marcado", () => {
  const abierto = V("Impuesto sobre operaciones de credito"), enLista = V("Impuesto sobre operaciones d...");
  assert.deepEqual(conVentana([abierto, V("Impuesto sobre operaciones d...", "-5"), enLista], abierto), [false, false, true]);
  assert.deepEqual(conVentana([V("Impuesto Ley 25413"), V("Impuesto Ley 25413")], V("Impuesto Ley 25413")), [false, true], "con el mismo texto");
});

test("aunque la IA no avise de la ventana: el mismo débito, entero y cortado", () => {
  assert.deepEqual(conVentana([V("Impuesto sobre operaciones de credito"), V("Impuesto sobre operaciones d...")]), [false, true]);
  assert.deepEqual(conVentana([V("Impuesto sobre operaciones d…"), V("Impuesto sobre operaciones de debito")]), [false, true]);
});

test("dos débitos iguales de verdad no se marcan", () => {
  assert.deepEqual(conVentana([V("Impuesto Ley 25413"), V("Impuesto Ley 25413")]), [false, false], "sin ventana");
  assert.deepEqual(conVentana([V("Impuesto Ley 25413"), V("Impuesto Ley 25413")], V("Impuesto Ley 25413", "-99")), [false, false, false], "la ventana es de otro, que se suma");
  assert.deepEqual(conVentana([V("Impuesto Ley 25413")], V("Impuesto Ley 25413")), [false], "está una sola vez");
  assert.deepEqual(conVentana([V("Impuesto Ley 25413"), V("Impuesto Ley 25413"), V("Impuesto Ley 25413")], V("Impuesto Ley 25413")), [false, false, true], "sobra uno solo");
});

test("el de la ventana que no está en la lista se suma", () => {
  const r = extractoDeIA({ filas: [V("Impuesto Ley 25413", "-5")], otros: 0, ventana: V("Impuesto Ley 25413", "-7") }, "2026-12-30")!;
  assert.deepEqual(r.filas.map((f) => f.monto), [5, 7]);
  assert.equal(extractoDeIA({ filas: [], otros: 1, ventana: { fecha: "2026-12-29", detalle: "DEBITO CHEQUE", monto: "-9", tipo: "otro" } }, "2026-12-30")!.filas.length, 0);
  assert.equal(extractoDeIA({ filas: [], otros: 1, ventana: "x" }, "2026-12-30")!.filas.length, 0);
});

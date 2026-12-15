// node --test scripts/pruebas/punto-pago-mixto.test.ts
// V.0.12.108: una venta cobrada con dos formas de pago (Damián, 15/12/2026:
// "tenemos que poner 2 modalidades de pago para cuando se hace un venta").
// Diseño: docs/superpowers/specs/2026-12-15-dos-formas-de-pago-design.md.
// Montos inventados: el repositorio es público.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  cambioEnVentaPartida,
  conParteEfectivo,
  esEfectivoForma,
  formaSinRecargo,
  limpiarPagos,
  parteEfectivo,
} from "../../src/lib/punto-pago-mixto.ts";
import { textoFormasPago } from "../../src/lib/punto-pdf.ts";

const EFE = "01-Efectivo";
const TRA = "02-Transferencia";
const caso = () => [
  { forma: EFE, monto: 100000, cuentaId: "caja1" },
  { forma: TRA, monto: 700, cuentaId: "banco1" },
];
const guardadas = () => [
  { forma: EFE, monto: 100000, caja: { id: "caja1", nombre: "Efectivo", tipo: "efectivo" } },
  { forma: TRA, monto: 700, caja: { id: "banco1", nombre: "Banco", tipo: "banco" } },
];

const MAL = "Las formas de pago no llegaron bien. No se emitió nada.";
const PRIMERA = "La primera forma de pago tiene que ser la de la venta. No se emitió nada.";
const RECARGO =
  "Con dos formas de pago, las dos tienen que ser sin recargo (efectivo, transferencia, QR, débito o crédito en 1 pago). No se emitió nada.";
const MISMA = "Las dos formas de pago son la misma: elegí otra. No se emitió nada.";
const MONTO = "Cada forma de pago tiene que tener un monto. No se emitió nada.";
const SUMA = "Las dos formas de pago no suman el total de la venta. No se emitió nada.";
const EDITAR = "Esa venta se cobró con dos formas de pago: para cambiarle el total o la forma, eliminala y cobrala de nuevo.";

test("sin otra forma de pago no hay nada que revisar", () => {
  assert.equal(limpiarPagos(null, 100700, EFE), null);
  assert.equal(limpiarPagos(undefined, 100700, EFE), null);
});

test("el caso de Daniel: $100.000 en efectivo y $700 por transferencia", () => {
  assert.deepEqual(limpiarPagos(caso(), 100700, EFE), { pagos: caso() });
});

test("los centavos suman justo", () => {
  const r = limpiarPagos(
    [
      { forma: EFE, monto: 100000.5, cuentaId: null },
      { forma: TRA, monto: 699.5, cuentaId: null },
    ],
    100700,
    EFE,
  );
  assert.ok(r && "pagos" in r);
  assert.deepEqual(r.pagos.map((p) => p.monto), [100000.5, 699.5]);
});

test("si no llegan dos partes, no se emite", () => {
  assert.deepEqual(limpiarPagos("x", 100700, EFE), { error: MAL });
  assert.deepEqual(limpiarPagos([caso()[0]], 100700, EFE), { error: MAL });
  assert.deepEqual(limpiarPagos([...caso(), { forma: "03-QR o billetera", monto: 1, cuentaId: null }], 100701, EFE), { error: MAL });
  assert.deepEqual(limpiarPagos([caso()[0], "nada"], 100700, EFE), { error: MAL });
});

test("la primera parte es la forma de la venta", () => {
  assert.deepEqual(limpiarPagos(caso(), 100700, TRA), { error: PRIMERA });
});

test("con cuotas o cuenta corriente no se parte", () => {
  for (const f of ["06-Tarjeta de crédito 3 cuotas", "07-Tarjeta de crédito 6 cuotas", "08-Cuenta corriente 30 días"]) {
    const ps = [caso()[0], { forma: f, monto: 700, cuentaId: null }];
    assert.deepEqual(limpiarPagos(ps, 100700, EFE), { error: RECARGO }, f);
    const ps2 = [{ forma: f, monto: 100000, cuentaId: null }, caso()[1]];
    assert.deepEqual(limpiarPagos(ps2, 100700, f), { error: RECARGO }, f + " arriba");
  }
});

test("las dos formas tienen que ser distintas", () => {
  const ps = [caso()[0], { forma: EFE, monto: 700, cuentaId: null }];
  assert.deepEqual(limpiarPagos(ps, 100700, EFE), { error: MISMA });
});

test("cada parte con su monto", () => {
  for (const m of [0, -5, Number.NaN, "700"]) {
    const ps = [caso()[0], { forma: TRA, monto: m, cuentaId: null }];
    assert.deepEqual(limpiarPagos(ps, 100700, EFE), { error: MONTO }, String(m));
  }
});

test("las partes suman el total", () => {
  const ps = [caso()[0], { forma: TRA, monto: 600, cuentaId: null }];
  assert.deepEqual(limpiarPagos(ps, 100700, EFE), { error: SUMA });
});

test("una caja que no es un id queda sin caja", () => {
  const ps = [
    { forma: EFE, monto: 100000, cuentaId: "<script>" },
    { forma: TRA, monto: 700, cuentaId: 7 },
  ];
  const r = limpiarPagos(ps, 100700, EFE);
  assert.ok(r && "pagos" in r);
  assert.deepEqual(r.pagos.map((p) => p.cuentaId), [null, null]);
});

test("qué forma es efectivo y cuáles no llevan recargo", () => {
  assert.equal(esEfectivoForma(EFE), true);
  assert.equal(esEfectivoForma(TRA), false);
  assert.equal(esEfectivoForma(undefined), false);
  assert.equal(formaSinRecargo("05-Tarjeta de crédito 1 pago"), true);
  assert.equal(formaSinRecargo("06-Tarjeta de crédito 3 cuotas"), false);
  assert.equal(formaSinRecargo(null), false);
});

test("la parte en efectivo de un comprobante", () => {
  assert.deepEqual(parteEfectivo(guardadas()), { monto: 100000, cajaId: "caja1" });
  assert.equal(parteEfectivo([guardadas()[1], { forma: "04-Tarjeta de débito", monto: 5 }]), null);
  assert.equal(parteEfectivo(undefined), null);
  assert.deepEqual(parteEfectivo([{ forma: EFE, monto: 100000 }, guardadas()[1]]), { monto: 100000, cajaId: null });
});

test("el cierre de efectivo toma solo la parte en efectivo; sin dos formas, la fila queda igual", () => {
  const fila = { tipo: "factura", total: 100700, cajaId: "banco1", pagos: guardadas() };
  const r = conParteEfectivo(fila);
  assert.equal(r.total, 100000);
  assert.equal(r.cajaId, "caja1");
  const sola = { tipo: "factura", total: 5000, cajaId: "caja1" };
  assert.deepEqual(conParteEfectivo(sola), sola);
  const conNull = { tipo: "factura", total: 5000, cajaId: "caja1", pagos: null };
  assert.deepEqual(conParteEfectivo(conNull), conNull);
  const sinEfe = { tipo: "factura", total: 800, cajaId: "banco1", pagos: [guardadas()[1], { forma: "04-Tarjeta de débito", monto: 100 }] };
  assert.equal(conParteEfectivo(sinEfe).total, 0);
});

test("editar una venta con dos formas: sin cambiar el total ni la forma, sí", () => {
  const prev = { forma: EFE, pagos: guardadas() };
  assert.equal(cambioEnVentaPartida(prev, { forma: EFE, total: 100700 }, 100700), null);
  assert.equal(cambioEnVentaPartida(prev, { forma: EFE, total: 101000 }, 100700), EDITAR);
  assert.equal(cambioEnVentaPartida(prev, { forma: TRA, total: 100700 }, 100700), EDITAR);
  assert.equal(cambioEnVentaPartida({ forma: EFE }, { forma: TRA, total: 9 }, 100700), null);
});

test("el texto de la forma de pago", () => {
  assert.equal(textoFormasPago({ forma: EFE, pagos: guardadas() }, (n) => "$ " + n), "Efectivo $ 100000 + Transferencia $ 700");
  assert.equal(textoFormasPago({ forma: TRA }, (n) => "$ " + n), "Transferencia");
  assert.equal(textoFormasPago({}, (n) => "$ " + n), "");
});

// V.0.12.109 (Damián: "Sí, que lo arregle"): en Gerencia → Cuentas, una venta
// partida cuyas dos partes van al mismo banco (transferencia y débito) es una
// venta, no dos. La consulta corre en Postgres (no hay base en estas pruebas):
// se mira que cuente comprobantes distintos. Se probó contra PGlite con la
// consulta real: tres comprobantes, uno partido en el mismo banco, dan 3.
test("Cuentas: una venta partida en el mismo banco cuenta una sola vez", () => {
  const src = readFileSync(new URL("../../src/lib/punto-cuentas.ts", import.meta.url), "utf8");
  const i = src.indexOf("export async function ventasCobradasPorCuenta");
  assert.ok(i > 0, "falta ventasCobradasPorCuenta");
  const sql = src.slice(i, src.indexOf("`;", i));
  assert.match(sql, /COUNT\(DISTINCT x\."doc"\)/, "tiene que contar comprobantes distintos");
  assert.match(sql, /d\."id" AS "doc"/, "cada fila tiene que llevar su comprobante");
  assert.doesNotMatch(sql, /COUNT\(\*\)/);
});

// node --test scripts/pruebas/punto-arca-srl.test.ts
// V.0.12.87: CONESA S.R.L. factura por ARCA desde Punto con el certificado y
// el punto de venta que ya usa la tienda (6 "TIENDA ONLINE"). Como lo
// comparten, un numero que saco la tienda no puede tomarse como de Punto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { confArcaDe, esLaMisma } from "../../src/lib/punto-arca-sucursales.ts";

const sinClaves = () => false;
const conClaveDe = (slug: string) => (s: string) => s === slug;

test("con el certificado de la tienda de Buenos Aires, la S.R.L. factura en el punto 6 con su CUIT", () => {
  const c = confArcaDe("srl", conClaveDe("bsas"));
  assert.ok(c);
  assert.equal(c?.slug, "bsas");
  assert.equal(c?.cuit, "30711321647");
  assert.equal(c?.pv, 6);
});

test("sin ese certificado sigue con comprobantes internos (no usa el de otro contribuyente)", () => {
  assert.equal(confArcaDe("srl", sinClaves), null);
  assert.equal(confArcaDe("srl", conClaveDe("traslasierra")), null);
  assert.equal(confArcaDe("srl", conClaveDe("cnc")), null);
});

const enArca = { cae: "70000000000001", total: 1210, docNro: "0" };
const pedida = { total: 1210, docNro: "0" };

test("el corte de respuesta: si ARCA tiene ese numero con el mismo total y documento, es la misma", () => {
  assert.equal(esLaMisma(enArca, pedida, false), true);
  assert.equal(esLaMisma({ ...enArca, total: 1210.004 }, pedida, false), true);
});

test("si ese CAE es de un pedido de la tienda, no es la de Punto aunque coincida todo", () => {
  assert.equal(esLaMisma(enArca, pedida, true), false);
});

test("otro total, otro documento, sin CAE o que no existe: no es la misma", () => {
  assert.equal(esLaMisma({ ...enArca, total: 1211 }, pedida, false), false);
  assert.equal(esLaMisma({ ...enArca, docNro: "20111111112" }, pedida, false), false);
  assert.equal(esLaMisma({ ...enArca, cae: "" }, pedida, false), false);
  assert.equal(esLaMisma(null, pedida, false), false);
});

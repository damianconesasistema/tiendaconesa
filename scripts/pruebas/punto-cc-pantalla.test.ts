// node --test scripts/pruebas/punto-cc-pantalla.test.ts
// Cuenta corriente en la pantalla (src/app/sistema/punto.ts, entre marcas):
// qué dice al anular cada cosa y dónde se ofrece el pago a cuenta. Datos
// inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const FUENTE = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function trozo(marca: string): string {
  const a = FUENTE.indexOf("/* [" + marca + ":ini]"), b = FUENTE.indexOf("/* [" + marca + ":fin]");
  assert.ok(a > 0 && b > a, "falta la marca " + marca + " en punto.ts");
  return new Function("return `" + FUENTE.slice(a, b) + "`;")() as string;
}
const fmt2 = (n: number) => "$ " + n.toFixed(2).replace(".", ",");
const nroReciboCC = (n: number) => String(n).padStart(8, "0");
/* eslint-disable @typescript-eslint/no-explicit-any */
const P = new Function("fmt2", "nroReciboCC", trozo("cc-textos") + "; return { cbPreguntaAnular, cbTrasAnular, cbDejaACuenta, cbDebeTxt };")(fmt2, nroReciboCC) as Record<
  string,
  (...a: any[]) => any
>;
/* eslint-enable @typescript-eslint/no-explicit-any */

const base = { numero: 7, cliente: "CLIENTE DE PRUEBA", monto: 1000, cuentaNombre: "EFECTIVO" };

test("anular una cobranza: la venta vuelve a deberse", () => {
  const t = P.cbPreguntaAnular({ ...base, tipo: "cobranza" });
  assert.match(t, /^¿Por qué se anula esta cobranza\? La venta vuelve a deberse y se anula su movimiento en la cuenta\./);
  assert.match(t, /Recibo 00000007 · CLIENTE DE PRUEBA · \$ 1000,00$/);
  assert.match(P.cbTrasAnular({ ...base, tipo: "cobranza" }), /la venta vuelve a deberse/);
});

test("anular un pago a cuenta no habla de una venta ni de una cobranza", () => {
  const c = { ...base, tipo: "a-cuenta" };
  assert.match(P.cbPreguntaAnular(c), /^¿Por qué se anula este pago a cuenta\? Esa plata deja de contar para el cliente y se anula su movimiento en la cuenta\./);
  assert.match(P.cbPreguntaAnular(c), /Recibo 00000007/);
  for (const t of [P.cbPreguntaAnular(c), P.cbTrasAnular(c)]) assert.doesNotMatch(t, /venta|cobranza/i);
});

test("anular una devolución: es una constancia y la plata vuelve a favor", () => {
  const c = { ...base, tipo: "devolucion" };
  assert.match(P.cbPreguntaAnular(c), /^¿Por qué se anula esta devolución\? Esa plata vuelve al cliente: paga lo que debe y lo que sobre le queda a favor/);
  assert.match(P.cbPreguntaAnular(c), /Constancia 00000007/);
  for (const t of [P.cbPreguntaAnular(c), P.cbTrasAnular(c)]) assert.doesNotMatch(t, /venta|cobranza|recibo/i);
});

test("un cheque sin depositar no tiene movimiento que anular", () => {
  for (const tipo of ["cobranza", "a-cuenta"]) assert.doesNotMatch(P.cbPreguntaAnular({ ...base, tipo, cuentaNombre: "" }), /movimiento/);
});

test("lo que debe: las ventas y lo que no es de una venta", () => {
  assert.equal(P.cbDebeTxt(0, 0, 0), "No debe nada en cuenta corriente.");
  assert.equal(P.cbDebeTxt(300, 1, 0), "Debe <b>$ 300,00</b> en 1 venta en cuenta corriente.");
  assert.equal(P.cbDebeTxt(300, 2, 0), "Debe <b>$ 300,00</b> en 2 ventas en cuenta corriente.");
  const suelta = P.cbDebeTxt(0, 0, 1000);
  assert.match(suelta, /^Debe <b>\$ 1000,00<\/b> que no son de una venta/);
  assert.match(P.cbDebeTxt(300, 1, 1000), /Debe <b>\$ 300,00<\/b> en 1 venta en cuenta corriente\. Además debe <b>\$ 1000,00<\/b> que no son de una venta/);
});

test("el pago a cuenta se ofrece solo donde el cliente tiene la cuenta corriente", () => {
  assert.equal(P.cbDejaACuenta({ puedeCobrar: true, aCuentaEn: ["srl"] }, "srl"), true);
  assert.equal(P.cbDejaACuenta({ puedeCobrar: true, aCuentaEn: ["srl"] }, "tsl"), false);
  assert.equal(P.cbDejaACuenta({ puedeCobrar: true, aCuentaEn: [] }, "srl"), false);
  assert.equal(P.cbDejaACuenta({ puedeCobrar: false, aCuentaEn: ["srl"] }, "srl"), false);
  // El servidor todavía sin actualizar, o sin cliente guardado: no se ofrece.
  assert.equal(P.cbDejaACuenta({ puedeCobrar: true }, "srl"), false);
  assert.equal(P.cbDejaACuenta(null, "srl"), false);
});

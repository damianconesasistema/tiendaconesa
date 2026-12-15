// node --test scripts/pruebas/punto-cc-pantalla.test.ts
// Cuenta corriente en la pantalla (src/app/sistema/punto.ts, entre marcas):
// qué dice al anular cada cosa y dónde se ofrece el pago a cuenta. Datos
// inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { conceptoACuenta } from "../../src/lib/punto-recibo-pdf.ts";
import { efectoAnularCobranza } from "../../src/lib/punto-cobranzas-reglas.ts";

const FUENTE = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function trozo(marca: string): string {
  const a = FUENTE.indexOf("/* [" + marca + ":ini]"), b = FUENTE.indexOf("/* [" + marca + ":fin]");
  assert.ok(a > 0 && b > a, "falta la marca " + marca + " en punto.ts");
  return new Function("return `" + FUENTE.slice(a, b) + "`;")() as string;
}
const fmt2 = (n: number) => "$ " + n.toFixed(2).replace(".", ",");
const nroReciboCC = (n: number) => String(n).padStart(8, "0");
/* eslint-disable @typescript-eslint/no-explicit-any */
const cbCent = (n: number) => Math.round((+n || 0) * 100);
const P = new Function(
  "fmt2", "nroReciboCC", "cbCent",
  trozo("cc-textos") + "; return { cbPreguntaAnular, cbTrasAnular, cbDejaACuenta, cbDebeTxt, cbSueltas, cbTopeACuenta, cbCuantoDebenTxt, cbFilaDeudor, cbACuentaTxt, cbConceptoACuenta, cbIntroDeben, cbEfectoCobranza };",
)(fmt2, nroReciboCC, cbCent) as Record<string, (...a: any[]) => any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

const base = { numero: 7, cliente: "CLIENTE DE PRUEBA", monto: 1000, cuentaNombre: "EFECTIVO" };

test("anular una cobranza: la venta vuelve a deberse", () => {
  const t = P.cbPreguntaAnular({ ...base, tipo: "cobranza" });
  assert.match(t, /^¿Por qué se anula esta cobranza\? La venta vuelve a deberse\. También se anula su movimiento en la cuenta\./);
  assert.match(t, /Recibo 00000007 · CLIENTE DE PRUEBA · \$ 1000,00$/);
  assert.match(P.cbTrasAnular({ ...base, tipo: "cobranza" }), /la venta vuelve a deberse/);
});

// Si tiene plata a favor en esa razón social, la venta se paga sola con eso:
// lo mismo que dice el servidor desde Cuentas y gastos.
test("anular una cobranza con plata a favor lo dice", () => {
  for (const a of [0, 200, 600, 900])
    assert.equal(P.cbEfectoCobranza(600, { aFavor: a, n: "CONESA SRL" }), efectoAnularCobranza(600, { aFavor: a, sucursal: "srl" }));
  const af = { aFavor: 1100, n: "CONESA SRL" };
  assert.match(
    P.cbPreguntaAnular({ ...base, tipo: "cobranza" }, af),
    /^¿Por qué se anula esta cobranza\? La venta se paga sola con los \$ 1100,00 que tiene a favor en CONESA SRL: le quedan \$ 100,00 a favor\. También se anula su movimiento en la cuenta\./,
  );
  assert.match(P.cbTrasAnular({ ...base, tipo: "cobranza" }, af), /^Cobranza anulada: la venta se paga sola/);
  assert.doesNotMatch(P.cbTrasAnular({ ...base, tipo: "cobranza" }, af), /vuelve a deberse/);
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
  assert.doesNotMatch(suelta, /anuló el pago a cuenta/, "no siempre es por eso: también una nota de crédito que se eliminó");
  assert.match(suelta, /se le devolvió más de lo que tenía a favor\.$/);
  assert.match(P.cbDebeTxt(300, 1, 1000), /Debe <b>\$ 300,00<\/b> en 1 venta en cuenta corriente\. Además debe <b>\$ 1000,00<\/b> que no son de una venta/);
});

// «Todos los que deben»: el que debe algo que no es de una venta no tiene
// venta ni fecha que mostrar.
test("la lista de los que deben: las ventas y lo que no es de una venta", () => {
  const ventas = { debe: 500, ventas: 2, desde: "2026-12-01", sinVenta: 0 };
  const suelta = { debe: 700, ventas: 0, desde: "", sinVenta: 700 };
  const las2 = { debe: 1200, ventas: 1, desde: "2026-12-02", sinVenta: 1000 };
  assert.doesNotMatch(P.cbIntroDeben([ventas]), /no es de una venta/);
  assert.match(P.cbIntroDeben([ventas, suelta]), /y lo que deben que no es de una venta/);
  assert.equal(P.cbCuantoDebenTxt([ventas]), "1 cliente con ventas sin cobrar");
  assert.equal(P.cbCuantoDebenTxt([ventas, suelta]), "2 clientes con algo sin cobrar");
  assert.deepEqual(P.cbFilaDeudor(ventas), { ventas: "2", nota: "" });
  assert.deepEqual(P.cbFilaDeudor(suelta), { ventas: "—", nota: "no es de una venta" });
  assert.deepEqual(P.cbFilaDeudor(las2), { ventas: "1", nota: "$ 1000,00 no es de una venta" });
});

const ID = "clienteAAAA1";
const DEBE = { puedeCobrar: true, aCuentaEn: [] as string[], saldos: [{ clienteId: ID, sucursal: "srl", debe: 1000, aFavor: 0, sinVenta: 1000 }] };

test("sin la cuenta corriente habilitada se cobra hasta lo que debe y no es de una venta", () => {
  assert.equal(P.cbTopeACuenta({ ...DEBE, aCuentaEn: ["srl"] }, "srl", ID), null, "habilitado: sin tope");
  assert.equal(P.cbTopeACuenta(DEBE, "srl", ID), 1000);
  assert.equal(P.cbTopeACuenta(DEBE, "tsl", ID), 0);
  assert.equal(P.cbTopeACuenta({ ...DEBE, puedeCobrar: false }, "srl", ID), 0);
  assert.equal(P.cbTopeACuenta(null, "srl", ID), 0);
  assert.equal(P.cbSueltas(DEBE, ID).length, 1);
  assert.equal(P.cbSueltas(DEBE, "").length, 1, "abierta sin cliente guardado: se muestra igual");
  assert.equal(P.cbSueltas(DEBE, "clienteBBBB2").length, 0, "lo de otro cliente con el mismo documento no se cobra acá");
});

test("el total del pago a cuenta: qué le queda y cuándo se pasa", () => {
  const s = { debe: 1000, aFavor: 0 };
  assert.deepEqual(P.cbACuentaTxt(0, s, null), { listo: 0, html: "Poné cuánto deja a cuenta." });
  assert.deepEqual(P.cbACuentaTxt(0, s, 1000), { listo: 0, html: "Poné cuánto paga." });
  assert.deepEqual(P.cbACuentaTxt(1500, s, null), { listo: 1500, html: "Deja <b>$ 1500,00</b> a cuenta · después le queda <b>a favor $ 500,00</b>" });
  assert.deepEqual(P.cbACuentaTxt(1000, s, 1000), { listo: 1000, html: "Paga <b>$ 1000,00</b> · después queda sin saldo" });
  assert.deepEqual(P.cbACuentaTxt(400, s, 1000), { listo: 400, html: "Paga <b>$ 400,00</b> · después sigue debiendo <b>$ 600,00</b>" });
  const mas = P.cbACuentaTxt(1000.01, s, 1000);
  assert.equal(mas.listo, 0);
  assert.match(mas.html, /no tiene la cuenta corriente habilitada.*hasta \$ 1000,00/i);
});

test("lo cobrado se nombra por lo que fue", () => {
  // Lo mismo que dice el recibo, siempre.
  for (const [s, m] of [[-700, 700], [null, 700], [0, 1000], [250, 1000], [-500, 1500], [-700, 100]])
    assert.equal(P.cbConceptoACuenta(s, m), conceptoACuenta(s, m as number).linea);
});

// El recibo no puede decir "queda a favor para sus próximas compras" si la
// plata se fue en lo que ya debía.
test("el recibo del pago a cuenta dice para qué fue la plata", () => {
  assert.equal(conceptoACuenta(-700, 700).linea, "A cuenta de sus próximas compras");
  assert.match(conceptoACuenta(-700, 700).pie, /queda a favor del cliente/);
  // Debía 1.000 y dejó 1.500: una parte fue para cada cosa.
  assert.equal(conceptoACuenta(-500, 1500).linea, "En pago de lo que debía y a cuenta de sus próximas compras");
  assert.match(conceptoACuenta(-500, 1500).pie, /se descuenta de lo que debía y el resto queda a favor.*no válido como factura/);
  for (const s of [0, 250]) {
    assert.equal(conceptoACuenta(s, 1000).linea, "En pago de lo que debía en su cuenta corriente");
    assert.doesNotMatch(conceptoACuenta(s, 1000).pie, /a favor/);
    assert.match(conceptoACuenta(s, 1000).pie, /Documento no válido como factura/);
  }
  // Los recibos viejos sin el saldo guardado siguen diciendo lo mismo.
  assert.match(conceptoACuenta(null, 1000).linea, /^A cuenta de sus próximas compras/);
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

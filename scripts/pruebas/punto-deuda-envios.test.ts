// node --test scripts/pruebas/punto-deuda-envios.test.ts
// V.0.12.187, mercadería de Buenos Aires por pagar (docs/superpowers/specs/
// 2026-12-29-mercaderia-por-pagar-design.md). Damián, 29/12/2026: "necesito,
// cuando sacás, que me diga el costo de esa mercadería para que yo cuando
// vuelvo el próximo mes hago el pago". Datos inventados.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type CuentaPago, type EnvioDeuda, type PagoHecho,
  cubreElPago, detalleDelPago, deudaDe, limpiarPagoDeuda, marcaDePago, porQueNoSePaga, sucursalDePago, valorDe,
} from "../../src/lib/punto-deuda-envios-reglas.ts";

const envio = (numero: number, o: Partial<EnvioDeuda> = {}): EnvioDeuda => ({
  id: "e" + numero, numero, creadoEn: `2026-12-0${numero}T12:00:00.000Z`, sucursal: "srl", lleva: "Beto", estado: "recibido",
  renglones: [{ cant: 2, costo: 100 }, { cant: 1, costo: 50.5 }], resoluciones: [], anulado: false, ...o,
});
const pago = (monto: number, sucursal = "srl"): PagoHecho => ({ sucursal, monto, fecha: "2026-12-09T12:00:00.000Z", detalle: "", usuario: "ana", cuenta: "BANCO" });

test("se debe lo que salió al costo, menos lo que volvió a Buenos Aires", () => {
  assert.equal(valorDe(envio(1)), 250.5);
  assert.equal(valorDe(envio(1, { estado: "camino" })), 250.5, "se debe desde que sale");
  assert.equal(valorDe(envio(1, { resoluciones: [{ i: 0, cant: 1, que: "vuelve" }] })), 150.5);
  assert.equal(valorDe(envio(1, { resoluciones: [{ i: 0, cant: 1, que: "perdido" }] })), 250.5, "lo perdido en el viaje se debe");
  assert.equal(valorDe(envio(1, { resoluciones: [{ i: 0, cant: 1, que: "llego" }] })), 250.5);
  assert.equal(valorDe(envio(1, { anulado: true })), 0);
  assert.equal(valorDe(envio(1, { renglones: [{ cant: 3, costo: 0.1 }, { cant: 3, costo: 0.2 }] })), 0.9, "en centavos");
});

test("cada razón social con lo suyo; un pago parcial cubre primero el remito más viejo", () => {
  const es = [envio(3), envio(1), envio(2, { sucursal: "cnc" })];
  const d = deudaDe(es, [pago(300)], "srl");
  assert.deepEqual([d.total, d.pagado, d.debe, d.aFavor], [501, 300, 201, 0]);
  assert.deepEqual(d.remitos.map((r) => [r.numero, r.total, r.pagado, r.debe]), [[1, 250.5, 250.5, 0], [3, 250.5, 49.5, 201]]);
  const c = deudaDe(es, [pago(300)], "cnc");
  assert.deepEqual([c.total, c.pagado, c.debe], [250.5, 0, 250.5]);
});

test("si se anula un envío ya pagado, queda a favor y no una deuda negativa", () => {
  const d = deudaDe([envio(1, { anulado: true }), envio(2)], [pago(400)], "srl");
  assert.deepEqual([d.total, d.debe, d.aFavor], [250.5, 0, 149.5]);
  assert.deepEqual(d.remitos.map((r) => r.numero), [2], "el anulado no se lista");
});

test("avisa los renglones sin costo, que no suman", () => {
  assert.equal(deudaDe([envio(1, { renglones: [{ cant: 1, costo: 0 }, { cant: 1, costo: 10 }] })], [], "srl").remitos[0].sinCosto, 1);
});

test("qué remitos cubre un pago, y cómo queda escrito en las dos cajas", () => {
  const d = deudaDe([envio(1), envio(2), envio(3)], [pago(200)], "srl");
  assert.deepEqual(cubreElPago(d.remitos, 301), [{ numero: 1, monto: 50.5, completo: true }, { numero: 2, monto: 250.5, completo: true }]);
  assert.deepEqual(cubreElPago(d.remitos, 60), [{ numero: 1, monto: 50.5, completo: true }, { numero: 2, monto: 9.5, completo: false }]);
  assert.equal(detalleDelPago(cubreElPago(d.remitos, 60), "nota mía"), "Mercadería de Buenos Aires · TR-00000001, parte de TR-00000002 · nota mía");
  const muchos = Array.from({ length: 40 }, (_, i) => ({ numero: i + 1, monto: 1, completo: true }));
  assert.ok(detalleDelPago(muchos, "x".repeat(200)).length <= 200);
});

test("la marca del pago dice de quién es, y no se confunde con otro pase", () => {
  const m = marcaDePago("cnc", "abc12345");
  assert.equal(sucursalDePago(m), "cnc");
  for (const x of ["abc12345", "tfpago-tsl-abc12345", "x-tfpago-srl-abc12345", ""]) assert.equal(sucursalDePago(x), null);
});

test("lo que viene de la página para pagar", () => {
  const bien = { idLocal: "pago-0001", de: "cnc", monto: 100.456, cuentaId: "c1", cuentaDestinoId: "c2", nota: " <b>dos</b>  veces " };
  assert.deepEqual(limpiarPagoDeuda(bien), { idLocal: "pago-0001", de: "cnc", monto: 100.46, cuentaId: "c1", cuentaDestinoId: "c2", nota: "bdos/b veces" });
  assert.match(String(limpiarPagoDeuda({ ...bien, de: "tsl" })), /a quién/i);
  assert.match(String(limpiarPagoDeuda({ ...bien, monto: 0 })), /monto/i);
  assert.match(String(limpiarPagoDeuda({ ...bien, monto: "100" })), /monto/i);
  assert.match(String(limpiarPagoDeuda({ ...bien, cuentaId: "" })), /de qué caja/i);
  assert.match(String(limpiarPagoDeuda({ ...bien, cuentaDestinoId: "" })), /a qué caja/i);
  assert.match(String(limpiarPagoDeuda({ ...bien, idLocal: "x" })), /recargá/i);
});

test("no se paga de más, ni desde una caja que no es, ni antes del arranque de la caja", () => {
  const d = deudaDe([envio(1)], [], "srl");
  const de: CuentaPago = { sucursal: "tsl", nombre: "EFECTIVO", activa: true, desde: "2026-12-01" };
  const a: CuentaPago = { sucursal: "srl", nombre: "BANCO", activa: true, desde: "2026-12-01" };
  const no = (monto: number, x = de, y = a, deuda = d) => porQueNoSePaga({ de: "srl", monto }, deuda, x, y, "2026-12-10", "CONESA SRL");
  assert.equal(no(250.5), null);
  assert.equal(no(100), null);
  assert.match(String(no(250.51)), /250,50/);
  assert.match(String(no(10, de, a, deudaDe([], [], "srl"))), /no se le debe nada/i);
  assert.match(String(no(10, { ...de, sucursal: "cnc" })), /Traslasierra/);
  assert.match(String(no(10, de, { ...a, sucursal: "cnc" })), /CONESA SRL/);
  assert.match(String(no(10, { ...de, activa: false })), /baja/);
  assert.match(String(no(10, de, { ...a, desde: "2026-12-11" })), /BANCO.*11\/12\/2026/);
});

/* La pantalla hace la misma cuenta que el servidor. */
const FUENTE = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
test("la pantalla dice qué cubre el pago igual que el servidor", () => {
  const a = FUENTE.indexOf("/* [deudaenv:ini]"), b = FUENTE.indexOf("/* [deudaenv:fin]");
  assert.ok(a > 0 && b > a, "falta la marca deudaenv en punto.ts");
  const js = new Function("return `" + FUENTE.slice(a, b) + "`;")() as string;
  const f = new Function(js + "; return deCubre;")() as typeof cubreElPago;
  const d = deudaDe([envio(1), envio(2), envio(3)], [pago(200)], "srl");
  for (const m of [0, 1, 50.5, 60, 301, 9999]) assert.deepEqual(f(d.remitos, m), cubreElPago(d.remitos, m), "con " + m);
});

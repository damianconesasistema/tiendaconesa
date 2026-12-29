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
  cubreElPago, detalleDelPago, deudaDe as deudaEntre, deudasDe, limpiarPagoDeuda, marcaDePago, parDePago, porQueNoSePaga, valorDe,
} from "../../src/lib/punto-deuda-envios-reglas.ts";

const envio = (numero: number, o: Partial<EnvioDeuda> = {}): EnvioDeuda => ({
  id: "e" + numero, numero, creadoEn: `2026-12-0${numero}T12:00:00.000Z`, sucursal: "srl", para: "tsl", lleva: "Beto", estado: "recibido",
  renglones: [{ cant: 2, costo: 100 }, { cant: 1, costo: 50.5 }], resoluciones: [], anulado: false, ...o,
});
const pago = (monto: number, sucursal = "srl", deudor = "tsl"): PagoHecho => ({ sucursal, deudor, monto, fecha: "2026-12-09T12:00:00.000Z", detalle: "", usuario: "ana", cuenta: "BANCO" });

const deudaDe = (es: EnvioDeuda[], ps: PagoHecho[], a: string) => deudaEntre(es, ps, a, "tsl");

test("se debe lo que salió al costo, menos lo que volvió", () => {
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
  assert.equal(detalleDelPago("CONESA SRL", cubreElPago(d.remitos, 60), "nota mía"), "Mercadería de CONESA SRL · TR-00000001, parte de TR-00000002 · nota mía");
  const muchos = Array.from({ length: 40 }, (_, i) => ({ numero: i + 1, monto: 1, completo: true }));
  assert.ok(detalleDelPago("CONESA SRL", muchos, "x".repeat(200)).length <= 200);
});

test("la marca del pago dice de quién es, y no se confunde con otro pase", () => {
  assert.equal(marcaDePago("cnc", "tsl", "abc12345"), "tfpago-cnc-abc12345", "como los que ya están guardados");
  for (const [a, de] of [["cnc", "tsl"], ["tsl", "cnc"], ["srl", "cnc"], ["tsl", "srl"]] as const)
    assert.deepEqual(parDePago(marcaDePago(a, de, "abc12345")), { sucursal: a, deudor: de });
  assert.deepEqual(parDePago("tfpago-srl-cnc-abc12345"), { sucursal: "srl", deudor: "tsl" }, "la marca de la página puede empezar con cualquier cosa");
  for (const x of ["abc12345", "tfpago-otra-abc12345", "tfpago-srl_srl-abc12345", "x-tfpago-srl-abc12345", ""]) assert.equal(parDePago(x), null, x);
});

test("lo que viene de la página para pagar", () => {
  const bien = { idLocal: "pago-0001", de: "cnc", monto: 100.456, cuentaId: "c1", cuentaDestinoId: "c2", nota: " <b>dos</b>  veces " };
  assert.deepEqual(limpiarPagoDeuda(bien), { idLocal: "pago-0001", de: "cnc", deudor: "tsl", monto: 100.46, cuentaId: "c1", cuentaDestinoId: "c2", nota: "bdos/b veces" });
  assert.match(String(limpiarPagoDeuda({ ...bien, de: "otra" })), /a quién/i);
  assert.match(String(limpiarPagoDeuda({ ...bien, de: "tsl" })), /a sí misma/i, "sin decir quién paga era Traslasierra");
  assert.equal((limpiarPagoDeuda({ ...bien, de: "tsl", deudor: "srl" }) as { deudor: string }).deudor, "srl");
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
  const no = (monto: number, x = de, y = a, deuda = d) => porQueNoSePaga({ de: "srl", deudor: "tsl", monto }, deuda, x, y, "2026-12-10", { acreedor: "CONESA SRL", deudor: "TRASLASIERRA" });
  assert.equal(no(250.5), null);
  assert.equal(no(100), null);
  assert.match(String(no(250.51)), /250,50/);
  assert.match(String(no(10, de, a, deudaDe([], [], "srl"))), /no se le debe nada/i);
  assert.match(String(no(10, { ...de, sucursal: "cnc" })), /TRASLASIERRA/);
  assert.match(String(no(10, de, { ...a, sucursal: "cnc" })), /CONESA SRL/);
  assert.match(String(no(10, { ...de, activa: false })), /baja/);
  assert.match(String(no(10, de, { ...a, desde: "2026-12-11" })), /BANCO.*11\/12\/2026/);
});

// Damián, 29/12/2026: "tiene que ser entre las tres sucursales".
test("cada una con cada una: lo que debe y lo que le deben no se mezclan", () => {
  const ds = deudasDe([envio(1), envio(2, { sucursal: "tsl", para: "cnc" }), envio(3, { sucursal: "tsl", para: "srl" })], [pago(50, "tsl", "cnc")]);
  assert.deepEqual(ds.map((d) => [d.deudor, d.sucursal, d.debe]), [["tsl", "srl", 250.5], ["srl", "tsl", 250.5], ["cnc", "tsl", 200.5]]);
  assert.deepEqual(deudasDe([], []), [], "sin retiros no hay nada que mostrar");
  assert.equal(deudasDe([], [pago(10)])[0].aFavor, 10, "lo pagado queda a la vista aunque se anulen los retiros");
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

// V.0.12.204. Damián, 31/12/2026, por la lista de Comprobantes: "ahí se puede
// agregar a qué caja fue". Datos inventados.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync("src/app/sistema/punto.ts", "utf8");
const m = /\/\* \[cpcaja:ini\][^\n]*\*\/([\s\S]*?)\/\* \[cpcaja:fin\] \*\//.exec(src);
type Doc = { tipo: string; datos?: Record<string, unknown>; cajaFactura?: { id: string; nombre: string } | null };
const cajas = (d: Doc) => {
  assert.ok(m, "faltan las marcas [cpcaja]");
  return new Function("formaEsCC", "formaCorta", "fmt2", "plano", m[1].replace(/\\\\/g, "\\") + "; return cajasDeCp;")(
    (f: string) => /^08-/.test(String(f || "")), (f: string) => f.replace(/^\d+-/, ""), (n: number) => "$" + n, (s: string) => s.toLowerCase(),
  )(d) as { caja: string; chico: string }[];
};

test("la caja donde entró y con qué se pagó; en efectivo no se repite", () => {
  assert.deepEqual(cajas({ tipo: "factura", datos: { forma: "03-QR o billetera", caja: { id: "m", nombre: "MERCADO PAGO" } } }), [{ caja: "MERCADO PAGO", chico: "QR o billetera" }]);
  assert.deepEqual(cajas({ tipo: "sin-comprobante", datos: { forma: "01-Efectivo", caja: { id: "e", nombre: "EFECTIVO" } } }), [{ caja: "EFECTIVO", chico: "" }]);
});

test("cobrada con dos formas: cada caja con su monto", () => {
  const pagos = [{ forma: "01-Efectivo", monto: 100, caja: { nombre: "EFECTIVO" } }, { forma: "02-Transferencia", monto: 50.5, caja: { nombre: "BANCO DE PRUEBA" } }];
  assert.deepEqual(cajas({ tipo: "factura", datos: { pagos, caja: { nombre: "EFECTIVO" } } }), [{ caja: "EFECTIVO", chico: "$100" }, { caja: "BANCO DE PRUEBA", chico: "$50.5" }]);
});

test("la nota de crédito resta de la caja de su factura", () => {
  assert.deepEqual(cajas({ tipo: "nota-credito", datos: { forma: "01-Efectivo", facturaId: "f1" }, cajaFactura: { id: "e", nombre: "EFECTIVO" } }), [{ caja: "EFECTIVO", chico: "resta" }]);
});

test("en cuenta corriente no entró en ninguna caja, y lo que no es un cobro no lleva", () => {
  assert.deepEqual(cajas({ tipo: "factura", datos: { forma: "08-Cuenta corriente 30 días" } }), [{ caja: "Cuenta corriente", chico: "" }]);
  for (const tipo of ["presupuesto", "remito", "pedido-interno"]) assert.deepEqual(cajas({ tipo, datos: { forma: "01-Efectivo" } }), []);
  assert.deepEqual(cajas({ tipo: "factura", datos: { forma: "01-Efectivo", dePedido: { nro: "P-1" } } }), []);
});

test("si no quedó anotada, lo dice; en dólares, cuántos", () => {
  assert.equal(cajas({ tipo: "factura", datos: { forma: "02-Transferencia" } })[0].caja, "Sin anotar");
  assert.equal(cajas({ tipo: "factura", datos: { forma: "01-Efectivo", caja: { nombre: "EFECTIVO" }, dolares: { usd: 100 } } })[0].chico, "US$ 100");
});

test("la lista tiene la columna, y el servidor manda la caja de la factura en las notas", () => {
  assert.equal(src.split('<th class="r">Total</th><th>Caja</th><th></th>').length - 1, 2, "el encabezado, al abrir y al volver de «En acopio»");
  assert.match(readFileSync("src/lib/punto-documentos.ts", "utf8"), /d\.cajaFactura = /);
});

// node --test scripts/pruebas/punto-qr.test.ts
// El QR de las etiquetas (V.0.12.59): lleva la dirección de la página del
// precio con el código del artículo y una firma, para que nadie pueda ir
// probando códigos y llevarse la lista entera. Y lo que lee el escáner de la
// Venta: el QR de una etiqueta, un código de Punto o un código de barras.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LARGO_FIRMA,
  codigoDeLectura,
  firmaQr,
  firmaValida,
  leerRutaQr,
  preciosParaElCliente,
  rutaQr,
} from "../../src/lib/punto-qr.ts";
import { agregarBarra, limpiarCodigoBarras } from "../../src/lib/punto-barras.ts";
import { quedaEnLaViejaDireccion } from "../../src/lib/dominio.ts";

const CLAVE = "clave-de-prueba-0123456789";

test("la firma: siempre la misma para el mismo código, distinta para otro", () => {
  const f = firmaQr("2085", CLAVE);
  assert.equal(f.length, LARGO_FIRMA);
  assert.match(f, /^[A-Za-z0-9_-]+$/);
  assert.equal(firmaQr("2085", CLAVE), f);
  assert.notEqual(firmaQr("2086", CLAVE), f);
  assert.notEqual(firmaQr("2085", "otra-clave-0123456789"), f);
});

test("la dirección y su lectura: código con + (combo) y con punto", () => {
  for (const cod of ["2085", "3480+3641", "A.12", "U-752"]) {
    const r = rutaQr(cod, CLAVE);
    assert.ok(r.startsWith("/precio/"));
    const l = leerRutaQr(r.slice("/precio/".length));
    assert.deepEqual(l, { cod, firma: firmaQr(cod, CLAVE) });
    assert.equal(firmaValida(l!.cod, l!.firma, CLAVE), true);
  }
});

test("una firma cambiada o un código cambiado no valen", () => {
  const f = firmaQr("2085", CLAVE);
  assert.equal(firmaValida("2086", f, CLAVE), false);
  assert.equal(firmaValida("2085", f.slice(0, -1) + (f.endsWith("A") ? "B" : "A"), CLAVE), false);
  assert.equal(firmaValida("2085", "", CLAVE), false);
  assert.equal(leerRutaQr("sin-firma"), null);
  assert.equal(leerRutaQr(".AAAAAAAAAA"), null);
  assert.equal(leerRutaQr("2085.corta"), null);
});

test("los precios para el cliente: la Lista 2 y el contado (Lista 2 / 1,1364), en pesos enteros", () => {
  assert.deepEqual(preciosParaElCliente(471848.55), { lista: 471849, contado: 415227 });
  assert.deepEqual(preciosParaElCliente(100000), { lista: 100000, contado: 88000 });
  assert.equal(preciosParaElCliente(0), null);
  assert.equal(preciosParaElCliente(NaN), null);
});

test("lo que lee el escáner: el QR de una etiqueta da el código", () => {
  assert.deepEqual(codigoDeLectura("https://conesa.com.ar/precio/2085.AbCdEf_-12"), { tipo: "punto", cod: "2085" });
  assert.deepEqual(codigoDeLectura("https://tienda.conesa.com.ar/precio/3480%2B3641.AbCdEf_-12?x=1"), { tipo: "punto", cod: "3480+3641" });
});

test("lo que lee el escáner: un código suelto queda para buscar (Punto, aprendido o de fabricante)", () => {
  assert.deepEqual(codigoDeLectura("  7791234567890 \n"), { tipo: "codigo", codigo: "7791234567890" });
  assert.deepEqual(codigoDeLectura("2085"), { tipo: "codigo", codigo: "2085" });
  assert.equal(codigoDeLectura(""), null);
  assert.equal(codigoDeLectura("https://otra.com/algo"), null);
});

test("código de barras: se limpia, y uno raro no se guarda", () => {
  assert.equal(limpiarCodigoBarras(" 7791234567890 "), "7791234567890");
  assert.equal(limpiarCodigoBarras("ABC-123"), "ABC-123");
  assert.equal(limpiarCodigoBarras("12"), "");
  assert.equal(limpiarCodigoBarras("<script>"), "");
  assert.equal(limpiarCodigoBarras("x".repeat(80)), "");
});

test("aprender un código de barras: lo agrega o lo cambia, sin tocar los demás", () => {
  const a = agregarBarra({ "111111": "10" }, "7791234567890", "2085");
  assert.deepEqual(a, { "111111": "10", "7791234567890": "2085" });
  const b = agregarBarra(a, "7791234567890", "2086");
  assert.equal(b["7791234567890"], "2086");
  assert.equal(b["111111"], "10");
});

test("la página del precio se atiende en conesa.com.ar (no manda a la tienda)", () => {
  assert.equal(quedaEnLaViejaDireccion("GET", "/precio/2085.AbCdEf_-12"), true);
  assert.equal(quedaEnLaViejaDireccion("GET", "/precio/3480%2B3641.AbCdEf_-12"), true);
});

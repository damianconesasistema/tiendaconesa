// node --test scripts/pruebas/punto-venta-cerrar.test.ts
// V.0.12.111 (Damián, 17/12/2026: "cuando pongo cerrar en un presupuesto y
// vuelvo a abrir inicio ... no me deja cambiar el cliente"): Cerrar y Crear
// dejan la venta en blanco con los datos del comprobante abiertos, y con los
// datos en un renglón, tocar un dato los abre. Son clics de la página: acá se
// mira el código de punto.ts; los clics se probaron en el navegador.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const FUENTE = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** El cuerpo del oyente de un botón de la página, hasta su "});". */
function oyente(id: string, evento: string): string {
  const a = FUENTE.indexOf('document.getElementById("' + id + '").addEventListener("' + evento + '"');
  assert.ok(a > 0, "falta el " + evento + " de #" + id);
  const b = FUENTE.indexOf("\n});", a);
  assert.ok(b > a, "no encuentro el final del " + evento + " de #" + id);
  return FUENTE.slice(a, b);
}

test("Cerrar deja la venta en blanco con los datos abiertos: se puede elegir el cliente", () => {
  const h = oyente("btnCerrarSG", "click");
  assert.match(h, /S\.verComp = true/);
  assert.doesNotMatch(h, /S\.verComp = false/);
});

test("Crear también arranca la venta con los datos abiertos", () => {
  assert.match(oyente("btnCrearVta", "click"), /S\.verComp = true/);
});

test("con los datos en un renglón, tocar el cliente abre el buscador de clientes", () => {
  assert.match(FUENTE, /cel\("Cliente", [^\n]*"vtaCliente"\)/);
  const h = oyente("resumenVta", "click");
  assert.match(h, /S\.verComp = true/);
  assert.match(h, /pintarCamposVenta\(\)/);
  assert.match(h, /bcliAbrir\(""\)/);
  assert.match(h, /closest\("button, a"\)/); // «Anotar pago a cuenta» sigue siendo su botón
});

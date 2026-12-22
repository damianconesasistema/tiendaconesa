// La factura hecha en GBP, adjunta al pedido de la tienda. Damián, 22/12/2026:
// "necesito que me dejes adjuntar una factura porque en este caso se va a
// facturar con el sistema gbp". Con la de GBP adjunta no se factura en ARCA
// ni se cambian artículos ("Sí, armalo así").
import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_FACTURA_GBP,
  puedeAdjuntarFacturaGbp,
  revisarFacturaGbp,
  tipoPorContenido,
} from "../../src/lib/factura-gbp.ts";
import { revisarCambio } from "../../src/lib/cambiar-articulo.ts";

const relleno = (cabeza: number[], largo = 400) => {
  const b = new Uint8Array(largo);
  b.set(cabeza);
  return b;
};
const PDF = relleno([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
const JPG = relleno([0xff, 0xd8, 0xff, 0xe0]);
const PNG = relleno([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test("el tipo sale del contenido, no del nombre", () => {
  assert.equal(tipoPorContenido(PDF), "application/pdf");
  assert.equal(tipoPorContenido(JPG), "image/jpeg");
  assert.equal(tipoPorContenido(PNG), "image/png");
  assert.equal(tipoPorContenido(relleno([0x50, 0x4b, 0x03, 0x04])), null); // un .xlsx / zip
});

test("acepta el PDF con su número y limpia el nombre", () => {
  const r = revisarFacturaGbp({ nombre: "C:\\Descargas\\Factura <B> 0003.pdf", bytes: PDF }, "  B  0003-00001234 ");
  assert.deepEqual(r, { tipo: "application/pdf", nombre: "Factura B 0003.pdf", numero: "B 0003-00001234" });
});

test("el número es opcional", () => {
  const r = revisarFacturaGbp({ nombre: "foto.jpg", bytes: JPG }, "   ");
  assert.deepEqual(r, { tipo: "image/jpeg", nombre: "foto.jpg", numero: null });
});

test("sin nombre usa uno genérico según el tipo", () => {
  const r = revisarFacturaGbp({ nombre: "", bytes: PNG }, "");
  assert.ok(!("error" in r));
  assert.equal(r.nombre, "factura-gbp.png");
});

test("rechaza lo que no es PDF ni foto, lo vacío y lo muy pesado", () => {
  const otro = revisarFacturaGbp({ nombre: "lista.pdf", bytes: relleno([0x50, 0x4b, 0x03, 0x04]) }, "");
  assert.ok("error" in otro && /PDF o una foto/.test(otro.error));
  const vacio = revisarFacturaGbp({ nombre: "f.pdf", bytes: new Uint8Array(0) }, "");
  assert.ok("error" in vacio && /vacío/.test(vacio.error));
  const pesado = revisarFacturaGbp({ nombre: "f.pdf", bytes: relleno([0x25, 0x50, 0x44, 0x46, 0x2d], MAX_FACTURA_GBP + 1) }, "");
  assert.ok("error" in pesado && /10 MB/.test(pesado.error));
});

test("no se adjunta si ya está facturado en ARCA o si está cancelado", () => {
  assert.equal(puedeAdjuntarFacturaGbp({ cae: null, status: "en_preparacion" }), null);
  assert.match(puedeAdjuntarFacturaGbp({ cae: "75123456789012", status: "en_preparacion" }) ?? "", /ARCA/);
  assert.match(puedeAdjuntarFacturaGbp({ cae: null, status: "cancelado" }) ?? "", /cancelado/);
});

test("con la factura de GBP adjunta no se cambian artículos", () => {
  assert.match(revisarCambio({ facturado: false, gbp: true, status: "en_preparacion" }, 1000) ?? "", /GBP/);
  assert.equal(revisarCambio({ facturado: false, gbp: false, status: "en_preparacion" }, 1000), null);
});

// El SKU de cada articulo en los pedidos de la tienda (Damian, 21/12/2026:
// "en las ordenes de los pedidos necesito que se vea el sku de cada articulo",
// "los necesito para saber cual es cada sku"): tiene que ser el codigo con el
// que se lo encuentra en Punto. Los codigos de aca son inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { piezasParaBuscar, repiteElCodigo, skuEnProductos, skuParaMostrar } from "../../src/lib/sku.ts";

test("si el SKU repite el codigo del articulo, va el codigo una sola vez", () => {
  assert.equal(skuParaMostrar({ sku: "TST-90001", itemId: "90001" }), "90001");
  assert.equal(skuParaMostrar({ sku: "90001", itemId: "90001" }), "90001");
});

test("un combo muestra los codigos de sus piezas, separados", () => {
  assert.equal(
    skuParaMostrar({ sku: "COMBO-PRU-90001-90002-90003", itemId: "90001+90002+90003" }),
    "90001 + 90002 + 90003",
  );
});

test("cargado a mano en el panel: va el SKU, no el codigo que inventa la tienda", () => {
  assert.equal(skuParaMostrar({ sku: "90005", itemId: "MAN-ABCD1234-X1Y2" }), "90005");
});

test("si son dos codigos distintos de verdad, van los dos", () => {
  assert.equal(skuParaMostrar({ sku: "FAB-77", itemId: "90001" }), "FAB-77 · 90001");
});

test("sin SKU cargado va el codigo del articulo, y sin articulo no se inventa", () => {
  assert.equal(skuParaMostrar({ sku: null, itemId: "00090" }), "00090");
  assert.equal(skuParaMostrar({ sku: "  ", itemId: "MAN-ABCD1234-X1Y2" }), "MAN-ABCD1234-X1Y2");
  assert.equal(skuParaMostrar(null), "-");
});

test("repiteElCodigo ignora la marca y los separadores", () => {
  assert.equal(repiteElCodigo("COMBO-PRU-90001-90002", "90001+90002"), true);
  assert.equal(repiteElCodigo("FAB-77", "90001"), false);
});

test("un combo con los codigos corregidos en el SKU muestra esos, y no los de la direccion", () => {
  // El itemId no se toca: lo usan los links, los carritos y el precio.
  const p = { sku: "90001+P09-004+P09-034", itemId: "90001+90002+90003" };
  assert.equal(skuParaMostrar(p), "90001 + P09-004 + P09-034");
  assert.deepEqual(piezasParaBuscar(p), ["90001", "P09-004", "P09-034"]);
});

test("las piezas para buscar de un combo comun salen de su codigo; un articulo suelto no tiene", () => {
  assert.deepEqual(piezasParaBuscar({ sku: "COMBO-PRU-90001-90002", itemId: "90001+90002" }), ["90001", "90002"]);
  assert.deepEqual(piezasParaBuscar({ sku: null, itemId: "90001+90002" }), ["90001", "90002"]);
  assert.equal(piezasParaBuscar({ sku: "TST-90001", itemId: "90001" }), null);
  // Un articulo suelto con un + en el SKU no es un combo.
  assert.equal(piezasParaBuscar({ sku: "A+B", itemId: "90001" }), null);
});

test("en Productos: un solo codigo si se repite, y en un combo corregido los que valen", () => {
  assert.equal(skuEnProductos({ sku: "TST-90001", itemId: "90001" }), "90001");
  assert.equal(skuEnProductos({ sku: null, itemId: "90001" }), "90001");
  assert.equal(skuEnProductos({ sku: "FAB-77", itemId: "90001" }), "FAB-77 · 90001");
  assert.equal(skuEnProductos({ sku: "A+B", itemId: "90001" }), "A+B · 90001");
  assert.equal(skuEnProductos({ sku: "COMBO-PRU-90001-90002", itemId: "90001+90002" }), "90001+90002");
  assert.equal(skuEnProductos({ sku: "90001+P09-034", itemId: "90001+90002" }), "90001+P09-034");
});

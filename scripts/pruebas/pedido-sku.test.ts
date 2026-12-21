// El SKU de cada articulo en los pedidos de la tienda (Damian, 21/12/2026:
// "en las ordenes de los pedidos necesito que se vea el sku de cada articulo").
// Los codigos de aca son inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { skuDelArticulo } from "../../src/lib/order.ts";

test("el pedido muestra el SKU del articulo", () => {
  assert.equal(skuDelArticulo({ sku: "PRUEBA-100", itemId: "MLA1" }), "PRUEBA-100");
});

test("sin SKU cargado muestra el codigo de la tienda, como la factura y el mail", () => {
  assert.equal(skuDelArticulo({ sku: null, itemId: "PRUEBA-200" }), "PRUEBA-200");
  assert.equal(skuDelArticulo({ sku: "  ", itemId: "PRUEBA-200" }), "PRUEBA-200");
});

test("sin articulo no inventa un codigo", () => {
  assert.equal(skuDelArticulo(null), "-");
});

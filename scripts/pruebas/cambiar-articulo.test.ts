/* V.0.12.131: Damián, 22/12/2026: en un pedido de la tienda "hay un producto
   que no hay en stock y se cambió por otro. ¿Eso se puede editar para
   cambiarlo? Para que quede bien todo asentado." El precio queda el que pagó
   el cliente ("Sí, con el precio pagado"), pero se puede cambiar "por las
   dudas". Datos inventados. */
import test from "node:test";
import assert from "node:assert/strict";
import {
  diferenciaPorCambios,
  leerCambios,
  limpiarArticuloAMano,
  publicadosPrimero,
  publicadoEnElLocal,
  revisarCambio,
  soloGerencia,
  sumarCambio,
  totalesConCambio,
  type CambioDeArticulo,
} from "../../src/lib/cambiar-articulo.ts";
import { skuDelRenglon } from "../../src/lib/sku.ts";

const cambio = (precioAntes: number, precioAhora: number, el = "2026-12-22T14:00:00.000Z"): CambioDeArticulo => ({
  antes: { titulo: "GRIFO INVENTADO A", sku: "QQ1", precio: precioAntes },
  ahora: { titulo: "GRIFO INVENTADO B", sku: "QQ2", precio: precioAhora },
  por: "usuario",
  el,
});

test("no se cambia un pedido facturado ni uno cancelado; el precio, entero y mayor que cero", () => {
  assert.match(revisarCambio({ facturado: true, status: "confirmado" }, 1000) ?? "", /facturado/i);
  assert.match(revisarCambio({ facturado: false, status: "cancelado" }, 1000) ?? "", /cancelado/i);
  assert.ok(revisarCambio({ facturado: false, status: "confirmado" }, 0));
  assert.ok(revisarCambio({ facturado: false, status: "confirmado" }, -5));
  assert.ok(revisarCambio({ facturado: false, status: "confirmado" }, 10.5));
  assert.ok(revisarCambio({ facturado: false, status: "confirmado" }, Number.NaN));
  assert.equal(revisarCambio({ facturado: false, status: "confirmado" }, 1000), null);
});

test("con el precio pagado el total no cambia", () => {
  const o = { subtotal: 3000, total: 3000, items: [{ id: "i1", price: 1000, qty: 1 }, { id: "i2", price: 1000, qty: 2 }] };
  assert.deepEqual(totalesConCambio(o, "i1", 1000), { subtotal: 3000, total: 3000 });
});

test("con otro precio cambian el subtotal y el total por la diferencia (por la cantidad)", () => {
  // El total lleva envío y recargo: se le suma solo la diferencia.
  const o = { subtotal: 3000, total: 3500, items: [{ id: "i1", price: 1000, qty: 1 }, { id: "i2", price: 1000, qty: 2 }] };
  assert.deepEqual(totalesConCambio(o, "i2", 1100), { subtotal: 3200, total: 3700 });
  assert.deepEqual(totalesConCambio(o, "i1", 900), { subtotal: 2900, total: 3400 });
});

test("los cambios de un renglón se guardan todos, en orden", () => {
  const uno = sumarCambio(null, cambio(1000, 1000));
  assert.deepEqual(leerCambios(uno), [cambio(1000, 1000)]);
  const dos = sumarCambio(uno, cambio(1000, 1200, "2026-12-22T15:00:00.000Z"));
  assert.equal(leerCambios(dos).length, 2);
  assert.equal(leerCambios(dos)[1].ahora.precio, 1200);
});

test("lo guardado que no se entiende no rompe la página", () => {
  assert.deepEqual(leerCambios(null), []);
  assert.deepEqual(leerCambios(""), []);
  assert.deepEqual(leerCambios("{roto"), []);
  assert.deepEqual(leerCambios('{"no":"es una lista"}'), []);
  assert.deepEqual(leerCambios('[{"antes":1}]'), [], "un cambio sin sus datos no va");
});

test("cuánto se movió el total por los cambios de precio (para avisar que no coincide con lo cobrado)", () => {
  const items = [
    { qty: 2, cambios: sumarCambio(null, cambio(1000, 1100)) },
    { qty: 1, cambios: sumarCambio(sumarCambio(null, cambio(500, 500)), cambio(500, 450)) },
    { qty: 1, cambios: null },
  ];
  assert.equal(diferenciaPorCambios(items), 2 * 100 - 50);
  assert.equal(diferenciaPorCambios([{ qty: 1, cambios: sumarCambio(null, cambio(1000, 1000)) }]), 0, "con el precio pagado, nada");
});

// "que se pueda elegir de los articulos publicados o yo editarlo a mano".
test("un artículo escrito a mano: el nombre es obligatorio y el código no", () => {
  assert.deepEqual(limpiarArticuloAMano({ titulo: "  Grifo   inventado  <b>x</b> ", sku: " QQ-9 " }), {
    titulo: "Grifo inventado bx/b",
    sku: "QQ-9",
  });
  assert.deepEqual(limpiarArticuloAMano({ titulo: "Grifo inventado", sku: "" }), { titulo: "Grifo inventado", sku: "" });
  assert.ok("error" in limpiarArticuloAMano({ titulo: "", sku: "QQ-9" }));
  assert.ok("error" in limpiarArticuloAMano({ titulo: " - ", sku: "" }));
  assert.ok("error" in limpiarArticuloAMano({ titulo: null, sku: undefined }));
  const largo = limpiarArticuloAMano({ titulo: "a".repeat(500), sku: "b".repeat(500) });
  assert.ok(!("error" in largo) && largo.titulo.length <= 200 && largo.sku.length <= 60);
});

test("el SKU de un renglón escrito a mano es el que se escribió, no el de la ficha", () => {
  const ficha = { sku: "QQ1", itemId: "QQ1" };
  assert.equal(skuDelRenglon({ skuManual: "QQ-9", product: ficha }), "QQ-9");
  assert.equal(skuDelRenglon({ skuManual: "", product: ficha }), "sin código");
  assert.equal(skuDelRenglon({ skuManual: null, product: ficha }), "QQ1");
  assert.equal(skuDelRenglon({ product: ficha }), "QQ1");
});

// "Pero solamente, obviamente, lo vamos a hacer gerencia" (Damián, 22/12/2026).
test("cambiar artículos de un pedido lo hace solo Gerencia", () => {
  assert.equal(soloGerencia({ permisos: ["vender", "gerencia"] }), null);
  assert.match(soloGerencia({ permisos: ["vender", "caja"] }) ?? "", /Gerencia/);
  assert.match(soloGerencia({ permisos: [] }) ?? "", /Gerencia/);
  assert.match(soloGerencia(null) ?? "", /Gerencia/, "si no se sabe quién es, no pasa");
});

// "que se pueda elegir de los articulos publicados": publicado es lo que la
// tienda muestra en el local del pedido (activo y con stock en ese local).
test("publicado = activo y con stock en el local del pedido", () => {
  const art = { active: false, stock: 0 };
  assert.equal(publicadoEnElLocal(art, { active: true, stock: 3 }), true, "lo que vale es el local, no la casilla vieja");
  assert.equal(publicadoEnElLocal(art, { active: true, stock: 0 }), false, "sin stock no se muestra");
  assert.equal(publicadoEnElLocal(art, { active: false, stock: 3 }), false);
  assert.equal(publicadoEnElLocal({ active: true, stock: 3 }, undefined), false, "no está cargado en ese local");
  assert.equal(publicadoEnElLocal({ active: true, stock: 3 }, null), true, "pedido sin local: el artículo");
  assert.equal(publicadoEnElLocal({ active: true, stock: 0 }, null), false);
});

test("en la búsqueda salen primero los publicados, cada grupo por nombre", () => {
  const r = publicadosPrimero([
    { titulo: "C", publicado: false },
    { titulo: "B", publicado: true },
    { titulo: "A", publicado: false },
    { titulo: "D", publicado: true },
  ]);
  assert.deepEqual(r.map((x) => x.titulo), ["B", "D", "A", "C"]);
});

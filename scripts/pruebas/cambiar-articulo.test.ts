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
  revisarCambio,
  sumarCambio,
  totalesConCambio,
  type CambioDeArticulo,
} from "../../src/lib/cambiar-articulo.ts";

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

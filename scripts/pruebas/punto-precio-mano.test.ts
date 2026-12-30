// node --test scripts/pruebas/punto-precio-mano.test.ts
// El artículo cargado a mano en una venta (V.0.12.200). Damián, 30/12/2026:
// "que se pueda editar el monto, solamente en el que se carga manual" y "que
// el monto que ingresó lo convierta en lista 2": lo que se escribe al cargarlo
// es la Lista 1 y la Lista 2 lleva el 25 % de siempre.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const PUNTO = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
const bloque = PUNTO.match(/\/\* \[preciomano:ini\] \*\/([\s\S]*?)\/\* \[preciomano:fin\] \*\//);
type Manual = { cod: string; tit: string; contado: number; lista1?: number; costo: number; iva: number; sinCosto?: boolean; aMano?: boolean };
type Datos = { cod: string; tit: string; contado: number; unPago?: number; lista1?: number; costo: number; iva: number };
const f = () => new Function("cent", `${bloque![1].replace(/\\\\/g, "\\")}; return { datosManual, preciosDeLista1, precioAMano, manualConPrecio, seEditaPrecio };`)(
  (n: number) => Math.round((+n || 0) * 100) / 100) as {
  datosManual: (p: Manual & { unPago?: number }) => Datos;
  preciosDeLista1: (l1: number) => { contado: number; unPago: number; lista1: number };
  precioAMano: (p: Partial<Manual>, lista: number) => number;
  manualConPrecio: (p: Manual, precio: number, cod: string, lista: number) => Datos;
  seEditaPrecio: (p: Partial<Manual> | null, s: Record<string, unknown>) => boolean;
};

const NUEVO: Manual = { cod: "AM-NUEVO0", tit: "CODO INVENTADO", contado: 12500, lista1: 10000, costo: 6000, iva: 10.5, sinCosto: false, aMano: true };
// Cargado antes de esta versión: un solo precio, para cualquier lista.
const VIEJO: Manual = { cod: "AM-VIEJO1", tit: "CODO INVENTADO", contado: 1000, costo: 600, iva: 21, sinCosto: false, aMano: true };

test("lo que se escribe es la Lista 1: la Lista 2 lleva el 25 %", () => {
  assert.deepEqual(f().preciosDeLista1(10000), { contado: 12500, unPago: 12500, lista1: 10000 });
  assert.equal(f().preciosDeLista1(333.33).contado, 416.66);
});

test("va con el precio de la lista elegida arriba", () => {
  const { precioAMano } = f();
  assert.equal(precioAMano(NUEVO, 2), 12500);
  assert.equal(precioAMano(NUEVO, 1), 10000);
  assert.equal(precioAMano(NUEVO, 0), 12500, "sin precio por mayor: la Lista 2");
});

test("uno cargado antes sigue a su precio en cualquier lista", () => {
  for (const lista of [0, 1, 2]) assert.equal(f().precioAMano(VIEJO, lista), 1000);
});

test("cambiado en el renglón: el número escrito es el de la lista que se ve", () => {
  const { manualConPrecio } = f();
  assert.deepEqual(manualConPrecio(NUEVO, 15000, "AM-OTRO1", 2),
    { cod: "AM-OTRO1", tit: "CODO INVENTADO", contado: 15000, unPago: 15000, lista1: 12000, costo: 6000, iva: 10.5 });
  assert.deepEqual(manualConPrecio(NUEVO, 8000, "AM-OTRO2", 1),
    { cod: "AM-OTRO2", tit: "CODO INVENTADO", contado: 10000, unPago: 10000, lista1: 8000, costo: 6000, iva: 10.5 });
  // Es otro artículo: lo ya guardado con el anterior no cambia.
  assert.equal(NUEVO.contado, 12500);
});

test("cambiado en el renglón, el de antes sigue con un solo precio", () => {
  for (const lista of [1, 2]) assert.deepEqual(f().manualConPrecio(VIEJO, 1500, "AM-OTRO3", lista),
    { cod: "AM-OTRO3", tit: "CODO INVENTADO", contado: 1500, costo: 600, iva: 21 });
});

test("sin costo cargado, sigue sin costo", () => {
  assert.equal(f().manualConPrecio({ ...NUEVO, costo: 12500, sinCosto: true }, 1500, "AM-OTRO4", 2).costo, 0);
});

test("se edita solo en el cargado a mano", () => {
  const { seEditaPrecio } = f();
  assert.equal(seEditaPrecio(NUEVO, {}), true);
  assert.equal(seEditaPrecio({ cod: "123" }, {}), false, "uno del sistema, no");
  assert.equal(seEditaPrecio(null, {}), false);
});

test("facturando un pedido interno va el precio del pedido", () => {
  const { seEditaPrecio } = f();
  assert.equal(seEditaPrecio(NUEVO, { origen: "p1", facturaPedido: { id: "p1" } }), false);
  assert.equal(seEditaPrecio(NUEVO, { origen: "p2", facturaPedido: { id: "p1" } }), true, "ya es otra venta");
});

test("la Lista 1 viaja con la venta y queda guardada en la compu", () => {
  const { datosManual } = f();
  assert.deepEqual(datosManual({ ...NUEVO, unPago: 12500 }),
    { cod: "AM-NUEVO0", tit: "CODO INVENTADO", contado: 12500, unPago: 12500, lista1: 10000, costo: 6000, iva: 10.5 });
  assert.equal("lista1" in datosManual({ ...VIEJO, unPago: 1136 }), false);
  assert.equal(datosManual({ ...VIEJO, sinCosto: true }).costo, 0);
  assert.match(PUNTO, /MANUALES\.filter\(p => cods\.has\(p\.cod\)\)\.map\(datosManual\)/);
  assert.match(PUNTO, /for\(const p of MANUALES\) man\[p\.cod\] = datosManual\(p\);/);
});

test("el renglón usa el casillero solo cuando se puede", () => {
  assert.match(PUNTO, /seEditaPrecio\(p, S\) \? '<input class="pre-inp"/);
});

test("en el celular los montos del renglón no se pisan", () => {
  // Precio y cantidad en un renglón, «c/desc.» y subtotal en el de abajo.
  assert.match(PUNTO, /\.lin-t tr\{display:grid; grid-template-columns:minmax\(0,1fr\) auto auto; grid-template-areas:"nom nom x" "cod cod stk" "prc cant cant" "dto sub sub"/);
});

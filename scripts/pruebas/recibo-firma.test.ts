// node --test scripts/pruebas/recibo-firma.test.ts
// V.0.12.126: el recibo que firma quien recibe dice TODO lo que se entrego.
// Antes ponia "4 UNIDADES: COMBO..." y cortaba: parecia que eran 4 combos.
// Datos inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { articulosDelRecibo, llenarReciboMP, quienComproEnElRecibo } from "../../src/lib/recibo-mercadopago.ts";

const art = (qty: number, title: string, sku: string | null = null) => ({ qty, title, sku });

test("un solo articulo va entero en su casillero, sin lista aparte", () => {
  assert.deepEqual(articulosDelRecibo([art(1, "Bacha", "B-1")]), { casillero: "B-1 · Bacha", detalle: [] });
  assert.deepEqual(articulosDelRecibo([art(3, "Bacha")]), { casillero: "3 × Bacha", detalle: [] });
});

test("varios articulos: el casillero manda a la lista y no nombra uno solo", () => {
  const r = articulosDelRecibo([art(1, "Combo", "A + B"), art(1, "Grifería", "C"), art(2, "Vanitory")]);
  assert.equal(r.casillero, "3 artículos (4 unidades). Detalle abajo");
  assert.deepEqual(r.detalle, ["1 × A + B · Combo", "1 × C · Grifería", "2 × Vanitory"]);
});

test("si no entran todos, el ultimo renglon dice cuantos faltan y sus codigos", () => {
  const muchos = Array.from({ length: 12 }, (_, i) => art(1, `Codo ${i + 1}`, `P-${i + 1}`));
  const { detalle } = articulosDelRecibo(muchos);
  assert.equal(detalle.length, 8);
  assert.equal(detalle[6], "1 × P-7 · Codo 7");
  assert.equal(detalle[7], "Y 5 artículos más: P-8, P-9, P-10, P-11, P-12");
  // Justo los que entran: ninguno se resume.
  assert.equal(articulosDelRecibo(muchos.slice(0, 8)).detalle[7], "1 × P-8 · Codo 8");
});

test("el PDF se arma con titulos larguisimos y simbolos raros", async () => {
  const plantilla = fs.readFileSync("public/formularios/recibo-entrega-mercadopago.pdf");
  const pdf = await llenarReciboMP(plantilla, {
    nombre: "Persona de Prueba", dni: null, telefono: "", direccion: "Calle Falsa 123",
    articulos: [art(1, "Grifería ½” c/ transf. → cromo ".repeat(9), "X + Y"), art(2, "Caño ø 20 ✓", "Z")],
    numeroOperacion: "Pedido #90", apodoComprador: "prueba@example.com", apodoVendedor: "Conesa", lugar: "Barrio", fecha: null,
    compro: "Compró: Otra Persona de Prueba · DNI 99999999 · Tel. 1100000000 ".repeat(4),
  });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
});

// Damián, 22/12/2026, sobre el recibo de un pedido que recibe otra persona:
// "acá deberías poner la persona que compró original y la persona que recibe".
test("el recibo dice también quién compró, con DNI y teléfono", () => {
  assert.equal(
    quienComproEnElRecibo({ firstName: "Ana", lastName: "Prueba", dni: "30111222", phone: "11 5555-0000" }),
    "Compró: Ana Prueba · DNI 30111222 · Tel. 11 5555-0000",
  );
  assert.equal(quienComproEnElRecibo({ firstName: "Ana", lastName: "", dni: "", phone: "" }), "Compró: Ana");
});

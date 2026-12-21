// Quien recibe o retira el pedido (Damian, 21/12/2026: "pone quien recibe el
// mismo con dni y nombre completo y telefono", "la persona que va a retirar").
// Todo inventado.
import test from "node:test";
import assert from "node:assert/strict";
import { datosDeQuienRecibe, quienRecibe, revisarQuienRecibe } from "../../src/lib/quien-recibe.ts";

const customer = { firstName: "Compradora ", lastName: "De Prueba", dni: "11111111", phone: "11 0000-0001" };
const nadie = { recibeNombre: null, recibeDni: null, recibeTelefono: null };
const otra = { nombre: "Otra Persona", dni: "22222222", telefono: "11 0000-0002" };

test("si no se cargo a otra persona, recibe quien compra", () => {
  assert.deepEqual(quienRecibe({ ...nadie, customer }), {
    nombre: "Compradora De Prueba", dni: "11111111", telefono: "11 0000-0001", esOtro: false,
  });
});

test("si se cargo a otra persona, van sus tres datos y no se mezclan con los del comprador", () => {
  const o = { recibeNombre: otra.nombre, recibeDni: otra.dni, recibeTelefono: otra.telefono, customer };
  assert.deepEqual(quienRecibe(o), { ...otra, esOtro: true });
  // Un dato que falta queda vacio: poner el del comprador seria mentir.
  assert.equal(quienRecibe({ ...o, recibeDni: null }).dni, "");
});

test("de la otra persona se piden nombre completo, DNI y telefono", () => {
  assert.deepEqual(revisarQuienRecibe(otra), {});
  assert.deepEqual(Object.keys(revisarQuienRecibe({ nombre: "", dni: "", telefono: "" })), ["nombre", "dni", "telefono"]);
  assert.ok(revisarQuienRecibe({ ...otra, nombre: "Otra" }).nombre, "con el nombre solo no alcanza");
  assert.ok(revisarQuienRecibe({ ...otra, dni: "123" }).dni);
  assert.equal(revisarQuienRecibe({ ...otra, dni: "22.222.222" }).dni, undefined);
  assert.ok(revisarQuienRecibe({ ...otra, telefono: "123" }).telefono);
});

test("lo que se guarda: limpio si es otra persona, vacio si recibe quien compra", () => {
  assert.deepEqual(datosDeQuienRecibe({ nombre: "  Otra   Persona ", dni: "22.222.222", telefono: " 11 0000-0002 " }), {
    recibeNombre: "Otra Persona", recibeDni: "22222222", recibeTelefono: "11 0000-0002",
  });
  assert.deepEqual(datosDeQuienRecibe(null), nadie);
});

// Quien recibe o retira el pedido (Damian, 21/12/2026: "pone quien recibe el
// mismo con dni y nombre completo y telefono", "la persona que va a retirar").
// Todo inventado.
import test from "node:test";
import assert from "node:assert/strict";
import { datosDeQuienRecibe, limpiarHorario, quienRecibe, revisarHorario, revisarQuienRecibe } from "../../src/lib/quien-recibe.ts";

const customer = { firstName: "Compradora ", lastName: "De Prueba", dni: "11111111", phone: "11 0000-0001" };
const nadie = { recibeNombre: null, recibeDni: null, recibeTelefono: null };
const otra = { nombre: "Otra Persona", dni: "22222222", telefono: "11 0000-0002" };

test("si no se cargo a otra persona, recibe quien compra", () => {
  assert.deepEqual(quienRecibe({ ...nadie, customer }), {
    nombre: "Compradora De Prueba", dni: "11111111", telefono: "11 0000-0001", horario: "", esOtro: false,
  });
});

test("si se cargo a otra persona, van sus tres datos y no se mezclan con los del comprador", () => {
  const o = { recibeNombre: otra.nombre, recibeDni: otra.dni, recibeTelefono: otra.telefono, customer };
  assert.deepEqual(quienRecibe(o), { ...otra, horario: "", esOtro: true });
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

/* V.0.12.130: Damián, 22/12/2026: "pone mas datos para los envios cuando
   compran en la tienda necesito que diga quien recibe, nombre completo DNI y
   horario". El horario es de la entrega: lo reciba quien compra u otra persona. */
test("el horario para recibir el envío va con quien recibe, sea quien compra u otra persona", () => {
  assert.equal(quienRecibe({ ...nadie, recibeHorario: "Tarde, de 14 a 18", customer }).horario, "Tarde, de 14 a 18");
  const o = { recibeNombre: otra.nombre, recibeDni: otra.dni, recibeTelefono: otra.telefono, recibeHorario: "Mañana", customer };
  assert.deepEqual(quienRecibe(o), { ...otra, horario: "Mañana", esOtro: true });
  assert.equal(quienRecibe({ ...nadie, customer }).horario, "", "los pedidos de antes no tienen");
});

test("el horario se pide en los envíos y se guarda limpio", () => {
  assert.ok(revisarHorario(""), "vacío no");
  assert.ok(revisarHorario("  - "), "sin letras ni números no");
  assert.equal(revisarHorario("9 a 13"), undefined);
  assert.equal(revisarHorario("Tarde"), undefined);
  assert.equal(limpiarHorario("  lunes a viernes   de 9 a 18 h  "), "lunes a viernes de 9 a 18 h");
  assert.equal(limpiarHorario("<b>de 9</b> a 13"), "bde 9/b a 13", "sin etiquetas");
  assert.equal(limpiarHorario("   "), null);
  assert.equal(limpiarHorario(undefined), null);
  assert.equal(limpiarHorario("x".repeat(300))?.length, 120, "hasta 120 letras");
});

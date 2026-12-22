/* V.0.12.129: Damián, 22/12/2026: "el cliente uno compro 3 veces 2 efectiva y
   1 cancelo, eso se toma como un cliente, pero 3 pedidos, por eso no tenes que
   poner 4 clientes en el resumen del dashborad". Cada compra guarda los datos
   del comprador aparte: el cliente es la persona (el DNI; si no hay, el mail).
   Datos inventados. */
import test from "node:test";
import assert from "node:assert/strict";
import { agruparClientes, claveCliente, contarClientes } from "../../src/lib/clientes-unicos.ts";

const ficha = (id: string, dni: string, email: string, fecha: string, orders: { total: number; status: string }[], extra = {}) => ({
  id, firstName: "Ana", lastName: "Inventada", dni, email, phone: "11 0000-0000", createdAt: new Date(fecha), orders, ...extra,
});

const ANA1 = ficha("c1", "30111222", "ana@ejemplo.test", "2026-12-01T13:00:00Z", [{ total: 0, status: "cancelado" }]);
const ANA2 = ficha("c2", "30.111.222", "ANA@ejemplo.test ", "2026-12-02T13:00:00Z", [{ total: 1000, status: "confirmado" }]);
const ANA3 = ficha("c3", "30111222", "ana.nuevo@ejemplo.test", "2026-12-03T13:00:00Z", [{ total: 500, status: "pendiente" }],
  { phone: "11 9999-9999" });
const BETO = ficha("c4", "20333444", "beto@ejemplo.test", "2026-10-15T01:00:00Z", [{ total: 700, status: "entregado" }],
  { firstName: "Beto", lastName: "Inventado" });

test("tres compras de la misma persona son un cliente", () => {
  assert.equal(contarClientes([ANA1, ANA2, ANA3, BETO]), 2);
  assert.equal(claveCliente(ANA1), claveCliente(ANA2), "el DNI con puntos es el mismo");
});

test("sin DNI, el mail; sin nada, cada uno es uno", () => {
  assert.equal(claveCliente({ id: "x1", dni: "", email: " Ana@Ejemplo.test" }), claveCliente({ id: "x2", dni: null, email: "ana@ejemplo.test" }));
  assert.notEqual(claveCliente({ id: "x1", dni: "", email: "" }), claveCliente({ id: "x2", dni: "", email: "" }));
  assert.notEqual(claveCliente({ id: "x1", dni: "123", email: "" }), claveCliente({ id: "x2", dni: "123", email: "" }), "un DNI de 3 números no vale");
});

test("la lista: una fila por persona, con todos sus pedidos y sin lo cancelado en el gastado", () => {
  const filas = agruparClientes([ANA3, ANA2, ANA1, BETO]);
  assert.equal(filas.length, 2);
  const ana = filas[0];
  assert.equal(ana.pedidos, 3);
  assert.equal(ana.gastado, 1500);
  assert.equal(ana.desde, "2026-12-01T13:00:00.000Z", "desde la primera compra");
  assert.equal(ana.email, "ana.nuevo@ejemplo.test", "los datos de la última compra");
  assert.equal(ana.telefono, "11 9999-9999");
  assert.equal(ana.id, "c3", "el id de la última ficha");
  assert.deepEqual(ana.ids.slice().sort(), ["c1", "c2", "c3"]);
  assert.equal(filas[1].nombre, "Beto Inventado");
  assert.equal(filas[1].pedidos, 1);
});

test("el orden: primero el que compró último, venga como venga", () => {
  assert.deepEqual(agruparClientes([BETO, ANA1, ANA2, ANA3]).map(f => f.nombre), ["Ana Inventada", "Beto Inventado"]);
  assert.deepEqual(agruparClientes([]), []);
});

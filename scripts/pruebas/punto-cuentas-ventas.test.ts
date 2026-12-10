// node --test scripts/pruebas/punto-cuentas-ventas.test.ts
// V.0.12.60: las ventas cobradas suman en la cuenta donde entró la plata, y
// "Emparejar con el banco" anota la diferencia como un ajuste. Montos
// inventados: el repositorio es público.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type Cuenta,
  type Movimiento,
  type VentaCobrada,
  ajusteParaEmparejar,
  saldoConVentas,
} from "../../src/lib/punto-cuentas-reglas.ts";

const banco: Cuenta = {
  id: "c1", sucursal: "tsl", tipo: "banco", nombre: "Cuenta de prueba", banco: "Banco de prueba",
  clase: "cc", saldoInicial: 1000, desde: "2026-12-01", activa: true,
};

const mov = (id: string, cuentaId: string, fecha: string, monto: number, anulado = false): Movimiento =>
  ({ id, grupo: id, fecha, cuentaId, sucursal: "tsl", tipo: "gasto", monto, rubro: "", detalle: "", iva: 0,
    usuario: "u", anulado, motivo: "", reparto: null } as unknown as Movimiento);

test("el saldo suma lo anotado y las ventas cobradas desde el día de arranque", () => {
  const movs = [mov("m1", "c1", "2026-12-02T15:00:00.000Z", -200), mov("m2", "c1", "2026-12-03T15:00:00.000Z", -50, true)];
  const ventas: VentaCobrada[] = [
    { cuentaId: "c1", dia: "2026-12-02", monto: 350.5, n: 2 },
    { cuentaId: "c1", dia: "2026-11-30", monto: 999, n: 1 },
    { cuentaId: "otra", dia: "2026-12-02", monto: 777, n: 1 },
  ];
  assert.deepEqual(saldoConVentas(banco, movs, ventas), { inicial: 1000, anotado: -200, ventas: 350.5, n: 2, saldo: 1150.5, aDebitar: 0 });
});

test("una nota de crédito (venta en negativo) resta", () => {
  const ventas: VentaCobrada[] = [
    { cuentaId: "c1", dia: "2026-12-05", monto: 100.1, n: 1 },
    { cuentaId: "c1", dia: "2026-12-06", monto: -40.05, n: 1 },
  ];
  assert.equal(saldoConVentas(banco, [], ventas).saldo, 1060.05);
});

test("emparejar: el banco tiene más, entra la diferencia; tiene menos, sale", () => {
  assert.deepEqual(ajusteParaEmparejar(1150.5, 1200), { sentido: "entra", monto: 49.5 });
  assert.deepEqual(ajusteParaEmparejar(1150.5, 1000.25), { sentido: "sale", monto: 150.25 });
  assert.deepEqual(ajusteParaEmparejar(-300, -500), { sentido: "sale", monto: 200 });
});

test("emparejar: si ya coincide al centavo no hay ajuste; un número raro no sirve", () => {
  assert.equal(ajusteParaEmparejar(1150.5, 1150.5), null);
  assert.equal(ajusteParaEmparejar(0.1 + 0.2, 0.3), null);
  assert.equal(typeof ajusteParaEmparejar(100, Number.NaN), "string");
  assert.equal(typeof ajusteParaEmparejar(100, 1e13), "string");
});

// V.0.12.67 (Damián: el eCheq se descuenta del banco "el día de cobro"): lo
// anotado para más adelante no baja el saldo de hoy; queda "a debitar".
test("un eCheq que se debita más adelante no baja el saldo hasta ese día", () => {
  const movs = [mov("m1", "c1", "2026-12-05T15:00:00.000Z", -100), mov("m2", "c1", "2026-12-20T15:00:00.000Z", -300)];
  assert.deepEqual(saldoConVentas(banco, movs, [], "2026-12-10"), { inicial: 1000, anotado: -100, ventas: 0, n: 0, saldo: 900, aDebitar: -300 });
  assert.equal(saldoConVentas(banco, movs, [], "2026-12-20").saldo, 600);
  assert.equal(saldoConVentas(banco, movs, [], "2026-12-20").aDebitar, 0);
});

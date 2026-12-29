// node --test scripts/pruebas/punto-cajas-todas.test.ts
// V.0.12.179 (Damián, 29/12/2026: "después faltaría la caja de Mercado Pago,
// la de los bancos"; "ver cada una de las cajas"; "crear nueva caja"). Caja
// muestra todas las de la sucursal, no solo el efectivo. Datos inventados.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Cuenta, type VentaCobrada, ventasEntre } from "../../src/lib/punto-cuentas-reglas.ts";

type C = { id: string; sucursal: string; tipo: string; nombre: string; activa: boolean; comprobantes?: string; ventasPer?: number; nVentasPer?: number };
type M = { cuentaId: string; fecha: string; monto: number; tipo: string; anulado?: boolean };
const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
const bloque = /\/\* \[cajasver:ini\] \*\/([\s\S]*?)\/\* \[cajasver:fin\] \*\//.exec(fuente);
const f = () => {
  assert.ok(bloque, "falta el bloque [cajasver]");
  return new Function(`${bloque[1].replace(/\\\\/g, "\\")}; return { deSuc: cajasDeSuc, ver: cajaQueSeVe, abre: cajaSeAbre, per: plataDeCaja, lista: cuentasDeLista, ventas: ventasDeCajas };`)() as {
    ventas: (c: C[]) => { monto: number; n: number; cajas: C[] };
    lista: (c: C[], suc: string, bajas: boolean) => { ver: C[]; bajas: number };
    deSuc: (c: C[], suc: string) => C[];
    ver: (c: C[], elegida: string, efe: string) => C | null;
    abre: (c: C | null, cajas: C[]) => boolean;
    per: (c: C, movs: M[], desde: string, hasta: string) => { entro: number; salio: number; gastos: number };
  };
};
const caja = (id: string, tipo: string, nombre: string, x: Partial<C> = {}): C => ({ id, sucursal: "tsl", tipo, nombre, activa: true, comprobantes: "", ...x });
const TODAS = [
  caja("mp", "mercadopago", "MERCADO PAGO"), caja("e2", "efectivo", "EFECTIVO 2", { comprobantes: "x" }),
  caja("e1", "efectivo", "EFECTIVO", { comprobantes: "arca" }), caja("b1", "banco", "BANCO DE PRUEBA"),
  caja("vieja", "banco", "ANTIGUA", { activa: false }), caja("otra", "banco", "BANCO AJENO", { sucursal: "srl" }),
];

test("todas las cajas activas de la sucursal, en orden alfabético", () => {
  assert.deepEqual(f().deSuc(TODAS, "tsl").map((c) => c.id), ["b1", "e1", "e2", "mp"]);
  assert.deepEqual(f().deSuc(TODAS, "srl").map((c) => c.id), ["otra"]);
  assert.equal(TODAS[0].id, "mp", "no desordena la lista original");
});

// V.0.12.182 (Damián, 29/12/2026, por la caja que quedó de baja: "sacala del
// sistema, en las 3 sucursales").
test("en Cuentas, las dadas de baja no se ven salvo que se pidan", () => {
  assert.deepEqual(f().lista(TODAS, "tsl", false).ver.map((c) => c.id), ["b1", "e1", "e2", "mp"], "en orden alfabético, como en Caja");
  assert.equal(f().lista(TODAS, "tsl", false).bajas, 1, "dice cuántas hay");
  assert.deepEqual(f().lista(TODAS, "tsl", true).ver.map((c) => c.id), ["vieja", "b1", "e1", "e2", "mp"]);
  assert.deepEqual(f().lista(TODAS, "srl", false), { ver: [TODAS[5]], bajas: 0 });
  assert.equal(f().lista(TODAS, "", false).bajas, 1, "sin sucursal elegida, todas");
});

test("arranca en el efectivo de las facturas; después, la que se eligió", () => {
  const l = f().deSuc(TODAS, "tsl");
  assert.equal(f().ver(l, "", "")?.id, "e1");
  assert.equal(f().ver(l, "", "e2")?.id, "e2");
  assert.equal(f().ver(l, "mp", "e1")?.id, "mp");
  assert.equal(f().ver(l, "otra", "")?.id, "e1", "la de otra sucursal no se muestra");
  assert.equal(f().ver([], "mp", ""), null);
});

test("se abren y se cierran solo las de efectivo; una tercera de efectivo, no", () => {
  const l = f().deSuc(TODAS, "tsl");
  const abre = (id: string, cajas = l) => f().abre(cajas.find((c) => c.id === id) ?? null, cajas);
  assert.deepEqual(["e1", "e2", "mp", "b1"].map((id) => abre(id)), [true, true, false, false]);
  const conChica = [...l, caja("chica", "efectivo", "CAJA CHICA")];
  assert.equal(abre("chica", conChica), false);
  assert.equal(abre("chica", [caja("chica", "efectivo", "CAJA CHICA")]), true, "si es la única de efectivo, sí");
  assert.equal(f().abre(null, l), false);
});

test("lo que entró y salió: ventas más lo anotado en esos días, al centavo", () => {
  const mov = (cuentaId: string, fecha: string, monto: number, tipo = "gasto", anulado = false): M => ({ cuentaId, fecha, monto, tipo, anulado });
  const movs = [
    mov("mp", "2026-12-29T15:00:00Z", -100.1), mov("mp", "2026-12-29T16:00:00Z", -0.2, "retiro"),
    mov("mp", "2026-12-29T16:00:00Z", 50.3, "cobranza"), mov("mp", "2026-12-29T16:00:00Z", -999, "gasto", true),
    mov("mp", "2026-12-28T16:00:00Z", -7), mov("e1", "2026-12-29T16:00:00Z", -8),
    // Las 22 de Argentina del 29 ya son el 30 en UTC.
    mov("mp", "2026-12-30T01:00:00Z", -1),
  ];
  assert.deepEqual(f().per({ ...TODAS[0], ventasPer: 1000.05 }, movs, "2026-12-29", "2026-12-29"), { entro: 1050.35, salio: 101.3, gastos: 101.1 });
  assert.deepEqual(f().per(TODAS[0], movs, "2026-12-01", "2026-12-29"), { entro: 50.3, salio: 108.3, gastos: 108.1 });
});

// Damián, 29/12/2026: "acá estoy, en cuentas y gastos hoy, Sanitarios CNC, y no
// aparece la venta que se hizo".
test("Cuentas y gastos suma lo cobrado en ventas, caja por caja", () => {
  const con = (id: string, ventasPer: number, nVentasPer: number, x: Partial<C> = {}) => caja(id, "banco", id.toUpperCase(), { ventasPer, nVentasPer, ...x });
  const l = [con("z", 0.1, 1), con("a", 0.2, 2), con("nada", 0, 0), con("nc", -5, 1), con("vieja", 7, 1, { activa: false })];
  const r = f().ventas(l);
  assert.equal(r.monto, 2.3);
  assert.equal(r.n, 5);
  assert.deepEqual(r.cajas.map((c) => c.id), ["a", "nc", "vieja", "z"], "en orden alfabético y solo las que cobraron");
  assert.deepEqual(f().ventas([]), { monto: 0, n: 0, cajas: [] });
});

test("las ventas de esos días en esa caja, desde que arrancó", () => {
  const c = { ...caja("mp", "mercadopago", "MERCADO PAGO"), banco: "", clase: null, saldoInicial: 0, desde: "2026-12-10" } as unknown as Cuenta;
  const v: VentaCobrada[] = [
    { cuentaId: "mp", dia: "2026-12-29", monto: 100.1, n: 2 }, { cuentaId: "mp", dia: "2026-12-28", monto: 50.2, n: 1 },
    { cuentaId: "mp", dia: "2026-12-05", monto: 999, n: 9 }, { cuentaId: "e1", dia: "2026-12-29", monto: 777, n: 7 },
  ];
  assert.deepEqual(ventasEntre(c, v, "2026-12-29", "2026-12-29"), { monto: 100.1, n: 2 });
  assert.deepEqual(ventasEntre(c, v, "2026-12-01", "2026-12-29"), { monto: 150.3, n: 3 });
});

test("en Caja se ve cada una y se crea una nueva; el mostrador, solo su efectivo", () => {
  const ruta = readFileSync(new URL("../../src/app/sistema/cuentas/route.ts", import.meta.url), "utf8");
  assert.match(fuente, /id="cajasLista"/);
  assert.match(fuente, /id="btnNuevaCaja"[^>]*hidden>Nueva caja</);
  assert.match(fuente, /getElementById\("btnNuevaCaja"\)\.hidden = !PLATA\.d\.puedeTodo/);
  // Lo que ve el que no es Gerencia lo decide el servidor.
  assert.match(ruta, /puedeTodo\(yo\) \? cuentas : cuentas\.filter\(\(c\) => c\.tipo === "efectivo"/);
});

// node --test scripts/pruebas/punto-pagos.test.ts
// La agenda de pagos a proveedores (V.0.11.257).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  armarCuotas,
  avisoPush,
  cambiarDestino,
  destinosGuardados,
  detalleMovimiento,
  diasEntre,
  limpiarAvisarGeneral,
  limpiarCambioPago,
  limpiarCorreccion,
  limpiarDestino,
  limpiarPedidoPagar,
  limpiarPedidoPago,
  mesSiguiente,
  repartirIva,
  restoDe,
  tipoMovimientoDe,
  quienesAviso,
  resumenAgenda,
  situacion,
  sumarDestinos,
  sumarDias,
} from "../../src/lib/punto-pagos-reglas.ts";
import { RUBROS_BASE, RUBROS_PERSONALES_BASE, sumarRubro } from "../../src/lib/punto-cuentas-reglas.ts";

const BASE = {
  idLocal: "pg-abc123",
  proveedor: "  FV  S.A. ",
  sucursal: "srl",
  concepto: "Factura A 0001-00001234",
  monto: 1000,
  vence: "2026-12-10",
};

test("cargar uno: limpia el texto, avisa 3 días antes y va en una cuota", () => {
  const p = limpiarPedidoPago(BASE);
  assert.ok(typeof p === "object");
  if (typeof p === "object") {
    assert.equal(p.proveedor, "FV S.A.");
    assert.equal(p.avisar, 3);
    assert.equal(p.cuotas, 1);
    assert.equal(p.forma, "");
    assert.equal(p.proveedorId, null);
  }
});

test("V.0.12.65: se puede agendar un pago por Mercado Pago (al cargarlo y al cambiarlo)", () => {
  const p = limpiarPedidoPago({ ...BASE, forma: "mercadopago" });
  assert.ok(typeof p === "object");
  if (typeof p === "object") assert.equal(p.forma, "mercadopago");
  const c = limpiarCambioPago({ ...BASE, id: "p1", version: 3, forma: "mercadopago" });
  assert.ok(typeof c === "object");
  if (typeof c === "object") assert.equal(c.forma, "mercadopago");
});

test("cargar uno: lo que falta o está mal se rechaza", () => {
  assert.equal(typeof limpiarPedidoPago({ ...BASE, proveedor: " " }), "string");
  assert.equal(typeof limpiarPedidoPago({ ...BASE, sucursal: "xyz" }), "string");
  assert.equal(typeof limpiarPedidoPago({ ...BASE, monto: 0 }), "string");
  assert.equal(typeof limpiarPedidoPago({ ...BASE, monto: -5 }), "string");
  assert.equal(typeof limpiarPedidoPago({ ...BASE, vence: "2026-02-30" }), "string");
  assert.equal(typeof limpiarPedidoPago({ ...BASE, forma: "trueque" }), "string");
  assert.equal(typeof limpiarPedidoPago({ ...BASE, avisar: 99 }), "string");
  assert.equal(typeof limpiarPedidoPago({ ...BASE, idLocal: "x" }), "string");
  assert.equal(typeof limpiarPedidoPago({ ...BASE, cuotas: 0 }), "string");
  assert.equal(typeof limpiarPedidoPago({ ...BASE, cuotas: 3, cada: 0 }), "string");
  assert.equal(typeof limpiarPedidoPago({ ...BASE, proveedorId: "<script>" }), "string");
});

test("las cuotas reparten el total en centavos y lo que sobra va en la última", () => {
  const c = armarCuotas({ monto: 1000, vence: "2026-12-10", cuotas: 3, cada: 30 });
  assert.deepEqual(c, [
    { cuota: 1, monto: 333.33, vence: "2026-12-10" },
    { cuota: 2, monto: 333.33, vence: "2027-01-09" },
    { cuota: 3, monto: 333.34, vence: "2027-02-08" },
  ]);
  const suma = c.reduce((s, x) => s + Math.round(x.monto * 100), 0);
  assert.equal(suma, 100000);
});

test("una sola cuota es el monto entero", () => {
  assert.deepEqual(armarCuotas({ monto: 1234.56, vence: "2026-12-31", cuotas: 1, cada: 30 }), [
    { cuota: 1, monto: 1234.56, vence: "2026-12-31" },
  ]);
});

test("días: sumar y contar cruzando meses y años", () => {
  assert.equal(sumarDias("2026-12-25", 10), "2027-01-04");
  assert.equal(sumarDias("2026-03-01", -1), "2026-02-28");
  assert.equal(diasEntre("2026-11-24", "2026-11-27"), 3);
  assert.equal(diasEntre("2026-11-24", "2026-11-20"), -4);
});

test("la situación: vencido, hoy, pronto (dentro del aviso) o después", () => {
  const hoy = "2026-11-24";
  const p = (vence: string, avisar = 3) => ({ estado: "pendiente" as const, vence, avisar });
  assert.equal(situacion(p("2026-11-23"), hoy), "vencido");
  assert.equal(situacion(p("2026-11-24"), hoy), "hoy");
  assert.equal(situacion(p("2026-11-27"), hoy), "pronto");
  assert.equal(situacion(p("2026-11-28"), hoy), "despues");
  assert.equal(situacion(p("2026-11-25", 0), hoy), "despues");
  assert.equal(situacion({ estado: "pagado", vence: "2026-11-01", avisar: 3 }, hoy), "pagado");
});

test("el resumen suma solo lo pendiente, en centavos", () => {
  const hoy = "2026-11-24";
  const r = resumenAgenda(
    [
      { estado: "pendiente", vence: "2026-11-20", avisar: 3, monto: 0.1 },
      { estado: "pendiente", vence: "2026-11-21", avisar: 3, monto: 0.2 },
      { estado: "pendiente", vence: "2026-11-24", avisar: 3, monto: 500 },
      { estado: "pendiente", vence: "2026-11-26", avisar: 3, monto: 700 },
      { estado: "pendiente", vence: "2026-12-30", avisar: 3, monto: 900 },
      { estado: "pagado", vence: "2026-11-20", avisar: 3, monto: 9999 },
      { estado: "anulado", vence: "2026-11-20", avisar: 3, monto: 9999 },
    ],
    hoy,
  );
  assert.deepEqual(r, {
    vencido: { n: 2, total: 0.3 },
    hoy: { n: 1, total: 500 },
    pronto: { n: 1, total: 700 },
    despues: { n: 1, total: 900 },
  });
});

test("pagar: el monto, la cuenta y la fecha (hoy = null, más adelante no)", () => {
  const hoy = "2026-11-24";
  const ok = limpiarPedidoPagar({ id: "p1", version: 2, idLocal: "pagar-123456", cuentaId: "c1", monto: "500.5", dia: hoy }, hoy);
  assert.ok(typeof ok === "object");
  if (typeof ok === "object") {
    assert.equal(ok.monto, 500.5);
    assert.equal(ok.dia, null);
    assert.equal(ok.cuentaId, "c1");
  }
  const sinCuenta = limpiarPedidoPagar({ id: "p1", version: 2, idLocal: "pagar-123456", cuentaId: "", monto: 10, dia: "2026-11-20" }, hoy);
  assert.ok(typeof sinCuenta === "object" && sinCuenta.cuentaId === null && sinCuenta.dia === "2026-11-20");
  assert.equal(typeof limpiarPedidoPagar({ id: "p1", version: 2, idLocal: "pagar-123456", monto: 10, dia: "2026-11-25" }, hoy), "string");
  assert.equal(typeof limpiarPedidoPagar({ id: "p1", idLocal: "pagar-123456", monto: 10 }, hoy), "string");
  assert.equal(typeof limpiarPedidoPagar({ id: "p1", version: 1, idLocal: "pagar-123456", monto: 0 }, hoy), "string");
});

test("cambiar: pide la versión y valida igual que al cargar", () => {
  assert.equal(typeof limpiarCambioPago({ ...BASE, id: "p1" }), "string");
  const c = limpiarCambioPago({ ...BASE, id: "p1", version: 3, avisar: 0 });
  assert.ok(typeof c === "object" && c.avisar === 0 && c.version === 3);
});

test("pagar menos deja el resto; pagar más (recargo) no deja nada", () => {
  assert.equal(restoDe(1000, 600.4), 399.6);
  assert.equal(restoDe(1000, 1000), 0);
  assert.equal(restoDe(1000, 1200), 0);
});

test("el detalle del movimiento dice a quién y qué cuota", () => {
  assert.equal(detalleMovimiento({ proveedor: "FV S.A.", concepto: "FA 1234", cuota: 2, cuotas: 3 }, ""), "FV S.A. · FA 1234 · cuota 2/3");
  assert.equal(detalleMovimiento({ proveedor: "FV S.A.", concepto: "", cuota: 1, cuotas: 1 }, "transf. 55"), "FV S.A. · transf. 55");
});

// V.0.11.284: el aviso nombra a quién hay que pagarle.
test("quiénes: por proveedor en cada situación, el vencimiento más cercano primero", () => {
  const hoy = "2026-11-26";
  const pg = (proveedor: string, vence: string, monto: number, estado = "pendiente") =>
    ({ proveedor, vence, monto, estado, avisar: 3 }) as Parameters<typeof quienesAviso>[0][number];
  const q = quienesAviso([pg("FV S.A.", "2026-11-20", 1000), pg("FV S.A.", "2026-11-22", 500.5), pg("PIAZZA", "2026-11-24", 200),
    pg("FERRUM", "2026-11-26", 300), pg("LEKONS", "2026-11-28", 50), pg("ROTOPLAS", "2026-12-20", 9), pg("PAGADO", "2026-11-20", 7, "pagado")], hoy);
  assert.deepEqual(q.vencido.lista, [{ proveedor: "FV S.A.", n: 2, total: 1500.5, vence: "2026-11-20" }, { proveedor: "PIAZZA", n: 1, total: 200, vence: "2026-11-24" }]);
  assert.deepEqual(q.hoy.lista, [{ proveedor: "FERRUM", n: 1, total: 300, vence: "2026-11-26" }]);
  assert.deepEqual(q.pronto.lista, [{ proveedor: "LEKONS", n: 1, total: 50, vence: "2026-11-28" }]);
  const muchos = quienesAviso(Array.from({ length: 9 }, (_, i) => pg("P" + i, "2026-11-2" + (i % 5), 10)), hoy, 6);
  assert.equal(muchos.vencido.lista.length + muchos.vencido.mas, 9 - muchos.hoy.lista.length - muchos.pronto.lista.length);
});

// V.0.12.66 (Damián: "en gerencia cuentas y gastos también necesitamos una
// agenda de pagos y vencimientos", "los proveedores también deberían estar
// ahí donde están los gastos"): la misma agenda, con gastos (rubro) además de
// los pagos a proveedores.
test("V.0.12.66: un pago agendado es a proveedor salvo que diga gasto", () => {
  const p = limpiarPedidoPago(BASE);
  assert.ok(typeof p === "object");
  if (typeof p === "object") {
    assert.equal(p.tipo, "pago-proveedor");
    assert.equal(p.rubro, "");
  }
  // El rubro no va en un pago a proveedor.
  const q = limpiarPedidoPago({ ...BASE, rubro: "Alquiler" });
  if (typeof q === "object") assert.equal(q.rubro, "");
});

test("V.0.12.66: un gasto agendado lleva su rubro", () => {
  const g = limpiarPedidoPago({ ...BASE, tipo: "gasto", proveedor: "Dueño del local", rubro: " Alquiler " });
  assert.ok(typeof g === "object");
  if (typeof g === "object") {
    assert.equal(g.tipo, "gasto");
    assert.equal(g.rubro, "Alquiler");
  }
  assert.equal(typeof limpiarPedidoPago({ ...BASE, tipo: "gasto" }), "string");
  assert.equal(typeof limpiarPedidoPago({ ...BASE, tipo: "gasto", rubro: "  " }), "string");
  assert.equal(typeof limpiarPedidoPago({ ...BASE, tipo: "regalo" }), "string");
  const c = limpiarCambioPago({ ...BASE, id: "p1", version: 2, tipo: "gasto", rubro: "Servicios" });
  assert.ok(typeof c === "object");
  if (typeof c === "object") {
    assert.equal(c.tipo, "gasto");
    assert.equal(c.rubro, "Servicios");
  }
});

test("V.0.12.66: al pagar un gasto se puede decir el IVA (menor que lo pagado)", () => {
  const PAGAR = { id: "p1", version: 1, idLocal: "pp-abc123", monto: 1210 };
  const a = limpiarPedidoPagar(PAGAR, "2026-12-10");
  if (typeof a === "object") assert.equal(a.iva, 0);
  const b = limpiarPedidoPagar({ ...PAGAR, iva: 210 }, "2026-12-10");
  assert.ok(typeof b === "object");
  if (typeof b === "object") assert.equal(b.iva, 210);
  assert.equal(typeof limpiarPedidoPagar({ ...PAGAR, iva: 1210 }, "2026-12-10"), "string");
  assert.equal(typeof limpiarPedidoPagar({ ...PAGAR, iva: -1 }, "2026-12-10"), "string");
  assert.equal(typeof limpiarPedidoPagar({ ...PAGAR, iva: "mucho" }, "2026-12-10"), "string");
});

// V.0.12.67 (Damián: el eCheq se descuenta "el día de cobro").
test("marcar pagado con eCheq: el día que se debita", () => {
  const hoy = "2026-12-10";
  const base = { id: "p1", version: 2, idLocal: "pagar-123456", cuentaId: "c1", monto: 1000 };
  const ok = limpiarPedidoPagar({ ...base, cobro: "2027-01-09" }, hoy);
  assert.ok(typeof ok === "object");
  assert.equal(ok.cobro, "2027-01-09");
  // Vacío o el mismo día del pago: sale ese día, como siempre.
  const mismo = limpiarPedidoPagar({ ...base, cobro: hoy }, hoy);
  assert.ok(typeof mismo === "object" && mismo.cobro === null);
  const vacio = limpiarPedidoPagar({ ...base, cobro: "" }, hoy);
  assert.ok(typeof vacio === "object" && vacio.cobro === null);
  // Ya cobrado (entre el pago y hoy) también vale.
  const ya = limpiarPedidoPagar({ ...base, dia: "2026-12-01", cobro: "2026-12-05" }, hoy);
  assert.ok(typeof ya === "object" && ya.cobro === "2026-12-05");
  assert.match(String(limpiarPedidoPagar({ ...base, dia: "2026-12-08", cobro: "2026-12-05" }, hoy)), /antes del día del pago/);
  assert.match(String(limpiarPedidoPagar({ ...base, cobro: "2028-01-01" }, hoy)), /año/);
  assert.match(String(limpiarPedidoPagar({ ...base, cobro: "9/1/2027" }, hoy)), /no se entiende/);
  assert.match(String(limpiarPedidoPagar({ ...base, cuentaId: "", cobro: "2027-01-09" }, hoy)), /cuenta/);
});

// V.0.12.68 (Damián, por voz: separar proveedores, gastos del negocio y
// gastos personales; los servicios se repiten solos todos los meses).
test("un gasto personal: sin rubro, y al pagarlo va como retiro (no es gasto del negocio)", () => {
  const p = limpiarPedidoPago({ idLocal: "carga-123456", tipo: "personal", proveedor: "Colegio (prueba)", sucursal: "tsl", monto: 100, vence: "2026-12-20" });
  assert.ok(typeof p === "object" && p.tipo === "personal" && p.rubro === "");
  assert.equal(tipoMovimientoDe("personal"), "retiro");
  assert.equal(tipoMovimientoDe("gasto"), "gasto");
  assert.equal(tipoMovimientoDe("pago-proveedor"), "pago-proveedor");
});

test("se repite todos los meses: va en una sola cuota y el que sigue vence el mes que viene", () => {
  const base = { idLocal: "carga-123456", tipo: "gasto", rubro: "Servicios", proveedor: "Luz (prueba)", sucursal: "srl", monto: 100, vence: "2026-12-15" };
  const p = limpiarPedidoPago({ ...base, repetir: true });
  assert.ok(typeof p === "object" && p.repetir === true);
  const sin = limpiarPedidoPago(base);
  assert.ok(typeof sin === "object" && sin.repetir === false);
  assert.match(String(limpiarPedidoPago({ ...base, repetir: true, cuotas: 3 })), /una sola cuota/);
  const cambio = limpiarCambioPago({ ...base, id: "p1", version: 1, repetir: true });
  assert.ok(typeof cambio === "object" && cambio.repetir === true);
  assert.equal(mesSiguiente("2026-12-15"), "2027-01-15");
  assert.equal(mesSiguiente("2027-01-31"), "2027-02-28");
  assert.equal(mesSiguiente("2028-01-31"), "2028-02-29");
});

// V.0.12.69 (Damián: "que se pueda setear, que me avise tres, un día antes,
// el mismo día"): cuántos días antes avisa, en general.
test("el aviso general: de 0 (el mismo día) a 60 días antes", () => {
  assert.equal(limpiarAvisarGeneral(0), 0);
  assert.equal(limpiarAvisarGeneral("1"), 1);
  assert.equal(limpiarAvisarGeneral(3), 3);
  assert.match(String(limpiarAvisarGeneral(-1)), /de 0/);
  assert.match(String(limpiarAvisarGeneral(61)), /de 0/);
  assert.match(String(limpiarAvisarGeneral(1.5)), /de 0/);
  assert.match(String(limpiarAvisarGeneral("")), /de 0/);
});

// V.0.12.71 (Damián: "se hacen 3 cheques, son 3 comprobantes de eCheq con
// diferentes fechas"): un pago en varios eCheq, cada uno con su fecha de cobro.
test("un pago en varios eCheq: cada uno con su monto y su día de cobro", () => {
  const hoy = "2026-12-10";
  const base = { id: "p1", version: 2, idLocal: "pagar-123456", cuentaId: "c1", monto: 900 };
  const partes = [
    { monto: 300, cobro: "2027-01-09", detalle: "eCheq 1" },
    { monto: "300", cobro: "2027-02-08", detalle: "eCheq 2" },
    { monto: 300, cobro: "", detalle: "" },
  ];
  const ok = limpiarPedidoPagar({ ...base, partes }, hoy);
  assert.ok(typeof ok === "object");
  assert.deepEqual(ok.partes, [
    { monto: 300, cobro: "2027-01-09", detalle: "eCheq 1" },
    { monto: 300, cobro: "2027-02-08", detalle: "eCheq 2" },
    { monto: 300, cobro: null, detalle: "" },
  ]);
  assert.equal(ok.cobro, null);
  const solo = limpiarPedidoPagar(base, hoy);
  assert.ok(typeof solo === "object" && solo.partes.length === 0);
  assert.match(String(limpiarPedidoPagar({ ...base, monto: 800, partes }, hoy)), /suma/);
  assert.match(String(limpiarPedidoPagar({ ...base, partes: [partes[0]] }, hoy)), /de 2 a 12/);
  assert.match(String(limpiarPedidoPagar({ ...base, cuentaId: "", partes }, hoy)), /cuenta/);
  assert.match(String(limpiarPedidoPagar({ ...base, partes: [{ ...partes[0], cobro: "2026-12-01" }, partes[1], partes[2]] }, hoy)), /antes del día del pago/);
  assert.match(String(limpiarPedidoPagar({ ...base, partes: [{ ...partes[0], monto: 0 }, partes[1], partes[2]] }, hoy)), /mayor que cero/);
});

test("el IVA de un gasto pagado en varios eCheq se reparte en proporción", () => {
  assert.deepEqual(repartirIva(100, [300, 300, 400]), [30, 30, 40]);
  assert.deepEqual(repartirIva(10, [1, 1, 1]), [3.33, 3.33, 3.34]);
  assert.deepEqual(repartirIva(0, [5, 5]), [0, 0]);
});

// V.0.12.72: el aviso al celular (Damián eligió "Notificación de Punto").
const PEND = (vence: string, monto: number, proveedor: string, avisar = 3) =>
  ({ estado: "pendiente" as const, vence, avisar, monto, proveedor });

test("aviso al celular: sin nada vencido ni por vencer, no manda nada", () => {
  assert.equal(avisoPush([PEND("2026-12-30", 1000, "Lejos")], "2026-12-10"), null);
  assert.equal(avisoPush([{ ...PEND("2026-12-01", 1000, "Pagado"), estado: "pagado" as const }], "2026-12-10"), null);
  assert.equal(avisoPush([], "2026-12-10"), null);
});

test("aviso al celular: el título cuenta y el cuerpo nombra a quién, sin centavos", () => {
  const a = avisoPush([
    PEND("2026-12-08", 100000, "PROVEEDOR UNO"),
    PEND("2026-12-10", 50000, "Alquiler"),
    PEND("2026-12-10", 20000.4, "Luz"),
    PEND("2026-12-12", 30000, "PROVEEDOR DOS"),
    PEND("2026-12-25", 99, "Lejos"),
  ], "2026-12-10");
  assert.deepEqual(a, {
    titulo: "Pagos: 1 vencido, 2 vencen hoy, 1 por vencer",
    cuerpo: "Vencidos: PROVEEDOR UNO $ 100.000 (08/12)\nHoy: Alquiler $ 50.000 · Luz $ 20.000\nPor vencer: PROVEEDOR DOS $ 30.000 (12/12)",
  });
});

test("aviso al celular: singular, plural y \"y N más\"", () => {
  const a = avisoPush([
    PEND("2026-12-10", 1, "A"), PEND("2026-12-10", 2, "B"), PEND("2026-12-10", 3, "C"),
    PEND("2026-12-10", 4, "D"), PEND("2026-12-10", 5, "E"),
  ], "2026-12-10");
  assert.equal(a?.titulo, "Pagos: 5 vencen hoy");
  // El mismo día, los más grandes primero (como la franja de arriba).
  assert.equal(a?.cuerpo, "Hoy: E $ 5 · D $ 4 · C $ 3 y 2 más");
  const b = avisoPush([PEND("2026-12-10", 7, "A"), PEND("2026-12-01", 8, "B"), PEND("2026-12-02", 9, "C")], "2026-12-10");
  assert.equal(b?.titulo, "Pagos: 2 vencidos, 1 vence hoy");
});

test("aviso al celular: respeta los días de aviso de cada pago", () => {
  assert.equal(avisoPush([PEND("2026-12-15", 10, "X", 3)], "2026-12-10"), null);
  assert.equal(avisoPush([PEND("2026-12-15", 10, "X", 5)], "2026-12-10")?.titulo, "Pagos: 1 por vencer");
});

// V.0.12.148: los gastos tienen su propia lista de a quién se le paga (los
// proveedores quedan solo en "Pago a proveedor"). Nombres inventados.
const DUENO = { nombre: "PEREZ DUEÑO DEL LOCAL", tipo: "gasto" as const, rubro: "Alquiler", sucursal: "tsl" };
const LUZ = { nombre: "Cooperativa de luz", tipo: "gasto" as const, rubro: "Luz", sucursal: "" };

test("V.0.12.148: un destino de gasto se limpia, y lo que está mal se rechaza", () => {
  assert.deepEqual(limpiarDestino({ nombre: "  Perez <b>  dueño ", tipo: "gasto", rubro: "Alquiler", sucursal: "tsl" }), {
    nombre: "Perez b dueño", tipo: "gasto", rubro: "Alquiler", sucursal: "tsl",
  });
  assert.deepEqual(limpiarDestino({ nombre: "El colegio", tipo: "personal", rubro: "Colegio" }), {
    nombre: "El colegio", tipo: "personal", rubro: "Colegio", sucursal: "",
  });
  assert.equal(typeof limpiarDestino({ nombre: " ", tipo: "gasto" }), "string");
  assert.equal(typeof limpiarDestino({ nombre: "x", tipo: "pago-proveedor" }), "string");
  assert.equal(typeof limpiarDestino({ nombre: "x", tipo: "gasto", sucursal: "marte" }), "string");
});

test("V.0.12.148: agendar un gasto suma a quién se le paga, una sola vez y sin pisar lo cargado", () => {
  const l = sumarDestinos([DUENO], [
    { proveedor: "Perez  dueno del local", tipo: "gasto", rubro: "Varios", sucursal: "srl" },
    { proveedor: "Cooperativa de luz", tipo: "gasto", rubro: "Luz", sucursal: "srl" },
    { proveedor: "Griferías Inventadas", tipo: "pago-proveedor", rubro: "", sucursal: "srl" },
  ]);
  assert.deepEqual(l.map((d) => [d.nombre, d.rubro, d.sucursal]), [
    ["Cooperativa de luz", "Luz", "srl"],
    ["PEREZ DUEÑO DEL LOCAL", "Alquiler", "tsl"],
  ]);
  // El mismo nombre como gasto personal es otro renglón.
  assert.equal(sumarDestinos([LUZ], [{ proveedor: "Cooperativa de luz", tipo: "personal", rubro: "", sucursal: "srl" }]).length, 2);
});

test("V.0.12.148: Gerencia agrega, cambia y quita de la lista sin tocar a los demás", () => {
  const con = cambiarDestino([LUZ], null, DUENO);
  assert.ok(Array.isArray(con));
  if (!Array.isArray(con)) return;
  assert.equal(con.length, 2);
  assert.equal(typeof cambiarDestino(con, null, { ...DUENO, nombre: "perez dueño del local" }), "string"); // ya está
  const cambiado = cambiarDestino(con, DUENO, { ...DUENO, nombre: "Pérez" });
  assert.ok(Array.isArray(cambiado));
  if (Array.isArray(cambiado)) assert.deepEqual(cambiado.map((d) => d.nombre), ["Cooperativa de luz", "Pérez"]);
  assert.equal(typeof cambiarDestino(con, DUENO, { ...LUZ }), "string"); // chocaría con otro
  assert.deepEqual(cambiarDestino(con, DUENO, null), [LUZ]);
  assert.equal(typeof cambiarDestino([LUZ], DUENO, null), "string"); // ya no está
});

test("V.0.12.148: lo guardado que no se entiende no rompe la lista", () => {
  assert.equal(destinosGuardados("{no es json"), null);
  assert.equal(destinosGuardados('{"a":1}'), null);
  assert.deepEqual(destinosGuardados(JSON.stringify([LUZ, { nombre: "" }, 3])), [LUZ]);
  assert.deepEqual(destinosGuardados("[]"), []);
});

test("V.0.12.148: en la ventana, un gasto muestra su lista (primero los del rubro) y nunca proveedores", () => {
  const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
  const m = /\/\* \[destinos:ini\] \*\/([\s\S]*?)\/\* \[destinos:fin\] \*\//.exec(fuente);
  assert.ok(m, "falta el bloque [destinos]");
  const fn = new Function("COLL_ES", "sucDe", `${m[1].replace(/\\\\/g, "\\")}; return pgAQuien;`)(
    new Intl.Collator("es"), (id: string) => ({ n: id === "tsl" ? "TRASLASIERRA" : id }),
  ) as (tipo: string, rubro: string, prvs: string[], destinos: unknown[]) => { v: string; d?: string }[];
  const prvs = ["Griferías Inventadas", "Caños SA", "Caños SA", ""];
  const dest = [LUZ, DUENO, { nombre: "El colegio", tipo: "personal", rubro: "", sucursal: "" }];
  assert.deepEqual(fn("pago-proveedor", "", prvs, dest).map((x) => x.v), ["Caños SA", "Griferías Inventadas"]);
  assert.deepEqual(fn("gasto", "", prvs, dest).map((x) => x.v), ["Cooperativa de luz", "PEREZ DUEÑO DEL LOCAL"]);
  assert.deepEqual(fn("gasto", "Alquiler", prvs, dest).map((x) => [x.v, x.d]), [
    ["PEREZ DUEÑO DEL LOCAL", "Alquiler · TRASLASIERRA"],
    ["Cooperativa de luz", "Luz"],
  ]);
  assert.deepEqual(fn("personal", "", prvs, dest).map((x) => x.v), ["El colegio"]);
});

// V.0.12.149: subir la factura desde el botón Facturas de la agenda.
test("V.0.12.149: al subir la factura desde un pago, avisa si no es la que nombra y trae el descuento anotado", () => {
  const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
  const m = /\/\* \[factpago:ini\] \*\/([\s\S]*?)\/\* \[factpago:fin\] \*\//.exec(fuente);
  assert.ok(m, "falta el bloque [factpago]");
  const { otra, dto } = new Function(`${m[1].replace(/\\\\/g, "\\")}; return { otra: factEsOtra, dto: dtoDeNotaPg };`)() as {
    otra: (concepto: string, nro: string) => boolean; dto: (nota: string) => string;
  };
  // La misma, escrita con o sin punto de venta y con ceros de más.
  assert.equal(otra("FACTURA 4321", "0010-00004321"), false);
  assert.equal(otra("Factura A 0010-00004321", "10-4321"), false);
  assert.equal(otra("FACTURA 0987", "0001-00000987"), false);
  assert.equal(otra("Facturas 4321 y 4322", "0010-00004322"), false);
  // Otra factura.
  assert.equal(otra("FACTURA 4321", "0010-00004399"), true);
  // El concepto no nombra ninguna factura: no hay con qué comparar.
  assert.equal(otra("saldo diciembre 2026", "0010-00004399"), false);
  assert.equal(otra("", "0010-00004399"), false);
  assert.equal(otra("FACTURA 4321", ""), false);
  assert.equal(dto("Total de la factura $1.000,00 con 10 % de descuento por pago en término"), "10");
  assert.equal(dto("Total de la factura $1.000,00 con 7,5 % de descuento por pago en término · lo pidió Daniel"), "7,5");
  assert.equal(dto("Lo agendó Daniel"), "");
});

// V.0.12.150: la agenda en un Excel armado como calendario. Nombres inventados.
type DiaCal = { num: number; dia: string; pagos: { monto: number }[] } | null;
type MesCal = { mes: string; titulo: string; n: number; total: number; semanas: { dias: DiaCal[]; total: number }[] };
const calendario = () => {
  const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
  const m = /\/\* \[calpg:ini\] \*\/([\s\S]*?)\/\* \[calpg:fin\] \*\//.exec(fuente);
  assert.ok(m, "falta el bloque [calpg]");
  return new Function(`${m[1].replace(/\\\\/g, "\\")}; return pgCalendario;`)() as (p: unknown[], hoy: string, pag: boolean) => MesCal[];
};
const PC = { proveedor: "Griferías Inventadas", tipo: "pago-proveedor", estado: "pendiente", monto: 100.1, vence: "2027-02-10" };

test("V.0.12.150: el calendario va del mes de hoy al último con pagos, y cada pago cae en su día", () => {
  const c = calendario()([PC, { ...PC, monto: 200.2 }, { ...PC, vence: "2027-02-28", monto: 50 }], "2026-12-24", false);
  assert.deepEqual(c.map((m) => [m.titulo, m.n, m.total]), [["Diciembre 2026", 0, 0], ["Enero 2027", 0, 0], ["Febrero 2027", 3, 350.3]]);
  const feb = c[2];
  // Febrero de 2027 arranca un lunes: cuatro semanas justas.
  assert.equal(feb.semanas.length, 4);
  assert.deepEqual(feb.semanas[0].dias.map((d) => d?.num), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(feb.semanas[1].dias[2]?.dia, "2027-02-10");
  assert.equal(feb.semanas[1].dias[2]?.pagos.length, 2);
  assert.equal(feb.semanas[1].total, 300.3);
  assert.equal(feb.semanas[3].dias[6]?.pagos.length, 1);
  // Diciembre de 2026 arranca un martes: el lunes queda vacío.
  assert.equal(c[0].semanas[0].dias[0], null);
  assert.equal(c[0].semanas[0].dias[1]?.num, 1);
  assert.ok(c.every((m) => m.semanas.every((s) => s.dias.length === 7)));
});

test("V.0.12.150: lo vencido de meses anteriores también está, y lo pagado va el día y por lo que se pagó", () => {
  const vencido = calendario()([{ ...PC, vence: "2026-11-30" }], "2026-12-24", false);
  assert.deepEqual(vencido.map((m) => m.mes), ["2026-11"]);
  const pagado = calendario()([{ ...PC, estado: "pagado", pagadoDia: "2026-12-05", montoPagado: 90 }], "2026-12-24", true);
  assert.deepEqual(pagado.map((m) => [m.mes, m.total]), [["2026-12", 90]]);
  assert.deepEqual(calendario()([], "2026-12-24", false), []);
});

test("V.0.12.150: con pagos muy lejos, solo los meses que tienen algo", () => {
  const c = calendario()([PC, { ...PC, vence: "2031-05-02" }], "2026-12-24", false);
  assert.deepEqual(c.map((m) => m.mes), ["2027-02", "2031-05"]);
});

test("V.0.12.151: estando en Traslasierra, un pago lo paga siempre Traslasierra; en Buenos Aires se elige", () => {
  const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
  const m = /\/\* \[sucpago:ini\] \*\/([\s\S]*?)\/\* \[sucpago:fin\] \*\//.exec(fuente);
  assert.ok(m, "falta el bloque [sucpago]");
  const de = new Function(`${m[1].replace(/\\\\/g, "\\")}; return sucsDePago;`)() as
    (sucs: { id: string }[], actual: string, p: { sucursal: string } | null) => { id: string }[];
  const todas = [{ id: "srl" }, { id: "cnc" }, { id: "tsl" }], ids = (l: { id: string }[]) => l.map((s) => s.id).join();
  assert.equal(ids(de(todas, "tsl", null)), "tsl");
  assert.equal(ids(de(todas, "tsl", { sucursal: "tsl" })), "tsl");
  // Cambiar desde Traslasierra uno de otra razón social no se lo pasa a Traslasierra.
  assert.equal(ids(de(todas, "tsl", { sucursal: "srl" })), "srl,cnc,tsl");
  // V.0.12.163: entre las dos de Buenos Aires, sin Traslasierra.
  assert.equal(ids(de(todas, "srl", null)), "srl,cnc");
  assert.equal(ids(de(todas, "cnc", null)), "srl,cnc");
  // El que no tiene Traslasierra sigue con las suyas.
  assert.equal(ids(de([{ id: "srl" }, { id: "cnc" }], "tsl", null)), "srl,cnc");
});

test("V.0.12.152: la agenda va en tres partes: proveedores, gastos del negocio (por rubro) y gastos personales", () => {
  const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
  const m = /\/\* \[secpg:ini\] \*\/([\s\S]*?)\/\* \[secpg:fin\] \*\//.exec(fuente);
  assert.ok(m, "falta el bloque [secpg]");
  type Sec = { k: string; n: number; tot: number; grupos: { n: string; l: unknown[]; tot: number }[] };
  const partes = new Function("COLL_ES", `${m[1].replace(/\\\\/g, "\\")}; return pgSecciones;`)(new Intl.Collator("es")) as
    (lista: unknown[], montoDe: (p: { monto: number }) => number, conPersonal: boolean, tipo: string) => Sec[];
  const l = [
    { tipo: "gasto", rubro: "Luz", monto: 200.1 }, { tipo: "personal", rubro: "", monto: 50 }, { tipo: "pago-proveedor", rubro: "", monto: 1000 },
    { tipo: "gasto", rubro: "Internet y teléfono", monto: 35.2 }, { tipo: "gasto", rubro: "Luz", monto: 100 },
  ];
  const r = partes(l, (p) => p.monto, true, "");
  assert.deepEqual(r.map((s) => [s.k, s.n, s.tot]), [["pago-proveedor", 1, 1000], ["gasto", 3, 335.3], ["personal", 1, 50]]);
  assert.deepEqual(r[1].grupos.map((g) => [g.n, g.l.length, g.tot]), [["Internet y teléfono", 1, 35.2], ["Luz", 2, 300.1]]);
  // La parte vacía está igual (para saber que no hay); la personal, solo si la ve Gerencia.
  assert.deepEqual(partes([l[2]], (p) => p.monto, true, "").map((s) => s.n), [1, 0, 0]);
  assert.deepEqual(partes([l[2]], (p) => p.monto, false, "").map((s) => s.k), ["pago-proveedor", "gasto"]);
  assert.deepEqual(partes(l, (p) => p.monto, true, "personal").map((s) => s.k), ["personal"]);
});

// Damián, 29/12/2026: "esto entra en la agenda de pagos, porque debería estar
// unificado" (la tarjeta de Sueldos) y "el aguinaldo sería aguinaldo y sueldo
// sería otra aparte".
test("V.0.12.173: los sueldos son una parte de la agenda, y el aguinaldo va aparte", () => {
  const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
  const m = /\/\* \[secpg:ini\] \*\/([\s\S]*?)\/\* \[secpg:fin\] \*\//.exec(fuente);
  assert.ok(m, "falta el bloque [secpg]");
  type Sec = { k: string; n: number; tot: number; grupos: { n: string }[] };
  const partes = new Function("COLL_ES", `${m[1].replace(/\\\\/g, "\\")}; return pgSecciones;`)(new Intl.Collator("es")) as
    (lista: unknown[], montoDe: (p: { monto: number }) => number, conPersonal: boolean, tipo: string, conSueldos?: boolean) => Sec[];
  const monto = (p: { monto: number }) => p.monto;
  const l = [
    { tipo: "gasto", rubro: "Sueldos", sueldos: 3, monto: 900 }, { tipo: "gasto", rubro: "Sueldos", monto: 100 },
    { tipo: "gasto", rubro: "Aguinaldo", monto: 50 }, { tipo: "gasto", rubro: "Luz", monto: 20 },
  ];
  const r = partes(l, monto, false, "", true);
  assert.deepEqual(r.map((s) => [s.k, s.n, s.tot]), [["pago-proveedor", 0, 0], ["sueldos", 2, 1000], ["gasto", 2, 70]]);
  assert.deepEqual(r[2].grupos.map((g) => g.n), ["Aguinaldo", "Luz"]);
  assert.deepEqual(partes(l, monto, false, "sueldos", true).map((s) => s.k), ["sueldos"]);
  // Sin nadie cargado, la parte está igual para el que la maneja; el resto no la ve.
  assert.deepEqual(partes([], monto, false, "", true).map((s) => s.k), ["pago-proveedor", "sueldos", "gasto"]);
  assert.deepEqual(partes([], monto, false, "").map((s) => s.k), ["pago-proveedor", "gasto"]);
  // Una sola: la tarjeta suelta ya no está.
  assert.ok(!fuente.includes('id="suCard"'));
});

// "más que nada para saber si ya se pagó o no esa semana".
test("V.0.12.177: los sueldos ya pagados siguen a la vista", () => {
  const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
  const m = /\/\* \[secpg:ini\] \*\/([\s\S]*?)\/\* \[secpg:fin\] \*\//.exec(fuente);
  assert.ok(m, "falta el bloque [secpg]");
  const ya = new Function("COLL_ES", `${m[1].replace(/\\\\/g, "\\")}; return pgSueldosYa;`)(new Intl.Collator("es")) as (pagos: unknown[], hoy: string) => { vence: string }[];
  const s = (vence: string, estado = "pagado", rubro = "Sueldos") => ({ tipo: "gasto", rubro, sueldos: rubro === "Sueldos" ? 2 : undefined, vence, estado });
  const l = [s("2027-01-02"), s("2027-01-09"), s("2027-01-16", "pendiente"), s("2026-12-26"), s("2027-01-09", "pagado", "Luz"), s("2027-01-09", "anulado")];
  assert.deepEqual(ya(l, "2027-01-13").map((p) => p.vence), ["2027-01-02", "2027-01-09"]);
  // Recién empezado el mes, la última semana del anterior no se pierde.
  assert.deepEqual(ya([s("2027-01-23"), s("2027-01-30")], "2027-02-02").map((p) => p.vence), ["2027-01-30"]);
  // Pagado por adelantado, también.
  assert.deepEqual(ya([s("2027-01-02")], "2026-12-29").map((p) => p.vence), ["2027-01-02"]);
});

test("V.0.12.158: los títulos de la agenda filtran (todos los eCheq) y ordenan", () => {
  const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
  const m = /\/\* \[colpg:ini\] \*\/([\s\S]*?)\/\* \[colpg:fin\] \*\//.exec(fuente);
  assert.ok(m, "falta el bloque [colpg]");
  type P = { id: string; proveedor: string; concepto?: string; vence: string; forma: string; sucursal: string; monto: number; moneda?: string; estado: string };
  type F = {
    filtrar: (l: P[], cols: Record<string, string[]>, hoy: string, salvo?: string) => P[];
    opciones: (l: P[], cols: Record<string, string[]>, hoy: string, col: string) => { k: string; n: string; c: number }[];
    ordenar: (l: P[], ord: { col: string; asc: boolean } | null, hoy: string, montoDe: (p: P) => number) => P[];
  };
  const f = new Function("COLL_ES", "plano", "sucDe", "PG_FORMAS", "PG_SIT", "pgSituacion",
    `${m[1].replace(/\\\\/g, "\\")}; return { filtrar: pgFiltrarCols, opciones: pgOpcionesCol, ordenar: pgOrdenarCols };`)(
    new Intl.Collator("es"), (s: string) => String(s).toLowerCase(), (id: string) => ({ n: id === "tsl" ? "Sucursal A" : "Sucursal B" }),
    { "": "Sin decir", transferencia: "Transferencia", echeq: "eCheq" }, { vencido: "Vencidos", hoy: "Vencen hoy", pronto: "Por vencer", despues: "Más adelante" },
    (p: P, hoy: string) => (p.vence < hoy ? "vencido" : "despues")) as F;
  const p = (id: string, x: Partial<P>): P => ({ id, proveedor: "Prov " + id, vence: "2026-12-30", forma: "echeq", sucursal: "tsl", monto: 100, estado: "pendiente", ...x });
  const l = [
    p("a", { vence: "2026-12-09", monto: 300, concepto: "zeta" }), p("b", { forma: "transferencia", sucursal: "srl" }), p("c", { vence: "2027-01-04", monto: 200, concepto: "alfa" }),
    p("d", { vence: "2027-01-10", forma: "", moneda: "USD", monto: 5 }),
  ];
  const HOY = "2026-12-28", ids = (x: P[]) => x.map((y) => y.id).join(""), monto = (x: P) => x.monto;
  assert.equal(ids(f.filtrar(l, { forma: ["echeq"] }, HOY)), "ac");
  assert.equal(ids(f.filtrar(l, { forma: ["echeq", "transferencia"] }, HOY)), "abc");
  assert.equal(ids(f.filtrar(l, { forma: ["echeq"], sit: ["vencido"] }, HOY)), "a");
  assert.equal(ids(f.filtrar(l, {}, HOY)), "abcd");
  // Cada opción con cuántos hay, contando lo filtrado en las otras columnas.
  assert.deepEqual(f.opciones(l, {}, HOY, "forma").map((o) => [o.n, o.c]), [["eCheq", 2], ["Sin decir", 1], ["Transferencia", 1]]);
  assert.deepEqual(f.opciones(l, { paga: ["srl"] }, HOY, "forma").map((o) => [o.n, o.c]), [["Transferencia", 1]]);
  // Lo tildado se sigue viendo aunque quede en cero, para poder destildarlo.
  assert.deepEqual(f.opciones(l, { paga: ["srl"], forma: ["echeq"] }, HOY, "forma").map((o) => [o.n, o.c]), [["eCheq", 0], ["Transferencia", 1]]);
  assert.deepEqual(f.opciones(l, {}, HOY, "vence").map((o) => [o.n, o.c]), [["Diciembre 2026", 2], ["Enero 2027", 2]]);
  assert.deepEqual(f.opciones(l, {}, HOY, "concepto"), []);
  // Ordenar: los del mismo tipo juntos, y entre ellos como estaban (por fecha).
  assert.equal(ids(f.ordenar(l, { col: "forma", asc: true }, HOY, monto)), "acdb");
  assert.equal(ids(f.ordenar(l, { col: "monto", asc: true }, HOY, monto)), "bcad");
  assert.equal(ids(f.ordenar(l, { col: "vence", asc: false }, HOY, monto)), "dcba");
  // Sin concepto, al final para los dos lados.
  assert.equal(ids(f.ordenar(l, { col: "concepto", asc: true }, HOY, monto)), "cabd");
  assert.equal(ids(f.ordenar(l, { col: "concepto", asc: false }, HOY, monto)), "acbd");
  assert.equal(ids(f.ordenar(l, null, HOY, monto)), "abcd");
});

test("V.0.12.152: el Internet de la casa es un gasto personal con su rubro, aparte del Internet del negocio", () => {
  const base = { idLocal: "carga-123456", proveedor: "Internet (prueba)", sucursal: "tsl", monto: 100, vence: "2027-01-10", rubro: "Internet y teléfono" };
  const casa = limpiarPedidoPago({ ...base, tipo: "personal" }), negocio = limpiarPedidoPago({ ...base, tipo: "gasto" });
  assert.ok(typeof casa === "object" && casa.tipo === "personal" && casa.rubro === "Internet y teléfono");
  assert.ok(typeof negocio === "object" && negocio.tipo === "gasto" && negocio.rubro === "Internet y teléfono");
  // Un pago a proveedor nunca lleva rubro; un gasto del negocio lo necesita.
  const prv = limpiarPedidoPago({ ...base, tipo: "pago-proveedor" });
  assert.ok(typeof prv === "object" && prv.rubro === "");
  assert.match(String(limpiarPedidoPago({ ...base, tipo: "gasto", rubro: "" })), /rubro/);
});

test("V.0.12.152: obra social está entre los rubros personales, y se puede agregar uno a mano", () => {
  assert.equal(RUBROS_PERSONALES_BASE[0], "Obra social");
  assert.ok(RUBROS_PERSONALES_BASE.includes("Internet y teléfono"));
  assert.ok(!RUBROS_BASE.includes("Obra social"));
  const r = sumarRubro(["Obra social", "Luz"], "  Club   de <b>barrio ");
  assert.deepEqual(r, { rubro: "Club de bbarrio", rubros: ["Obra social", "Luz", "Club de bbarrio"], nuevo: true });
  // Escrito distinto es el mismo: queda el que ya estaba.
  assert.deepEqual(sumarRubro(["Obra social", "Luz"], "OBRA  SOCIAL"), { rubro: "Obra social", rubros: ["Obra social", "Luz"], nuevo: false });
  assert.match(String(sumarRubro(["Luz"], "  ")), /Escribí/);
  assert.match(String(sumarRubro(Array.from({ length: 60 }, (_, i) => `R${i}`), "Uno más")), /60/);
});

test("V.0.12.152: el calendario suma todos los meses, con lo de proveedores, negocio y personal aparte", () => {
  const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
  const m = /\/\* \[calpg:ini\] \*\/([\s\S]*?)\/\* \[calpg:fin\] \*\//.exec(fuente);
  assert.ok(m, "falta el bloque [calpg]");
  const { cal, tot } = new Function(`${m[1].replace(/\\\\/g, "\\")}; return { cal: pgCalendario, tot: pgTotalMeses };`)();
  const r = tot(cal([PC, { ...PC, tipo: "gasto", monto: 200.2, vence: "2027-01-05" }, { ...PC, monto: 0.3 }], "2026-12-24", false));
  assert.deepEqual(r.filas.map((f: { titulo: string; n: number; total: number }) => [f.titulo, f.n, f.total]),
    [["Diciembre 2026", 0, 0], ["Enero 2027", 1, 200.2], ["Febrero 2027", 2, 100.4]]);
  assert.deepEqual(r.filas[2].por, { "pago-proveedor": 100.4, gasto: 0 });
  // Sin personales, esa columna no va.
  assert.deepEqual(r.tipos, ["pago-proveedor", "gasto"]);
  assert.deepEqual([r.n, r.total, r.por], [3, 300.6, { "pago-proveedor": 100.4, gasto: 200.2 }]);
});

// V.0.12.154 (Damián, 28/12/2026: "faltaría ahí cuando es por eCheq agregar el
// número de cheque o eCheq").
test("V.0.12.154: un pago con eCheq o cheque lleva su número; con otra forma no", () => {
  const de = (x: object) => {
    const p = limpiarPedidoPago({ ...BASE, ...x });
    assert.ok(typeof p === "object", String(p));
    return p as Exclude<typeof p, string>;
  };
  assert.equal(de({ forma: "echeq", nroCheque: "  00004512 " }).nroCheque, "00004512");
  assert.equal(de({ forma: "cheque", nroCheque: "N° 4512" }).nroCheque, "4512", "el N° lo pone la página");
  assert.equal(de({ forma: "echeq", nroCheque: "eCheq nro. OLD4Z1V25G3W0PM" }).nroCheque, "OLD4Z1V25G3W0PM");
  assert.equal(de({ forma: "echeq", nroCheque: "<b>12</b>" }).nroCheque.includes("<"), false);
  assert.equal(de({ forma: "echeq" }).nroCheque, "", "se puede cargar después");
  assert.equal(de({ forma: "transferencia", nroCheque: "4512" }).nroCheque, "");
  const c = limpiarCambioPago({ ...BASE, id: "p1", version: 3, forma: "echeq", nroCheque: "4513" });
  assert.ok(typeof c === "object" && c.nroCheque === "4513");
});

test("V.0.12.154: en cuotas, cada cheque con su número", () => {
  const x = { ...BASE, forma: "echeq", cuotas: 3, cada: 30 };
  const p = limpiarPedidoPago({ ...x, nrosCheque: ["101", "", "103", "sobra"] });
  assert.ok(typeof p === "object", String(p));
  if (typeof p === "object") assert.deepEqual(p.nrosCheque, ["101", "", "103"]);
  assert.match(String(limpiarPedidoPago({ ...x, nrosCheque: ["101", "102", "101"] })), /101.*dos/);
  const una = limpiarPedidoPago({ ...BASE, forma: "echeq", nroCheque: "55" });
  assert.ok(typeof una === "object" && una.nrosCheque.length === 1 && una.nrosCheque[0] === "55");
  const transf = limpiarPedidoPago({ ...x, forma: "transferencia", nrosCheque: ["101", "101", ""] });
  assert.ok(typeof transf === "object" && transf.nrosCheque.every((n) => !n));
});

// V.0.12.155 (Damián, 28/12/2026: "la luz, eso varía todos los meses, hay alguna
// forma después de editar el valor que se pagó para que quede el valor exacto").
test("V.0.12.155: corregir lo pagado pide el pago, la versión y un monto; el IVA solo si se dice", () => {
  const c = limpiarCorreccion({ id: "p1", version: 2, monto: 91250.4 });
  assert.deepEqual(c, { id: "p1", version: 2, monto: 91250.4, iva: null });
  assert.deepEqual(limpiarCorreccion({ id: "p1", version: 2, monto: 100, iva: "" }), { id: "p1", version: 2, monto: 100, iva: null });
  assert.deepEqual(limpiarCorreccion({ id: "p1", version: 2, monto: 121, iva: 21 }), { id: "p1", version: 2, monto: 121, iva: 21 });
  assert.match(String(limpiarCorreccion({ id: "p1", version: 2, monto: 100, iva: 100 })), /IVA/);
  assert.match(String(limpiarCorreccion({ id: "p1", version: 2, monto: 0 })), /mayor que cero/);
  assert.match(String(limpiarCorreccion({ id: "p1", monto: 5 })), /versión/);
  assert.match(String(limpiarCorreccion({ version: 1, monto: 5 })), /qué pago/);
});

test("V.0.12.155: al pagar se dice si es el valor de la boleta (sin decirlo, como siempre)", () => {
  const x = { id: "p1", version: 1, idLocal: "marca-uno", cuentaId: "c1", monto: 80 };
  const de = (o: object) => {
    const p = limpiarPedidoPagar({ ...x, ...o }, "2026-12-28");
    assert.ok(typeof p === "object", String(p));
    return p as Exclude<typeof p, string>;
  };
  assert.equal(de({}).final, false);
  assert.equal(de({ final: true }).final, true);
  assert.equal(de({ final: "si" }).final, false);
});

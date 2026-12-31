// node --test scripts/pruebas/punto-gasto-ia.test.ts
// V.0.12.62: el comprobante de un gasto (foto, PDF, captura o texto de la
// transferencia) lo lee la IA y completa el formulario. Lo que contesta la IA
// no se cree sin mirar. Datos inventados: el repositorio es público.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  comoLaVezPasada,
  cuentaSugerida,
  gastoDeIA,
  instruccionesGasto,
  numeroDeIA,
} from "../../src/lib/punto-gasto-ia.ts";

const RUBROS = ["Combustible", "Fletes", "Limpieza", "Sueldos"];
const HOY = "2026-12-09";

test("numeroDeIA entiende los montos como los escribe la IA o el papel", () => {
  assert.equal(numeroDeIA("12345.67"), 12345.67);
  assert.equal(numeroDeIA("$ 12.345,67"), 12345.67);
  assert.equal(numeroDeIA("1.234.567"), 1234567);
  assert.equal(numeroDeIA("1,234.50"), 1234.5);
  assert.equal(numeroDeIA("850,5"), 850.5);
  assert.equal(numeroDeIA(4200), 4200);
  assert.equal(numeroDeIA(""), null);
  assert.equal(numeroDeIA("0"), null);
  assert.equal(numeroDeIA("-300"), null);
  assert.equal(numeroDeIA("sin dato"), null);
  assert.equal(numeroDeIA(1e11), null);
});

test("gastoDeIA arma el gasto de una factura A", () => {
  const g = gastoDeIA(
    {
      monto: "60.500,00", fecha: "2026-12-07", a_quien: "Estación de Prueba S.A.",
      concepto: "Nafta súper", comprobante: "Factura A", numero: "0004-00001234",
      cuit: "20-12345678-6", iva: "10500", medio: "transferencia", banco: "Banco de Prueba", rubro: "combustible",
    },
    { rubros: RUBROS, hoy: HOY },
  );
  assert.ok(g);
  assert.equal(g.monto, 60500);
  assert.equal(g.fecha, "2026-12-07");
  assert.equal(g.iva, 10500);
  assert.equal(g.rubro, "Combustible");
  assert.equal(g.medio, "transferencia");
  assert.equal(g.banco, "Banco de Prueba");
  assert.equal(g.detalle, "Estación de Prueba S.A. — Nafta súper (Factura A 0004-00001234)");
});

test("gastoDeIA no inventa: lo que no sirve queda vacío", () => {
  const g = gastoDeIA(
    { monto: "5000", fecha: "2027-01-15", rubro: "Viáticos", iva: "9000", medio: "trueque", a_quien: "<b>Kiosco</b>" },
    { rubros: RUBROS, hoy: HOY },
  );
  assert.ok(g);
  assert.equal(g.fecha, "", "una fecha que todavía no llegó no se usa");
  assert.equal(g.rubro, "", "un rubro que no está en la lista no se elige");
  assert.equal(g.iva, null, "el IVA no puede ser más que el total");
  assert.equal(g.medio, "");
  assert.equal(g.detalle, "bKiosco/b");
});

test("gastoDeIA: una fecha de hace más de un año no se usa", () => {
  const g = gastoDeIA({ monto: "100", fecha: "2025-10-01" }, { rubros: RUBROS, hoy: HOY });
  assert.ok(g);
  assert.equal(g.fecha, "");
});

test("gastoDeIA devuelve null si no leyó nada", () => {
  assert.equal(gastoDeIA({ monto: "" }, { rubros: RUBROS, hoy: HOY }), null);
  assert.equal(gastoDeIA(null, { rubros: RUBROS, hoy: HOY }), null);
  assert.equal(gastoDeIA("hola", { rubros: RUBROS, hoy: HOY }), null);
});

test("gastoDeIA corta el detalle a 200 letras", () => {
  const g = gastoDeIA({ monto: "10", a_quien: "x".repeat(150), concepto: "y".repeat(150) }, { rubros: RUBROS, hoy: HOY });
  assert.ok(g);
  assert.equal(g.detalle.length, 200);
});

const CUENTAS = [
  { id: "e1", sucursal: "tsl", tipo: "efectivo", nombre: "Efectivo", banco: "" },
  { id: "b1", sucursal: "tsl", tipo: "banco", nombre: "Banco de Córdoba", banco: "Banco de Córdoba" },
  { id: "b2", sucursal: "srl", tipo: "banco", nombre: "Banco de Córdoba", banco: "Banco de Córdoba" },
  { id: "b3", sucursal: "srl", tipo: "banco", nombre: "Banco Nación", banco: "Banco de la Nación Argentina" },
  { id: "m1", sucursal: "tsl", tipo: "mercadopago", nombre: "Mercado Pago", banco: "" },
];

test("cuentaSugerida elige el banco del que salió la plata", () => {
  assert.equal(cuentaSugerida("Banco de la Nación Argentina", "transferencia", CUENTAS, "tsl"), "b3");
  assert.equal(cuentaSugerida("Bancor", "transferencia", CUENTAS, "tsl"), "b1", "si hay dos, el de la razón social elegida");
  assert.equal(cuentaSugerida("Banco de Córdoba", "transferencia", CUENTAS, "srl"), "b2");
  assert.equal(cuentaSugerida("", "mercadopago", CUENTAS, "tsl"), "m1");
  assert.equal(cuentaSugerida("Banco Galicia", "transferencia", CUENTAS, "tsl"), null);
  assert.equal(cuentaSugerida("", "efectivo", CUENTAS, "tsl"), null, "el efectivo no se cambia solo");
  assert.equal(cuentaSugerida("Banco de Córdoba", "transferencia", CUENTAS, "cnc"), null, "dos iguales y ninguna de esa razón social: no se adivina");
});

test("instruccionesGasto le pasa a la IA la lista de rubros", () => {
  const t = instruccionesGasto(RUBROS);
  assert.match(t, /Combustible, Fletes, Limpieza, Sueldos/);
  assert.match(t, /PROHIBIDO inventar/);
});

// V.0.12.71 (Damián: "se hacen 3 cheques, son 3 comprobantes de eCheq con
// diferentes fechas"): de un eCheq, la fecha en que se cobra (puede ser futura).
test("de un eCheq, la fecha de cobro aunque sea más adelante", () => {
  const base = { monto: "250000", a_quien: "Proveedor de prueba", comprobante: "eCheq", numero: "00012345", medio: "cheque", fecha: "2026-12-09" };
  const g = gastoDeIA({ ...base, cobro: "2027-01-08" }, { rubros: RUBROS, hoy: HOY });
  assert.equal(g?.cobro, "2027-01-08");
  assert.equal(g?.fecha, "2026-12-09");
  assert.equal(gastoDeIA({ ...base, cobro: "2028-06-01" }, { rubros: RUBROS, hoy: HOY })?.cobro, "");
  assert.equal(gastoDeIA({ ...base, cobro: "8/1/2027" }, { rubros: RUBROS, hoy: HOY })?.cobro, "");
  assert.equal(gastoDeIA(base, { rubros: RUBROS, hoy: HOY })?.cobro, "");
  assert.match(instruccionesGasto(RUBROS), /"cobro"/);
});

// V.0.12.208. Damián, 31/12/2026, por el pago a un comisionista: "y dejalo
// para futuros también que se pueda hacer".
const leido = (x: object = {}) =>
  gastoDeIA({ monto: "900", a_quien: "Beto Inventado Luna", concepto: "Varios", comprobante: "Transferencia", numero: "77", rubro: "", ...x }, { rubros: [...RUBROS, "Varios"], hoy: HOY })!;
const antes = (x: object = {}) => ({ fecha: "2026-12-01T12:00:00.000Z", rubro: "Fletes", detalle: "Comisionista Beto Inventado Luna · transferencia, operación 11", anulado: false, ...x });

test("el motivo «Varios» de una transferencia no dice nada: no va en el detalle", () => {
  assert.equal(leido().detalle, "Beto Inventado Luna (Transferencia 77)");
  assert.equal(leido().aQuien, "Beto Inventado Luna");
});

test("al que ya se le pagó, el rubro y el detalle van como la última vez", () => {
  const quiero = { rubro: "Fletes", detalle: "Comisionista Beto Inventado Luna (Transferencia 77)" };
  assert.deepEqual(comoLaVezPasada(leido(), [antes()], [...RUBROS, "Varios"]), quiero);
  assert.deepEqual(comoLaVezPasada(leido({ rubro: "Varios" }), [antes()], [...RUBROS, "Varios"]), quiero, "«Varios» no es una respuesta");
  assert.deepEqual(
    comoLaVezPasada(leido(), [antes({ fecha: "2026-11-01T12:00:00.000Z", rubro: "Limpieza", detalle: "Beto Inventado Luna" }), antes()], RUBROS),
    quiero, "manda el más nuevo");
});

test("si el comprobante dice de qué es, manda el comprobante", () => {
  const r = comoLaVezPasada(leido({ rubro: "Combustible", concepto: "Nafta" }), [antes()], RUBROS);
  assert.equal(r?.rubro, "Combustible");
});

test("no confunde a la gente ni usa lo anulado o un rubro que no ve", () => {
  assert.equal(comoLaVezPasada(leido({ a_quien: "Beto Otro" }), [antes()], RUBROS), null);
  assert.equal(comoLaVezPasada(leido({ a_quien: "Beto" }), [antes()], RUBROS), null, "un nombre solo no alcanza");
  assert.equal(comoLaVezPasada(leido({ a_quien: "" }), [antes()], RUBROS), null);
  assert.equal(comoLaVezPasada(leido(), [antes({ anulado: true })], RUBROS), null);
  assert.equal(comoLaVezPasada(leido(), [antes({ rubro: "Alquiler" })], RUBROS), null);
});

test("lo de adelante del nombre se copia solo si es una palabra, no un dato", () => {
  const con = (detalle: string) => comoLaVezPasada(leido(), [antes({ detalle })], RUBROS)?.detalle;
  assert.equal(con("Factura 0001-55 Beto Inventado Luna"), "Beto Inventado Luna (Transferencia 77)");
  assert.equal(con("Beto Inventado Luna, arreglo"), "Beto Inventado Luna (Transferencia 77)");
});

test("un comisionista es un flete", () => {
  assert.match(instruccionesGasto(RUBROS), /comisionista[^\n]*"Fletes"/);
  assert.doesNotMatch(instruccionesGasto(["Limpieza"]), /comisionista/);
});

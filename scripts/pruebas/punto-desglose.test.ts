// node --test scripts/pruebas/punto-desglose.test.ts
// El desglose del efectivo de cada cierre (Damián: "Una caja, Gerencia
// desglosa"): cuánto vino de facturas y cuánto de Recibo X. Datos inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type CobroCC,
  type DocPlata,
  desgloseEfectivo,
  desglosesPorCierre,
  tramosDeDesglose,
} from "../../src/lib/punto-cajas-reglas.ts";

const doc = (o: Partial<DocPlata>): DocPlata => ({
  tipo: "factura", total: 0, cajaId: null, facturaTipo: null, facturaCajaId: null, dolares: null, ...o,
});
const imp = (monto: number, tipo: string | null, facturaTipo: string | null = null) => ({ monto, tipo, facturaTipo });

test("el desglose: facturas y sus notas, Recibo X, y lo devuelto resta en su clase", () => {
  const cobrados = [
    doc({ tipo: "factura", total: 1000, cajaId: "una-caja-cualquiera" }),
    doc({ tipo: "nota-credito", total: 200, facturaTipo: "factura" }),
    doc({ tipo: "sin-comprobante", total: 500 }),
    doc({ tipo: "nota-credito", total: 100, facturaTipo: "sin-comprobante" }),
    doc({ tipo: "sin-comprobante", total: 10000, dolares: { pesos: 10000, vuelto: 500, usd: 10 } }),
  ];
  const devueltos = [doc({ tipo: "sin-comprobante", total: 700 })];
  assert.deepEqual(desgloseEfectivo(cobrados, devueltos, []), { facturas: 800, x: 9200, aCuenta: 0, usd: { facturas: 0, x: 10 } });
});

test("un cobro de cuenta corriente se reparte por lo que cancela; el pago a cuenta y la devolución, aparte", () => {
  const cobros: CobroCC[] = [
    { monto: 1500, imputaciones: [imp(1000, "factura"), imp(500, "sin-comprobante")] },
    // Una nota imputada va con su factura; un comprobante que ya no está, a facturas.
    { monto: 300, imputaciones: [imp(100, "nota-debito", "sin-comprobante"), imp(200, null)] },
    // Pago a cuenta (sin imputaciones) y devolución (sale plata).
    { monto: 400, imputaciones: [] },
    { monto: -250, imputaciones: [] },
    // Trae menos de lo imputado: se toma en orden; lo que sobra va a cuenta.
    { monto: 1200, imputaciones: [imp(1000, "factura"), imp(500, "sin-comprobante")] },
    { monto: 900, imputaciones: [imp(600, "pedido-interno")] },
  ];
  assert.deepEqual(desgloseEfectivo([], [], cobros), { facturas: 2200, x: 1400, aCuenta: 450, usd: { facturas: 0, x: 0 } });
});

test("cada cierre se lleva lo de su tiempo; lo eliminado después resta en el cierre en que se devolvió", () => {
  const t = (h: number) => new Date(Date.UTC(2026, 11, 10, h));
  const tramos = [
    { id: "c1", desde: t(10), hasta: t(14) },
    { id: "c2", desde: t(14), hasta: t(20) },
  ];
  const docs = [
    { ...doc({ tipo: "factura", total: 1000 }), createdAt: t(11), eliminadoEn: null },
    { ...doc({ tipo: "sin-comprobante", total: 300 }), createdAt: t(12), eliminadoEn: t(15) },
    { ...doc({ tipo: "sin-comprobante", total: 50 }), createdAt: t(16), eliminadoEn: t(17) },
    { ...doc({ tipo: "factura", total: 2000 }), createdAt: t(14), eliminadoEn: null },
    { ...doc({ tipo: "factura", total: 9999 }), createdAt: t(21), eliminadoEn: null },
  ];
  const cobros = [
    { monto: 500, imputaciones: [imp(500, "sin-comprobante")], fecha: t(18) },
    { monto: 70, imputaciones: [], fecha: t(10) },
  ];
  const d = desglosesPorCierre(tramos, docs, cobros);
  // El Recibo X de las 12 se cobró en c1 (la plata entró ahí) y se eliminó a
  // las 15: cuenta en c1 y resta en c2. El de las 16 eliminado a las 17 no
  // pesa en ninguno. (Revisión V.0.12.80: antes c1 lo perdía y c2 lo restaba.)
  assert.deepEqual(d.c1, { facturas: 3000, x: 300, aCuenta: 0, usd: { facturas: 0, x: 0 } });
  assert.deepEqual(d.c2, { facturas: 0, x: 200, aCuenta: 0, usd: { facturas: 0, x: 0 } });
});

test("se desglosan los cierres y las aperturas con desde, por sucursal; no los de una caja partida", () => {
  const c = (id: string, sucursal: string, tipo: "apertura" | "cierre", desde: string | null, caja = "") =>
    ({ id, sucursal, tipo, desde, hasta: "2026-12-10T20:00:00.000Z", caja });
  const r = tramosDeDesglose([
    c("a", "tsl", "cierre", "2026-12-10T10:00:00.000Z"),
    // La plata que se cobra con la caja cerrada cae en el tiempo de la apertura.
    c("b", "tsl", "apertura", "2026-12-09T22:00:00.000Z"),
    c("c", "tsl", "apertura", null),
    c("d", "tsl", "cierre", "2026-12-10T10:00:00.000Z", "EFECTIVO 2"),
    c("e", "cnc", "cierre", "2026-12-10T11:00:00.000Z"),
  ]);
  assert.deepEqual([...r.keys()], ["tsl", "cnc"]);
  assert.deepEqual(r.get("tsl")?.map((t) => t.id), ["a", "b"]);
  assert.equal(r.get("cnc")?.[0].desde.toISOString(), "2026-12-10T11:00:00.000Z");
});

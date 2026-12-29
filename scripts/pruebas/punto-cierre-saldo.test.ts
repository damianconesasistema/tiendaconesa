// El efectivo de Cuentas y gastos se empareja solo con cada cierre de caja.
// Damián, 29/12/2026: "que se ajuste", "automáticamente". Datos inventados.
// Correr: node --test scripts/pruebas/punto-cierre-saldo.test.ts
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { MARCA_CIERRE, type CierreParaSaldo, marcasDelCierre, movimientosDelCierre, porQueNoSeEmpareja } from "../../src/lib/punto-cierre-saldo-reglas.ts";

const cierre = (o: Partial<CierreParaSaldo> = {}): CierreParaSaldo => ({ id: "cierre-inventado", tipo: "cierre", contado: 1000, retiro: 0, destino: "", nota: "", ...o });
const queda = (saldo: number, c: CierreParaSaldo) => Math.round((saldo + movimientosDelCierre(saldo, c).reduce((a, m) => a + m.monto, 0)) * 100) / 100;

test("si el saldo ya coincide y no se retira nada, no anota nada", () => {
  assert.deepEqual(movimientosDelCierre(1000, cierre()), []);
});

test("lo que se retira al cerrar sale de la cuenta, con su destino", () => {
  const m = movimientosDelCierre(1000, cierre({ retiro: 600.5, destino: "Para el dueño" }));
  assert.deepEqual(m, [{ idLocal: "cierrecaja-cierre-inventado-r", tipo: "retiro", monto: -600.5, detalle: "Retirado al cerrar la caja · Para el dueño" }]);
  assert.equal(queda(1000, cierre({ retiro: 600.5 })), 399.5);
  // Sin destino, la nota del cierre dice adónde fue.
  assert.equal(movimientosDelCierre(1000, cierre({ retiro: 1, nota: "Lo lleva Ana" }))[0].detalle, "Retirado al cerrar la caja · Lo lleva Ana");
  assert.equal(movimientosDelCierre(1000, cierre({ retiro: 1 }))[0].detalle, "Retirado al cerrar la caja");
});

test("lo que sobra o falta queda como ajuste, y el saldo termina en lo que quedó", () => {
  const falta = movimientosDelCierre(1200.3, cierre({ retiro: 300 }));
  assert.deepEqual(falta.map((m) => [m.tipo, m.monto]), [["ajuste", -200.3], ["retiro", -300]]);
  assert.match(falta[0].detalle, /al cerrar la caja se contaron \$ 1\.000,00 y Punto decía \$ 1\.200,30/);
  assert.equal(queda(1200.3, cierre({ retiro: 300 })), 700);
  assert.deepEqual(movimientosDelCierre(0, cierre()).map((m) => m.monto), [1000], "una cuenta sin saldo cargado toma lo contado");
  assert.equal(queda(-50, cierre()), 1000);
  assert.equal(queda(0.1 + 0.2, cierre({ contado: 0.3 })), 0.3, "al centavo, sin ajustes de menos de un centavo");
});

test("al abrir también se empareja; al abrir no se retira", () => {
  const m = movimientosDelCierre(900, cierre({ tipo: "apertura", retiro: 0 }));
  assert.deepEqual(m.map((x) => [x.tipo, x.monto, x.idLocal]), [["ajuste", 100, "cierrecaja-cierre-inventado-a"]]);
  assert.match(m[0].detalle, /al abrir la caja/);
});

test("con otra caja de efectivo activa sin partir, no se sabe cuál se contó: solo el retiro", () => {
  assert.deepEqual(movimientosDelCierre(5, cierre({ retiro: 10 }), false).map((m) => m.tipo), ["retiro"]);
});

test("no se toca una cuenta que arranca después, de baja o que no está", () => {
  const cta = { desde: "2026-12-30", activa: true, tipo: "efectivo" };
  assert.match(porQueNoSeEmpareja(cta, "2026-12-29") ?? "", /arranca/);
  assert.equal(porQueNoSeEmpareja(cta, "2026-12-30"), null);
  assert.ok(porQueNoSeEmpareja({ ...cta, activa: false }, "2026-12-31"));
  assert.ok(porQueNoSeEmpareja({ ...cta, tipo: "banco" }, "2026-12-31"));
  assert.ok(porQueNoSeEmpareja(null, "2026-12-31"));
});

test("eliminar el cierre alcanza a los dos movimientos", () => {
  assert.deepEqual(marcasDelCierre("abc"), ["cierrecaja-abc-r", "cierrecaja-abc-a"]);
  assert.ok(marcasDelCierre("abc").every((m) => m.startsWith(MARCA_CIERRE)));
});

test("el arqueo no cuenta esos movimientos: ya están en lo que quedó", () => {
  const f = readFileSync(new URL("../../src/lib/punto-cierres.ts", import.meta.url), "utf8");
  const consultas = f.split('FROM "PuntoMovimiento" m').slice(1).map((x) => x.slice(0, x.indexOf("`;") < 0 ? 900 : x.indexOf("`;")));
  assert.equal(consultas.length, 5);
  // La de cobranzas solo mira cobros de clientes.
  assert.equal(consultas.filter((c) => c.includes("${SIN_LOS_DEL_CIERRE}")).length, 4);
  assert.equal(consultas.filter((c) => c.includes("'cobranza', 'devolucion', 'sena'")).length, 1);
  assert.match(f, /SIN_LOS_DEL_CIERRE = Prisma\.sql`m\."grupo" NOT LIKE 'cierrecaja-%'`/);
});

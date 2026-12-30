// node --test scripts/pruebas/punto-descuentos-banco.test.ts
// V.0.12.181 (Damián, 29/12/2026: "cuando se cobra un cheque a veces se cobran
// impuestos, que son retenciones... agregar esos montos de descuentos que se
// hacen, para que quede alineado 100% con el banco"; "debería ser manual
// porque no hay forma de deducirlo"). Datos inventados.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { DESCUENTOS_BANCO, type Movimiento, correccionArranque, limpiarDescuentosBanco, mismosDescuentos } from "../../src/lib/punto-cuentas-reglas.ts";

const BASE = { idLocal: "prueba-0001", cuentaId: "b1", montos: { cheque: 6000.5, iibb: 1200 } };
const ok = (x: Record<string, unknown> = {}) => {
  const r = limpiarDescuentosBanco({ ...BASE, ...x });
  assert.ok(typeof r !== "string", String(r));
  return r;
};

test("cada descuento es un gasto del banco, con su rubro y su nombre", () => {
  const r = ok({ detalle: "Cheque 123" });
  assert.deepEqual(r.map((p) => [p.tipo, p.cuentaId, p.monto, p.rubro]), [
    ["gasto", "b1", 6000.5, "Impuestos"],
    ["gasto", "b1", 1200, "Retenciones"],
  ]);
  assert.match(r[0].detalle, /Impuesto al cheque.* · Cheque 123$/);
  assert.match(r[1].detalle, /Ingresos Brutos.* · Cheque 123$/);
  assert.equal(new Set(r.map((p) => p.idLocal)).size, 2, "cada uno con su marca");
});

test("los casilleros vacíos no se anotan; sin ninguno, avisa", () => {
  assert.equal(ok({ montos: { cheque: 10, comision: 0, iva: null, iibb: "" } }).length, 1);
  assert.match(String(limpiarDescuentosBanco({ ...BASE, montos: {} })), /al menos un/i);
  assert.match(String(limpiarDescuentosBanco({ ...BASE, montos: null })), /al menos un/i);
});

test("no se guarda nada si un monto está mal", () => {
  for (const mal of [-5, Number.NaN, "abc", 1e15]) assert.equal(typeof limpiarDescuentosBanco({ ...BASE, montos: { cheque: 100, iibb: mal } }), "string", String(mal));
  assert.equal(typeof limpiarDescuentosBanco({ ...BASE, montos: { inventado: 100 } }), "string", "uno que no existe");
  assert.equal(typeof limpiarDescuentosBanco({ ...BASE, idLocal: "" }), "string");
  assert.equal(typeof limpiarDescuentosBanco({ ...BASE, cuentaId: "" }), "string");
});

test("otro descuento va con el nombre que se escribió", () => {
  assert.match(ok({ montos: { otro: 50 }, otro: "Sellado" })[0].detalle, /^Sellado/);
  assert.match(String(limpiarDescuentosBanco({ ...BASE, montos: { otro: 50 } })), /qué es/i);
});

test("la fecha es el día del débito, la misma en todos", () => {
  const r = ok({ fecha: "2026-12-20T15:00:00.000Z" });
  assert.deepEqual(r.map((p) => p.fecha), ["2026-12-20T15:00:00.000Z", "2026-12-20T15:00:00.000Z"]);
  assert.equal(typeof limpiarDescuentosBanco({ ...BASE, fecha: "2999-01-01T15:00:00.000Z" }), "string", "más adelante, no");
  assert.match(String(limpiarDescuentosBanco({ ...BASE, fecha: "0026-12-20T15:00:00.000Z" })), /más de un año/i, "el año a medio escribir");
});

test("los nombres van en orden alfabético, con Otro al final", () => {
  const n = DESCUENTOS_BANCO.map((d) => d.nombre), sin = n.slice(0, -1);
  assert.deepEqual(sin, [...sin].sort((a, b) => a.localeCompare(b, "es")));
  assert.equal(DESCUENTOS_BANCO.at(-1)?.id, "otro");
});

test("tocar Guardar dos veces no los anota dos veces; con otros montos, avisa", () => {
  const p = ok();
  const g = p.map((x) => ({ grupo: x.idLocal, cuentaId: x.cuentaId, tipo: x.tipo, monto: -x.monto }) as Movimiento);
  assert.equal(mismosDescuentos(g, p), true);
  assert.equal(mismosDescuentos(g.slice(0, 1), p), false, "guardado uno solo");
  assert.equal(mismosDescuentos(g, p.slice(0, 1)), false, "después se sacó uno");
  assert.equal(mismosDescuentos(g, ok({ montos: { cheque: 6000.5, iibb: 1300 } })), false, "cambió un monto");
});

const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
const bloque = /\/\* \[descbanco:ini\] \*\/([\s\S]*?)\/\* \[descbanco:fin\] \*\//.exec(fuente);
const cuenta = () => {
  assert.ok(bloque, "falta el bloque [descbanco]");
  return new Function(`${bloque[1].replace(/\\\\/g, "\\")}; return cuentaDescBanco;`)() as
    (saldo: number, montos: number[], banco: number | null, antes?: number[]) => { total: number; queda: number; dif: number | null };
};

test("muestra cómo queda el saldo y si coincide con el banco", () => {
  assert.deepEqual(cuenta()(1000.1, [100.05, 0, 0.05], 900), { total: 100.1, queda: 900, dif: 0 });
  assert.deepEqual(cuenta()(1000, [100], 890), { total: 100, queda: 900, dif: -10 });
  assert.deepEqual(cuenta()(1000, [], null), { total: 0, queda: 1000, dif: null });
});

// V.0.12.196. Damián, 30/12/2026: "ahí no me permite modificar la fecha del
// débito". La cuenta arrancaba ese mismo día y no dejaba elegir otro.
test("los de antes del arranque suman al gasto, pero no bajan el saldo", () => {
  assert.deepEqual(cuenta()(1000, [100], 900, [50.5]), { total: 150.5, queda: 900, dif: 0 });
  assert.deepEqual(cuenta()(1000, [], 1000, [50]), { total: 50, queda: 1000, dif: 0 });
});

test("el calendario y el servidor aceptan un día de antes del arranque", () => {
  assert.doesNotMatch(fuente, /id="dbaDia"[^\n]*min="' \+ c\.desde/);
  const ruta = readFileSync(new URL("../../src/app/sistema/cuentas/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(ruta, /dia < c\.desde/);
});

// V.0.12.197. Damián, 30/12/2026: "tiene que coincidir el saldo de la cuenta
// con Punto". El saldo de arranque salió de una captura de la tarde y el banco
// cobró unos impuestos esa misma noche: ese saldo no los tenía.
test("lo que el saldo de arranque no tenía descontado se corrige con lo que dice el banco", () => {
  assert.equal(correccionArranque(1000, [100, 30.25], 969.75), -30.25, "faltaba uno de los dos");
  assert.equal(correccionArranque(1000, [100, 30.25], 869.75), -130.25, "faltaban los dos");
  assert.equal(correccionArranque(1000, [100, 30.25], 1000), 0, "ya coincide: nada que corregir");
});

test("si la diferencia no puede ser de esos descuentos, no se toca el arranque", () => {
  assert.equal(correccionArranque(1000, [100], 899.99), null, "falta más que todo lo de antes");
  assert.equal(correccionArranque(1000, [100], 1000.01), null, "sobra");
  assert.equal(correccionArranque(1000, [], 950), null, "no hay ninguno de antes");
  assert.equal(correccionArranque(1000, [100], Number.NaN), null);
});

test("la página hace la misma cuenta que el servidor", () => {
  const f = new Function(`${bloque![1].replace(/\\\\/g, "\\")}; return correccionArranque;`)() as typeof correccionArranque;
  for (const [s, a, b] of [[1000, [100, 30.25], 969.75], [1000, [100], 899.99], [1000, [100], 1000.01], [1000, [], 950], [1000, [100], 1000], [0.3, [0.1, 0.2], 0.1]] as const)
    assert.equal(f(s, a, b), correccionArranque(s, a, b), JSON.stringify([s, a, b]));
});

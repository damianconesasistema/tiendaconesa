// node --test scripts/pruebas/punto-cambios-excel.test.ts
// Cambios de precios por Excel (V.0.11.258).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aplicarAlArticulo,
  bolsaDelCodigo,
  cadenaAGuardar,
  cadenaDe,
  factorDe,
  fotoDe,
  frenaPorDolares,
  limpiarCambioExcel,
  limpiarColumnas,
  mismaFoto,
  pareceBolsa,
  volverAFoto,
} from "../../src/lib/punto-cambios-excel.ts";

test("la cadena de FV (5 descuentos) se guarda como GBP: 4 y el quinto como recargo negativo", () => {
  assert.deepEqual(cadenaAGuardar([19.6, 14, 27.2, 20, 20], []), { dtos: [19.6, 14, 27.2, 20], recs: [-20] });
  assert.deepEqual(cadenaAGuardar([31.3, 15, 20, 20], [3]), { dtos: [31.3, 15, 20, 20], recs: [3] });
  assert.equal(typeof cadenaAGuardar([1, 2, 3, 4, 5, 6, 7, 8], [1]), "string");
});

test("y se lee igual que la página: recargo negativo = descuento, descuento negativo = recargo", () => {
  assert.deepEqual(cadenaDe([19.6, 14, 27.2, 20], [-20]), { cadena: [19.6, 14, 27.2, 20, 20], recargos: [] });
  assert.deepEqual(cadenaDe([10, -5], [3, -4]), { cadena: [10, 4], recargos: [3, 5] });
  assert.deepEqual(cadenaDe(undefined, undefined), { cadena: [], recargos: [] });
});

test("el factor: cada descuento sobre el anterior", () => {
  // FV: 19,6 + 8 + 20 + 20 = 0,804 × 0,92 × 0,8 × 0,8
  assert.ok(Math.abs(factorDe([19.6, 8, 20, 20], []) - 0.804 * 0.92 * 0.64) < 1e-12);
  assert.ok(Math.abs(factorDe([10], [5]) - 0.945) < 1e-12);
});

test("un cambio limpio: solo lo que vino; lo que está mal se rechaza", () => {
  const c = limpiarCambioExcel({ cod: " 0100.18-D ", antes: { lista: 8727.17, lista1: 1, lista2: 2 }, despues: { lista: 9000.004, cadena: [31.3, 15, 0, 20, 20] } });
  assert.ok(typeof c === "object");
  if (typeof c === "object") {
    assert.equal(c.cod, "0100.18-D");
    assert.deepEqual(c.despues, { lista: 9000, cadena: [31.3, 15, 20, 20] });
  }
  assert.equal(typeof limpiarCambioExcel({ cod: "X", antes: {}, despues: {} }), "string");
  assert.equal(typeof limpiarCambioExcel({ cod: "X", antes: {}, despues: { lista: 0 } }), "string");
  assert.equal(typeof limpiarCambioExcel({ cod: "X", antes: {}, despues: { cadena: [100] } }), "string");
  assert.equal(typeof limpiarCambioExcel({ cod: "X", antes: {}, despues: { iva: 19 } }), "string");
  assert.equal(typeof limpiarCambioExcel({ cod: "X", antes: {}, despues: { tit: "  " } }), "string");
  assert.equal(typeof limpiarCambioExcel({ cod: "", antes: {}, despues: { lista: 5 } }), "string");
});

test("aplicar a un artículo: cambia lo que vino y deja el resto (recargos de verdad incluidos)", () => {
  const a = { cod: "A", tit: "X", lista: 100, dtos: [10, 5], recs: [3, -20], lista1: 200, lista2: 250, iva: 21, flete: 50 };
  const n = aplicarAlArticulo(a, { lista: 110, cadena: [19.6, 8, 20, 20, 20] });
  assert.ok(typeof n === "object");
  if (typeof n === "object") {
    assert.equal(n.lista, 110);
    assert.deepEqual(n.dtos, [19.6, 8, 20, 20]);
    assert.deepEqual(n.recs, [3, -20]);
    assert.equal(n.flete, 50);
    assert.equal(n.lista2, 250);
  }
  assert.equal(a.lista, 100);
});

test("la foto sirve para deshacer solo si nadie lo tocó después", () => {
  const a = { lista: 100, dtos: [10], recs: [], lista1: 200, lista2: 250, iva: 21, tit: "X", stockBA: 5 };
  const f = fotoDe(a);
  assert.ok(mismaFoto(f, fotoDe({ ...a, stockBA: 2 })));
  assert.ok(!mismaFoto(f, fotoDe({ ...a, lista2: 251 })));
  assert.ok(!mismaFoto(f, fotoDe({ ...a, dtos: [10, 5] })));
});

test("bolsas: FV por unidad y el sistema por bolsa de N", () => {
  assert.equal(pareceBolsa(4598.4, 919.68), 5);
  assert.equal(pareceBolsa(3856.21, 385.62), 10);
  assert.equal(pareceBolsa(1440.39, 1440.39), 0);
  assert.equal(pareceBolsa(110, 100), 0);
  // La lista subió un 10 %: sin el código no se reconoce; con "-D5", sí.
  assert.equal(pareceBolsa(4598.4, 1011.65), 0);
  assert.equal(pareceBolsa(4598.4, 1011.65, 5), 5);
  assert.equal(bolsaDelCodigo("0100/49.1-D5"), 5);
  assert.equal(bolsaDelCodigo("0451.16-D10"), 10);
  assert.equal(bolsaDelCodigo("0100.18-D"), 0);
  assert.equal(bolsaDelCodigo("0103/D7-CR"), 0);
});

test("las columnas de la lista del proveedor", () => {
  const c = limpiarColumnas({ fila: 5, cod: 0, precio: 2, descuentos: [4, 5, 6, 7, 8, 2, 4], conIva: false, titulos: ["Cod Art"] });
  assert.deepEqual(c, { fila: 5, cod: 0, precio: 2, descuentos: [4, 5, 6, 7, 8], conIva: false, titulos: ["Cod Art"] });
  assert.equal(limpiarColumnas({ fila: 0, cod: 0, precio: 2 }), null);
  assert.equal(limpiarColumnas({ fila: 1, cod: 2, precio: 2 }), null);
});

test("las columnas recordadas guardan la descripción (MALVAR, sin títulos: de ahí salen las cajas)", () => {
  // V.0.12.118: no se guardaba, y la próxima vez la caja no se dividía.
  const c = limpiarColumnas({ fila: 1, cod: 1, precio: 4, descr: 2, descuentos: [], conIva: false, titulos: ["", "ACOPLES INVENTADOS"] });
  assert.equal(c?.descr, 2);
  assert.equal(limpiarColumnas({ fila: 1, cod: 1, precio: 4, descr: 1 })?.descr, undefined, "la del código no es la descripción");
  assert.equal(limpiarColumnas({ fila: 1, cod: 1, precio: 4, descr: -1 })?.descr, undefined);
  assert.equal(limpiarColumnas({ fila: 1, cod: 1, precio: 4, descr: "2" })?.descr, undefined);
});

// V.0.11.282: cambios masivos desde Artículos (subrubro, flete, contado,
// "se compra de a" y cómo se vende), con deshacer.
test("los campos masivos se limpian: null o vacío lo saca", () => {
  const c = limpiarCambioExcel({ cod: "A1", antes: {}, despues: { subrubro: " ducha ", flete: 1500.555, contado: { pct: 5, dias: 60 }, bulto: 6, vende: { suelto: true, combo: false } } });
  assert.equal(typeof c, "object");
  if (typeof c === "string") return;
  assert.deepEqual(c.despues, { subrubro: "DUCHA", flete: 1500.56, contado: { pct: 5, dias: 60 }, bulto: 6, vende: { suelto: true, combo: false } });
  const s = limpiarCambioExcel({ cod: "A1", antes: {}, despues: { subrubro: "", flete: 0, contado: null, bulto: 1, vende: { suelto: true, combo: true } } });
  if (typeof s === "string") throw new Error(s);
  assert.deepEqual(s.despues, { subrubro: null, flete: null, contado: null, bulto: null, vende: null });
  assert.equal(typeof limpiarCambioExcel({ cod: "A1", antes: {}, despues: { contado: { pct: 100, dias: 60 } } }), "string");
  assert.equal(typeof limpiarCambioExcel({ cod: "A1", antes: {}, despues: { contado: { pct: 5, dias: 400 } } }), "string");
  assert.equal(typeof limpiarCambioExcel({ cod: "A1", antes: {}, despues: { bulto: 2.5 } }), "string");
  assert.equal(typeof limpiarCambioExcel({ cod: "A1", antes: {}, despues: { vende: { suelto: false, combo: false } } }), "string");
  const ch = limpiarCambioExcel({ cod: "A1", antes: {}, despues: { contado: { pct: 3, dias: 90, cheques: [30, 60, 90] } } });
  if (typeof ch === "string") throw new Error(ch);
  assert.deepEqual(ch.despues.contado, { pct: 3, dias: 90, cheques: [30, 60, 90] });
});

test("aplicar y deshacer los masivos: vuelve a como estaba", () => {
  const a = { cod: "A1", lista: 100, lista1: 125, lista2: 156.25, iva: 21, tit: "X", subrubro: "LAVATORIO", contado: { pct: 5, dias: 60 } };
  const n = aplicarAlArticulo(a, { subrubro: "DUCHA", flete: 900, contado: null, bulto: 6 });
  if (typeof n === "string") throw new Error(n);
  assert.equal(n.subrubro, "DUCHA");
  assert.equal((n as Record<string, unknown>).flete, 900);
  assert.equal("contado" in n, false);
  assert.equal((n as Record<string, unknown>).bulto, 6);
  const antes = fotoDe(a), despues = fotoDe(n);
  assert.equal(mismaFoto(antes, despues), false);
  // Solo cambia el subrubro: igual es un cambio.
  const m = aplicarAlArticulo(a, { subrubro: "DUCHA" });
  if (typeof m === "string") throw new Error(m);
  assert.equal(mismaFoto(fotoDe(a), fotoDe(m)), false);
  const v = volverAFoto(n, antes);
  assert.deepEqual(v, a);
});

test("una foto de antes (sin los masivos) igual se puede deshacer", () => {
  const vieja = { lista: 100, lista1: 125, lista2: 150, iva: 21, tit: "X" };
  const a = { cod: "A1", lista: 100, lista1: 125, lista2: 150, iva: 21, tit: "X", subrubro: "DUCHA", flete: 500 };
  assert.equal(mismaFoto(fotoDe(a), vieja), true);
  const v = volverAFoto(a, { lista: 90, lista1: 110, lista2: 140, iva: 21, tit: "X" });
  // Lo masivo queda como está: la foto vieja no lo traía.
  assert.equal(v.subrubro, "DUCHA");
  assert.equal(v.flete, 500);
  assert.equal(v.lista, 90);
});

// V.0.12.75 (Damián: "acá no me aparece para cambiar el rubro"): el rubro de
// Punto también se cambia en masa, con deshacer. Vacío lo saca (vuelve al
// que sale de GBP).
test("el rubro se cambia en masa y se deshace", () => {
  const c = limpiarCambioExcel({ cod: "A1", antes: {}, despues: { rubro: " tanques " } });
  if (typeof c === "string") throw new Error(c);
  assert.deepEqual(c.despues, { rubro: "TANQUES" });
  const s = limpiarCambioExcel({ cod: "A1", antes: {}, despues: { rubro: "" } });
  if (typeof s === "string") throw new Error(s);
  assert.deepEqual(s.despues, { rubro: null });
  const a = { cod: "A1", lista: 100, lista1: 125, lista2: 150, iva: 21, tit: "X", rubro: "VARIOS" };
  const n = aplicarAlArticulo(a, { rubro: "TANQUES" });
  if (typeof n === "string") throw new Error(n);
  assert.equal(n.rubro, "TANQUES");
  assert.equal(mismaFoto(fotoDe(a), fotoDe(n)), false);
  assert.equal(fotoDe(n).rubro, "TANQUES");
  assert.deepEqual(volverAFoto(n, fotoDe(a)), a);
  const sin = aplicarAlArticulo(a, { rubro: null });
  if (typeof sin === "string") throw new Error(sin);
  assert.equal("rubro" in sin, false);
});

// V.0.12.76 (Damián: "que permita los cambios masivos cambiar stock y stock
// mínimo"; "todos los ítems deberían aparecer en el Excel y subir los
// cambios"). El stock va en la foto solo si el cambio lo toca: si no, una
// venta trabaría el deshacer de un cambio de precios.
test("stock y stock mínimo: se limpian, se aplican y se deshacen", () => {
  const c = limpiarCambioExcel({ cod: "A1", antes: { lista: 0, lista1: 0, lista2: 0, stockBA: 2 }, despues: { stockBA: 5, minimo: { BA: 2, TS: 0 } } });
  if (typeof c === "string") throw new Error(c);
  assert.deepEqual(c.despues, { stockBA: 5, minimo: { BA: 2, TS: 0 } });
  assert.equal(c.antes.stockBA, 2);
  const m0 = limpiarCambioExcel({ cod: "A1", antes: {}, despues: { minimo: { BA: 0, TS: 0 }, stockTS: 0 } });
  if (typeof m0 === "string") throw new Error(m0);
  assert.deepEqual(m0.despues, { minimo: null, stockTS: 0 });
  // Entero, como lo guarda el servidor.
  assert.equal(typeof limpiarCambioExcel({ cod: "A1", antes: {}, despues: { stockTS: 0.5 } }), "string");
  assert.equal(typeof limpiarCambioExcel({ cod: "A1", antes: {}, despues: { stockBA: -1 } }), "string");
  assert.equal(typeof limpiarCambioExcel({ cod: "A1", antes: {}, despues: { stockTS: "x" } }), "string");
  assert.equal(typeof limpiarCambioExcel({ cod: "A1", antes: {}, despues: { minimo: { BA: 1.5, TS: 0 } } }), "string");

  const a = { cod: "A1", lista: 100, lista1: 125, lista2: 150, iva: 21, tit: "X", stockBA: 2, stockTS: 1, minimo: { BA: 1, TS: 1 } };
  const n = aplicarAlArticulo(a, { stockBA: 5, minimo: null });
  if (typeof n === "string") throw new Error(n);
  assert.equal(n.stockBA, 5);
  assert.equal(n.stockTS, 1);
  assert.equal("minimo" in n, false);
  const antes = fotoDe(a, true), despues = fotoDe(n, true);
  assert.equal(antes.stockBA, 2);
  assert.equal(mismaFoto(antes, despues), false);
  assert.deepEqual(volverAFoto(n, antes), a);
  // Una venta después: ya no es la misma foto (no se deshace a ciegas).
  assert.equal(mismaFoto(fotoDe({ ...n, stockBA: 4 }, true), despues), false);
  // Solo el mínimo: igual es un cambio.
  const mm = aplicarAlArticulo(a, { minimo: { BA: 3, TS: 1 } });
  if (typeof mm === "string") throw new Error(mm);
  assert.equal(mismaFoto(fotoDe(a), fotoDe(mm)), false);
  assert.deepEqual(volverAFoto(mm, fotoDe(a)), a);
  // Un cambio de precios: la foto no lleva el stock; una venta no lo traba
  // y deshacerlo no toca el stock.
  const p = aplicarAlArticulo(a, { lista1: 130 });
  if (typeof p === "string") throw new Error(p);
  assert.equal(fotoDe(p).stockBA, undefined);
  assert.equal(mismaFoto(fotoDe({ ...p, stockBA: 1 }), fotoDe(p)), true);
  assert.equal(volverAFoto({ ...p, stockBA: 1 }, fotoDe(a)).stockBA, 1);
});

test("una foto de antes del mínimo (x: 1) no toca el mínimo", () => {
  const vieja = { lista: 100, lista1: 125, lista2: 150, iva: 21, tit: "X", x: 1 as const };
  const a = { cod: "A1", lista: 100, lista1: 130, lista2: 150, iva: 21, tit: "X", minimo: { BA: 2, TS: 0 } };
  assert.equal(mismaFoto(fotoDe(a), { ...vieja, lista1: 130 }), true);
  assert.deepEqual(volverAFoto(a, vieja).minimo, { BA: 2, TS: 0 });
});

// V.0.12.96 (Damián: "la lista mayorista no se le puede setear un markup
// debreria tener para ponerlo"): el % mayorista también se cambia en masa,
// con deshacer. La foto pasa a x: 3 con el mayor; las de antes no lo tocan.
test("el markup mayorista se cambia en masa y se deshace", () => {
  const c = limpiarCambioExcel({ cod: "A1", antes: {}, despues: { mayor: { pct: 18, desde: 1 } } });
  if (typeof c === "string") throw new Error(c);
  assert.deepEqual(c.despues, { mayor: { pct: 18, desde: 1 } });
  const s = limpiarCambioExcel({ cod: "A1", antes: {}, despues: { mayor: null } });
  if (typeof s === "string") throw new Error(s);
  assert.deepEqual(s.despues, { mayor: null });
  for (const mal of [{ pct: -1, desde: 1 }, { pct: 1001, desde: 1 }, { pct: "x", desde: 1 }, { pct: 10, desde: 0 }, { pct: 10, desde: 1.5 }, "x"])
    assert.equal(typeof limpiarCambioExcel({ cod: "A1", antes: {}, despues: { mayor: mal } }), "string");

  const a = { cod: "A1", lista: 100, lista1: 125, lista2: 150, iva: 21, tit: "X", mayor: { pct: 15, desde: 10 } };
  const n = aplicarAlArticulo(a, { mayor: { pct: 18, desde: 10 } });
  if (typeof n === "string") throw new Error(n);
  assert.deepEqual(n.mayor, { pct: 18, desde: 10 });
  assert.equal(fotoDe(a).x, 3);
  assert.deepEqual(fotoDe(a).mayor, { pct: 15, desde: 10 });
  assert.equal(mismaFoto(fotoDe(a), fotoDe(n)), false);
  assert.deepEqual(volverAFoto(n, fotoDe(a)), a);
  // Uno que no tenía: al deshacer vuelve a no tener (usa el 12 % general).
  const sin = { cod: "A2", lista: 100, lista1: 125, lista2: 150, iva: 21, tit: "Y" };
  const m = aplicarAlArticulo(sin, { mayor: { pct: 20, desde: 1 } });
  if (typeof m === "string") throw new Error(m);
  assert.equal(mismaFoto(fotoDe(sin), fotoDe(m)), false);
  assert.deepEqual(volverAFoto(m, fotoDe(sin)), sin);
});

test("una foto de antes del mayorista (x: 2) no toca el mayorista", () => {
  const vieja = { lista: 100, lista1: 125, lista2: 150, iva: 21, tit: "X", x: 2 as const };
  const a = { cod: "A1", lista: 100, lista1: 125, lista2: 150, iva: 21, tit: "X", mayor: { pct: 18, desde: 1 } };
  assert.equal(mismaFoto(fotoDe(a), vieja), true);
  assert.deepEqual(volverAFoto(a, vieja).mayor, { pct: 18, desde: 1 });
});

// V.0.12.96 (Damián: "cambiar lista 2 de forma masiva, un porcentaje y que
// tome todos los articulos del sismtea"). En dólares la Lista 1 y la 2 se
// guardan con el dólar del import: un Excel no las puede poner tal cual, pero
// el markup masivo de la Lista 2 sale de la Lista 1 guardada (misma base).
test("en dólares: pasa el markup masivo de la Lista 2; lo demás de precio, no", () => {
  assert.equal(frenaPorDolares({ lista2: 150 }, "masivo"), false);
  assert.equal(frenaPorDolares({ lista2: 150 }, "excel"), true);
  assert.equal(frenaPorDolares({ lista2: 150 }, "proveedor"), true);
  assert.equal(frenaPorDolares({ lista1: 120, lista2: 150 }, "masivo"), true);
  assert.equal(frenaPorDolares({ lista2: 150, iva: 21 }, "masivo"), true);
  assert.equal(frenaPorDolares({ contado: null }, "masivo"), true);
  assert.equal(frenaPorDolares({ lista: 90 }, "masivo"), true);
  // Lo que no es precio no frena.
  assert.equal(frenaPorDolares({ subrubro: "DUCHA" }, "excel"), false);
  assert.equal(frenaPorDolares({ mayor: { pct: 18, desde: 1 } }, "masivo"), false);
});

// V.0.12.96 (revisión): un mayorista viejo con "desde" 0 la página lo toma
// como "sin uno propio". La foto lo guarda tal cual, así deshacer no le
// prende un mayorista propio que no tenía.
test("la foto guarda el «desde» del mayorista tal cual, aunque sea 0", () => {
  const a = { cod: "A1", lista: 100, lista1: 125, lista2: 150, iva: 21, tit: "X", mayor: { pct: 15, desde: 0 } };
  assert.deepEqual(fotoDe(a).mayor, { pct: 15, desde: 0 });
  const n = aplicarAlArticulo(a, { mayor: { pct: 20, desde: 1 } });
  if (typeof n === "string") throw new Error(n);
  assert.deepEqual(volverAFoto(n, fotoDe(a)).mayor, { pct: 15, desde: 0 });
});

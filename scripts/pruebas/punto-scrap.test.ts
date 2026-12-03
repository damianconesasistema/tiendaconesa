// node --test scripts/pruebas/punto-scrap.test.ts
// Scrap: lo roto o fallado, apartado para devolverlo al proveedor (V.0.12.39,
// docs/superpowers/specs/2026-12-03-scrap-devolucion-proveedor-design.md).
// Damián: "se descuente del stock de venta pero siga contando, ¿entendés?".
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type RenglonScrap,
  armarRemito,
  depsDelUsuario,
  enScrapPorArticulo,
  esComboPorCodigo,
  estadoDevolucion,
  limpiarNC,
  limpiarPedidoScrap,
  nroDevolucion,
  paraVender,
  permisosScrap,
  revisarPase,
} from "../../src/lib/punto-scrap-reglas.ts";

// V.0.12.41. Damián: "¿se muestra en los perfiles de cajero? lo del scrap
// debería". V.0.12.44: "pongas la flotante dentro de comprobantes sin que
// entren a proveedores y luego si gerencia o el que pueda ver proveedores ve
// todo lo que se cargó en scrap". Los perfiles de src/app/sistema/punto.ts
// (PERFILES_US).
test("el cajero pasa a scrap pero no ve el listado; lo ve el de Artículos o Proveedores", () => {
  const de = (l: string[] | null) => permisosScrap((id) => l === null || l.includes(id));
  const nada = { ve: false, pasa: false, saca: false, cambia: false, remitos: false, devuelve: false };
  assert.deepEqual(de(["venta", "comprobantes", "web", "clientes", "caja", "numeros", "cobrar", "despachar", "habilitarcc"]),
    { ...nada, pasa: true }, "el cajero solo pasa");
  assert.deepEqual(de(["venta", "comprobantes", "clientes"]), nada, "el vendedor no");
  assert.deepEqual(de(["comprobantes", "despachar"]), nada, "depósito no");
  const todo = { ve: true, pasa: true, saca: true, cambia: true, remitos: true, devuelve: true };
  assert.deepEqual(de(null), todo, "gerencia: todo");
  assert.deepEqual(de(["venta", "comprobantes", "clientes", "caja", "cobrar", "despachar", "productos", "proveedores"]), todo, "encargado: todo");
  assert.deepEqual(de(["productos"]), { ...todo, devuelve: false }, "Artículos: pasa, saca y ve los remitos, no los arma");
  assert.deepEqual(de(["proveedores"]), { ...todo, pasa: false, saca: false }, "Proveedores: arma los remitos, no pasa ni saca");
});

test("para vender: el total menos lo que está en scrap, nunca negativo", () => {
  assert.equal(paraVender(10, 2), 8);
  assert.equal(paraVender(1, 3), 0);
  assert.equal(paraVender(2.5, 0.5), 2);
  assert.equal(paraVender(Number.NaN, 1), 0);
  assert.equal(paraVender(4, 0), 4);
});

test("los depósitos de cada usuario salen de sus sucursales", () => {
  assert.deepEqual(depsDelUsuario(null), ["BA", "TS"]);
  assert.deepEqual(depsDelUsuario(["tsl"]), ["TS"]);
  assert.deepEqual(depsDelUsuario(["srl", "cnc"]), ["BA"]);
  assert.deepEqual(depsDelUsuario(["cnc", "tsl"]), ["BA", "TS"]);
  assert.deepEqual(depsDelUsuario([]), []);
});

test("el pedido de pasar a scrap, limpio", () => {
  const p = limpiarPedidoScrap({ idLocal: "sc-abc12345", cod: " 3480 ", dep: "TS", cant: "2", proveedor: "FV", motivo: " Vino  roto " });
  assert.ok(typeof p === "object", String(p));
  if (typeof p === "object") {
    assert.equal(p.cod, "3480");
    assert.equal(p.dep, "TS");
    assert.equal(p.cant, 2);
    assert.equal(p.proveedor, "FV");
    assert.equal(p.proveedorId, null);
    assert.equal(p.motivo, "Vino roto");
  }
  const base = { idLocal: "sc-abc12345", cod: "3480", dep: "BA", cant: 1, motivo: "Falla de fábrica" };
  assert.equal(typeof limpiarPedidoScrap(base), "object");
  for (const malo of [
    { ...base, dep: "XX" },
    { ...base, cant: 0 },
    { ...base, cant: -1 },
    { ...base, cant: "x" },
    { ...base, cod: "  " },
    { ...base, idLocal: "x" },
    { ...base, motivo: " " },
  ])
    assert.equal(typeof limpiarPedidoScrap(malo), "string", JSON.stringify(malo));
});

test("no se pasa más de lo que hay para vender en ese depósito", () => {
  const p = limpiarPedidoScrap({ idLocal: "sc-abc12345", cod: "3480", dep: "BA", cant: 2, motivo: "Vino roto" });
  assert.ok(typeof p === "object");
  if (typeof p !== "object") return;
  const art = { stockBA: 5, stockTS: 0 };
  assert.equal(revisarPase(p, art, 3), "");
  const de3 = revisarPase({ ...p, cant: 3 }, art, 3);
  assert.match(de3, /2 para vender/);
  assert.notEqual(revisarPase(p, null, 0), "");
  assert.notEqual(revisarPase(p, { ...art, combo: { piezas: [] } }, 0), "");
  assert.notEqual(revisarPase({ ...p, cant: 0.5 }, art, 0), "");
  assert.equal(revisarPase({ ...p, cant: 0.5 }, { ...art, fracciona: true }, 0), "");
  // El otro depósito no cuenta.
  assert.notEqual(revisarPase({ ...p, dep: "TS" }, art, 0), "");
});

const renglon = (x: Partial<RenglonScrap>): RenglonScrap => ({
  id: "r1",
  cod: "3480",
  tit: "Codo",
  fab: "",
  dep: "BA",
  cant: 1,
  proveedorId: "prv1",
  proveedor: "FV S.A.",
  motivo: "Vino roto",
  estado: "pendiente",
  usuario: "ana",
  creadoEn: "2026-12-03T12:00:00.000Z",
  devolucionId: null,
  resueltoEn: null,
  resueltoPor: null,
  ...x,
});

test("en scrap por artículo: solo lo pendiente, por depósito", () => {
  const r = enScrapPorArticulo([
    renglon({ cod: "A", dep: "BA", cant: 2 }),
    renglon({ cod: "A", dep: "BA", cant: 1 }),
    renglon({ cod: "A", dep: "TS", cant: 4 }),
    renglon({ cod: "A", dep: "BA", cant: 7, estado: "devuelto" }),
    renglon({ cod: "B", dep: "TS", cant: 1, estado: "sacado" }),
  ]);
  assert.deepEqual(r, { A: { BA: 3, TS: 4 } });
});

test("el remito: un proveedor, un depósito, la razón social de ese depósito", () => {
  const pend = [
    renglon({ id: "a" }),
    renglon({ id: "b", cod: "9", cant: 2 }),
    renglon({ id: "c", proveedorId: "prv2", proveedor: "Otro" }),
    renglon({ id: "d", dep: "TS" }),
    renglon({ id: "e", proveedorId: null, proveedor: "" }),
    renglon({ id: "f", estado: "devuelto" }),
  ];
  const ok = armarRemito(pend, ["a", "b"], "cnc");
  assert.ok(typeof ok === "object", String(ok));
  if (typeof ok === "object") {
    assert.equal(ok.dep, "BA");
    assert.equal(ok.proveedorId, "prv1");
    assert.equal(ok.renglones.length, 2);
  }
  assert.match(String(armarRemito(pend, ["a", "c"], "srl")), /proveedor/);
  assert.match(String(armarRemito(pend, ["a", "d"], "srl")), /depósito/);
  assert.equal(typeof armarRemito(pend, ["a", "f"], "srl"), "string");
  assert.equal(typeof armarRemito(pend, ["a", "zz"], "srl"), "string");
  assert.match(String(armarRemito(pend, ["e"], "srl")), /a definir/);
  assert.equal(typeof armarRemito(pend, ["a"], "tsl"), "string");
  assert.equal(typeof armarRemito(pend, [], "srl"), "string");
  assert.equal(typeof armarRemito(pend, ["a", "a"], "srl"), "object");
  // Sin id del proveedor, el mismo nombre alcanza.
  const sinId = [renglon({ id: "x", proveedorId: null, proveedor: "Juan" }), renglon({ id: "y", proveedorId: null, proveedor: "juan " })];
  assert.equal(typeof armarRemito(sinId, ["x", "y"], "srl"), "object");
});

test("la nota de crédito: con número, o resuelto sin ella con una nota", () => {
  assert.equal(typeof limpiarNC({ id: "d1", resolucion: "nc", numero: "", fecha: "2026-12-03" }), "string");
  assert.equal(typeof limpiarNC({ id: "d1", resolucion: "sin-nc", nota: "" }), "string");
  assert.equal(typeof limpiarNC({ id: "d1", resolucion: "otra", numero: "A 1" }), "string");
  assert.equal(typeof limpiarNC({ id: "d1", resolucion: "nc", numero: "A 0003-00012345", fecha: "3/12/2026" }), "string");
  const n = limpiarNC({ id: "d1", resolucion: "nc", numero: " A 0003-00012345 ", fecha: "2026-12-03", importe: "12.345,67" });
  assert.ok(typeof n === "object", String(n));
  if (typeof n === "object") {
    assert.equal(n.numero, "A 0003-00012345");
    assert.equal(n.importe, 12345.67);
  }
  const s = limpiarNC({ id: "d1", resolucion: "sin-nc", nota: "Repuso la unidad" });
  assert.ok(typeof s === "object", String(s));
  if (typeof s === "object") {
    assert.equal(s.numero, "");
    assert.equal(s.importe, null);
  }
});

test("el estado del remito y su número", () => {
  assert.equal(estadoDevolucion({ anuladoEn: null, resolucion: "" }), "esperando");
  assert.equal(estadoDevolucion({ anuladoEn: null, resolucion: "nc" }), "con-nc");
  assert.equal(estadoDevolucion({ anuladoEn: null, resolucion: "sin-nc" }), "sin-nc");
  assert.equal(estadoDevolucion({ anuladoEn: "2026-12-03T12:00:00.000Z", resolucion: "nc" }), "anulado");
  assert.equal(nroDevolucion(12), "RD-00000012");
  assert.equal(nroDevolucion(1), "RD-00000001");
});

// Revisión final: un código de GBP con «+» cuyas piezas están en Artículos se
// mueve como combo (moverStockEnTx le descuenta a las piezas). No pasa a scrap.
test("un código con + cuyas piezas existen es un combo y no pasa a scrap", () => {
  const hay = new Set(["3480", "3641"]);
  const existe = (c: string) => hay.has(c);
  assert.equal(esComboPorCodigo("3480+3641", existe), true);
  assert.equal(esComboPorCodigo(" 3480 + 3641 ", existe), true);
  assert.equal(esComboPorCodigo("3480+9999", existe), false, "si falta una pieza, es un artículo común");
  assert.equal(esComboPorCodigo("3480", existe), false);
  assert.equal(esComboPorCodigo("3480+", existe), false, "una sola pieza no es combo");
  const p = limpiarPedidoScrap({ idLocal: "sc-abc12345", cod: "3480+3641", dep: "BA", cant: 1, motivo: "Vino roto" });
  assert.ok(typeof p === "object");
  if (typeof p !== "object") return;
  assert.match(revisarPase(p, { stockBA: 5, stockTS: 0 }, 0, true), /combo/);
  assert.equal(revisarPase(p, { stockBA: 5, stockTS: 0 }, 0, false), "");
});

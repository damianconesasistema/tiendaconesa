// node --test scripts/pruebas/punto-scrap.test.ts
// Scrap: lo roto o fallado, apartado para devolverlo al proveedor (V.0.12.39,
// docs/superpowers/specs/2026-12-03-scrap-devolucion-proveedor-design.md).
// Damián: "se descuente del stock de venta pero siga contando, ¿entendés?".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AREAS_PUNTO, leerPunto, puedePunto } from "../../src/lib/punto-permisos.ts";
import {
  type RenglonScrap,
  armarRemito,
  cambioDeArticulo,
  depsDelUsuario,
  enScrapPorArticulo,
  esComboPorCodigo,
  estadoDevolucion,
  faltaParaScrap,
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
  const nada = { ve: false, pasa: false, saca: false, cambia: false, articulo: false, suma: false, remitos: false, arma: false, devuelve: false };
  assert.deepEqual(de(["venta", "comprobantes", "web", "clientes", "caja", "numeros", "cobrar", "despachar", "habilitarcc"]),
    { ...nada, pasa: true }, "el cajero solo pasa");
  assert.deepEqual(de(["venta", "comprobantes", "clientes"]), nada, "el vendedor no");
  assert.deepEqual(de(["comprobantes", "despachar"]), nada, "depósito no");
  const todo = { ve: true, pasa: true, saca: true, cambia: true, articulo: true, suma: true, remitos: true, arma: true, devuelve: true };
  assert.deepEqual(de(null), todo, "gerencia: todo");
  assert.deepEqual(de(["venta", "comprobantes", "clientes", "caja", "cobrar", "despachar", "productos", "proveedores"]), { ...todo, articulo: false, suma: false }, "encargado: todo menos cambiar el artículo");
  assert.deepEqual(de(["productos"]), { ...todo, articulo: false, suma: false, arma: false, devuelve: false }, "Artículos: pasa, saca y ve los remitos, no los arma");
  assert.deepEqual(de(["proveedores"]), { ...todo, articulo: false, suma: false, pasa: false, saca: false }, "Proveedores: arma los remitos, no pasa ni saca");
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

/* V.0.12.143: Damián, 24/12/2026: "como hago para cambiar el articulo esta mal
   hace que se pueda desde gerencia modificar el articulo". */
const EN_SCRAP = { cod: "1111", tit: "BIDET INVENTADO 1 AG", fab: "B1", dep: "BA" as const, cant: 1 };
const OTRO = { cod: "2222", tit: "BIDET INVENTADO 3 AG", fab: "B3", stockBA: 2, stockTS: 0 };
const HOY = new Date("2026-12-24T13:30:00.000Z");
test("cambiar el artículo es de Gerencia, y solo si ve el scrap", () => {
  const de = (l: string[]) => permisosScrap((id) => l.includes(id)).articulo;
  assert.equal(de(["gerencia", "proveedores"]), true);
  assert.equal(de(["gerencia", "productos"]), true);
  assert.equal(de(["productos", "proveedores", "caja"]), false, "sin Gerencia, no");
  assert.equal(de(["gerencia"]), false, "sin Artículos ni Proveedores no ve la lista");
});
test("el scrap pasa al otro artículo y queda anotado cuál era, quién y cuándo", () => {
  assert.deepEqual(cambioDeArticulo(EN_SCRAP, OTRO, 0, false, "ana", HOY),
    { cod: "2222", tit: "BIDET INVENTADO 3 AG", fab: "B3", antes: "1111 · BIDET INVENTADO 1 AG", cambioPor: "ana", cambioEn: HOY });
});
test("no se cambia por uno que no tiene esa cantidad para vender en ese depósito", () => {
  assert.match(String(cambioDeArticulo({ ...EN_SCRAP, cant: 3 }, OTRO, 0, false, "ana", HOY)), /hay 2 para vender/);
  assert.match(String(cambioDeArticulo(EN_SCRAP, OTRO, 2, false, "ana", HOY)), /2 ya están en scrap/);
  assert.match(String(cambioDeArticulo({ ...EN_SCRAP, dep: "TS" }, OTRO, 0, false, "ana", HOY)), /En Córdoba no hay stock/);
});
test("tampoco por un combo, por uno que no está ni por el mismo", () => {
  assert.match(String(cambioDeArticulo(EN_SCRAP, { ...OTRO, combo: { piezas: [] } }, 0, false, "ana", HOY)), /combo/);
  assert.match(String(cambioDeArticulo(EN_SCRAP, { ...OTRO, cod: "1+2" }, 0, true, "ana", HOY)), /combo/);
  assert.match(String(cambioDeArticulo(EN_SCRAP, null, 0, false, "ana", HOY)), /ya no está en Artículos/);
  assert.match(String(cambioDeArticulo(EN_SCRAP, { ...OTRO, cod: "1111" }, 0, false, "ana", HOY)), /es el mismo/);
});

/* V.0.12.144: Damián, 24/12/2026: "me tira que no hay en stock el articulo esta
   bien por que se saco de la venta pero ese que queda o quedaba era el roto". */
test("lo que falta sumar al stock para que la unidad rota entre en scrap", () => {
  assert.equal(faltaParaScrap({ dep: "BA", cant: 1 }, { stockBA: 0, stockTS: 9 }, 0), 1, "no figura ninguna");
  assert.equal(faltaParaScrap({ dep: "BA", cant: 3 }, { stockBA: 2, stockTS: 0 }, 0), 1, "faltan solo las que no figuran");
  assert.equal(faltaParaScrap({ dep: "BA", cant: 1 }, { stockBA: 2, stockTS: 0 }, 2), 1, "las que hay ya están en scrap");
  assert.equal(faltaParaScrap({ dep: "BA", cant: 1 }, { stockBA: 2, stockTS: 0 }, 0), 0, "alcanza: no se suma nada");
  assert.equal(faltaParaScrap({ dep: "TS", cant: 1 }, { stockBA: 5, stockTS: -2 }, 0), 1, "un negativo no se tapa: suma solo la unidad que está");
});
test("con la unidad sumada, para vender queda igual que antes", () => {
  for (const [total, scrap, cant] of [[0, 0, 1], [2, 0, 3], [2, 2, 1]]) {
    const falta = faltaParaScrap({ dep: "BA", cant }, { stockBA: total, stockTS: 0 }, scrap);
    assert.equal(paraVender(total + falta, scrap + cant), 0);
  }
});
test("Gerencia puede elegir uno sin stock si dice que la unidad está; un combo, nunca", () => {
  const sin = { ...OTRO, stockBA: 0 };
  assert.match(String(cambioDeArticulo(EN_SCRAP, sin, 0, false, "ana", HOY)), /no hay stock/, "sin decirlo, no");
  const r = cambioDeArticulo(EN_SCRAP, sin, 0, false, "ana", HOY, true);
  assert.equal(typeof r === "object" && r.cod, "2222");
  assert.match(String(cambioDeArticulo(EN_SCRAP, { ...sin, combo: { piezas: [] } }, 0, false, "ana", HOY, true)), /combo/);
  assert.match(String(cambioDeArticulo({ ...EN_SCRAP, cant: 0.5 }, sin, 0, false, "ana", HOY, true)), /fraccionado/);
});

/* V.0.12.145: Damián, 24/12/2026: "la parte de scrap en proveedores ponemelo
   como opcion para que vean solo esa parte no todo el resto". */
test("el permiso Scrap solo: ve la lista, pasa, corrige proveedor o motivo y arma el remito; no saca, no anula ni anota la nota de crédito", () => {
  const de = (l: string[]) => permisosScrap((id) => l.includes(id));
  const solo = { ve: true, pasa: true, saca: false, cambia: true, articulo: false, suma: false, remitos: true, arma: true, devuelve: false };
  assert.deepEqual(de(["scrap"]), solo);
  assert.deepEqual(de(["venta", "comprobantes", "caja", "scrap"]), solo, "un cajero con Scrap");
  assert.deepEqual(de(["scrap", "proveedores", "productos"]), de(["proveedores", "productos"]), "al encargado no le cambia nada");
  assert.equal(de(["scrap", "gerencia"]).articulo, true);
});
test("Scrap es un permiso aparte: nadie lo gana solo, y el que tiene todo lo tiene", () => {
  assert.ok(AREAS_PUNTO.some((a) => a.id === "scrap" && a.nombre === "Scrap"));
  assert.deepEqual(leerPunto("venta,scrap"), ["venta", "scrap"]);
  assert.equal(puedePunto(leerPunto("venta,caja"), "scrap"), false);
  assert.equal(puedePunto(leerPunto(null), "scrap"), true);
});
test("en la pantalla, con Scrap se abre Proveedores pero solo esa tarjeta", () => {
  const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
  const a = fuente.indexOf("/* [vistas:ini]"), b = fuente.indexOf("/* [vistas:fin]");
  assert.ok(a > 0 && b > a, "falta el bloque [vistas]");
  const con = (l: string[]) =>
    new Function("puede", "esAdminUsuarios", "emAcceso", fuente.slice(a, b) + "\nreturn { vistaPermitida, soloScrap };")(
      (id: string) => l.includes(id), () => false, () => "",
    ) as { vistaPermitida: (v: string) => boolean; soloScrap: () => boolean };
  const que = (l: string[]) => [con(l).vistaPermitida("proveedores"), con(l).soloScrap(), con(l).vistaPermitida("listas")];
  assert.deepEqual(que(["venta", "scrap"]), [true, true, false]);
  assert.deepEqual(que(["proveedores", "scrap"]), [true, false, false], "con Proveedores se ve todo");
  assert.deepEqual(que(["proveedores"]), [true, false, false]);
  assert.deepEqual(que(["venta", "caja"]), [false, false, false]);
});

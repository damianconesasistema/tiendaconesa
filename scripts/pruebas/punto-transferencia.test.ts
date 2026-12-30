// node --test scripts/pruebas/punto-transferencia.test.ts
// Envíos de Buenos Aires a Córdoba (docs/superpowers/specs/
// 2026-12-12-transferencia-design.md). Damián: "es cuando se pasa mercadería
// de buenos aires a cordoba", "internamente al valor de costo mas iva". Baja
// Buenos Aires al enviar, sube Córdoba al recibir, y lo que falta queda a la
// vista. Datos inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type Mov,
  type Movido,
  type Pieza,
  type Resolucion,
  alAnular,
  armarRenglones,
  depositoDe,
  elegirPar,
  mismoDeposito,
  enCaminoPorArticulo,
  estadoDe,
  faltaDe,
  faltaTotal,
  limpiarEnvio,
  patenteProlija,
  patentesUsadas,
  quienesRetiran,
  limpiarLlegada,
  limpiarResolucion,
  mismoPedido,
  movimientos,
  numeroTR,
  permisosEnvio,
  porQueNoRecibe,
  recibir,
  resolver,
  totalDe,
  unidadesDe,
} from "../../src/lib/punto-transferencia-reglas.ts";
import { ACCIONES_PUNTO, permisosEfectivos, puedePunto } from "../../src/lib/punto-permisos.ts";

const ANA = { usuario: "ana", nombre: "Ana" };
const AHORA = "2026-12-12T12:00:00.000Z";
const ARTS: Record<string, { tit: string; fab: string; fracciona: boolean }> = {
  A: { tit: "Canilla", fab: "F-A", fracciona: false },
  B: { tit: "Caño", fab: "", fracciona: true },
  C: { tit: "Combo baño", fab: "", fracciona: false },
};
const art = (c: string) => ARTS[c] ?? null;
const piezas = (c: string): Pieza[] | undefined => (c === "C" ? [{ cod: "A", cant: 2 }, { cod: "B", cant: 1 }] : undefined);
const pedido = (renglones: unknown[], mas: Record<string, unknown> = {}) => ({ idLocal: "envio-0001", llevaId: "usuario-beto", renglones, ...mas });
function ok<T>(x: T | string): T {
  if (typeof x === "string") assert.fail(x);
  return x as T;
}
const armar = (renglones: unknown[]) => ok(armarRenglones(ok(limpiarEnvio(pedido(renglones))).renglones, art, piezas));
const envio = (renglones: unknown[]): Movido => ({ renglones: armar(renglones), recibido: null, resoluciones: [], anulado: false });

test("el pedido: quién lo lleva es obligatorio y los datos quedan prolijos", () => {
  assert.match(String(limpiarEnvio(pedido([{ cod: "A", cant: 1, costo: 10 }], { llevaId: "  " }))), /elegí quién la retira/i);
  assert.match(String(limpiarEnvio(pedido([{ cod: "A", cant: 1 }], { idLocal: "x" }))), /recargá/i);
  assert.match(String(limpiarEnvio(pedido([]))), /al menos un artículo/i);
  const p = ok(limpiarEnvio(pedido([{ cod: " A ", cant: "2", costo: 100.456 }, { cod: "A", cant: 1, costo: 100.456 }, { cod: "B", cant: "0,5", costo: -3 }],
    { patente: " ab 123 cd ", nota: "<b>con  cuidado</b>" })));
  assert.equal(p.patente, "AB 123 CD");
  assert.equal(p.nota, "bcon cuidado/b");
  assert.deepEqual(p.renglones, [{ cod: "A", cant: 3, costo: 100.46 }, { cod: "B", cant: 0.5, costo: 0 }]);
});

// V.0.12.201. Damián, 30/12/2026: "en quién retira, ¿me podés poner los
// usuarios del sistema? que sea solo interno esto".
test("quién la retira es un usuario del sistema: un nombre escrito a mano ya no pasa", () => {
  const p = ok(limpiarEnvio(pedido([{ cod: "A", cant: 1 }])));
  assert.equal(p.llevaId, "usuario-beto");
  const vieja = String(limpiarEnvio(pedido([{ cod: "A", cant: 1 }], { llevaId: undefined, lleva: "Beto Inventado" })));
  assert.match(vieja, /recargá/i, "una página abierta de antes");
  assert.match(String(limpiarEnvio(pedido([{ cod: "A", cant: 1 }], { llevaId: "Beto Inventado" }))), /elegí quién la retira/i);
});

test("la lista de quién la retira: por nombre, y dos iguales se distinguen por su usuario", () => {
  const l = quienesRetiran([
    { id: "3", username: "zoe", nombre: "Zoe Falsa" }, { id: "1", username: "beto", nombre: "Beto Inventado" }, { id: "4", username: "angel", nombre: "Ángel <b>Falso</b>" },
    { id: "2", username: "beto2", nombre: "beto  inventado" }, { id: "5", username: "sinnombre", nombre: " " },
  ]);
  assert.deepEqual(l, [
    { id: "4", nombre: "Ángel bFalso/b" }, { id: "1", nombre: "Beto Inventado (beto)" }, { id: "2", nombre: "beto inventado (beto2)" },
    { id: "5", nombre: "sinnombre" }, { id: "3", nombre: "Zoe Falsa" },
  ]);
});

test("la patente queda siempre escrita igual", () => {
  for (const x of ["ab123cd", " AB 123 CD ", "ab-123-cd", "A.B.123.C.D"]) assert.equal(patenteProlija(x), "AB 123 CD", x);
  assert.equal(patenteProlija("abc123"), "ABC 123");
  assert.equal(patenteProlija("a123bcd"), "A 123 BCD", "moto nueva");
  assert.equal(patenteProlija("123 abc"), "123 ABC", "moto de antes");
  assert.equal(patenteProlija("camión 2"), "CAMIÓN 2", "lo que no parece patente queda como lo escribieron");
  for (const x of ["", "  ", "-", null, 7]) assert.equal(patenteProlija(x), "");
  assert.equal(ok(limpiarEnvio(pedido([{ cod: "A", cant: 1 }], { patente: "ab123cd" }))).patente, "AB 123 CD");
});

test("las patentes ya cargadas: una vez cada una, en orden", () => {
  assert.deepEqual(patentesUsadas(["ZZ 999 ZZ", "ab123cd", "AB 123 CD", "", "AB-123-CD", "abc 123"]), ["AB 123 CD", "ABC 123", "ZZ 999 ZZ"]);
});

test("una cantidad que no se entiende o demasiados renglones: avisa, no los saltea", () => {
  assert.match(String(limpiarEnvio(pedido([{ cod: "A", cant: 1 }, { cod: "B", cant: "dos" }]))), /cantidad de B/);
  assert.match(String(limpiarEnvio(pedido([{ cod: "A", cant: 0 }]))), /cantidad de A/);
  const muchos = Array.from({ length: 201 }, (_, i) => ({ cod: "X" + i, cant: 1 }));
  assert.match(String(limpiarEnvio(pedido(muchos))), /200/);
});

test("los renglones: el artículo tiene que estar y solo se fracciona lo que se puede", () => {
  const rs = (x: unknown[]) => armarRenglones(ok(limpiarEnvio(pedido(x))).renglones, art, piezas);
  assert.match(String(rs([{ cod: "ZZ", cant: 1 }])), /ZZ/);
  assert.match(String(rs([{ cod: "A", cant: 1.5 }])), /enteras/);
  assert.deepEqual(rs([{ cod: "B", cant: 1.5, costo: 200 }]), [{ cod: "B", fab: "", tit: "Caño", cant: 1.5, costo: 200, fr: true }]);
  assert.deepEqual(rs([{ cod: "C", cant: 3, costo: 900 }]), [
    { cod: "C", fab: "", tit: "Combo baño", cant: 3, costo: 900, piezas: [{ cod: "A", cant: 2 }, { cod: "B", cant: 1 }] },
  ]);
});

test("unidades y total al costo con IVA", () => {
  const rs = armar([{ cod: "A", cant: 3, costo: 100.1 }, { cod: "B", cant: 0.5, costo: 33.33 }]);
  assert.equal(unidadesDe(rs), 3.5);
  assert.equal(totalDe(rs), 316.97);
});

test("un combo mueve las piezas que tenía al salir, aunque después cambie", () => {
  const rs = armar([{ cod: "C", cant: 3 }, { cod: "A", cant: 1 }]);
  assert.deepEqual(movimientos(rs, [3, 1], -1), [{ cod: "A", cant: -7 }, { cod: "B", cant: -3 }]);
});

test("llegó todo, o llegó distinto", () => {
  const rs = armar([{ cod: "A", cant: 3 }, { cod: "B", cant: 2 }]);
  assert.deepEqual(recibir(rs, { todo: true, llego: [] }), [3, 2]);
  assert.deepEqual(recibir(rs, { todo: false, llego: [{ i: 0, cant: 2 }, { i: 1, cant: 1.5 }] }), [2, 1.5]);
  assert.match(String(recibir(rs, { todo: false, llego: [{ i: 0, cant: 4 }, { i: 1, cant: 2 }] })), /salieron 3/);
  assert.match(String(recibir(rs, { todo: false, llego: [{ i: 0, cant: 3 }] })), /Caño/);
  assert.match(String(recibir(rs, { todo: false, llego: [{ i: 0, cant: 2.5 }, { i: 1, cant: 2 }] })), /enteras/);
  const nada = ok(recibir(rs, { todo: false, llego: [{ i: 0, cant: 0 }, { i: 1, cant: 0 }] }));
  assert.equal(estadoDe({ renglones: rs, recibido: nada, resoluciones: [], anulado: false }), "faltante");
});

test("lo que llegó se lee bien: coma, cero, y lo que no se entiende se avisa", () => {
  assert.deepEqual(limpiarLlegada({ id: "env1", todo: true }), { id: "env1", todo: true, llego: [] });
  assert.deepEqual(limpiarLlegada({ id: "env1", llego: [{ i: 0, cant: "1,5" }, { i: 1, cant: 0 }] }), { id: "env1", todo: false, llego: [{ i: 0, cant: 1.5 }, { i: 1, cant: 0 }] });
  assert.match(String(limpiarLlegada({ id: "env1", llego: [{ i: 0, cant: "x" }] })), /cantidad/);
  assert.equal(typeof limpiarLlegada({ llego: [] }), "string");
});

test("los estados", () => {
  const e = envio([{ cod: "A", cant: 3 }]);
  assert.equal(estadoDe(e), "camino");
  assert.equal(faltaTotal(e), 0, "en camino todavía no falta nada");
  assert.equal(estadoDe({ ...e, recibido: [3] }), "recibido");
  assert.equal(estadoDe({ ...e, recibido: [1] }), "faltante");
  assert.equal(estadoDe({ ...e, recibido: [1], anulado: true }), "anulado");
});

const res = (o: Record<string, unknown>) => ok(limpiarResolucion({ id: "env1", idLocal: "resol-" + String(o.n ?? "0001"), i: 0, ...o }));

test("el faltante se resuelve de a partes", () => {
  const e: Movido = { ...envio([{ cod: "A", cant: 5 }]), recibido: [2] };
  assert.equal(faltaDe(e, 0), 3);
  const r1 = ok(resolver(e, res({ n: "0001", cant: 1, que: "llego" }), ANA, AHORA));
  assert.deepEqual([r1.lado, r1.movs], ["destino", [{ cod: "A", cant: 1 }]]);
  e.resoluciones.push(r1.resolucion);
  assert.equal(faltaDe(e, 0), 2);
  const otra = ok(resolver(e, res({ n: "0001", cant: 1, que: "llego" }), ANA, AHORA));
  assert.deepEqual([otra.repetido, otra.movs], [true, []], "el doble toque no suma otra vez");
  assert.match(String(resolver(e, res({ n: "0002", cant: 3, que: "vuelve" }), ANA, AHORA)), /faltan 2/);
  const r2 = ok(resolver(e, res({ n: "0003", cant: 2, que: "perdido", motivo: "se rompieron" }), ANA, AHORA));
  assert.deepEqual([r2.lado, r2.movs], [null, []], "lo perdido no vuelve a ningún stock");
  e.resoluciones.push(r2.resolucion);
  assert.equal(estadoDe(e), "recibido");
  assert.match(String(resolver(e, res({ n: "0004", cant: 1, que: "llego" }), ANA, AHORA)), /no falta/i);
});

test("lo que vuelve sube donde salió, y lo perdido pide el motivo", () => {
  const e: Movido = { ...envio([{ cod: "C", cant: 2 }]), recibido: [1] };
  const r = ok(resolver(e, res({ cant: 1, que: "vuelve" }), ANA, AHORA));
  assert.deepEqual([r.lado, r.movs], ["origen", [{ cod: "A", cant: 2 }, { cod: "B", cant: 1 }]]);
  assert.match(String(limpiarResolucion({ id: "env1", idLocal: "resol-0009", i: 0, cant: 1, que: "perdido", motivo: " " })), /qué pasó/i);
  assert.equal(typeof limpiarResolucion({ id: "env1", idLocal: "resol-0009", i: 0, cant: 1, que: "regalado" }), "string");
});

test("no se resuelve lo que está en camino ni lo anulado", () => {
  const e = envio([{ cod: "A", cant: 5 }]);
  assert.match(String(resolver(e, res({ cant: 1, que: "llego" }), ANA, AHORA)), /todavía no se recibió/);
  assert.match(String(resolver({ ...e, recibido: [1], anulado: true }, res({ cant: 1, que: "llego" }), ANA, AHORA)), /anulado/);
});

test("anular deja los dos depósitos como estaban antes del envío, en cualquier momento", () => {
  const rs = [{ cod: "A", cant: 5 }, { cod: "C", cant: 4 }, { cod: "B", cant: 1.5 }];
  const casos: { nombre: string; recibido: number[] | null; resuelve: [number, number, string][] }[] = [
    { nombre: "en camino", recibido: null, resuelve: [] },
    { nombre: "recibido", recibido: [5, 4, 1.5], resuelve: [] },
    { nombre: "con faltante", recibido: [3, 1, 0], resuelve: [] },
    { nombre: "faltante resuelto a medias", recibido: [3, 1, 0], resuelve: [[0, 1, "llego"], [1, 1, "vuelve"], [1, 1, "perdido"], [2, 0.5, "vuelve"]] },
  ];
  for (const c of casos) {
    const e: Movido = { ...envio(rs), recibido: c.recibido };
    const saldo = { origen: new Map<string, number>(), destino: new Map<string, number>() };
    const mover = (dep: "origen" | "destino", movs: Mov[]) => {
      for (const m of movs) saldo[dep].set(m.cod, Math.round(((saldo[dep].get(m.cod) ?? 0) + m.cant) * 1000) / 1000);
    };
    mover("origen", movimientos(e.renglones, e.renglones.map((r) => r.cant), -1));
    if (e.recibido) mover("destino", movimientos(e.renglones, e.recibido));
    c.resuelve.forEach(([i, cant, que], n) => {
      const r = ok(resolver(e, res({ n: "100" + n, i, cant, que, motivo: "x" }), ANA, AHORA));
      if (r.lado) mover(r.lado, r.movs);
      e.resoluciones.push(r.resolucion as Resolucion);
    });
    const v = alAnular(e);
    mover("origen", v.origen);
    mover("destino", v.destino);
    for (const dep of ["origen", "destino"] as const) for (const [cod, n] of saldo[dep]) assert.equal(n, 0, `${c.nombre}: ${cod} en ${dep}`);
  }
});

test("lo que está en camino de cada artículo, por piezas", () => {
  const base = { creadoEn: AHORA, para: "tsl" };
  const por = enCaminoPorArticulo([
    { ...envio([{ cod: "C", cant: 2 }, { cod: "A", cant: 1 }]), numero: 8, ...base },
    { ...envio([{ cod: "A", cant: 4 }]), numero: 9, ...base },
    { ...envio([{ cod: "A", cant: 50 }]), recibido: [10], numero: 7, ...base },
    { ...envio([{ cod: "A", cant: 50 }]), anulado: true, numero: 6, ...base },
    { ...envio([{ cod: "B", cant: 3 }]), numero: 10, ...base, para: "cnc" },
  ]);
  assert.deepEqual({ ...por }, {
    A: { BA: 0, TS: 9, de: [{ numero: 8, en: AHORA, cant: 5, para: "tsl" }, { numero: 9, en: AHORA, cant: 4, para: "tsl" }] },
    B: { BA: 3, TS: 2, de: [{ numero: 8, en: AHORA, cant: 2, para: "tsl" }, { numero: 10, en: AHORA, cant: 3, para: "cnc" }] },
  });
  assert.equal(Object.getPrototypeOf(por), null, "un código que se llame como algo de JavaScript no rompe nada");
});

test("si se reenvía con otra cosa, se nota", () => {
  const p = ok(limpiarEnvio(pedido([{ cod: "A", cant: 2, costo: 5 }, { cod: "B", cant: 1 }])));
  const rs = ok(armarRenglones(p.renglones, art, piezas));
  assert.equal(mismoPedido(rs, p.renglones), true);
  assert.equal(mismoPedido(rs, p.renglones.slice(0, 1)), false);
  assert.equal(mismoPedido(rs, [{ ...p.renglones[0], cant: 9 }, p.renglones[1]]), false);
});

test("el permiso: lo tiene el que tiene todo; al resto hay que tildárselo", () => {
  assert.ok(ACCIONES_PUNTO.some((a) => a.id === "envios" && a.nombre === "Retiros de mercadería"));
  assert.ok(permisosEfectivos(null).includes("envios"));
  assert.equal(puedePunto(["comprobantes", "despachar"], "envios"), false);
  assert.ok(puedePunto(["comprobantes", "envios"], "envios"));
});

test("el número y los permisos", () => {
  assert.equal(numeroTR(7), "TR-00000007");
  assert.deepEqual(permisosEnvio((x) => x === "envios", false), { envia: true, anulaRecibido: false });
  assert.deepEqual(permisosEnvio(() => true, true), { envia: true, anulaRecibido: true });
  assert.deepEqual(permisosEnvio(() => false, true), { envia: false, anulaRecibido: false });
});

// Damián, 29/12/2026: "el movimiento de mercadería tiene que ser entre las
// tres sucursales", "se anota a la sucursal de donde se retira y se pone la que
// se lleva la mercadería".
test("de cuál sale y cuál se la lleva: cualquiera de las tres, y nunca la misma", () => {
  for (const s of [null, ["srl", "cnc", "tsl"], []])
    for (const de of ["srl", "cnc", "tsl"])
      for (const para of ["srl", "cnc", "tsl"]) {
        const r = elegirPar(de, para, s);
        if (de === para) assert.match((r as { error: string }).error, /la misma/i);
        else assert.deepEqual(r, { de, para });
      }
  assert.match((elegirPar("", "tsl", null) as { error: string }).error, /de dónde sale/i);
  assert.match((elegirPar("tsl", "", null) as { error: string }).error, /quién se la lleva/i);
  assert.match((elegirPar("otra", "tsl", null) as { error: string }).error, /de dónde sale/i);
  assert.deepEqual(elegirPar("cnc", "", null), { de: "cnc", para: "tsl" }, "una página de antes no manda para quién: era Traslasierra");
});

test("el que tiene algunas sucursales anota solo donde está una de las suyas", () => {
  assert.deepEqual(elegirPar("cnc", "tsl", ["cnc"]), { de: "cnc", para: "tsl" });
  assert.deepEqual(elegirPar("tsl", "cnc", ["cnc"]), { de: "tsl", para: "cnc" });
  assert.match((elegirPar("srl", "tsl", ["cnc"]) as { error: string }).error, /tu usuario/i);
  assert.deepEqual(elegirPar("srl", "tsl", ["tsl"]), { de: "srl", para: "tsl" });
});

test("CONESA SRL y SANITARIOS CNC comparten el depósito: entre ellas no se mueve stock", () => {
  assert.deepEqual(["srl", "cnc", "tsl"].map(depositoDe), ["BA", "BA", "TS"]);
  assert.equal(mismoDeposito("srl", "cnc"), true);
  assert.equal(mismoDeposito("tsl", "cnc"), false);
});

test("el pedido dice de dónde y para quién", () => {
  const p = ok(limpiarEnvio(pedido([{ cod: "A", cant: 1 }], { de: "tsl", para: "cnc" })));
  assert.deepEqual([p.de, p.para], ["tsl", "cnc"]);
  const viejo = ok(limpiarEnvio(pedido([{ cod: "A", cant: 1 }])));
  assert.deepEqual([viejo.de, viejo.para], ["", ""]);
});

test("la llegada la confirma la sucursal que recibe", () => {
  assert.equal(porQueNoRecibe("cnc", null), null, "sin sucursales fijas, cualquiera");
  assert.equal(porQueNoRecibe("cnc", []), null);
  assert.equal(porQueNoRecibe("cnc", ["srl", "cnc"]), null);
  assert.match(porQueNoRecibe("cnc", ["tsl"]) ?? "", /SANITARIOS CNC/);
});

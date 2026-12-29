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
  elegirEmisora,
  emisorasDe,
  enCaminoPorArticulo,
  estadoDe,
  faltaDe,
  faltaTotal,
  limpiarEnvio,
  limpiarLlegada,
  limpiarResolucion,
  mismoPedido,
  movimientos,
  numeroTR,
  permisosEnvio,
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
const pedido = (renglones: unknown[], mas: Record<string, unknown> = {}) => ({ idLocal: "envio-0001", lleva: "Beto", renglones, ...mas });
function ok<T>(x: T | string): T {
  if (typeof x === "string") assert.fail(x);
  return x as T;
}
const armar = (renglones: unknown[]) => ok(armarRenglones(ok(limpiarEnvio(pedido(renglones))).renglones, art, piezas));
const envio = (renglones: unknown[]): Movido => ({ renglones: armar(renglones), recibido: null, resoluciones: [], anulado: false });

test("el pedido: quién lo lleva es obligatorio y los datos quedan prolijos", () => {
  assert.match(String(limpiarEnvio(pedido([{ cod: "A", cant: 1, costo: 10 }], { lleva: "  " }))), /quién lo retira/i);
  assert.match(String(limpiarEnvio(pedido([{ cod: "A", cant: 1 }], { idLocal: "x" }))), /recargá/i);
  assert.match(String(limpiarEnvio(pedido([]))), /al menos un artículo/i);
  const p = ok(limpiarEnvio(pedido([{ cod: " A ", cant: "2", costo: 100.456 }, { cod: "A", cant: 1, costo: 100.456 }, { cod: "B", cant: "0,5", costo: -3 }],
    { patente: " ab 123 cd ", nota: "<b>con  cuidado</b>" })));
  assert.equal(p.patente, "AB 123 CD");
  assert.equal(p.nota, "bcon cuidado/b");
  assert.deepEqual(p.renglones, [{ cod: "A", cant: 3, costo: 100.46 }, { cod: "B", cant: 0.5, costo: 0 }]);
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
  assert.deepEqual([r1.dep, r1.movs], ["TS", [{ cod: "A", cant: 1 }]]);
  e.resoluciones.push(r1.resolucion);
  assert.equal(faltaDe(e, 0), 2);
  const otra = ok(resolver(e, res({ n: "0001", cant: 1, que: "llego" }), ANA, AHORA));
  assert.deepEqual([otra.repetido, otra.movs], [true, []], "el doble toque no suma otra vez");
  assert.match(String(resolver(e, res({ n: "0002", cant: 3, que: "vuelve" }), ANA, AHORA)), /faltan 2/);
  const r2 = ok(resolver(e, res({ n: "0003", cant: 2, que: "perdido", motivo: "se rompieron" }), ANA, AHORA));
  assert.deepEqual([r2.dep, r2.movs], [null, []], "lo perdido no vuelve a ningún stock");
  e.resoluciones.push(r2.resolucion);
  assert.equal(estadoDe(e), "recibido");
  assert.match(String(resolver(e, res({ n: "0004", cant: 1, que: "llego" }), ANA, AHORA)), /no falta/i);
});

test("lo que vuelve sube Buenos Aires, y lo perdido pide el motivo", () => {
  const e: Movido = { ...envio([{ cod: "C", cant: 2 }]), recibido: [1] };
  const r = ok(resolver(e, res({ cant: 1, que: "vuelve" }), ANA, AHORA));
  assert.deepEqual([r.dep, r.movs], ["BA", [{ cod: "A", cant: 2 }, { cod: "B", cant: 1 }]]);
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
    const saldo = { BA: new Map<string, number>(), TS: new Map<string, number>() };
    const mover = (dep: "BA" | "TS", movs: Mov[]) => {
      for (const m of movs) saldo[dep].set(m.cod, Math.round(((saldo[dep].get(m.cod) ?? 0) + m.cant) * 1000) / 1000);
    };
    mover("BA", movimientos(e.renglones, e.renglones.map((r) => r.cant), -1));
    if (e.recibido) mover("TS", movimientos(e.renglones, e.recibido));
    c.resuelve.forEach(([i, cant, que], n) => {
      const r = ok(resolver(e, res({ n: "100" + n, i, cant, que, motivo: "x" }), ANA, AHORA));
      if (r.dep) mover(r.dep, r.movs);
      e.resoluciones.push(r.resolucion as Resolucion);
    });
    const v = alAnular(e);
    mover("BA", v.BA);
    mover("TS", v.TS);
    for (const dep of ["BA", "TS"] as const) for (const [cod, n] of saldo[dep]) assert.equal(n, 0, `${c.nombre}: ${cod} en ${dep}`);
  }
});

test("lo que está en camino de cada artículo, por piezas", () => {
  const base = { creadoEn: AHORA };
  const por = enCaminoPorArticulo([
    { ...envio([{ cod: "C", cant: 2 }, { cod: "A", cant: 1 }]), numero: 8, ...base },
    { ...envio([{ cod: "A", cant: 4 }]), numero: 9, ...base },
    { ...envio([{ cod: "A", cant: 50 }]), recibido: [10], numero: 7, ...base },
    { ...envio([{ cod: "A", cant: 50 }]), anulado: true, numero: 6, ...base },
  ]);
  assert.deepEqual({ ...por }, {
    A: { n: 9, de: [{ numero: 8, en: AHORA, cant: 5 }, { numero: 9, en: AHORA, cant: 4 }] },
    B: { n: 2, de: [{ numero: 8, en: AHORA, cant: 2 }] },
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

test("de quién sale: se elige entre CONESA SRL y SANITARIOS CNC; el que tiene una sola, esa", () => {
  for (const s of [null, ["srl", "cnc"], ["srl", "cnc", "tsl"], ["tsl"], []]) {
    assert.deepEqual(emisorasDe(s), ["srl", "cnc"]);
    assert.deepEqual(elegirEmisora("cnc", s), { de: "cnc" });
    assert.match((elegirEmisora("", s) as { error: string }).error, /Elegí.*CONESA SRL o SANITARIOS CNC/);
    assert.match((elegirEmisora("tsl", s) as { error: string }).error, /Elegí/);
  }
  assert.deepEqual(emisorasDe(["cnc", "tsl"]), ["cnc"]);
  assert.deepEqual(elegirEmisora("", ["cnc"]), { de: "cnc" }, "con una sola no hace falta decirlo");
  assert.match((elegirEmisora("srl", ["cnc"]) as { error: string }).error, /tu usuario/i);
  assert.equal(ok(limpiarEnvio(pedido([{ cod: "A", cant: 1 }], { de: "cnc" }))).de, "cnc");
  assert.equal(ok(limpiarEnvio(pedido([{ cod: "A", cant: 1 }]))).de, "");
});

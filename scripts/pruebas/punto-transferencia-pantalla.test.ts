// node --test scripts/pruebas/punto-transferencia-pantalla.test.ts
// Envíos a Córdoba: las cuentas que hace la página (src/app/sistema/punto.ts,
// entre marcas) tienen que dar lo mismo que las reglas del servidor, y lo que
// se escribe al recibir no se puede perder en silencio. Datos inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { piezasDe } from "../../src/lib/punto-acopio-reglas.ts";
import { type Movido, type Resolucion, faltaDe, faltaTotal, totalDe, unidadesDe } from "../../src/lib/punto-transferencia-reglas.ts";

const FUENTE = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function trozo(marca: string): string {
  const a = FUENTE.indexOf("/* [" + marca + ":ini]"), b = FUENTE.indexOf("/* [" + marca + ":fin]");
  assert.ok(a > 0 && b > a, "falta la marca " + marca + " en punto.ts");
  return new Function("return `" + FUENTE.slice(a, b) + "`;")() as string;
}
const cantTxt = (n: number) => String(Math.round(n * 1000) / 1000).replace(".", ",");
const cantDe = (v: string) => {
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : 0;
};
const esEntera = (n: number) => Math.abs(n - Math.round(n)) < 0.0005;
/* eslint-disable @typescript-eslint/no-explicit-any */
const P = new Function("cantTxt", "cantDe", "esEntera", "sucDe", trozo("envios") + "; return { tfFalta, tfFaltaTotal, tfTotal, tfUnidades, tfAvisoStock, tfPiezas, tfJuntos, tfLlegada, tfBorradorLeido, tfPatEn, tfTrasEnviar, tfTrasResolver, tfBuscar, tfParas };")(
  cantTxt, cantDe, esEntera, (id: string) => ({ n: { srl: "CONESA SRL", cnc: "SANITARIOS CNC", tsl: "TRASLASIERRA" }[id] }),
) as Record<string, (...a: any[]) => any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

const ren = [
  { cod: "A", fab: "", tit: "Canilla", cant: 3, costo: 100.1 },
  { cod: "B", fab: "", tit: "Caño", cant: 1.5, costo: 33.33, fr: true as const },
];
const res = (i: number, cant: number): Resolucion => ({ idLocal: "r" + i + cant, i, cod: "", cant, que: "llego", motivo: "", por: "", nombre: "", en: "" });

test("lo que falta da lo mismo que en el servidor", () => {
  const casos: Movido[] = [
    { renglones: ren, recibido: null, resoluciones: [], anulado: false },
    { renglones: ren, recibido: [3, 1.5], resoluciones: [], anulado: false },
    { renglones: ren, recibido: [1, 0.2], resoluciones: [res(0, 1), res(1, 0.3)], anulado: false },
    { renglones: ren, recibido: [0, 0], resoluciones: [res(0, 3)], anulado: true },
  ];
  for (const m of casos) {
    const e = { ...m, estado: m.anulado ? "anulado" : "x" };
    ren.forEach((_r, i) => assert.equal(P.tfFalta(e, i), faltaDe(m, i)));
    assert.equal(P.tfFaltaTotal(e), faltaTotal(m));
  }
});

test("unidades y total, como en el servidor", () => {
  assert.equal(P.tfTotal(ren), totalDe(ren));
  assert.equal(P.tfUnidades(ren), unidadesDe(ren));
});

test("avisa si donde sale no alcanza, y deja seguir", () => {
  assert.equal(P.tfAvisoStock(5, 5, "Traslasierra"), "");
  assert.match(P.tfAvisoStock(2, 5, "Traslasierra"), /En Traslasierra hay 2.*faltan 3/i);
  assert.match(P.tfAvisoStock(0, 5, "Buenos Aires"), /no hay en Buenos Aires/i);
});

// Cada renglón alcanza solo, pero el suelto y el que va adentro del combo
// salen del mismo stock: se mandaba de más sin avisar.
test("avisa si un suelto y un combo juntos no alcanzan", () => {
  const combos: Record<string, { cod: string; cant: number }[]> = { COMBO: [{ cod: "INO", cant: 1 }, { cod: "TAPA", cant: 2 }], OTRO: [{ cod: "INO", cant: 1 }] };
  const hay: Record<string, number> = { INO: 3, TAPA: 10, CAN: 1 };
  const j = (...r: [string, number][]) => P.tfJuntos(r.map(([cod, cant]) => ({ cod, cant })), (c: string) => combos[c] || null, (c: string) => hay[c] || 0, "Traslasierra");
  const mal = j(["INO", 2], ["COMBO", 2], ["CAN", 1]);
  assert.match(mal[0], /INO/);
  assert.match(mal[0], /salen 4 y en Traslasierra hay 3/);
  assert.equal(mal[1], mal[0], "lo dice en los dos renglones");
  assert.equal(mal[2], "");
  assert.deepEqual(j(["INO", 1], ["COMBO", 2]), ["", ""], "justo alcanza");
  assert.match(j(["COMBO", 2], ["OTRO", 2])[1], /INO/, "dos combos con la misma pieza");
  assert.deepEqual(j(["CAN", 5]), [""], "uno solo lo avisa tfAvisoStock");
  assert.deepEqual(j(["INO", 0], ["COMBO", 3]), ["", ""], "sin cantidad todavía no suma");
});

test("las piezas de un código, con la misma regla que baja el stock en el servidor", () => {
  const arts: Record<string, { combo?: { piezas: { cod: string; cant: number }[] } }> = {
    INO: {}, TAPA: {}, COMBO: { combo: { piezas: [{ cod: "INO", cant: 1 }, { cod: "TAPA", cant: 2 }] } }, "INO+TAPA": {}, "INO+NADA": {}, PROPIO: { combo: { piezas: [{ cod: "PROPIO", cant: 1 }] } }, VACIO: { combo: { piezas: [] } },
  };
  for (const cod of [...Object.keys(arts), "NOESTA"])
    assert.deepEqual(P.tfPiezas(cod, (c: string) => arts[c]) ?? undefined, piezasDe(cod, (c) => arts[c]?.combo?.piezas ?? null, (c) => c in arts), cod);
});

test("lo que llegó: hay que decir algo de cada uno, y no más de lo que salió", () => {
  assert.deepEqual(P.tfLlegada(ren, ["3", "1,2"]), { llego: [{ i: 0, cant: 3 }, { i: 1, cant: 1.2 }] });
  assert.deepEqual(P.tfLlegada(ren, ["0", "0,0"]), { llego: [{ i: 0, cant: 0 }, { i: 1, cant: 0 }] });
  for (const [v, i] of [[["", "1"], 0], [["tres", "1"], 0], [["4", "1"], 0], [["2,5", "1"], 0], [["3", "-1"], 1], [["3", "2"], 1]] as const) {
    const r = P.tfLlegada(ren, v);
    assert.equal(r.i, i, JSON.stringify(v));
    assert.ok(r.error);
  }
});

test("el borrador: solo lo que sirve, y nunca se abre el de otro formato", () => {
  const ok = { idLocal: "abcdefgh-1", ren: [{ cod: "A", cant: 2 }, { cod: "", cant: 1 }, { cod: "B", cant: "x" }], llevaId: "usuario-beto", patente: "AB", nota: "n" };
  assert.deepEqual(P.tfBorradorLeido(JSON.stringify(ok)), { idLocal: "abcdefgh-1", ren: [{ cod: "A", cant: 2 }, { cod: "B", cant: 0 }], de: "", para: "", llevaId: "usuario-beto", patente: "AB", nota: "n" });
  assert.equal(P.tfBorradorLeido(JSON.stringify({ ...ok, llevaId: undefined, lleva: "Beto" })).llevaId, "", "el nombre escrito a mano de antes: hay que elegirlo");
  const b = P.tfBorradorLeido(JSON.stringify({ ...ok, de: "tsl", para: "cnc" }));
  assert.deepEqual([b.de, b.para], ["tsl", "cnc"]);
  for (const malo of [null, "", "{", "[]", "3", JSON.stringify({ ren: [] }), JSON.stringify({ ...ok, idLocal: 4 })]) assert.equal(P.tfBorradorLeido(malo), null, String(malo));
});

test("la patente escrita es una de las que ya están, aunque la escriban distinto", () => {
  const l = ["AB 123 CD", "ABC 123"];
  for (const x of ["ab123cd", "AB-123-CD", " ab 123 cd "]) assert.equal(P.tfPatEn(l, x), "AB 123 CD", x);
  for (const x of ["", " ", "AB 123", "ZZ 999 ZZ"]) assert.equal(P.tfPatEn(l, x), "", x);
});

// Revisión final (12/12/2026): se cortó la respuesta y la persona cerró la
// ventana en vez de reintentar. El borrador quedó con una marca ya usada.
test("después de confirmar: lo que cargó no se pierde y no se da por enviado lo que no salió", () => {
  const e = (estado: string, directo = false) => ({ numero: 7, estado, directo, sucursal: "srl", para: "tsl" });
  const ya = P.tfTrasEnviar({ envio: e("recibido", true), yaEstaba: false, distinto: false });
  assert.equal(ya.salio, true);
  assert.match(ya.toast, /^Listo: TR-00000007.*TRASLASIERRA/);
  assert.doesNotMatch(ya.toast, /en camino/);
  assert.equal(P.tfTrasEnviar({ envio: e("recibido", true), yaEstaba: true, distinto: false }).salio, true, "el reintento de uno entre las dos que comparten el depósito");
  const nuevo = P.tfTrasEnviar({ envio: e("camino"), yaEstaba: false, distinto: false });
  assert.equal(nuevo.salio, true);
  assert.match(nuevo.toast, /^Listo: TR-00000007 está en camino/);
  const reintento = P.tfTrasEnviar({ envio: e("camino"), yaEstaba: true, distinto: false });
  assert.equal(reintento.salio, true, "el mismo, todavía en camino: es el reintento de siempre");
  assert.match(reintento.toast, /Ya estaba guardado/);
  const otro = P.tfTrasEnviar({ envio: e("camino"), yaEstaba: true, distinto: true });
  assert.equal(otro.salio, false, "lo último que cargó no salió: sigue en el borrador");
  assert.match(otro.aviso, /no es igual a lo último que cargaste/);
  assert.match(otro.aviso, /sigue en «Anotar retiro»/);
  for (const [estado, dice] of [["anulado", /anulado/], ["recibido", /recibido/], ["faltante", /recibido con faltante/]] as const) {
    const r = P.tfTrasEnviar({ envio: e(estado), yaEstaba: true, distinto: false });
    assert.equal(r.salio, false, estado);
    assert.match(r.aviso, dice);
    assert.doesNotMatch(r.toast + r.aviso, /está en camino/, estado);
    assert.equal(/primero anulá/.test(r.aviso), false, "solo se anula para corregir lo que sigue en camino: " + estado);
  }
});

test("al resolver un faltante se cuenta lo que quedó guardado, no lo elegido en pantalla", () => {
  const envio = { sucursal: "tsl", para: "cnc", resoluciones: [{ ...res(0, 2), idLocal: "uno", cod: "A", que: "llego" }, { ...res(1, 1), idLocal: "dos", cod: "B", que: "vuelve" }] };
  assert.match(P.tfTrasResolver({ envio, yaEstaba: false }, "dos"), /^Guardado: 1 × B volvió a TRASLASIERRA/);
  const ya = P.tfTrasResolver({ envio, yaEstaba: true }, "uno");
  assert.match(ya, /ya había quedado guardado/i);
  assert.match(ya, /2 × A llegó después/);
  assert.match(ya, /stock de SANITARIOS CNC/);
});

test("el buscador: las palabras salteadas, y primero el código justo", () => {
  const l = [
    { cod: "10203", tit: "CODO FUSION 20", t: "10203 codo fusion 20 f9" },
    { cod: "20", tit: "TEE", t: "20 tee 203" },
    { cod: "77", tit: "CODO 32", t: "77 codo 32" },
  ];
  const b = (q: string) => P.tfBuscar(l, q, (x: { t: string }) => x.t).map((x: { cod: string }) => x.cod);
  assert.deepEqual(b("codo 20"), ["10203"]);
  assert.deepEqual(b("20"), ["20", "10203"], "el código justo va primero");
  assert.deepEqual(b("nada"), []);
  assert.deepEqual(b("  "), []);
});

test("quién se la puede llevar: las otras dos, y si el usuario tiene algunas, que esté una suya", () => {
  assert.deepEqual(P.tfParas("srl", null), ["cnc", "tsl"]);
  assert.deepEqual(P.tfParas("tsl", null), ["srl", "cnc"]);
  assert.deepEqual(P.tfParas("srl", ["cnc"]), ["cnc"]);
  assert.deepEqual(P.tfParas("cnc", ["cnc"]), ["srl", "tsl"]);
  assert.deepEqual(P.tfParas("", null), []);
});

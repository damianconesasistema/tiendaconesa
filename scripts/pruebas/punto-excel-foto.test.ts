/* V.0.12.90: el Excel de Artículos lleva, en una hoja oculta, cómo estaba cada
   artículo al bajarlo. Así, al subirlo, se sabe qué celda cambió la persona y
   cuál cambió en Punto mientras tanto. Y la regla 10 + 1 de ROTAR.
   El código vive en la página (src/app/sistema/punto.ts): se saca de ahí, entre
   marcas, para probar el de verdad. Datos inventados. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const FUENTE = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function trozo(marca: string): string {
  const a = FUENTE.indexOf("/* [" + marca + ":ini]"), b = FUENTE.indexOf("/* [" + marca + ":fin]");
  assert.ok(a > 0 && b > a, "falta la marca " + marca + " en punto.ts");
  // Adentro de la página las barras van dobles.
  return new Function("return `" + FUENTE.slice(a, b) + "`;")() as string;
}
const AYUDAS = `
  const plano = s => String(s).toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "");
  const cxT = v => String(v == null ? "" : v).replace(/\\s+/g, " ").trim();
  const aNum = s => +String(s).replace(/\\./g, "").replace(",", ".");
  const cxN = v => { if(typeof v === "number") return isFinite(v) ? v : null; const s = cxT(v).replace(/[%$]/g, "").trim(); if(!s || !/\\d/.test(s)) return null; const n = aNum(s); return isFinite(n) ? n : null; };
`;

const COLS = [{ k: "cod", t: "Código" }, { t: "Artículo" }, { t: "Lista prov. s/IVA" }, { t: "Desc. 1" }, { t: "Desc. 2" },
  { t: "Costo s/IVA" }, { t: "Lista 1" }, { t: "Stock Bs. As." }];
const CAB = COLS.map((c) => c.t);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function foto(): any {
  return new Function(AYUDAS + trozo("foto") + "; return { fotoArmar, fotoLeer, fotoComparar, listasSolas };")();
}

test("la foto va y vuelve: lo mismo que se bajó", () => {
  const { fotoArmar, fotoLeer } = foto();
  const f = fotoLeer(fotoArmar(COLS, [["P1", "CAÑO 20", 100, 10, "", 90, 150, 4]], "2026-12-11T13:20:00.000Z"));
  assert.equal(f.cuando, "2026-12-11T13:20:00.000Z");
  assert.deepEqual(f.de.get("P1"), ["P1", "CAÑO 20", 100, 10, "", 90, 150, 4]);
  assert.equal(fotoLeer([["Código", "Artículo"]]), null, "una hoja cualquiera no es una foto");
  assert.equal(fotoLeer(undefined), null);
});

test("un Excel viejo no vuelve atrás lo que no se tocó", () => {
  const { fotoArmar, fotoLeer, fotoComparar } = foto();
  const f = fotoLeer(fotoArmar(COLS, [["P1", "CAÑO 20", 100, 10, "", 90, 150, 4]], "x"));
  // En Punto le sumaron un descuento y bajó la Lista 1; en el Excel solo se tocó el nombre.
  const c = fotoComparar(f, CAB, "P1", ["P1", "CAÑO 20 MM", 100, 10, "", 90, 150, 4], CAB, ["P1", "CAÑO 20", 100, 10, 9, 81.9, 136.5, 4]);
  assert.deepEqual([...c.tocadas], ["articulo"]);
  assert.deepEqual(c.choques, [], "el nombre no había cambiado en Punto");
  assert.equal(c.cambio, true, "el artículo cambió en Punto después de bajarlo");
});

test("si los dos tocaron lo mismo, choca (y si quedó igual, no)", () => {
  const { fotoArmar, fotoLeer, fotoComparar } = foto();
  const f = fotoLeer(fotoArmar(COLS, [["P1", "CAÑO", 100, 10, "", 90, 150, 4]], "x"));
  const c = fotoComparar(f, CAB, "P1", ["P1", "CAÑO", 120, 10, 5, 90, 150, 4], CAB, ["P1", "CAÑO", 110, 10, 9, 81.9, 150, 4]);
  assert.deepEqual(c.choques.map((x: { g: string }) => x.g), ["lista prov. s/iva", "descuentos"]);
  assert.deepEqual([c.choques[0].antes, c.choques[0].hoy, c.choques[0].tuyo], [[100], [110], [120]]);
  const igual = fotoComparar(f, CAB, "P1", ["P1", "CAÑO", "110,00", 10, "", 90, 150, 4], CAB, ["P1", "CAÑO", 110, 10, "", 99, 150, 4]);
  assert.deepEqual(igual.choques, [], "pusiste lo mismo que ya está");
});

test("vender no cuenta como «cambió el artículo», y un código que no está en la foto no se compara", () => {
  const { fotoArmar, fotoLeer, fotoComparar } = foto();
  const f = fotoLeer(fotoArmar(COLS, [["P1", "CAÑO", 100, 10, "", 90, 150, 4]], "x"));
  const c = fotoComparar(f, CAB, "P1", ["P1", "CAÑO", 100, 10, "", 90, 150, 9], CAB, ["P1", "CAÑO", 100, 10, "", 90, 150, 3]);
  assert.equal(c.cambio, false);
  assert.deepEqual(c.choques.map((x: { g: string }) => x.g), ["stock bs. as."], "pero si tocaste el stock y se vendió, avisa");
  assert.equal(fotoComparar(f, CAB, "P2", ["P2"], CAB, ["P2"]), null);
  assert.equal(fotoComparar(null, CAB, "P1", ["P1"], CAB, ["P1"]), null);
});

/* Damián, 11/12/2026: "se agregó un 9 % de descuento y modificó los markups:
   deberían quedar iguales. Se modifica lo que se sube en las columnas". El
   Excel bajado antes del 9 % trae la Lista 1 y la 2 de antes: son la cuenta de
   su propio costo y su markup, nadie las escribió. */
test("un Excel sin foto: la lista que es costo × markup no se tocó a mano", () => {
  const { listasSolas } = foto();
  // costo, markup L1, Lista 1, markup L2, Lista 2 (como vienen en el Excel)
  assert.deepEqual(listasSolas(139674.66, 25, 174593.3, 25, 218241.62), { l1: true, l2: true });
  assert.deepEqual(listasSolas(285304.59, 35.53, 386666.34, 25, 483332.93), { l1: true, l2: true }, "con el markup redondeado a dos decimales");
  assert.deepEqual(listasSolas(139674.66, 25, 180000, 25, 225000), { l1: false, l2: true }, "la Lista 1 se escribió a mano");
  assert.deepEqual(listasSolas(139674.66, 25, 174593.3, 25, 230000), { l1: true, l2: false }, "la Lista 2 se escribió a mano");
  assert.deepEqual(listasSolas(null, 25, 100, 25, 125), { l1: false, l2: true }, "sin costo no se puede saber");
  assert.deepEqual(listasSolas(100, null, 125, null, 150), { l1: false, l2: false });
});

test("la regla 10 + 1 de ROTAR: solo bicapa y tricapa de 550, 850 y 1100", () => {
  const { reglaDeArt } = new Function(AYUDAS + trozo("reglas") + "; return { reglaDeArt };")();
  const si = (tit: string, prov = "ROTAR") => !!reglaDeArt({ tit, prov });
  for (const t of ["TANQUE BICAPA 550 LTS ROTAR", "TANQUE TRICAPA 850 LTS", "Tanque bicapa 1.100 litros"]) assert.ok(si(t), t);
  for (const t of ["TANQUE BICAPA 2000 LTS", "TANQUE CUATRICAPA 850 LTS", "TAPA PARA TANQUE BICAPA 850", "CAMARA SEPTICA 850 LTS"]) assert.ok(!si(t), t);
  assert.ok(!si("TANQUE BICAPA 850 LTS", "OTRA MARCA"), "otra marca no");
  assert.equal(reglaDeArt(null), null);
  const r = reglaDeArt({ tit: "TANQUE BICAPA 550 LTS", prov: "Rotar" });
  assert.equal(Math.round(1100 * r.factor({ tit: "TANQUE BICAPA 550 LTS" }) * 100) / 100, 1000);
});

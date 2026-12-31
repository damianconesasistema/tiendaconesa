// V.0.12.206. Damián, 31/12/2026, con tres facturas de un proveedor: "algunos
// artículos hay que crearlos, otros no, y tomó como que hay que crear todos;
// tenés que asociarlos". Y antes: "¿acá se puede adjuntar una sola o de a
// muchas?". Los artículos y los códigos son inventados.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync("src/app/sistema/punto.ts", "utf8");
function bloque(marca: string) {
  const m = new RegExp("/\\* \\[" + marca + ":ini\\] \\*/([\\s\\S]*?)/\\* \\[" + marca + ":fin\\] \\*/").exec(src);
  assert.ok(m, "faltan las marcas [" + marca + "]");
  return m[1].replace(/\\\\/g, "\\");
}

type Art = { cod: string; tit: string; codProv: string; prov: string };
const ARTS: Art[] = [
  { cod: "100", tit: "CANILLA PRUEBA MESADA CORTA", codProv: "ZZAA110", prov: "MARCAX" },
  { cod: "101", tit: "FLEXIBLE PRUEBA MALLADO 35 CM", codProv: "", prov: "MARCAX" },
  { cod: "102", tit: "ASIENTO PRUEBA MADERA BLANCO", codProv: "ZZAA150", prov: "MARCAX" },
];
const fila = (n: number, cod: string, tit: string, stock = 2) => ({ n, cod, tit, prov: "MARCAX", stock, lista: 1000, dtos: [0, 0] });

function armar(arts: Art[], filas: ReturnType<typeof fila>[] = [], bajados = true) {
  const PRODUCTOS = arts.slice(), GBP: { traidoA?: number } = bajados ? { traidoA: 1 } : {};
  const ADJ = { es: {} as Record<number, true | string>, fuera: {} as Record<number, boolean>, fab: {} as Record<number, boolean>, filas, cargando: false };
  const crudo = Object.fromEntries(arts.map((a) => [a.cod, { cod: a.cod, fab: a.codProv || undefined }]));
  let pintadas = 0;
  const f = new Function(
    "PRODUCTOS", "ADJ", "GBP", "GBP_CRUDO", "plano", "adjG", "prod", "esperar", "filasUtiles", "esFactura", "infoYa", "pintarAdjTabla", "refrescarAdjCuenta", "ADJ_INFO", "document", "marcaEntreComillas",
    bloque("adjasoc") + "; return { estadoAdj, adjEsperarArts, adjRevisar, adjCandidatos, adjAsociarA, adjCodNuevo, adjFabVa, marcaDeRenglon };",
  )(
    PRODUCTOS, ADJ, GBP, crudo,
    (t: string) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
    () => ({ value: "", hidden: false }), (c: string) => PRODUCTOS.find((p) => p.cod === c), async () => {},
    () => filas, () => true, (r: { stock: number }) => ({ cant: r.stock }), () => { pintadas++; }, () => {}, new Map(), { activeElement: null },
    (t: string) => (/"([^"]{2,})"[^"]*$/.exec(t) || ["", ""])[1],
  );
  return { ...f, PRODUCTOS, ADJ, GBP, crudo, pintadas: () => pintadas };
}

test("no se empareja hasta que bajaron los artículos: espera y después los reconoce", async () => {
  const a = armar(ARTS, [], false);
  let vueltas = 0;
  const ok = await a.adjEsperarArts(() => { if (++vueltas === 3) a.GBP.traidoA = 1; return true; });
  assert.equal(ok, true);
  assert.ok(vueltas >= 3);
  assert.equal(await armar(ARTS, [], false).adjEsperarArts(() => false), false, "si se adjuntó otro archivo, corta");
  assert.equal(await armar(ARTS, [], false).adjEsperarArts(() => true), false, "si no bajan nunca, no sigue");
});

test("cuando llegan artículos nuevos se revisa de vuelta: el que era nuevo pasa a «Ya está»", () => {
  const filas = [fila(0, "ZZAA110", "CANILLA PRUEBA MESADA CORTA")];
  const a = armar([], filas);
  assert.equal(a.estadoAdj(filas[0]).k, "nuevo");
  a.PRODUCTOS.push(...ARTS);
  a.adjRevisar();
  assert.equal(a.estadoAdj(filas[0]).k, "ya");
  assert.equal(a.pintadas(), 1);
});

test("mientras se está cargando no se toca lo que se ve", () => {
  const a = armar(ARTS, [fila(0, "ZZAA110", "CANILLA")]);
  a.ADJ.cargando = true;
  a.adjRevisar();
  assert.equal(a.pintadas(), 0);
});

test("si al revisar pasa de nuevo a parecido, queda destildado para que se confirme", () => {
  const filas = [fila(0, "ZZAA160", "ASIENTO PRUEBA MADERA")];
  const a = armar([], filas);
  assert.equal(a.estadoAdj(filas[0]).k, "nuevo");
  a.PRODUCTOS.push(...ARTS);
  a.adjRevisar();
  assert.equal(a.estadoAdj(filas[0]).k, "parecido");
  assert.equal(a.ADJ.fuera[0], true);
});

test("un renglón nuevo se asocia a mano: suma stock y le guarda el código al que no tenía", () => {
  const filas = [fila(0, "ZZBB222", "FLEX. COCINA 35")];
  const a = armar(ARTS, filas);
  assert.equal(a.estadoAdj(filas[0]).k, "nuevo");
  a.adjAsociarA(0, "101");
  const e = a.estadoAdj(filas[0]);
  assert.equal(e.k, "ya");
  assert.equal(e.p.cod, "101");
  assert.equal(a.ADJ.fuera[0], undefined);
  assert.equal(a.adjCodNuevo(filas[0]), "ZZBB222");
  assert.equal(a.adjFabVa(filas[0]), true);
});

test("si el artículo ya tiene otro código no se le pisa, salvo que se tilde", () => {
  const filas = [fila(0, "ZZAA160", "ASIENTO PRUEBA MADERA")];
  const a = armar(ARTS, filas);
  a.adjAsociarA(0, "102");
  assert.equal(a.adjFabVa(filas[0]), false);
  a.ADJ.fab[0] = true;
  assert.equal(a.adjFabVa(filas[0]), true);
});

test("el que se reconoció solo por el código no guarda nada", () => {
  const filas = [fila(0, "ZZAA110", "CANILLA PRUEBA")];
  const a = armar(ARTS, filas);
  assert.equal(a.estadoAdj(filas[0]).k, "ya");
  assert.equal(a.adjCodNuevo(filas[0]), "");
  assert.equal(a.adjFabVa(filas[0]), false);
});

test("los candidatos salen por el nombre y el código, aunque la medida no sea la misma", () => {
  const a = armar(ARTS);
  assert.equal(a.adjCandidatos(fila(0, "ZZAA160", "ASIENTO PRUEBA MADERA PL"), 5)[0].cod, "102");
  assert.equal(a.adjCandidatos(fila(0, "", "FLEXIBLE PRUEBA 40 CM"), 5)[0].cod, "101");
  assert.deepEqual(a.adjCandidatos(fila(0, "QQ999", "BOMBA CENTRIFUGA"), 5), []);
});

test("la marca entre comillas viene sin el modelo, salvo que en Punto se llame así", () => {
  const a = armar([...ARTS, { cod: "103", tit: "REJILLA", codProv: "", prov: "3XYZ 20" }]);
  assert.equal(a.marcaDeRenglon('BACHA PRUEBA 38 CM "MARCAX 4301 P"'), "MARCAX");
  assert.equal(a.marcaDeRenglon('CAMPANA PRUEBA "601" *4*'), "");
  assert.equal(a.marcaDeRenglon('REJILLA PRUEBA "3xyz 20"'), "3XYZ 20");
  assert.equal(a.marcaDeRenglon('CUPLA PRUEBA "MARCA NUEVA"'), "MARCA NUEVA");
  assert.equal(a.marcaDeRenglon("DESCARGA PRUEBA"), "");
});

test("dos artículos con el mismo código: toma el primero y dice cuál es el otro", () => {
  const filas = [fila(0, "ZZAA110", "CANILLA PRUEBA")];
  const a = armar([...ARTS, { cod: "104", tit: "CANILLA PRUEBA REPUESTO", codProv: "ZZAA110", prov: "MARCAX" }], filas);
  const e = a.estadoAdj(filas[0]);
  assert.equal(e.p.cod, "100");
  assert.deepEqual(e.otros.map((p: Art) => p.cod), ["104"]);
  a.adjAsociarA(0, "104");
  assert.equal(a.estadoAdj(filas[0]).p.cod, "104");
  assert.equal(a.adjCodNuevo(filas[0]), "", "ya tiene ese código: no hay nada que guardar");
});

/* ------------------------------------------------- varios archivos juntos */
function armarCola(contesta = true) {
  const leidos: string[] = [], preguntas: string[] = [], avisos: string[] = [];
  const ADJ: Record<string, unknown> = { cargando: false, cola: null };
  const nodo = { hidden: true, innerHTML: "", click() {} };
  const f = new Function(
    "ADJ", "tomarAdjunto", "preguntar", "toast", "adjG", "txt", "cerrarAdj", "esperar", "CAT_PEND", "catSubiendo",
    bloque("adjcola").replace(/CAT_SUBIENDO/g, "catSubiendo()") + "; return { adjTomarVarios, adjSiguiente, adjFaltan, adjEsperarGuardado };",
  );
  const pend = new Set<string>(), est = { subiendo: false, esperas: 0, alEsperar: () => {} };
  const api = f(
    ADJ, async (x: { name: string }) => { leidos.push(x.name); }, async (_t: string, m: string) => (preguntas.push(m), contesta), (m: string) => avisos.push(m),
    () => nodo, (t: string) => t, () => { ADJ.cola = null; }, async () => { est.esperas++; est.alEsperar(); }, pend, () => est.subiendo,
  );
  return { ...api, ADJ, leidos, preguntas, avisos, nodo, pend, est };
}
const arch = (...n: string[]) => n.map((name) => ({ name }));

test("tres archivos juntos: lee el primero y deja los otros dos para después", async () => {
  const c = armarCola();
  await c.adjTomarVarios(arch("a.pdf", "b.pdf", "c.pdf"));
  assert.deepEqual(c.leidos, ["a.pdf"]);
  assert.equal(c.adjFaltan(), 2);
  assert.match(c.nodo.innerHTML, /1 de 3[\s\S]*a\.pdf[\s\S]*b\.pdf, c\.pdf/);
  assert.equal(await c.adjSiguiente(), true);
  assert.equal(await c.adjSiguiente(), true);
  assert.deepEqual(c.leidos, ["a.pdf", "b.pdf", "c.pdf"]);
  assert.equal(c.adjFaltan(), 0);
  assert.equal(await c.adjSiguiente(), false);
});

test("uno solo sigue como siempre, sin el cartel de los que faltan", async () => {
  const c = armarCola();
  await c.adjTomarVarios(arch("a.pdf"));
  assert.deepEqual(c.leidos, ["a.pdf"]);
  assert.equal(c.adjFaltan(), 0);
  assert.equal(c.nodo.hidden, true);
});

test("con archivos sin cargar, elegir otros pregunta antes de dejarlos", async () => {
  const c = armarCola(false);
  await c.adjTomarVarios(arch("a.pdf", "b.pdf"));
  await c.adjTomarVarios(arch("z.pdf"));
  assert.match(c.preguntas[0], /b\.pdf/);
  assert.deepEqual(c.leidos, ["a.pdf"]);
  assert.equal(c.adjFaltan(), 1);
});

test("antes de sumar stock espera que se guarde lo recién creado", async () => {
  const c = armarCola();
  c.pend.add("500");
  c.est.alEsperar = () => { if (c.est.esperas === 3) c.pend.clear(); };
  assert.equal(await c.adjEsperarGuardado(["500"]), true);
  assert.equal(c.est.esperas, 3);
  c.pend.add("501");
  assert.equal(await c.adjEsperarGuardado(["500"]), true, "lo de otro artículo no frena");
  c.est.alEsperar = () => {};
  assert.equal(await c.adjEsperarGuardado(["501"]), false, "si no se guarda, avisa");
});

/* V.0.12.112: Punto lee solo las listas de MALVAR y METALCOR. Damián, 17/12/2026:
   "en malvar vende por caja y en conesa se vende fraccionado", y después
   "Sí, enseñale".
   - MALVAR manda un .xls (el Excel viejo), sin renglón de títulos, con el
     precio por unidad o por caja ("(CAJA X 300)"), y Conesa lo vende en
     bolsitas ("X 10 UNID.").
   - METALCOR manda un PDF sin códigos: secciones, medidas y precios.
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
// aNum, el de la página (V.0.12.116: saca las letras, "5/32" da 532).
const ANUM = (() => { const a = FUENTE.indexOf("const aNum  = v => {"), b = FUENTE.indexOf("\n};\n", a); assert.ok(a > 0 && b > a, "falta aNum en punto.ts"); return new Function("return `" + FUENTE.slice(a, b + 3) + "`;")() as string; })();
const AYUDAS = ANUM + `
  const plano = s => String(s).toLowerCase().normalize("NFD").replace(/[\\u0300-\\u036f]/g, "");
  const cxT = v => String(v == null ? "" : v).replace(/\\s+/g, " ").trim();
  const cxN = v => { if(typeof v === "number") return isFinite(v) ? v : null; const s = cxT(v).replace(/[%$]/g, "").trim(); if(!s || !/\\d/.test(s)) return null; const n = aNum(s); return isFinite(n) ? n : null; };
`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const L: any = new Function(AYUDAS + trozo("listas-prov") +
  "; return { cxFabSinCaja, cxCajaDeDescr, cxBolsaDeTit, cxCajaDeLista, cxSinTitulos, cxMarcaPorCodigos, cxCruzarPorPrecio, renglonesPdf, cxHayCabecera, cxReCabeceras, cxFabsDe, cxDtoEnFraccion, cxDtosAjenos, cxNombraMarca, cxCruzarPorNumero, cxConDescr, codigosPdf, cxIndiceFab, cxArtsDeCodigo, cxAdivinarCols, cxBolsaDeDto, cxHojaCompleta, cxMetrosDeLista };")();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { filasXls } = new Function(trozo("xls") + "; return { filasXls };")() as { filasXls: (b: Uint8Array) => any[][] };

/* ------------------------------------------------ un .xls armado a mano */
const u16 = (n: number) => [n & 255, (n >> 8) & 255];
const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const f64 = (n: number) => { const b = Buffer.alloc(8); b.writeDoubleLE(n); return [...b]; };
const latin = (s: string) => [...Buffer.from(s, "latin1")];
const utf16 = (s: string) => [...Buffer.from(s, "utf16le")];
const rec = (t: number, d: number[]) => [...u16(t), ...u16(d.length), ...d];
const bof = (dt: number) => rec(0x0809, [...u16(0x0600), ...u16(dt), ...u16(0), ...u16(0), ...u32(0), ...u32(0)]);
const eof = () => rec(0x000a, []);
const rk = (n: number, x100 = false) => ((n << 2) | 2 | (x100 ? 1 : 0)) >>> 0;
const hoja = (pos: number, nombre: string, oculta: boolean) => rec(0x0085, [...u32(pos), oculta ? 1 : 0, 0, nombre.length, 0, ...latin(nombre)]);

/** El libro: una hoja oculta primero (no es la de los datos) y después la lista. */
function libro(): number[] {
  // Los textos compartidos. El tercero viene partido: empieza con letras de un
  // byte y sigue, en el CONTINUE, con letras de dos (el ” no entra en uno).
  const sst = [...u32(5), ...u32(4),
    ...u16(6), 0, ...latin("CÓDIGO"),
    ...u16(14), 0, ...latin("ARANDELA Ø 1/2"),
    ...u16(8), 0, ...latin("CAÑO")];
  const cont = [1, ...utf16(" 1¼”"), ...u16(4), 1, ...utf16("ÁÉÍÓ")];
  const hojaVisible = (): number[] => [
    ...bof(0x10),
    ...rec(0x00fd, [...u16(0), ...u16(0), ...u16(15), ...u32(0)]),           // CÓDIGO
    ...rec(0x00fd, [...u16(0), ...u16(1), ...u16(15), ...u32(1)]),           // ARANDELA
    ...rec(0x0204, [...u16(1), ...u16(0), ...u16(15), ...u16(4), 0, ...latin("AB12")]),
    ...rec(0x0203, [...u16(1), ...u16(2), ...u16(15), ...f64(1234.56)]),
    ...rec(0x027e, [...u16(1), ...u16(3), ...u16(15), ...u32(rk(50))]),
    ...rec(0x00fd, [...u16(2), ...u16(0), ...u16(15), ...u32(2)]),           // CAÑO 1¼”
    ...rec(0x027e, [...u16(2), ...u16(1), ...u16(15), ...u32(rk(6529, true))]),
    ...rec(0x00bd, [...u16(3), ...u16(1), ...u16(15), ...u32(rk(7)), ...u16(15), ...u32(rk(-3)), ...u16(2)]),
    ...rec(0x0006, [...u16(4), ...u16(0), ...u16(15), ...f64(2.5), ...u16(0), ...u32(0), ...u16(0)]),
    ...rec(0x0006, [...u16(4), ...u16(1), ...u16(15), 0, 0, 0, 0, 0, 0, 0xff, 0xff, ...u16(0), ...u32(0), ...u16(0)]),
    ...rec(0x0207, [...u16(5), 1, ...utf16("TOTAL")]),
    ...rec(0x00fd, [...u16(6), ...u16(0), ...u16(15), ...u32(3)]),           // ÁÉÍÓ (fila 5 vacía)
    ...eof(),
  ];
  const oculta = [...bof(0x10), ...rec(0x0204, [...u16(0), ...u16(0), ...u16(15), ...u16(6), 0, ...latin("OCULTA")]), ...eof()];
  const armar = (p1: number, p2: number) => [...bof(5), ...hoja(p1, "Vieja", true), ...hoja(p2, "Lista", false), ...rec(0x00fc, sst), ...rec(0x003c, cont), ...eof()];
  const largo = armar(0, 0).length;
  return [...armar(largo, largo + oculta.length), ...oculta, ...hojaVisible()];
}

/** El archivo compuesto: FAT, directorio y el "Workbook" (o en el mini stream, si es chico). */
function cfb(st: number[], mini: boolean): Uint8Array {
  const S = 512, FIN = 0xfffffffe, LIBRE = 0xffffffff;
  const relleno = (a: number[], m: number) => a.concat(new Array((m - (a.length % m)) % m).fill(0));
  const sectores: number[][] = [];
  const fat: number[] = [0xfffffffd, FIN];                    // 0 = FAT, 1 = directorio
  let raizIni = FIN, raizTam = 0, wbIni: number, miniFat = FIN, nMini = 0;
  if(!mini){
    const d = relleno(st, S);
    wbIni = 2;
    for(let i = 0; i < d.length / S; i++){ sectores.push(d.slice(i * S, (i + 1) * S)); fat.push(i === d.length / S - 1 ? FIN : 3 + i); }
  } else {
    const m = relleno(st, 64), n = m.length / 64;
    sectores.push(relleno(Array.from({ length: n }, (_, i) => u32(i === n - 1 ? FIN : i + 1)).flat(), S)); fat.push(FIN);   // 2 = mini FAT
    miniFat = 2; nMini = 1;
    const d = relleno(m, S);
    raizIni = 3; raizTam = m.length; wbIni = 0;
    for(let i = 0; i < d.length / S; i++){ sectores.push(d.slice(i * S, (i + 1) * S)); fat.push(i === d.length / S - 1 ? FIN : 4 + i); }
  }
  const ent = (nombre: string, tipo: number, ini: number, tam: number) => {
    const e = new Array(128).fill(0), n = utf16(nombre);
    n.forEach((x, i) => (e[i] = x));
    Object.assign(e, { 64: (nombre.length + 1) * 2, 65: 0, 66: tipo });
    u32(LIBRE).forEach((x, i) => { e[68 + i] = x; e[72 + i] = x; e[76 + i] = x; });
    u32(ini).forEach((x, i) => (e[116 + i] = x));
    u32(tam).forEach((x, i) => (e[120 + i] = x));
    return e;
  };
  const dir = [...ent("Root Entry", 5, raizIni, raizTam), ...ent("Workbook", 2, wbIni, st.length), ...new Array(256).fill(0)];
  const cab = new Array(S).fill(0);
  [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].forEach((x, i) => (cab[i] = x));
  const pon = (o: number, b: number[]) => b.forEach((x, i) => (cab[o + i] = x));
  pon(0x18, u16(0x3e)); pon(0x1a, u16(3)); pon(0x1c, u16(0xfffe)); pon(0x1e, u16(9)); pon(0x20, u16(6));
  pon(0x2c, u32(1)); pon(0x30, u32(1)); pon(0x38, u32(4096)); pon(0x3c, u32(miniFat)); pon(0x40, u32(nMini));
  pon(0x44, u32(FIN)); pon(0x48, u32(0)); pon(0x4c, u32(0));
  for(let i = 1; i < 109; i++) pon(0x4c + i * 4, u32(LIBRE));
  const fatS = relleno(fat.map(u32).flat(), S).map((x, i) => (i >= fat.length * 4 ? 0xff : x));
  return Uint8Array.from([...cab, ...fatS, ...dir, ...sectores.flat()]);
}

const ESPERADO = [
  ["CÓDIGO", "ARANDELA Ø 1/2"],
  ["AB12", "", 1234.56, 50],
  ["CAÑO 1¼”", 65.29],
  ["", 7, -3],
  [2.5, "TOTAL"],
  ["ÁÉÍÓ"],
];

test("el .xls: la primera hoja visible, con textos, números y fórmulas", () => {
  const st = libro();
  assert.ok(st.length < 4096, "el libro de prueba es chico");
  const grande = st.concat(new Array(5000 - st.length).fill(0));    // relleno después del último EOF
  assert.deepEqual(filasXls(cfb(grande, false)), ESPERADO);
});
test("el .xls chico (menos de 4 KB) va en el mini stream y también se lee", () => {
  assert.deepEqual(filasXls(cfb(libro(), true)), ESPERADO);
});
test("lo que no es un .xls se dice claro", () => {
  assert.throws(() => filasXls(new Uint8Array(600)), /no parece un Excel/);
  assert.throws(() => filasXls(Uint8Array.from([0x50, 0x4b, 3, 4, ...new Array(600).fill(0)])), /no parece un Excel/);
});

/* ------------------------------------------------ la caja y la bolsita */
test("el código de fabricante con la caja atrás", () => {
  assert.equal(L.cxFabSinCaja("ZZ5 - 500"), "ZZ5");
  assert.equal(L.cxFabSinCaja(" qq21 -  20 "), "QQ21");
  assert.equal(L.cxFabSinCaja("20-2"), "20-2", "un guion pegado es parte del código");
  assert.equal(L.cxFabSinCaja("AB 12"), "AB12");
  assert.equal(L.cxFabSinCaja(""), "");
});

test("las unidades del precio, cuando la descripción lo dice", () => {
  assert.equal(L.cxCajaDeDescr("GRAMPA INVENTADA 1/2 (CAJA X 20 UNIDADES)"), 20);
  assert.equal(L.cxCajaDeDescr("GRAMPA MEDIA INVENTADA 3/8 (CAJA X 300)"), 300);
  assert.equal(L.cxCajaDeDescr("TACO INVENTADO N° 6 (X 2000)"), 2000);
  assert.equal(L.cxCajaDeDescr("EXTRACTOR INVENTADO (CP4) x 12 Unidades"), 12, "como antes");
  assert.equal(L.cxCajaDeDescr("PERCHA INVENTADA - BLISTER X 6"), 0, "el blíster se vende entero");
  assert.equal(L.cxCajaDeDescr("FLEXIBLE INVENTADO 1/2 X 25"), 0, "25 cm, no una caja");
  assert.equal(L.cxCajaDeDescr("REJA INVENTADA (X 1)"), 0);
});

test("la bolsita de Conesa sale del nombre, si el precio lo confirma", () => {
  // La lista sube 6 %: 10 de 8,48 contra 80 de hoy.
  assert.equal(L.cxBolsaDeTit("ARANDELA INVENTADA X 10 UNID.", 80, 8.48), 10);
  assert.equal(L.cxBolsaDeTit("ARANDELA INVENTADA X 5 UNIDADES", 500, 106), 5);
  assert.equal(L.cxBolsaDeTit("TORNILLO INVENTADO 22 X 60 X 2 UNID.", 1000, 530), 2, "el 60 es la medida");
  assert.equal(L.cxBolsaDeTit("ARANDELA INVENTADA 3/4 X 10 QQ03", 300, 31.8), 10, "sin la palabra UNID también");
  assert.equal(L.cxBolsaDeTit("GRAMPA INVENTADA L PAR QQ10", 2000, 1060), 2);
  assert.equal(L.cxBolsaDeTit("CABEZAL INVENTADO (PAR) QQ07", 700, 742), 0, "el precio de la lista ya es del par");
  assert.equal(L.cxBolsaDeTit("GRAMPA INVENTADA 1/2 X 8 QQ01", 1000, 1000), 0, "8 cm: el precio ya es el de hoy");
  assert.equal(L.cxBolsaDeTit("TEFLON INVENTADO 3/4 X 20 MT", 500, 525), 0);
  assert.equal(L.cxBolsaDeTit("PUERTA INVENTADA 1,45 X 0,46", 100, 104), 0);
  assert.equal(L.cxBolsaDeTit("ARANDELA INVENTADA X 10 UNID.", 80, 1.5), 0, "ni con 10 se acerca: no se adivina");
  assert.equal(L.cxBolsaDeTit("ARANDELA INVENTADA X 10 UNID.", 0, 6.5), 0);
});

/* V.0.12.113: Damián, 17/12/2026, "tenés que tener en cuenta que se fraccionan
   las cajas" y "Enseñale": la caja también se vende de a varios. */
test("la caja que acá se vende suelta, en bolsitas o de a varios", () => {
  // Suelta: la caja de 20 a 21.000 y acá la grampa a 1.000 (sube 5 %).
  assert.equal(L.cxCajaDeLista(20, "GRAMPA INVENTADA 1/2 X 8 QQ01", 1000, 21000), 20);
  // La caja de 1000 y la bolsita de 10 (el tarugo): primero se divide y después se multiplica.
  assert.equal(L.cxCajaDeLista(1000, "TARUGO INVENTADO N 6 X 10 UNID.", 50, 5200), 1000);
  assert.equal(L.cxBolsaDeTit("TARUGO INVENTADO N 6 X 10 UNID.", 50, 5200 / 1000), 10);
  // De a varios: la caja de 20 (sube 5 %) y acá se vende de a 10. Entera queda
  // al doble y por unidad a la décima parte: ninguna de las dos sirve sola.
  assert.equal(L.cxCajaDeLista(20, "GRAMPA INVENTADA 1/2 X 10 UNID.", 10000, 21000), 20);
  assert.equal(L.cxBolsaDeTit("GRAMPA INVENTADA 1/2 X 10 UNID.", 10000, 21000 / 20), 10, "y después, por 10");
  assert.equal(L.cxCajaDeLista(12, "CODO INVENTADO 1/2 X 6 UNID.", 600, 1260), 12, "la caja de 12, de a 6");
  assert.equal(L.cxCajaDeLista(10, "GRAMPA INVENTADA 110 X 30 X 2 UNID.", 1600, 8400), 10, "la caja de 10, de a 2");
});
test("la caja entera, o un precio que no cierra, no se toca", () => {
  assert.equal(L.cxCajaDeLista(20, "GRAMPA INVENTADA X 20 UNID.", 20000, 21000), 0, "acá se vende la caja entera");
  assert.equal(L.cxCajaDeLista(20, "GRAMPA INVENTADA 110 X 10", 20000, 21000), 0, "el 10 es una medida");
  assert.equal(L.cxCajaDeLista(20, "GRAMPA INVENTADA X 10 UNID.", 27000, 21000), 0, "de a 10 queda muy lejos del de hoy");
  assert.equal(L.cxCajaDeLista(0, "GRAMPA INVENTADA X 10 UNID.", 10000, 21000), 0, "la descripción no dice caja");
  assert.equal(L.cxCajaDeLista(20, "GRAMPA INVENTADA X 10 UNID.", 0, 21000), 0, "sin precio de hoy no se adivina");
});

/* ------------------------------------------------ la lista sin títulos */
const ARTS = [
  { cod: "P1", tit: "ACOPLE INVENTADO 1/2", prov: "MARCA UNO", fab: "QQ02", lista: 1400 },
  { cod: "P2", tit: "ACOPLE INVENTADO 3/4", prov: "MARCA UNO", fab: "QQ03 - 50", lista: 2050 },
  { cod: "P3", tit: "ARANDELA INVENTADA X 10 UNID.", prov: "MARCA UNO", fab: "QQ05", lista: 600 },
  { cod: "P4", tit: "CODO INVENTADO", prov: "MARCA UNO", fab: "QQ07", lista: 150 },
  { cod: "P5", tit: "FILTRO INVENTADO", prov: "MARCA DOS", fab: "QQ09", lista: 3000 },
  { cod: "P6", tit: "OTRA COSA", prov: "MARCA TRES", fab: "", lista: 10 },
];
const conocer = (v: unknown) => {
  const k = String(v ?? "").trim().toUpperCase();
  return ARTS.find((a) => a.cod === k || a.fab.replace(/\s+/g, "") === k.replace(/\s+/g, "") || L.cxFabSinCaja(a.fab) === k) || null;
};
const SIN_TITULOS = [
  ["", "ACOPLES INVENTADOS", "", "", "", ""],
  ["", "QQ02", "ACOPLE INVENTADO P/CAÑO 1/2", 50, 1500.5, 0.07],
  ["", "QQ03", "ACOPLE INVENTADO P/CAÑO 3/4", 50, 2200.25, 0.072],
  ["", "QQ04", "ACOPLE INVENTADO P/CAÑO 1", 30, 3100.1, ""],
  ["", "ARANDELAS INVENTADAS", "", "", "", ""],
  ["", "QQ05", "ARANDELA INVENTADA 1/2", 100, 63.6, 0.06],
  ["", "QQ07", "CODO INVENTADO", 20, 159.75, 0.068],
  ["", "QQ09", "FILTRO INVENTADO", 1, 3150, 0.05],
];

test("sin renglón de títulos: código, precio y descripción por lo que traen", () => {
  const c = L.cxSinTitulos(SIN_TITULOS, conocer);
  assert.deepEqual({ cod: c.cod, precio: c.precio, descr: c.descr }, { cod: 1, precio: 4, descr: 2 }, "la caja (50, 100) no es el precio, ni el % de aumento");
  assert.ok(c.fila >= 1 && c.fila <= 1, "los datos arrancan en el segundo renglón");
  assert.deepEqual(c.descuentos, []);
  assert.equal(c.conIva, false);
  assert.equal(L.cxSinTitulos([["a", "b"], ["c", "d"]], conocer), null, "sin códigos de Punto no se adivina");
});

test("sin títulos: los datos arrancan en el primer renglón con código y precio, aunque ese no esté cargado", () => {
  // Con MALVAR: los primeros 15 renglones no estaban en Punto y se salteaban.
  const antes = [["", "ACOPLES INVENTADOS", "", "", "", ""], ["", "ZZ01", "NO CARGADO 1", 10, 500, ""], ["", "ZZ02", "NO CARGADO 2", 10, 600, ""]];
  assert.equal(L.cxSinTitulos(antes.concat(SIN_TITULOS.slice(1)), conocer).fila, 1);
  const deUna = [["", "ZZ01", "NO CARGADO 1", 10, 500, ""]].concat(SIN_TITULOS.slice(1));
  assert.equal(L.cxSinTitulos(deUna, conocer).fila, 0, "sin nada arriba, desde el primero");
});

test("la marca de una lista sin nombre: la de los códigos", () => {
  const col = L.cxSinTitulos(SIN_TITULOS, conocer);
  const muchas = SIN_TITULOS.concat(SIN_TITULOS.slice(1, 4), SIN_TITULOS.slice(5, 7));
  assert.equal(L.cxMarcaPorCodigos(muchas, col, ARTS), "MARCA UNO");
  assert.equal(L.cxMarcaPorCodigos(SIN_TITULOS.slice(0, 3), col, ARTS), "", "con dos códigos no alcanza");
});

/* ------------------------------------------------ la lista sin códigos */
const SECCIONES = [
  ["Calle Inventada 123"],
  ["CIUDAD INVENTADA (1000) LISTA 94"],
  ["TEL: 011-0000-0000 // WhatsApp: 1100000000"],
  ["Mail: alguien@ejemplo.com"],
  ["PUERTAS INVENTADAS PARA GAS", "DTO:-20%"],
  ["MEDIDAS", "IMPORTE"],
  ["40 X 50 (MARCO CHAPA)", "$ 1040.00"],
  ["40 X 60 “ “", "$ 1144.00"],
  ["REJAS INVENTADAS"],
  ["“APROBADAS”"],
  ["15 x 15", "100 cm2 pasaje de aire", "$ 832.00neto"],
  ["20 X 20", "$1300.00neto"],
  ["ESTOS PRECIOS NO INCLUYEN IVA"],
  ["Calle Inventada 123"],
  ["GRAMPAS INVENTADAS", "DTO: -15-15%"],
  ["MEDIDAS", "IMPORTE"],
  ["OMEGA ½", "$ 156.00"],
  ["MEDIA OMEGA 1 1/4", "$ 312.00"],
  ["PUERTAS INVENTADAS DE PASO DTO:-20%"],
  ["ACERO"],
  ["15 X 15", "$ 14.560,00"],
  ["CHAPA DE Hº"],
  ["15 X 15", "$ 7280.00"],
  ["REFORZADA", "LIVIANA"],
  ["$ 99999.99", "$ 88888.88"],
];

test("el PDF por secciones: cada precio con su sección, el subtítulo y su renglón", () => {
  const f = L.renglonesPdf(SECCIONES);
  assert.deepEqual(f[0], ["Código", "Descripción", "Precio"]);
  const d = Object.fromEntries(f.slice(1).map((x: string[]) => [x[1], x[2]]));
  assert.deepEqual(Object.keys(d), [
    "PUERTAS INVENTADAS PARA GAS 40 X 50 (MARCO CHAPA)",
    "PUERTAS INVENTADAS PARA GAS 40 X 60",
    "REJAS INVENTADAS APROBADAS 15 x 15 100 cm2 pasaje de aire",
    "REJAS INVENTADAS APROBADAS 20 X 20",
    "GRAMPAS INVENTADAS OMEGA 1/2",
    "GRAMPAS INVENTADAS MEDIA OMEGA 1 1/4",
    "PUERTAS INVENTADAS DE PASO ACERO 15 X 15",
    "PUERTAS INVENTADAS DE PASO CHAPA DE Hº 15 X 15",
  ]);
  assert.deepEqual(Object.values(d), [1040, 1144, 832, 1300, 156, 312, 14560, 7280]);
  assert.ok(f.every((x: string[]) => x[0] === "" || x[0] === "Código"), "sin códigos");
});
test("un PDF con códigos o con pocos precios no es de estos (lo lee la IA, como antes)", () => {
  assert.deepEqual(L.renglonesPdf(SECCIONES.slice(0, 8)), [], "dos precios no son una lista");
  const conCodigos = [["REPUESTOS"], ...["AB102", "AB103", "AB104", "AB105", "AB106"].map((c, i) => [c + " ARANDELA INVENTADA", "$ " + (100 + i) + ".50"])];
  assert.deepEqual(L.renglonesPdf(conCodigos), []);
  assert.deepEqual(L.renglonesPdf([]), []);
});

const METAL = [
  { cod: "M1", tit: "PUERTA INVENTADA GAS 40 X 50", prov: "METAL", lista: 1000 },
  { cod: "M2", tit: "PUERTA INVENTADA GAS 40 X 60", prov: "METAL", lista: 1100 },
  { cod: "M3", tit: "REJA INVENTADA 15 APROBADA", prov: "METAL", lista: 800 },
  { cod: "M4", tit: "REJA INVENTADA 20 APROBADA", prov: "METAL", lista: 1250 },
  { cod: "M5", tit: "GRAMPA OMEGA 1/2", prov: "METAL", lista: 150 },
  { cod: "M6", tit: "GRAMPA MEDIA OMEGA 11/4", prov: "METAL", lista: 300 },
  { cod: "M7", tit: "PUERTA ACERO 15 X 15", prov: "METAL", lista: 14000 },
  { cod: "M8", tit: "PUERTA CHAPA 15 X 15", prov: "METAL", lista: 7000 },
  { cod: "M9", tit: "PUERTA CHAPA 15 X 25", prov: "METAL", lista: 9820 },
];

test("sin códigos: cada artículo va con el renglón que tiene su precio por el aumento de todos", () => {
  const f = L.renglonesPdf(SECCIONES);
  const x = L.cxCruzarPorPrecio(f, { fila: 1, cod: 0, descr: 1, precio: 2, descuentos: [], conIva: false }, METAL);
  assert.equal(Math.round(x.aumento * 1000) / 1000, 1.04);
  assert.equal(x.cruzados, 8);
  const de = Object.fromEntries(x.filas.slice(1).filter((r: string[]) => r[0] !== "(sin código)").map((r: (string | number)[]) => [r[0], r[2]]));
  assert.deepEqual(de, { M1: 1040, M2: 1144, M3: 832, M4: 1300, M5: 156, M6: 312, M7: 14560, M8: 7280 });
  assert.ok(!("M9" in de), "la medida que no está en la lista queda como está");
  assert.deepEqual(x.col, { fila: 1, cod: 0, descr: 1, precio: 2, descuentos: [], conIva: false });
});
test("dos renglones con el mismo aumento: gana el de las medidas del artículo", () => {
  const f = [["Código", "Descripción", "Precio"], ["", "PUERTA 15 X 15", 1040], ["", "PUERTA 20 X 20", 1040.4], ["", "REJA 30", 520], ["", "REJA 40", 624], ["", "TAPA 50", 104]];
  const arts = [{ cod: "A", tit: "PUERTA 20 X 20", lista: 1000.2 }, { cod: "B", tit: "REJA 30", lista: 500 }, { cod: "C", tit: "REJA 40", lista: 600 }, { cod: "D", tit: "TAPA 50", lista: 100 }];
  const x = L.cxCruzarPorPrecio(f, { fila: 1, cod: 0, descr: 1, precio: 2, descuentos: [], conIva: false }, arts);
  assert.deepEqual(x.filas.find((r: string[]) => r[0] === "A"), ["A", "PUERTA 20 X 20", 1040.4]);
});
test("si cada uno sube distinto no se adivina nada", () => {
  const f = [["Código", "Descripción", "Precio"], ["", "UNO 10", 110], ["", "DOS 20", 230], ["", "TRES 30", 390], ["", "CUATRO 40", 570]];
  const arts = [{ cod: "A", tit: "UNO 10", lista: 100 }, { cod: "B", tit: "DOS 20", lista: 200 }, { cod: "C", tit: "TRES 30", lista: 300 }, { cod: "D", tit: "CUATRO 40", lista: 400 }];
  const x = L.cxCruzarPorPrecio(f, { fila: 1, cod: 0, descr: 1, precio: 2, descuentos: [], conIva: false }, arts);
  assert.equal(x.cruzados, 0);
  assert.equal(x.aumento, null);
});

/* ------------------------------------------------ V.0.12.114: más listas de proveedores
   Damián, 18/12/2026: "aprende a leer las listas de precios de esos proveedores
   asi cuando se suban desde el punto ya queden". Datos inventados. */

// La lectura del .xlsx, con lo mínimo de afuera.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const X: any = new Function(
  "const desescapar = t => String(t).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '\"').replace(/&apos;/g, \"'\").replace(/&amp;/g, '&');" +
  "const arreglarRotos = f => f; const FOTO_HOJA = 'foto-de-prueba';" +
  trozo("xlsx") + "; return { filasXlsx };")();

/** Un .xlsx de verdad (un zip sin comprimir), con las hojas que se le den. */
function xlsx(hojas: { nombre: string; filas: (string | number)[][]; estado?: string }[], extra: Record<string, string> = {}): ArrayBuffer {
  const cel = (v: string | number, ref: string) => typeof v === "number" ? `<c r="${ref}"><v>${v}</v></c>`
    : `<c r="${ref}" t="inlineStr"><is><t>${v.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</t></is></c>`;
  const hojaXml = (filas: (string | number)[][]) => "<worksheet><sheetData>" + filas.map((f, i) => `<row r="${i + 1}">` +
    f.map((v, j) => v === "" ? "" : cel(v, String.fromCharCode(65 + j) + (i + 1))).join("") + "</row>").join("") + "</sheetData></worksheet>";
  const archivos: Record<string, string> = {
    "xl/workbook.xml": "<workbook><sheets>" + hojas.map((h, i) => `<sheet name="${h.nombre}" sheetId="${9 - i}"${h.estado ? ` state="${h.estado}"` : ""} r:id="rId${i + 1}"/>`).join("") + "</sheets></workbook>",
    "xl/_rels/workbook.xml.rels": "<Relationships>" + hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("") + "</Relationships>",
  };
  hojas.forEach((h, i) => { archivos[`xl/worksheets/sheet${i + 1}.xml`] = hojaXml(h.filas); });
  Object.assign(archivos, extra);
  const partes: Buffer[] = [], central: Buffer[] = [];
  let pos = 0;
  for(const [nombre, texto] of Object.entries(archivos)){
    const n = Buffer.from(nombre), d = Buffer.from(texto, "utf8");
    const loc = Buffer.alloc(30), cen = Buffer.alloc(46);
    loc.writeUInt32LE(0x04034b50, 0); loc.writeUInt32LE(d.length, 18); loc.writeUInt32LE(d.length, 22); loc.writeUInt16LE(n.length, 26);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt32LE(d.length, 20); cen.writeUInt32LE(d.length, 24); cen.writeUInt16LE(n.length, 28); cen.writeUInt32LE(pos, 42);
    partes.push(loc, n, d); central.push(cen, n); pos += 30 + n.length + d.length;
  }
  const c = Buffer.concat(central), fin = Buffer.alloc(22), k = Object.keys(archivos).length;
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(k, 8); fin.writeUInt16LE(k, 10); fin.writeUInt32LE(c.length, 12); fin.writeUInt32LE(pos, 16);
  const b = Buffer.concat([...partes, c, fin]);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
}

// Como la de la tornería: primero la versión vieja, en grilla y sin códigos;
// después la de códigos, con el membrete arriba.
const GRILLA = { nombre: "VERSION VIEJA", filas: [
  ["Vig. desde", 46371, "", "TORNERÍA", "", "BONIFICACION", "", 0.25],
  ["Buje inventado", "", "", "", "", "", "3/4 x 1/2---", 3171],
  ["1/4 x 1/8---", 1117, "", "1/2 x 1/8---", 1733, "", "3/4 x 3/8---", 3171],
  ["Codo inventado ---", 1453, "", "1/2 x 1/4---", 1700, "", "Lista de mayo", 4239],
] };
const CODIGOS = { nombre: "LISTA CON CODIGOS", filas: [
  ["Vig. desde", "TORNERÍA", "BONIFICACION", "", 0.25],
  ["Precios mas IVA, sujeto a cambios"],
  ["COD_ARTIC", "DESCRIP", "PRECIO"],
  ["QQ12", "ABRAZADERA INVENTADA 1/2", 1313],
  ["QQ34", "ABRAZADERA INVENTADA 3/4", 1357],
] };

test("con varias hojas, la de la lista: la primera que tiene títulos de código y precio", async () => {
  const con = await X.filasXlsx(xlsx([GRILLA, CODIGOS]), true, L.cxHayCabecera);
  assert.deepEqual(con[2], ["COD_ARTIC", "DESCRIP", "PRECIO"]);
  assert.deepEqual(con[3], ["QQ12", "ABRAZADERA INVENTADA 1/2", 1313]);
  const sin = await X.filasXlsx(xlsx([GRILLA, CODIGOS]), true);
  assert.equal(sin[0][0], "Vig. desde", "sin elegir, la primera hoja, como siempre");
  assert.equal(sin[1][0], "Buje inventado");
  const ninguna = await X.filasXlsx(xlsx([GRILLA, { nombre: "OTRA", filas: [["nada"], ["que ver"]] }]), true, L.cxHayCabecera);
  assert.equal(ninguna[1][0], "Buje inventado", "si ninguna es una lista, la primera");
});

test("la grilla sin códigos no es una lista (un «Codo» no es el título Código)", () => {
  assert.equal(L.cxHayCabecera(GRILLA.filas), false);
  assert.equal(L.cxHayCabecera(CODIGOS.filas), true);
});

test("los títulos repetidos que corren el precio de columna (la de Klingspor)", () => {
  const filas = [
    ["LIJAS INVENTADAS"],
    ["Código", "Descripción", "Precio unitario", "Precio unitario x 50 unidades"],
    [111, "Lija inventada grano 80", 512, 486.4],
    ["Lija para madera"],
    ["Código", "Descripción", "Precio unitario", "Precio unitario x 50 unidades"],
    [112, "Lija inventada grano 120", 533, 506.35],
    ["DISCOS INVENTADOS"],
    ["Código", "Descripción", "", "Precio unitario"],
    [221, "Disco inventado 115", "", 2875],
    [222, "Disco inventado 180", "", 4410],
  ];
  const col = { fila: 2, cod: 0, descr: 1, precio: 2, descuentos: [], conIva: false };
  const f = L.cxReCabeceras(filas, col);
  assert.deepEqual(f.slice(2).filter((x: (string | number)[]) => typeof x[0] === "number").map((x: (string | number)[]) => [x[0], x[2]]),
    [[111, 512], [112, 533], [221, 2875], [222, 4410]]);
  assert.deepEqual(filas[8], [221, "Disco inventado 115", "", 2875], "la lista que vino no se toca");
  const parte = filas.slice(0, 6);
  assert.equal(L.cxReCabeceras(parte, col), parte, "si el precio no se corre, quedan las mismas filas");
});

test("si el título repetido no tiene el precio elegido, sigue la columna de antes", () => {
  const filas = [
    ["Código", "Descripción", "Precio unitario x 50 unidades", "Precio unitario"],
    [111, "Lija inventada grano 80", 486.4, 512],
    ["Código", "Descripción", "", "Precio unitario"],
    [221, "Disco inventado 115", "", 2875],
  ];
  const f = L.cxReCabeceras(filas, { fila: 1, cod: 0, descr: 1, precio: 2, descuentos: [], conIva: false });
  assert.deepEqual(f[3], [221, "Disco inventado 115", "", 2875], "eligieron «x 50 unidades» y ahí no hay: queda sin precio, como antes");
});

/* ------------------------------------------------ V.0.12.115: PROTEC y TRICOLOR
   PROTEC manda una lista de muchas marcas con el código de la marca adelante
   ("DOG54010" es el 54010 de DOGO) y sus bonificaciones en fracción (0,3 = 30 %),
   que no son las de Conesa. Damián, 18/12/2026: "Sí, dejá los nuestros".
   TRICOLOR solo dice quién es en el membrete (el mail y el Instagram). */

test("el código del proveedor con la marca adelante: DOG54321 es el 54321 de DOGO", () => {
  assert.deepEqual(L.cxFabsDe({ cod: "Q1", fab: "54321", prov: "DOGO" }), ["54321", "DOG54321"]);
  assert.deepEqual(L.cxFabsDe({ cod: "Q2", fab: "DOG11111", prov: "DOGO" }), ["DOG11111"], "si ya la trae, no se repite");
  assert.deepEqual(L.cxFabsDe({ cod: "Q3", fab: "70123", prov: "DELTA PLUS" }), ["70123", "DEL70123"]);
  assert.deepEqual(L.cxFabsDe({ cod: "Q4", fab: "777", prov: "3M" }), ["777"], "una marca sin tres letras no lleva");
  assert.deepEqual(L.cxFabsDe({ cod: "Q5", fab: "ARA5 - 500", prov: "MALVAR" }), ["ARA5-500", "ARA5"], "la caja atrás, como antes");
  assert.deepEqual(L.cxFabsDe({ cod: "Q6", fab: "", prov: "DOGO" }), []);
});

test("la marca de una lista de muchas marcas: la de más códigos, con el prefijo", () => {
  const arts = [
    ...["54321", "54322", "54323", "54324"].map((f, i) => ({ cod: "D" + i, fab: f, prov: "DOGO" })),
    { cod: "D9", fab: "DOG99999", prov: "DOGO" },
    { cod: "L1", fab: "LAB00001", prov: "LABOR" },
  ];
  const filas = [["MARCA", "CÓDIGO", "PRECIO SIN IVA"], ["DOGO", "DOG54321", 10], ["DOGO", "DOG54322", 10], ["DOGO", "DOG54323", 10],
    ["DOGO", "DOG54324", 10], ["DOGO", "DOG99999", 10], ["LABOR", "LAB00001", 10], ["BAHCO", "BAH00001", 10]];
  assert.equal(L.cxMarcaPorCodigos(filas, { fila: 1, cod: 1 }, arts), "DOGO");
});

test("las bonificaciones en fracción (0,3 es 30 %)", () => {
  const filas = [["CÓDIGO", "PRECIO", "BONIF. 1", "BONIF. 2", "DTO"], ["A", 10, 0.3, 0, 10], ["B", 10, 0.12, 0.4, 5], ["C", 10, "", 0, 0]];
  assert.equal(L.cxDtoEnFraccion(filas, 1, 2), true);
  assert.equal(L.cxDtoEnFraccion(filas, 1, 3), true);
  assert.equal(L.cxDtoEnFraccion(filas, 1, 4), false, "10 y 5 son por ciento");
  assert.equal(L.cxDtoEnFraccion([["C", "D"], ["A", 0], ["B", 0]], 1, 1), false, "todo en cero no dice nada");
});

test("los descuentos de la lista que no son los de ningún artículo no se usan (salvo que los elijas)", () => {
  const m = { col: { descuentos: [11, 12] }, recordada: false, dtosTocados: false, dtosComp: 18, dtosIg: 0 };
  assert.equal(L.cxDtosAjenos(m), true);
  assert.equal(L.cxDtosAjenos({ ...m, dtosIg: 1 }), false, "si alguno coincide, son los de la lista de siempre");
  assert.equal(L.cxDtosAjenos({ ...m, dtosComp: 2 }), false, "con dos no alcanza para saber");
  assert.equal(L.cxDtosAjenos({ ...m, recordada: true }), false, "las columnas que quedaron guardadas mandan");
  assert.equal(L.cxDtosAjenos({ ...m, dtosTocados: true }), false, "si los tildaste vos, van");
  assert.equal(L.cxDtosAjenos({ ...m, col: { descuentos: [] } }), false);
});

test("la marca en el membrete: el mail, el Instagram o la página", () => {
  const membrete = "ESPEJOS - BOTIQUINES Tel./Fax 1234-5678 e-mail: inventadoarg@gmail.com Instagram: @inventadoarg";
  assert.equal(L.cxNombraMarca(membrete, "INVENTADO"), true);
  assert.equal(L.cxNombraMarca("VENTAS@INVENTADOSASOCIADOS.COM - WWW.INVENTADOSASOCIADOS.COM", "INVENTADOS"), true);
  assert.equal(L.cxNombraMarca("lista de INVENTADO 2026", "INVENTADO"), true, "la palabra sola, como siempre");
  assert.equal(L.cxNombraMarca("plásticos inventados", "INVENTADO"), false, "otra palabra que empieza igual no es la marca");
  assert.equal(L.cxNombraMarca("@dogoarg", "DOGO"), false, "con menos de cinco letras, solo la palabra entera");
  assert.equal(L.cxNombraMarca("ventas@gmail.com", "GMAIL"), false, "el dominio del mail de cualquiera no es una marca");
});

test("el membrete dibujado del Excel viene con las filas", async () => {
  const conDibujo = xlsx([{ nombre: "Lista", filas: [["COD.", "Descripción", "Precio de Lista"], ["Q1", "BOTIQUÍN INVENTADO", 1234.5]] }],
    { "xl/drawings/drawing1.xml": "<xdr:wsDr><a:p><a:r><a:t>ESPEJOS Y BOTIQUINES</a:t></a:r></a:p><a:p><a:r><a:t>e-mail: inventadoarg@gmail.com</a:t></a:r></a:p></xdr:wsDr>" });
  const f = await X.filasXlsx(conDibujo, true, L.cxHayCabecera);
  assert.equal(f.membrete, "ESPEJOS Y BOTIQUINES e-mail: inventadoarg@gmail.com");
  const sin = await X.filasXlsx(xlsx([CODIGOS]), true);
  assert.equal(sin.membrete, "");
});

test("una lista de muchas marcas: si ninguna gana sola, el proveedor de más códigos", () => {
  const arts = [
    ...["54321", "54322", "54323", "54324", "54325"].map((f, i) => ({ cod: "D" + i, fab: f, prov: "DOGO", cat: "PROV UNO" })),
    { cod: "L1", fab: "LAB00001", prov: "LABOR", cat: "PROV UNO" }, { cod: "L2", fab: "LAB00002", prov: "LABOR", cat: "PROV UNO" },
    ...["BAH001", "BAH002", "BAH003"].map((f, i) => ({ cod: "B" + i, fab: f, prov: "BAHCO", cat: "PROV DOS" })),
  ];
  const cods = ["DOG54321", "DOG54322", "DOG54323", "DOG54324", "DOG54325", "LAB00001", "LAB00002", "BAH001", "BAH002", "BAH003"];
  assert.equal(L.cxMarcaPorCodigos([["CÓDIGO", "PRECIO"], ...cods.map(c => [c, 10])], { fila: 1, cod: 0 }, arts), "DOGO");
  // Con números sueltos, que pueden ser códigos de Conesa, el proveedor no decide.
  const nums = [
    ...["1001", "1002", "1003", "1004", "1005"].map(c => ({ cod: c, fab: "", prov: "MARCA X", cat: "PROV UNO" })),
    ...["1006", "1007", "1008"].map(c => ({ cod: c, fab: "", prov: "MARCA Y", cat: "PROV UNO" })),
    ...["1009", "1010", "1011"].map(c => ({ cod: c, fab: "", prov: "MARCA Z", cat: "PROV DOS" })),
  ];
  const filasN = [["CÓDIGO", "PRECIO"], ...nums.map(a => [a.cod, 10])];
  assert.equal(L.cxMarcaPorCodigos(filasN, { fila: 1, cod: 0 }, nums), "");
});

test("cargados con el código de Conesa: el número del código de la lista en el nombre (TRICOLOR)", () => {
  const filas = [["Descripción", "COD.", "Precio de Lista"], ["Botiquín uno", 381, 5003], ["Espejo dos", "711 c/r", 4007],
    ["Espejo tres", "2057", 3011], ["Espejo cuatro", "2057 C", 3109], ["Repisa", "ESQ", 1013], ["Tornillo", "100", 17]];
  const col = { fila: 1, cod: 1, precio: 2, descuentos: [] };
  const arts = [{ cod: "Q1", tit: "BOT.381 INVENTADO 40X50", fab: "Q1" }, { cod: "Q2", tit: "ESPEJO 711 C/REPISA", fab: "Q2" },
    { cod: "Q3", tit: "ESPEJO 2057 REDONDO" }, { cod: "Q4", tit: "PERCHA 100 MM" }, { cod: "Q5", tit: "TOALLERO 100 CM" }];
  const x = L.cxCruzarPorNumero(filas, col, arts);
  assert.deepEqual(x.filas.slice(1).map((f: any[]) => f[1]), ["Q1", "Q2", "2057", "2057 C", "ESQ", "100"],
    "2057 está dos veces (2057 y 2057 C) y el 100 lo piden dos: no se tocan");
  assert.deepEqual(x.de, { Q1: "381", Q2: "711 c/r" });
  assert.equal(x.cruzados, 2);
  assert.equal(filas[1][1], 381, "la lista que vino no se toca");
});

test("sin títulos: el código es la columna con más artículos distintos, no la cantidad que coincide con códigos cortos", () => {
  // V.0.12.116: en Punto hay códigos de Conesa de dos o tres números ("10",
  // "20"), y en la lista de MALVAR la cantidad mínima (10, 20, 50) se repite
  // en cada renglón: por renglones ganaba esa columna y no se encontraba nada.
  const cortos = ["10", "20", "50", "100"].map((c) => ({ cod: c, tit: "OTRO INVENTADO " + c, prov: "MARCA TRES", fab: "", lista: 999 }));
  const todos = ARTS.concat(cortos);
  const conocer2 = (v: unknown) => {
    const k = String(v ?? "").trim().toUpperCase();
    return todos.find((a) => a.cod === k || (a.fab && a.fab.replace(/\s+/g, "") === k) || (a.fab && L.cxFabSinCaja(a.fab) === k)) || null;
  };
  const relleno = Array.from({ length: 12 }, (_, i) => ["", "ZZ" + (10 + i), "NO CARGADO " + i, [10, 20, 50, 100][i % 4], 400 + i, ""]);
  const c = L.cxSinTitulos(SIN_TITULOS.concat(relleno), conocer2);
  assert.equal(c.cod, 1, "la cantidad (10, 20, 50, 100) no es el código");
  assert.equal(c.precio, 4);
});

test("columnas recordadas sin la descripción: se usa la adivinada", () => {
  // V.0.12.118: las de MALVAR quedaron guardadas sin la descripción.
  const guardada = { fila: 1, cod: 1, precio: 4, descuentos: [], conIva: false, titulos: ["", "ACOPLES INVENTADOS"] };
  assert.equal(L.cxConDescr(guardada, { descr: 2 }).descr, 2);
  assert.equal(L.cxConDescr(Object.assign({ descr: 3 }, guardada), { descr: 2 }).descr, 3, "la guardada gana");
  assert.equal(L.cxConDescr(guardada, { descr: -1 }).descr, undefined, "si no se adivinó, como antes");
  assert.equal(guardada.hasOwnProperty("descr"), false, "la guardada no se toca");
});

/* V.0.12.119: RedEco y Koden mandan PDF con un renglón por artículo: el
   código, la medida, el embalaje y el precio unitario al final. El texto del
   PDF no trae las celdas vacías y los títulos vienen partidos en tres
   renglones: no hay fila de títulos y la grilla perdía los códigos. */
const RENGLONES_PDF = [
  ["LISTA DE PRECIOS"], ["Revisión Nº 9 / Diciembre 2026"], ["VE-X01-R1 - Rev 2"], ["CAÑOS INVENTADOS"],
  ["Embalaje", "Precio"], ["Descripción", "Vista", "Código Unidad", "Ø"], ["Bolsa", "Bolsón", "Unitario"],
  ["QX12320", "32", "10", "1.111,11"],
  ["Caño inventado"],
  ["QX12400", "40", "5", "12.345,67"],
  ["Flexible inventado", "QF12500", "M 1/2\" - H 1/2\"", "50 cm", "10", "50", "2.222,22"],
  ["QX1100", "1\"", "10 m", "10", "100", "333,33"],
  ["CODOS INVENTADOS"],
  ["QC20000", "20", "25", "300", "444,44"],
  ["PLAZO DE ENTREGA MÁXIMO: 5 DÍAS HÁBILES"], ["Página 2 de 2"],
];

test("PDF con un renglón por artículo (RedEco, Koden): código, descripción y el precio del final", () => {
  const t = L.codigosPdf(RENGLONES_PDF);
  assert.deepEqual(t[0], ["Código", "Descripción", "Precio"]);
  assert.deepEqual(t.slice(1).map((f: unknown[]) => [f[0], f[2]]),
    [["QX12320", 1111.11], ["QX12400", 12345.67], ["QF12500", 2222.22], ["QX1100", 333.33], ["QC20000", 444.44]],
    "el precio es el del final (no el embalaje ni la medida), con la coma decimal");
  assert.match(t[3][1], /CAÑOS INVENTADOS.*Flexible inventado.*1\/2/, "la sección, lo de adelante del código y la medida");
  assert.match(t[5][1], /^CODOS INVENTADOS/, "cada uno con su sección");
  assert.equal(L.cxHayCabecera(t), true, "queda con fila de títulos");
});

test("PDF sin códigos (METALCOR) o con pocos: el lector por renglones no se mete", () => {
  assert.deepEqual(L.codigosPdf([["PUERTAS INVENTADAS"], ["15 X 15", "$ 1000.00"], ["20 X 20", "$ 1100.00"]]), []);
  assert.deepEqual(L.codigosPdf(RENGLONES_PDF.slice(0, 10)), [], "con dos artículos no alcanza");
});

/* V.0.12.119: dos artículos de Punto con el mismo código de fabricante
   (REDECO tiene el TR63400 dos veces). Antes ese código de la lista salía
   como «no cargado»; ahora van los dos, para revisar. */
test("el código de fabricante que tienen dos artículos: van los dos (antes salía «no cargado»)", () => {
  const uno = { cod: "9001", prov: "MARCA INVENTADA", fab: "QT6340 0" };
  const dos = { cod: "9002", prov: "MARCA INVENTADA", fab: "QT63400" };
  const solo = { cod: "9003", prov: "MARCA INVENTADA", fab: "QC20000" };
  const deMarca = new Map([uno, dos, solo].map(a => [a.cod, a]));
  const porFab = L.cxIndiceFab(deMarca.values(), L.cxFabsDe);
  assert.deepEqual(L.cxArtsDeCodigo("QT63400", deMarca, porFab), { arts: [uno, dos], porFab: "QT63400" });
  assert.deepEqual(L.cxArtsDeCodigo("qc 20000", deMarca, porFab), { arts: [solo], porFab: "qc 20000" }, "el de uno solo, como antes");
  assert.deepEqual(L.cxArtsDeCodigo("9003", deMarca, porFab), { arts: [solo], porFab: "" }, "el código de Punto primero");
  assert.deepEqual(L.cxArtsDeCodigo("QX99999", deMarca, porFab), { arts: [], porFab: "" });
});

test("PDF con dos precios por renglón (lista y con IVA): el lector por renglones no elige, sigue como antes", () => {
  const dos = [["QX12320", "32", "1.000,00", "1.210,00"], ["QX12400", "40", "2.000,00", "2.420,00"], ["QX12500", "50", "3.000,00", "3.630,00"],
    ["QX12630", "63", "4.000,00", "4.840,00"], ["QX12750", "75", "5.000,00", "6.050,00"], ["QX20200", "20", "6.000,00", "7.260,00"]];
  assert.deepEqual(L.codigosPdf(dos), []);
});

/* V.0.12.128: Damián, 22/12/2026, con el pedido de DISTRIBUIDORA EL RAPIDO
   ("aca tenes la lista nueva del rapido para que trates de entenderla y
   leerla"). Es el Excel de una nota de pedido: NUMERO, CODIGOCLIENTE,
   NOMBRECLIENTE, CODIGOPRODUCTO, DESCRIPCION, CANTIDAD, PRECIO… Punto tomaba
   el código del cliente como el del artículo (y la marca salía del nombre del
   cliente) y el código del producto como la descripción. */
test("el pedido de El Rápido: el código es el del producto, no el del cliente", () => {
  const filas = [["NUMERO", "CODIGOCLIENTE", "NOMBRECLIENTE", "CODIGOPRODUCTO", "DESCRIPCION", "CANTIDAD", "PRECIO", "LISTAPRECIO", "MONEDA"],
    [11111, 11111, "Cliente Inventado srl", "QQAB9", "ABRAZADERA INVENTADA  U.", 30, 1000.5, 2, "PESOS"]];
  const c = L.cxAdivinarCols(filas, 1);
  assert.equal(c.cod, 3, "CODIGOPRODUCTO");
  assert.equal(c.descr, 4, "DESCRIPCION, no CODIGOPRODUCTO");
  assert.equal(c.precio, 6, "PRECIO, no LISTAPRECIO (el número de la lista)");
  assert.equal(c.conIva, false);
});
test("las listas de siempre: código y precio como antes; la descripción, la que se llama así", () => {
  const de = (h: string[]) => { const c = L.cxAdivinarCols([h, []], 1); return [c.cod, c.precio, c.descr]; };
  assert.deepEqual(de(["Código", "Descripción", "Precio"]), [0, 2, 1]);
  assert.deepEqual(de(["Artículo", "Descripción", "Lista"]), [0, 2, 1], "sin título de código, la primera (antes la descripción salía «Artículo», el código)");
  assert.deepEqual(de(["Código", "Producto", "Neto s/IVA"]), [0, 2, 1]);
  assert.deepEqual(de(["Cód. Cliente", "Detalle", "Precio"]), [0, 2, 1], "si no hay otro código, el que haya");
  assert.deepEqual(de(["Rubro", "Código", "Descripción", "Distribuidor sin IVA", "Distribuidor con IVA", "Precio WEB"]), [1, 3, 2]);
});

/* El mismo pedido: en Punto la VIRUTA tiene la lista de la bolsa de 10 y un
   90 % de descuento que la deja por unidad; el pedido la trae por unidad.
   Sin esto salía "baja 89,6 %" y, tildada, el costo quedaba diez veces más
   bajo. */
test("la bolsa que en Punto se hace con un descuento (90 % = 1/10)", () => {
  assert.equal(L.cxBolsaDeDto([25, 90], 20000, 2080), 10, "subió 4 % por unidad");
  assert.equal(L.cxBolsaDeDto([25, 95], 20000, 1040), 20, "95 % es 1/20");
  assert.equal(L.cxBolsaDeDto([90], 20000, 20800), 0, "la lista ya viene por bolsa: nada");
  assert.equal(L.cxBolsaDeDto([25], 20000, 2080), 0, "sin un descuento que divida, nada (lo ve el salto)");
  assert.equal(L.cxBolsaDeDto([33], 20000, 2080), 0, "33 % no es una división");
  assert.equal(L.cxBolsaDeDto([90], 20000, 600), 0, "de a 10 queda muy lejos del de hoy");
  assert.equal(L.cxBolsaDeDto([90], 0, 2080), 0, "sin precio de hoy no se adivina");
  assert.equal(L.cxBolsaDeDto(undefined, 20000, 2080), 0);
});

/* V.0.12.142: Damián, 23/12/2026, con las listas de AMUBE ("amube tambien
   cambio los precios fijate"). Vienen dos archivos: la lista, con el código de
   barras en la primera columna y el precio con 10, 15 y 20 % menos en tres
   columnas; y la planilla de la nota de pedido, con el precio sin descuento.
   Punto tomaba el código de barras como el código: no encontraba ninguno. */
const TIT_AMUBE = ["Cod. De Barra", "CODIGO", "PRODUCTO", "PRECIO UNITARIO 10%", "PRECIO UNITARIO 15%", "PRECIO UNITARIO 20%", "PRECIO DE VENTA SUGERIDO PLATAFORMAS DIGITALES"];
const TIT_PLANILLA = ["EAN", "CODIGO", "PRODUCTO", "PRECIO", "CANT.", "IMPORTE"];
test("la lista de AMUBE: el código es CODIGO, no el de barras; el precio, el primero (10 %)", () => {
  assert.deepEqual(L.cxAdivinarCols([TIT_AMUBE, []], 1), { cod: 1, precio: 3, descuentos: [], conIva: false, descr: 2 });
  const p = L.cxAdivinarCols([TIT_PLANILLA, []], 1);
  assert.deepEqual([p.cod, p.precio, p.descr], [1, 3, 2]);
  const solo = L.cxAdivinarCols([["Código de barras", "Descripción", "Precio"], []], 1);
  assert.equal(solo.cod, 0, "si el único código es el de barras, ese, como antes");
});
test("la planilla de la nota de pedido de AMUBE va con el 10 % menos; la lista, tal cual", () => {
  const { CX_REGLAS } = new Function(AYUDAS + trozo("reglas") + "; return { CX_REGLAS };")();
  const r = CX_REGLAS.amube;
  const planilla = [["", "", "", "NOTA DE PEDIDO"], ["LISTA N 1"], TIT_PLANILLA, ["779", "3000 - 0001111", "Vanitory INVENTADO", 1000, "", 0]];
  assert.equal(r.deLista(planilla, { fila: 3, precio: 3 }), 0.9);
  assert.equal(r.deLista([["LISTA N° 1"], TIT_AMUBE, []], { fila: 2, precio: 3 }), 1);
  assert.equal(r.deLista([["LISTA N° 1"], TIT_PLANILLA, []], { fila: 2, precio: 3 }), 1, "sin «nota de pedido» no se adivina");
});

/* V.0.12.147: HEINEKEN (termotanques). Damián, 24/12/2026: "aca te paso listas
   nuevas de heineken… actualiza y aprende a leerlas". Dos PDF sin códigos (la
   línea común y la Exclusive), con dos precios por modelo: el del proveedor y
   el sugerido para MercadoLibre. El texto del PDF viene partido: un precio
   puede quedar en dos renglones. Precios inventados. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const H: any = new Function(AYUDAS + trozo("reglas") + trozo("listas-prov") + trozo("porDescr") +
  "; return { heinekenPdf, cxCruzarPorDescr, CX_REGLAS, cxAdivinarCols, cxHayCabecera, cxNombraMarca };")();
const HK_COMUN = [
  ["HEINEKEN", "Administración y Ventas"], ["TERMOPAL S.A", ".", "Calle 123"], ["LISTA DE PRECIOS Nº 1 (Vigencia 1/1/2020)"], ["TERMOTANQUES"],
  ["ELECTRICOS PRECIO", "PRECIOS MINIMOS ML 1PAGO"],
  ["30 LITROS 1.030,00", "$2.030,00"], ["50 LITROS 1.050,00", "$ 2.050,00"], ["120 LITROS 1.120,00", "$ 2.120,00"],
  ["ELECTRICOS INFERIOR"], ["PRECIO", "PRECIOS MINIMOS ML 1PAGO"],
  ["50 LITROS 1.055,00", "$ 2.055,00"],
  ["GAS: Natural/Envasado"], ["PRECIO", "PRECIOS MINIMOS ML 1 PAGO"],
  ["40 LITROS Alta Rec. C/INF o SUP 1.440,00", "$ 2.440,00"], ["50 LITROS 1.450,00"], ["$2.450,00"], ["150 LITROS"], ["1.415,00", "$ 2.415,00"],
  ["EN CASO DE SOLICITAR HASTA 80 LITROS PARA", "COLOGAR SE DEBE ADICIONES $9.0", "00 +"], ["IVA"], ["LOS PRECIOS NO INCLUYEN I.V.A."],
];
const HK_EXCLUSIVE = [
  ["HEINEKEN", "Administración y Ventas"], ["TERMOPAL S.A", "."], ["LISTA DE PRECIOS Nº", "1 (VIGENTE 1-1-2020)"], ["TERMOTANQUES HEINEKEN LINEA EXCLUSIVE"],
  ["Gas Natural/Envasado", "Precios__Precios sugeridos ML"],
  ["25 LTS. A.RECUP. SUPERIOR", "$ 1.625,00", "$ 2.625,00"], ["40 LTS. A.RECUP.SUPERIOR", "$ 1.640,00", "$ 2.640,00"],
  ["ELECTRICOS ALT", "A RECUPERACION"],
  ["50 LTS. A.REC. 3000 WTTS", "$"], ["1.750,00", "$ 2.750,00"], ["80 LTS.A.REC. 3000 WTTS", "$ 1.780,00", "$ 2.780,00"],
  ["120 LTS.A.REC. 3000 WTTS", "$ 1.712"], [",00", "$ 2.712,00"], ["80 LTS. A.REC. 3000 WT"], ["$ 1.888,00", "$ 2.888,00"], ["(BAJO MESADA)"],
  ["LOS PRECIOS NO INCLUYEN IVA"], ["PRECIOS VIGENTES: 2", "3/12/2020"],
];
const HK_ARTS = [
  ["1", "TERMOTANQUE HEINEKEN 120 LTS.AR ELE."], ["2", "TERMOTANQUE HEINEKEN 120 LTS.ELECT. 30"], ["3", "TERMOTANQUE HEINEKEN 150 LTS.G/N 27"],
  ["4", "TERMOTANQUE HEINEKEN 30 LTS ELECTRICO 950"], ["5", "TERMOTANQUE HEINEKEN 40 LTS.G/N A/R INFERI.COL 29"],
  ["6", "TERMOTANQUE HEINEKEN 50 LTS ELECTRICO INFERIOR (23)"], ["7", "TERMOTANQUE HEINEKEN 50 LTS.AR ELEC. 34"],
  ["8", "TERMOTANQUE HEINEKEN 50 LTS.ELECT. 20"], ["9", "TERMOTANQUE HEINEKEN 50 LTS.G/N 25"], ["10", "TERMOTANQUE HEINEKEN 80 LTS.AR ELE. 35"],
].map(([cod, tit]) => ({ cod, tit, prov: "HEINEKEN", lista: 1000 }));
const hkCruza = (pdf: string[][]) => {
  const filas = H.heinekenPdf(pdf), x = H.cxCruzarPorDescr(filas, { fila: 1, ...H.cxAdivinarCols(filas, 1) }, HK_ARTS, H.CX_REGLAS.heineken);
  return { precios: Object.fromEntries(x.filas.slice(1).filter((f: unknown[]) => f[0] !== "(sin código)").map((f: unknown[]) => [f[0], f[2]])),
    sinCargar: x.filas.filter((f: unknown[]) => f[0] === "(sin código)").map((f: unknown[]) => f[2]), dudosos: x.dudosos };
};
test("HEINEKEN: el PDF partido se lee por modelo, con el precio del proveedor y no el de MercadoLibre", () => {
  const filas = H.heinekenPdf(HK_COMUN);
  assert.equal(H.cxHayCabecera(filas), true);
  assert.deepEqual(filas.slice(1).map((f: unknown[]) => f[2]), [1030, 1050, 1120, 1055, 1440, 1450, 1415]);
  assert.deepEqual(H.heinekenPdf(HK_EXCLUSIVE).slice(1).map((f: unknown[]) => f[2]), [1625, 1640, 1750, 1780, 1712, 1888]);
  assert.ok(H.cxNombraMarca(filas.slice(0, 4).map((f: unknown[]) => f.join(" ")).join(" "), "HEINEKEN"), "la marca sale de los renglones: el archivo no la nombra");
});
test("HEINEKEN: cada termotanque va con el suyo (litros, gas o eléctrico, alta recuperación, conexión)", () => {
  assert.deepEqual(hkCruza(HK_COMUN), { precios: { 2: 1120, 3: 1415, 4: 1030, 5: 1440, 6: 1055, 8: 1050, 9: 1450 }, sinCargar: [], dudosos: [] });
  // El de 40 a gas con conexión inferior no es el Exclusive superior, y el de 80 bajo mesada no es el de 80.
  assert.deepEqual(hkCruza(HK_EXCLUSIVE), { precios: { 1: 1712, 7: 1750, 10: 1780 }, sinCargar: [1625, 1640, 1888], dudosos: [] });
});
test("HEINEKEN: si a un modelo le falta un precio, o la lista es de otro, no se adivina", () => {
  assert.deepEqual(H.heinekenPdf(HK_COMUN.map((f) => (f[0].startsWith("120 LITROS") ? ["120 LITROS 1.120,00"] : f))), []);
  assert.deepEqual(H.heinekenPdf(HK_COMUN.map((f) => f.map((c) => c.replace("HEINEKEN", "OTRA").replace("TERMOPAL", "OTRA")))), []);
});

/* ------------------------------------------------ V.0.12.160: la lista de BRAGANZA
   Damián, 28/12/2026: "esta es la lista de braganza que tambien tenes que
   aprender a leearla para futuros cambios de precios". Un Excel de 13 hojas:
   una base oculta (con artículos que ya no publican), las del catálogo en
   grilla y, al final, "CODIGO" con todo en renglones. Datos inventados. */
const BZ_BASE = { nombre: "Precio Base", estado: "hidden", filas: [["COD_ARTIC", "DESCRIP", "Lista cliente"],
  ["09000101", "TUBO INVENTADO 1/2", 1311], ["09000102", "TUBO INVENTADO 3/4", 1723], ["09000201", "NUDO INVENTADO 1/2", 419], ["09000202", "NUDO INVENTADO 3/4", 523], ["09000999", "NUDO QUE YA NO PUBLICAN", 777]] };
const BZ_TUBOS = { nombre: "TUBOS", filas: [["TUBOS INVENTADOS"], ["", "Diámetro", "Precio   ", "Código", "Precio   ", "Código"],
  ["", '1/2"', 1311, "09000101", 1500, "09000501"], ["", '3/4"', 1723, "09000102", 1900, "09000502"]] };
const BZ_CODIGO = { nombre: "CODIGO", filas: [["COD_ARTIC", "DESCRIP", "Lista cliente"],
  ["09000101", "TUBO INVENTADO 1/2", 1311], ["09000102", "TUBO INVENTADO 3/4", 1723], ["09000201", "NUDO INVENTADO 1/2", 419], ["09000202", "NUDO INVENTADO 3/4", 523]] };
const bzLeer = async (hojas: Parameters<typeof xlsx>[0]) => Array.from(await X.filasXlsx(xlsx(hojas), true, L.cxHayCabecera, L.cxHojaCompleta));

test("BRAGANZA: ni la base oculta ni una hoja del catálogo: la que tiene todos los códigos", async () => {
  assert.deepEqual(await bzLeer([BZ_BASE, BZ_TUBOS, BZ_CODIGO]), BZ_CODIGO.filas);
  assert.deepEqual(await bzLeer([BZ_TUBOS, BZ_CODIGO]), BZ_CODIGO.filas);
  assert.deepEqual(await bzLeer([{ ...BZ_BASE, estado: "veryHidden" }, BZ_CODIGO]), BZ_CODIGO.filas);
});
test("otra hoja con otros precios, o con menos códigos, no le gana a la primera", async () => {
  const vieja = { nombre: "NOVIEMBRE", filas: BZ_CODIGO.filas.map((f, i) => (i ? [f[0], f[1], +f[2] * 0.9] : f)).concat([["09000300", "OTRO INVENTADO", 90]]) };
  assert.deepEqual(await bzLeer([BZ_CODIGO, vieja]), BZ_CODIGO.filas, "la lista vieja, aunque tenga más");
  assert.deepEqual(await bzLeer([BZ_CODIGO, BZ_TUBOS]), BZ_CODIGO.filas, "la hoja del catálogo, que tiene menos");
});
test("si la única lista está en una hoja oculta, se lee esa, como antes", async () => {
  assert.deepEqual(await bzLeer([BZ_BASE, { nombre: "TAPA", filas: [["nada"], ["que ver"]] }]), BZ_BASE.filas);
});
test("BRAGANZA: el cobre viene por tira, por rollo o por kilo y en Punto está por metro", () => {
  const m = L.cxMetrosDeLista;
  assert.deepEqual(m("METRO CAÑO HIDROBRONZ Ø 25 MM", 'H.B. QUIMETAL 1" Tira', 1000, 5250), { n: 5, de: "la tira de 5 m" });
  assert.deepEqual(m("METRO CAÑO HIDROBRONZ Ø 100 MM", 'MTS H.B. QUIMETAL 4"', 1000, 5250), { n: 5, de: "la tira de 5 m" });
  assert.deepEqual(m("METRO CAÑO HIDROBRONZ Ø 9 MM", "H.B.QUIMETAL 3/8 Mts.En Rollo", 1000, 15750), { n: 15, de: "el rollo de 15 m" });
  assert.deepEqual(m("METRO CAÑO HIDROBRONZ Ø 19 MM", "Hidrobronce  3/4 Mts.25 Rollo", 1000, 26250), { n: 25, de: "el rollo de 25 m" });
  assert.deepEqual(m("METRO CAÑO COBRE 3/16 (D4.76) M/K 12.66", "CAÑO DE COBRE EL KG.3/16", 1000, 13293), { n: 12.66, de: "el kilo (12,66 m)" });
});
test("BRAGANZA: lo que ya está igual que en la lista, o no es por metro, no se divide", () => {
  const m = L.cxMetrosDeLista;
  assert.equal(m("METRO CAÑO HIDROBRONZ Ø 25 MM", 'H.B. QUIMETAL 1" Tira', 1000, 1050), null, "la lista ya viene por metro");
  assert.equal(m("CAÑO HIDROBRONZ 25 MM TIRA", 'H.B. QUIMETAL 1" Tira', 1000, 5250), null, "acá se vende la tira");
  assert.equal(m("METRO CAÑO COBRE 3/16", "CAÑO DE COBRE EL KG.3/16", 1000, 13293), null, "sin los metros por kilo no se adivina");
  assert.equal(m("METRO CADENA INVENTADA", "CADENA INVENTADA X ROLLO", 1000, 15750), null, "otro rollo no se sabe de cuántos metros es");
  assert.equal(m("METRO CAÑO HIDROBRONZ Ø 25 MM", 'H.B. QUIMETAL 1" Tira', 0, 5250), null, "sin precio de hoy no se confirma");
  assert.equal(m("METRO CAÑO HIDROBRONZ Ø 25 MM", 'H.B. QUIMETAL 1" Tira', 1000, 40000), null, "ni dividido se parece al de hoy");
});

// node --test scripts/pruebas/transparencia-fiscal.test.ts
// V.0.12.158: la Ley 27.743 (Damián, 28/12/2026: "eso hay que tener en cuenta
// en la facturación"; "Facturas y tienda"). El recuadro de la Factura B, la
// alícuota de Ingresos Brutos de CABA y el precio sin impuestos. Todo inventado.
import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { readFileSync } from "node:fs";
import {
  iibbVigente, ivaDeLasPiezas, limpiarIibbCaba, ponerIibb, precioSinImpuestos, revisarIibb, sacarIibb,
} from "../../src/lib/transparencia-fiscal.ts";
import { generarPdfPunto } from "../../src/lib/punto-pdf.ts";

const EMISOR = { nombre: "SUCURSAL DE PRUEBA", direccion: "Calle 123", telefono: "11 5555-5555", email: "a@b.c" };

test("el precio sin impuestos sale con el IVA del artículo", () => {
  assert.equal(precioSinImpuestos(121000, 21), 100000);
  assert.equal(precioSinImpuestos(110500, 10.5), 100000);
  assert.equal(precioSinImpuestos(5000, 0), 5000);
  // Sin el dato (o uno que no puede ser), el 21 % general.
  assert.equal(precioSinImpuestos(121000, null), 100000);
  assert.equal(precioSinImpuestos(121000, -3), 100000);
  assert.equal(precioSinImpuestos(null, 21), null);
  assert.equal(precioSinImpuestos(0, 21), null);
});

test("un combo con piezas de distinto IVA lleva el que resulta de las dos", () => {
  assert.equal(ivaDeLasPiezas([{ precio: 121000, iva: 21 }, { precio: 242000, iva: 21 }]), 21);
  const iva = ivaDeLasPiezas([{ precio: 121000, iva: 21 }, { precio: 110500, iva: 10.5 }]);
  assert.equal(precioSinImpuestos(231500, iva), 200000);
  assert.equal(ivaDeLasPiezas([]), 21);
});

test("la alícuota rige desde su fecha, y la factura vieja conserva la suya", () => {
  let c = ponerIibb({}, "srl", { desde: "2027-01-01", pct: 3, convenio: true });
  c = ponerIibb(c, "srl", { desde: "2028-01-01", pct: 3.5, convenio: true });
  assert.equal(iibbVigente(c.srl, "2026-12-31"), null);
  assert.equal(iibbVigente(c.srl, "2027-01-01")?.pct, 3);
  assert.equal(iibbVigente(c.srl, "2027-12-31")?.pct, 3);
  assert.equal(iibbVigente(c.srl, "2028-02-01")?.pct, 3.5);
  assert.equal(iibbVigente(c.cnc, "2027-02-01"), null);
  // La misma fecha se corrige, no se repite.
  c = ponerIibb(c, "srl", { desde: "2027-01-01", pct: 4, convenio: false });
  assert.equal(c.srl.length, 2);
  assert.deepEqual(iibbVigente(c.srl, "2027-06-01"), { desde: "2027-01-01", pct: 4, convenio: false });
  c = sacarIibb(c, "srl", "2028-01-01");
  assert.equal(c.srl.length, 1);
});

test("lo que se carga se revisa: solo las de CABA, un porcentaje posible y una fecha", () => {
  assert.deepEqual(revisarIibb({ sucursal: "srl", pct: "3,5", convenio: true, desde: "2027-01-01" }),
    { sucursal: "srl", v: { desde: "2027-01-01", pct: 3.5, convenio: true } });
  assert.deepEqual(revisarIibb({ sucursal: "cnc", pct: 3, convenio: false, desde: "2027-01-01" }),
    { sucursal: "cnc", v: { desde: "2027-01-01", pct: 3, convenio: false } });
  // Convenio cambia lo que se imprime: hay que elegirlo.
  assert.match(String(revisarIibb({ sucursal: "cnc", pct: 3, desde: "2027-01-01" })), /Convenio/);
  assert.match(String(revisarIibb({ sucursal: "tsl", pct: 3, desde: "2027-01-01" })), /CABA/);
  for (const pct of ["", 0, -1, 25, "tres"]) assert.match(String(revisarIibb({ sucursal: "srl", pct, desde: "2027-01-01" })), /alícuota/, String(pct));
  for (const desde of ["", "2027-13-01", "2027-02-30", "1/1/2027"]) assert.match(String(revisarIibb({ sucursal: "srl", pct: 3, desde })), /fecha/, desde);
  assert.deepEqual(limpiarIibbCaba({ srl: [{ desde: "2027-01-01", pct: 3 }, { desde: "x", pct: 3 }, null], tsl: [{ desde: "2027-01-01", pct: 3 }], cnc: 4 }),
    { srl: [{ desde: "2027-01-01", pct: 3, convenio: false }] });
  assert.deepEqual(limpiarIibbCaba(null), {});
});

/* ------------------------------------------------------------ la factura */

type Trazo = { x: number; y: number; t: string };
/** Los textos del PDF con su lugar (la altura se cuenta desde abajo). */
function textos(pdf: Buffer): Trazo[] {
  const out: Trazo[] = [];
  for (let i = 0; (i = pdf.indexOf("stream\n", i)) >= 0; ) {
    const ini = i + 7, fin = pdf.indexOf("\nendstream", ini);
    let txt = "";
    try { txt = zlib.inflateSync(pdf.subarray(ini, fin)).toString("latin1"); } catch { /* el logo, las letras */ }
    for (const m of txt.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm[\s\S]*?\[([^\]]*)\] TJ/g))
      out.push({ x: Number(m[1]), y: Number(m[2]), t: [...m[3].matchAll(/<([0-9a-f]*)>/g)].map((h) => Buffer.from(h[1], "hex").toString("latin1")).join("") });
    i = fin + 10;
  }
  return out;
}
const junto = (ts: Trazo[]) => ts.map((t) => t.t.trim()).join(" ").replace(/\s+/g, " ");
const hojas = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type \/Page\b(?!s)/g) || []).length;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function papel(letra: string | null, o: { n?: number; tipo?: string; cae?: boolean; condIva?: number; fecha?: string; desc?: number } = {}): any {
  const n = o.n ?? 3, bruto = n * 1210, descuento = (bruto * (o.desc ?? 0)) / 100, total = bruto - descuento;
  const neto = Math.round((total / 1.21) * 100) / 100, iva = Math.round((total - neto) * 100) / 100;
  return {
    id: "x", createdAt: "2027-01-05T14:21:00.000Z", tipo: o.tipo ?? "factura", comp: "", letra, sucursal: "srl", pv: "0006", numero: 11, pedido: 35,
    nroTexto: "0006-00000011", usuario: "ana", cobroNombre: "Ana", vendedor: "Ana", puesto: "", cliente: "Consumidor final",
    total, origenId: null, eliminado: null, link: null,
    datos: {
      cliente: { n: "Consumidor final", t: "Consumidor Final" }, forma: "01-Efectivo", desc: o.desc ?? 0, bruto, descuento,
      renglones: Array.from({ length: n }, (_, i) => ({ cod: String(7000 + i), tit: "CODO INVENTADO 63 MH " + i, cant: 1, contado: 1210, iva: 21 })),
      ...(o.cae === false ? {} : { arca: { cae: "12345678901234", caeVto: "2027-01-15", cbteNro: 11, cbteTipo: letra === "A" ? 1 : 6, ptoVta: 6, cuit: "20000000001",
        docTipo: 99, docNro: "0", condIva: o.condIva ?? 5, fecha: o.fecha ?? "2027-01-05", neto, iva, alicuotas: [{ pct: 21, importe: iva }] } }),
    },
  };
}
const TITULO = "Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)";

test("la Factura B con CAE lleva el recuadro de la ley, abajo a la izquierda", async () => {
  for (const tipo of ["factura", "nota-credito", "nota-debito"]) {
    const ts = textos(await generarPdfPunto(papel("B", { tipo }), EMISOR)), todo = junto(ts);
    assert.ok(todo.includes(TITULO), tipo + ": " + todo);
    assert.match(todo, /IVA Contenido: \$\s?630,00/);
    assert.match(todo, /Otros Impuestos Nacionales Indirectos: \$\s?0,00/);
    // Una sola vez: ya no va también en los totales.
    assert.equal(todo.match(/IVA contenido/gi)?.length, 1);
    const cuadro = ts.find((t) => t.t.startsWith("IVA Contenido"))!, total = ts.find((t) => t.t.trim() === "TOTAL")!, cae = ts.find((t) => t.t.startsWith("CAE N"))!;
    assert.ok(cuadro.x < 60, "a la izquierda");
    assert.ok(total.x > 240, "el total no lo pisa");
    assert.ok(cuadro.y > cae.y, "arriba del CAE");
  }
});

test("no va en la Factura A, ni en el presupuesto, ni en lo que no tiene CAE", async () => {
  for (const d of [papel("A"), papel("X", { tipo: "presupuesto", cae: false }), papel("B", { cae: false }), papel("X", { tipo: "sin-comprobante", cae: false })])
    assert.doesNotMatch(junto(textos(await generarPdfPunto(d, EMISOR))), /27\.743|IVA Contenido|ISIB/);
});

test("la alícuota de CABA: al consumidor final, desde su fecha y con lo de Convenio", async () => {
  const lista = [{ desde: "2027-01-01", pct: 3, convenio: true }];
  const caba = { ...EMISOR, iibbEn: (f: string) => iibbVigente(lista, f) };
  const con = junto(textos(await generarPdfPunto(papel("B"), caba)));
  assert.ok(con.includes("ALÍCUOTA ISIB CABA 3,00%"), con);
  assert.ok(con.includes("APLICABLE SOBRE INGRESOS BRUTOS ATRIBUIDOS A CABA"), con);
  const local = { ...EMISOR, iibbEn: () => ({ desde: "2027-01-01", pct: 4.5, convenio: false }) };
  const sinConv = junto(textos(await generarPdfPunto(papel("B"), local)));
  assert.ok(sinConv.includes("ALÍCUOTA ISIB CABA 4,50%"));
  assert.doesNotMatch(sinConv, /ATRIBUIDOS/);
  for (const d of [papel("B", { fecha: "2026-12-31" }), papel("B", { condIva: 4 }), papel("A")])
    assert.doesNotMatch(junto(textos(await generarPdfPunto(d, caba))), /ISIB/);
});

test("con el recuadro completo sigue entrando en una hoja y nada se pisa", async () => {
  const caba = { ...EMISOR, iibbEn: () => ({ desde: "2027-01-01", pct: 3, convenio: true }) };
  for (const desc of [0, 12, 12.5]) for (const n of [1, 8, 15, 20]) {
    const pdf = await generarPdfPunto(papel("B", { n, desc }), caba);
    assert.equal(hojas(pdf), 1, n + " artículos con " + desc);
    const ts = textos(pdf), cuadro = ts.find((t) => t.t.startsWith("Régimen de Transp"))!, cae = ts.find((t) => t.t.startsWith("CAE N"))!;
    const izq = [...new Set(ts.filter((t) => t.x < 265 && t.y <= cuadro.y && t.y >= cae.y).map((t) => t.y))].sort((a, b) => b - a);
    for (let i = 1; i < izq.length; i++) assert.ok(izq[i - 1] - izq[i] >= 7, "dos líneas a " + (izq[i - 1] - izq[i]).toFixed(1));
    // Los totales arrancan a la derecha del recuadro.
    for (const t of ts.filter((x) => x.y <= cuadro.y && x.y > cae.y && x.x >= 60)) assert.ok(t.x > 265, t.t + " en " + t.x);
  }
});

test("la alícuota la carga solo Gerencia, y no hay ninguna escrita en el código", () => {
  const lee = (f: string) => readFileSync(new URL("../../src/" + f, import.meta.url), "utf8");
  const ruta = lee("app/sistema/iibb/route.ts"), pag = lee("app/sistema/punto.ts");
  assert.match(ruta, /puedePunto\(yo\.permisos, "cuentas"\)/);
  assert.equal(ruta.match(/= await gerencia\(\)/g)?.length, 2, "GET y POST pasan por el permiso");
  assert.match(pag, /card\.hidden = !puede\("cuentas"\)/);
  assert.doesNotMatch(pag, /id="ibPct"[^>]*(value|placeholder)=/);
});

/* -------------------------------------------------------------- la tienda */

test("la factura de la tienda usa el mismo recuadro, y el precio va con su leyenda", () => {
  const lee = (f: string) => readFileSync(new URL("../../src/" + f, import.meta.url), "utf8");
  assert.match(lee("lib/afip/pdf.ts"), /cuadroTransparencia\(/);
  assert.match(lee("components/PrecioSinImpuestos.tsx"), /PRECIO SIN IMPUESTOS NACIONALES/);
  for (const c of ["FeaturedProducts", "CatalogClient", "MasVistos", "OfertasBanner", "CartRecomendados", "ProductDetail"])
    assert.match(lee(`components/${c}.tsx`), /<PrecioSinImpuestos /, c);
  assert.match(lee("app/precio/[clave]/route.ts"), /PRECIO SIN IMPUESTOS NACIONALES/);
});

/* V.0.12.92: que el comprobante entre en una hoja. Damián, 11/12/2026, con un
   presupuesto de 19 artículos que salía en dos y la segunda traía solo el
   total: "hay forma de que salga todo en una hoja, evitemos que sean 2".
   Datos inventados. */
import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { generarPdfPunto } from "../../src/lib/punto-pdf.ts";

const EMISOR = { nombre: "SUCURSAL DE PRUEBA", direccion: "Calle 123", telefono: "11 5555-5555", email: "a@b.c" };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function papel(cuantos: number, tipo = "presupuesto", datos: any = {}, letra: string | null = "X"): any {
  // Como los de verdad: uno de cada tres ocupa dos líneas.
  const renglones = Array.from({ length: cuantos }, (_, i) => ({
    cod: String(7000 + i),
    tit: i % 3 ? "CODO INVENTADO 63 MH (2007) " + i : "RECEPTACULO INVENTADO PARA BALCON 40 (2211) " + i,
    cant: 2, contado: 1000, iva: 21,
  }));
  const bruto = cuantos * 2000, descuento = bruto * 0.12;
  return {
    id: "x", createdAt: "2026-12-11T14:21:00.000Z", tipo, comp: "", letra, sucursal: "S", pv: "0006", numero: 11, pedido: 35,
    nroTexto: "0006-00000011", usuario: "ana", cobroNombre: "Ana", vendedor: "Ana", puesto: "", cliente: "Consumidor final",
    total: bruto - descuento, origenId: null, eliminado: null, link: null,
    datos: { cliente: { n: "Consumidor final", t: "Consumidor Final" }, forma: "01-Efectivo", desc: 12, bruto, descuento, renglones, ...datos },
  };
}
async function hojas(...a: Parameters<typeof generarPdfPunto>): Promise<number> {
  return ((await generarPdfPunto(...a)).toString("latin1").match(/\/Type \/Page\b(?!s)/g) || []).length;
}

/** Por hoja, dónde empieza cada texto, en el orden en que se dibujó (en el PDF
 *  la altura se cuenta desde abajo). */
function trazos(pdf: Buffer): { x: number; y: number }[][] {
  const out: { x: number; y: number }[][] = [];
  for (let i = 0; (i = pdf.indexOf("stream\n", i)) >= 0; ) {
    const ini = i + 7, fin = pdf.indexOf("\nendstream", ini);
    let txt = "";
    try { txt = zlib.inflateSync(pdf.subarray(ini, fin)).toString("latin1"); } catch { /* el logo, las letras */ }
    if (/ TJ/.test(txt)) out.push([...txt.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/g)].map((m) => ({ x: Number(m[1]), y: Number(m[2]) })));
    i = fin + 10;
  }
  return out;
}
/** Los códigos de artículo (y el título CÓDIGO) van todos en x = 50. */
const alturas = (pdf: Buffer) => trazos(pdf).map((h) => h.filter((p) => p.x === 50).map((p) => p.y));

test("el presupuesto de 19 artículos entra en una hoja, con el total", async () => {
  assert.equal(await hojas(papel(19), EMISOR), 1);
});
test("hasta 30 artículos, una hoja", async () => {
  for (const n of [1, 10, 14, 20, 25, 30]) assert.equal(await hojas(papel(n), EMISOR), 1, n + " artículos");
});
test("la firma de cuenta corriente, la anotación y el remito también entran", async () => {
  assert.equal(await hojas(papel(18, "sin-comprobante", { forma: "08-Cuenta corriente" }), EMISOR), 1, "cuenta corriente");
  assert.equal(await hojas(papel(19, "presupuesto", { notaPie: "Retira el lunes." }), EMISOR), 1, "anotación");
  assert.equal(await hojas(papel(19), EMISOR, { remito: true }), 1, "remito");
});
/* Damián, 11/12/2026: "Sí, aplicalo" (la factura con CAE también). */
const conCae = (letra: string, neto: number) => ({ arca: { cae: "12345678901234", caeVto: "2026-12-21", cbteNro: 11, cbteTipo: letra === "A" ? 1 : 6,
  ptoVta: 6, cuit: "20000000001", docTipo: 99, docNro: "0", condIva: 5, fecha: "2026-12-11", neto, iva: 210, alicuotas: [{ pct: 21, importe: 210 }] } });
test("la factura con CAE también entra en una hoja, con el total y el CAE", async () => {
  for (const letra of ["A", "B"]) for (const tipo of ["factura", "nota-credito"]) for (const n of [1, 8, 15, 20])
    assert.equal(await hojas(papel(n, tipo, conCae(letra, 1000), letra), EMISOR), 1, tipo + " " + letra + " de " + n);
});
test("los totales no se pisan: cada línea tiene su lugar", async () => {
  // En la Factura B con descuento, "ya aplicado en cada artículo" caía encima
  // de "IVA contenido (Ley 27.743)".
  for (const [letra, datos] of [["B", conCae("B", 1000)], ["A", conCae("A", 1000)], ["X", {}]] as const)
    for (const desc of [12, 12.5]) {
      const pdf = await generarPdfPunto(papel(5, letra === "X" ? "presupuesto" : "factura", { ...datos, desc }, letra), EMISOR);
      const [hoja] = trazos(pdf);
      const ultimo = Math.min(...hoja.filter((p) => p.x === 50).map((p) => p.y));
      // V.0.12.158: en la B hay dos columnas, el recuadro de la ley (hasta 262)
      // y los totales. En cada una, cada línea con su lugar.
      const abajo = hoja.filter((p) => p.y < ultimo - 5);
      const cols = letra === "B" ? [abajo.filter((p) => p.x < 262), abajo.filter((p) => p.x >= 262)] : [abajo];
      for (const col of cols) {
        const ys = [...new Set(col.map((p) => p.y))].sort((a, b) => b - a);
        assert.ok(ys.length >= 3);
        for (let i = 1; i < ys.length; i++) assert.ok(ys[i - 1] - ys[i] >= 8, letra + " " + desc + ": dos líneas a " + (ys[i - 1] - ys[i]).toFixed(1));
      }
    }
});
test("si no entra en una, usa las menos posibles y no se pierde nada", async () => {
  assert.equal(await hojas(papel(60), EMISOR), 2);
  const muchas = await hojas(papel(200), EMISOR);
  assert.ok(muchas >= 4 && muchas <= 6, muchas + " hojas");
});

test("en todas las hojas los artículos van de arriba para abajo, sin pisar el pie", async () => {
  for (const [n, letra] of [[19, "X"], [30, "X"], [45, "X"], [90, "X"], [20, "A"], [45, "B"]] as [number, string][]) {
    const porHoja = alturas(await generarPdfPunto(letra === "X" ? papel(n) : papel(n, "factura", conCae(letra, 1000), letra), EMISOR));
    // El título CÓDIGO va en la misma columna: uno por hoja con artículos.
    const total = porHoja.reduce((a, ys) => a + Math.max(0, ys.length - 1), 0);
    assert.equal(total, n, n + " artículos: salieron " + total);
    for (const ys of porHoja) {
      assert.ok(ys.every((y, i) => !i || y < ys[i - 1]), n + " artículos: uno quedó fuera de orden");
      assert.ok(ys.every((y) => y > 55), n + " artículos: uno pisa el pie");
    }
  }
});

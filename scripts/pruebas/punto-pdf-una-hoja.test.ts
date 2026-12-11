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
test("la factura con CAE sale como siempre", async () => {
  const arca = { cae: "1", caeVto: "2026-12-21", cbteNro: 11, cbteTipo: 6, ptoVta: 6, cuit: "20000000001", docTipo: 99, docNro: "0",
    condIva: 5, fecha: "2026-12-11", neto: 1, iva: 1, alicuotas: [] };
  assert.equal(await hojas(papel(8, "factura", { arca }, "B"), EMISOR), 1);
  assert.equal(await hojas(papel(20, "factura", { arca }, "B"), EMISOR), 2);
});
test("si no entra en una, usa las menos posibles y no se pierde nada", async () => {
  assert.equal(await hojas(papel(60), EMISOR), 2);
  const muchas = await hojas(papel(200), EMISOR);
  assert.ok(muchas >= 4 && muchas <= 6, muchas + " hojas");
});

/** Por hoja, a qué altura está cada código de artículo, en el orden en que se
 *  dibujaron (en el PDF la altura se cuenta desde abajo). */
function alturas(pdf: Buffer): number[][] {
  const out: number[][] = [];
  for (let i = 0; (i = pdf.indexOf("stream\n", i)) >= 0; ) {
    const ini = i + 7, fin = pdf.indexOf("\nendstream", ini);
    let txt = "";
    try { txt = zlib.inflateSync(pdf.subarray(ini, fin)).toString("latin1"); } catch { /* el logo, las letras */ }
    const ys = [...txt.matchAll(/1 0 0 1 50 ([\d.]+) Tm/g)].map((m) => Number(m[1]));
    if (/ TJ/.test(txt)) out.push(ys);
    i = fin + 10;
  }
  return out;
}
test("en todas las hojas los artículos van de arriba para abajo, sin pisar el pie", async () => {
  for (const n of [19, 30, 45, 90]) {
    const porHoja = alturas(await generarPdfPunto(papel(n), EMISOR));
    // El título CÓDIGO va en la misma columna: uno por hoja con artículos.
    const total = porHoja.reduce((a, ys) => a + Math.max(0, ys.length - 1), 0);
    assert.equal(total, n, n + " artículos: salieron " + total);
    for (const ys of porHoja) {
      assert.ok(ys.every((y, i) => !i || y < ys[i - 1]), n + " artículos: uno quedó fuera de orden");
      assert.ok(ys.every((y) => y > 55), n + " artículos: uno pisa el pie");
    }
  }
});

// node --test scripts/pruebas/punto-transferencia-pdf.test.ts
// El remito interno de los envíos a Córdoba, valorizado al costo con IVA.
// Datos inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { type DatosEnvioPdf, generarEnvioPdf, nombreArchivoEnvio } from "../../src/lib/punto-transferencia-pdf.ts";

const EMISOR = { nombre: "SANITARIOS DE PRUEBA", razonSocial: "PRUEBA SA", cuit: "30-00000000-7", direccion: "Calle Inventada 123", telefono: "000", email: "" };
const ren = (n: number, o: Partial<DatosEnvioPdf["renglones"][number]> = {}) =>
  Array.from({ length: n }, (_, i) => ({ cod: "P" + (100 + i), fab: "F" + i, tit: "ARTICULO DE PRUEBA " + i, cant: 2, costo: 1500.5, llego: null, falta: 0, ...o }));
const datos = (o: Partial<DatosEnvioPdf> = {}): DatosEnvioPdf => ({
  numero: 7, de: "SANITARIOS CNC", para: "TRASLASIERRA", creadoEn: "2026-12-12T15:00:00.000Z", armo: "Ana", lleva: "Beto", patente: "AB 123 CD", nota: "", renglones: ren(5), unidades: 10, total: 15005,
  recibidoEn: null, recibio: "", resueltos: [], anulado: false, ...o,
});
/** El texto del PDF: pdfkit escribe los textos en hexadecimal adentro de
 *  bloques comprimidos. */
function leer(b: Buffer): { texto: string; hojas: number; partes: string[] } {
  const crudo = b.toString("latin1");
  const partes: string[] = [];
  for (const m of crudo.matchAll(/stream\r?\n/g)) {
    const desde = (m.index ?? 0) + m[0].length;
    const hasta = crudo.indexOf("endstream", desde);
    try {
      const s = inflateSync(b.subarray(desde, hasta)).toString("latin1");
      let t = "";
      for (const l of s.matchAll(/\[([^\]]*)\]\s*TJ/g)) t += [...l[1].matchAll(/<([0-9a-f]*)>/gi)].map((x) => Buffer.from(x[1], "hex").toString("latin1")).join("") + "\n";
      partes.push(t);
    } catch {
      /* una imagen */
    }
  }
  return { partes, texto: partes.join(""), hojas: (crudo.match(/\/Type \/Page\b/g) || []).length };
}

test("el remito dice qué es, de dónde a dónde, quién lo lleva y cuánto vale", async () => {
  const b = await generarEnvioPdf(datos(), EMISOR);
  assert.equal(b.subarray(0, 4).toString(), "%PDF");
  const { texto, hojas } = leer(b);
  assert.equal(hojas, 1);
  for (const que of ["REMITO INTERNO", "TR-00000007", "SANITARIOS CNC", "TRASLASIERRA", "Beto", "AB 123 CD", "P100", "F0", "1.500,50", "3.001,00", "15.005,00",
    "Movimiento interno. No válido como factura.", "Entregó (SANITARIOS CNC)", "Retiró", "SALE DE", "SE LA LLEVA", "A pagar por TRASLASIERRA a SANITARIOS CNC"]) assert.ok(texto.includes(que), "falta: " + que + "\n" + texto);
  assert.ok(!texto.includes("LLEGÓ"), "antes de recibirlo no dice cuánto llegó");
});

test("uno largo sigue en otra hoja, con las firmas al final", async () => {
  const { texto, hojas } = leer(await generarEnvioPdf(datos({ renglones: ren(80), unidades: 160 }), EMISOR));
  assert.ok(hojas >= 2 && hojas <= 4, "hojas: " + hojas);
  assert.ok(texto.includes("P179"));
  assert.equal(texto.split("Entregó (SANITARIOS CNC)").length - 1, 1);
});

test("recibido con faltante, sin costo y anulado", async () => {
  const r = leer(await generarEnvioPdf(datos({ renglones: [...ren(1, { llego: 1, falta: 1 }), ...ren(1, { cod: "SC", costo: 0, llego: 2 })], recibidoEn: "2026-12-13T15:00:00.000Z", recibio: "Carla" }), EMISOR)).texto;
  for (const que of ["LLEGÓ", "FALTA", "sin costo", "Carla"]) assert.ok(r.includes(que), "falta: " + que);
  assert.ok(!r.includes("QUÉ PASÓ CON LO QUE FALTÓ"), "sin resolver no dice nada");
  const a = leer(await generarEnvioPdf(datos({ anulado: true, patente: "", nota: "Ojo con las cajas" }), EMISOR)).texto;
  for (const que of ["ANULADO", "Ojo con las cajas"]) assert.ok(a.includes(que), "falta: " + que);
  assert.ok(!a.includes("Patente"));
  assert.equal(nombreArchivoEnvio(1), "Remito-interno-TR-00000001.pdf");
});

// Reimpreso, decía que llegó 1 de 2 y que no faltaba nada, sin explicar.
test("el remito reimpreso dice qué pasó con lo que faltó", async () => {
  const resueltos = [
    { cant: 1, cod: "P100", que: "llego" as const, motivo: "", nombre: "Carla", en: "2026-12-14T15:00:00.000Z" },
    { cant: 1.5, cod: "P101", que: "perdido" as const, motivo: "Se rompió en el viaje", nombre: "Dario", en: "2026-12-15T15:00:00.000Z" },
  ];
  const o = { renglones: ren(2, { llego: 1 }), recibidoEn: "2026-12-13T15:00:00.000Z", recibio: "Carla", resueltos };
  const t = leer(await generarEnvioPdf(datos(o), EMISOR)).texto;
  for (const que of ["QUÉ PASÓ CON LO QUE FALTÓ", "1 de P100: llegó después", "1,5 de P101: se perdió o se rompió", "Se rompió en el viaje", "Dario", "15/12/2026"]) assert.ok(t.includes(que), "falta: " + que + "\n" + t);
  assert.ok(!leer(await generarEnvioPdf(datos({ ...o, anulado: true }), EMISOR)).texto.includes("QUÉ PASÓ CON LO QUE FALTÓ"), "anulado, todo volvió a como estaba");
  const muchos = leer(await generarEnvioPdf(datos({ ...o, renglones: ren(30, { llego: 1 }), resueltos: Array.from({ length: 30 }, () => resueltos[1]) }), EMISOR));
  assert.equal(muchos.texto.split("P101: se perdió").length - 1, 30);
  assert.equal(muchos.texto.split("Entregó (SANITARIOS CNC)").length - 1, 1);
});

test("el título de lo que faltó no queda solo al pie de una hoja", async () => {
  const largo = { cant: 1, cod: "P100", que: "perdido" as const, motivo: "SE ROMPIO EN EL VIAJE ".repeat(9).trim(), nombre: "Carla", en: "2026-12-14T15:00:00.000Z" };
  for (let n = 15; n <= 45; n++) {
    const { partes } = leer(await generarEnvioPdf(datos({ renglones: ren(n, { llego: 1 }), recibidoEn: "2026-12-13T15:00:00.000Z", recibio: "Carla", nota: n % 2 ? "Ojo" : "", resueltos: [largo] }), EMISOR));
    const hoja = partes.find((t) => t.includes("QUÉ PASÓ CON LO QUE FALTÓ"));
    assert.ok(hoja?.includes("1 de P100: se perdió"), n + " renglones");
  }
});

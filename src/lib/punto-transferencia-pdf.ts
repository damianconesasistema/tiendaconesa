import path from "node:path";
import fs from "node:fs";
import PDFDocument from "pdfkit";
import type { Emisor } from "@/lib/punto-pdf";

// El remito interno de un retiro de una sucursal a otra: lo que va arriba
// del vehículo, valorizado al costo con IVA, con las firmas del que entrega y
// del que recibe. Damián, 12/12/2026: "internamente al valor de costo mas
// iva", "movimiento interno", "si sale con remito obviamente". No es fiscal.
// Mismo estilo que el remito de retiro (src/lib/punto-acopio-pdf.ts).
//
// Sin imports de valores a propósito: lo cargan las pruebas con node solo.

export type DatosEnvioPdf = {
  numero: number;
  /** De qué sucursal sale y cuál se la lleva. */
  de: string;
  para: string;
  /** Entre dos que comparten el depósito: no hay quien lo reciba. */
  directo?: boolean;
  creadoEn: string;
  /** Quién lo armó y quién lo lleva (nombres para mostrar). */
  armo: string;
  lleva: string;
  patente: string;
  nota: string;
  /** llego: null mientras está en camino. falta: lo que sigue sin resolver. */
  renglones: { cod: string; fab: string; tit: string; cant: number; costo: number; llego: number | null; falta: number }[];
  unidades: number;
  total: number;
  recibidoEn: string | null;
  recibio: string;
  /** Qué pasó con lo que no había llegado (V.0.12.102). */
  resueltos: { cant: number; cod: string; que: "llego" | "vuelve" | "perdido"; motivo: string; nombre: string; en: string }[];
  anulado: boolean;
};

const ROJO = "#E63020";
const NEGRO = "#111111";
const GRIS = "#666666";
const BORDE = "#DDDDDD";
const ZONA = "America/Argentina/Buenos_Aires";

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ZONA });
const cantTxt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000).replace(".", ","));
const plata = (n: number) => (Math.round(n * 100) / 100).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const limpio = (s: string) => String(s ?? "").replace(/[<>]/g, "").trim();
const QUE = { llego: "llegó después", vuelve: "volvió a donde salió", perdido: "se perdió o se rompió" } as const;
const nro = (n: number) => "TR-" + String(Math.max(0, Math.round(n))).padStart(8, "0");

function logo(): Buffer | null {
  try {
    return fs.readFileSync(path.join(process.cwd(), "public", "brand", "logo.png"));
  } catch {
    return null;
  }
}

export const nombreArchivoEnvio = (numero: number): string => `Remito-interno-${nro(numero)}.pdf`;

export async function generarEnvioPdf(d: DatosEnvioPdf, emisor: Emisor): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    bufferPages: true,
    info: { Title: `Remito interno ${nro(d.numero)}`, Author: "Sanitarios Conesa" },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const listo = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const M = 36;
  const W = 595.28;
  const H = 841.89;
  const der = W - M;
  const anchoUtil = W - M * 2;
  const PIE = H - 62;

  const banda = () => {
    if (!d.anulado) return;
    doc
      .save()
      .rotate(-30, { origin: [W / 2, 430] })
      .fillColor(ROJO)
      .opacity(0.12)
      .font("Helvetica-Bold")
      .fontSize(72)
      .text("ANULADO", -60, 400, { width: W + 120, align: "center", lineBreak: false })
      .restore()
      .opacity(1);
  };
  banda();

  // ---------------------------------------------------------------- CABECERA
  const tope = 36;
  const altoCab = 108;
  doc.rect(M, tope, anchoUtil, altoCab).strokeColor(BORDE).lineWidth(1).stroke();
  const img = logo();
  if (img) doc.image(img, M + 14, tope + 10, { width: 120 });
  else doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(16).text("SANITARIOS CONESA", M + 14, tope + 18);
  const fiscal = [emisor.razonSocial && emisor.razonSocial !== emisor.nombre ? emisor.razonSocial : "", emisor.cuit ? `CUIT ${emisor.cuit}` : ""]
    .filter(Boolean)
    .join(" · ");
  const lineasEmisor = [fiscal, emisor.direccion, emisor.telefono ? `Tel: ${emisor.telefono}` : "", emisor.email].filter((x): x is string => !!x);
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(8.5).text(emisor.nombre, M + 14, tope + 54, { width: 215 });
  doc.fillColor(GRIS).font("Helvetica").fontSize(7.5).text(lineasEmisor.join("\n"), M + 14, tope + 66, { width: 215, lineGap: 1 });

  const cx = W / 2 - 22;
  doc.rect(cx, tope, 44, 40).fillAndStroke("#FFFFFF", BORDE);
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(24).text("X", cx, tope + 7, { width: 44, align: "center" });
  doc.fillColor(GRIS).font("Helvetica").fontSize(5.5).text("NO VÁLIDO COMO FACTURA", cx - 10, tope + 43, { width: 64, align: "center" });

  const dx = W / 2 + 46;
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(14).text("REMITO INTERNO", dx, tope + 12, { width: der - dx - 10 });
  doc
    .font("Helvetica")
    .fontSize(8.5)
    .fillColor(GRIS)
    .text("Retiro de mercadería", dx, tope + 30)
    .font("Helvetica-Bold")
    .fontSize(11)
    .fillColor(NEGRO)
    .text(nro(d.numero), dx, tope + 44)
    .font("Helvetica")
    .fillColor(GRIS)
    .fontSize(8)
    .text(`Fecha: ${fechaHora(d.creadoEn)}`, dx, tope + 62)
    .text(`Lo armó: ${limpio(d.armo)}`, dx, tope + 74, { width: der - dx - 10, lineBreak: false, ellipsis: true });

  // ------------------------------------------------------ DE, A Y QUIEN LLEVA
  let y = tope + altoCab + 12;
  doc.rect(M, y, anchoUtil, 46).strokeColor(BORDE).lineWidth(1).stroke();
  const dato = (titulo: string, valor: string, x: number, ancho: number) => {
    doc.fillColor(GRIS).font("Helvetica").fontSize(7.5).text(titulo, x, y + 9, { width: ancho });
    doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(10).text(valor, x, y + 22, { width: ancho, lineBreak: false, ellipsis: true });
  };
  dato("SALE DE", limpio(d.de), M + 12, 145);
  dato("SE LA LLEVA", limpio(d.para), M + 164, 145);
  dato("LO RETIRA", limpio(d.lleva) || "-", M + 316, d.patente ? 118 : 195);
  if (d.patente) dato("PATENTE", limpio(d.patente), M + 440, 78);
  y += 58;

  // ------------------------------------------------------------- RENGLONES
  const recibido = !d.directo && d.renglones.some((r) => r.llego !== null);
  // De derecha a izquierda: los importes fijos; el artículo, lo que queda.
  const col = { cant: M + 6, cod: M + 46, fab: M + 126, tit: M + 194, llego: 0, falta: 0, costo: der - 146, sub: der - 74 };
  if (recibido) {
    col.falta = col.costo - 38;
    col.llego = col.falta - 40;
  }
  const anchoTit = (recibido ? col.llego : col.costo) - col.tit - 6;
  const encabezado = () => {
    doc.rect(M, y, anchoUtil, 20).fill("#F4F4F4");
    doc
      .fillColor(GRIS)
      .font("Helvetica-Bold")
      .fontSize(7)
      .text("CANT.", col.cant, y + 7)
      .text("CÓDIGO", col.cod, y + 7)
      .text("CÓD. FÁBRICA", col.fab, y + 7)
      .text("ARTÍCULO", col.tit, y + 7)
      .text("COSTO C/IVA", col.costo, y + 7, { width: 66, align: "right" })
      .text("SUBTOTAL", col.sub, y + 7, { width: 68, align: "right" });
    if (recibido) doc.text("LLEGÓ", col.llego, y + 7, { width: 36, align: "right" }).text("FALTA", col.falta, y + 7, { width: 34, align: "right" });
    y += 20;
  };
  const otraHoja = () => {
    doc.addPage();
    banda();
    y = M;
  };
  encabezado();
  for (const r of d.renglones) {
    doc.font("Helvetica").fontSize(8.5);
    const alto = Math.max(doc.heightOfString(limpio(r.tit) || "-", { width: anchoTit }), 10) + 8;
    if (y + alto > PIE - 8) {
      otraHoja();
      encabezado();
    }
    const corta = { lineBreak: false, ellipsis: true } as const;
    doc
      .fillColor(NEGRO)
      .font("Helvetica-Bold")
      .fontSize(9)
      .text(cantTxt(r.cant), col.cant, y + 4, { width: 38 })
      .font("Helvetica")
      .fontSize(8.5)
      .text(limpio(r.cod), col.cod, y + 4, { width: col.fab - col.cod - 5, height: 10, ...corta })
      .text(limpio(r.fab), col.fab, y + 4, { width: col.tit - col.fab - 5, height: 10, ...corta })
      .text(limpio(r.tit) || "-", col.tit, y + 4, { width: anchoTit });
    if (recibido) {
      doc.font("Helvetica-Bold").text(cantTxt(r.llego ?? 0), col.llego, y + 4, { width: 36, align: "right" });
      doc.fillColor(r.falta > 0 ? ROJO : GRIS).text(r.falta > 0 ? cantTxt(r.falta) : "-", col.falta, y + 4, { width: 34, align: "right" });
    }
    if (r.costo > 0)
      doc
        .fillColor(NEGRO)
        .font("Helvetica")
        .text(plata(r.costo), col.costo, y + 4, { width: 66, align: "right" })
        .text(plata(r.cant * r.costo), col.sub, y + 4, { width: 68, align: "right" });
    else doc.fillColor(GRIS).font("Helvetica").text("sin costo", col.costo, y + 4, { width: 66, align: "right" });
    y += alto;
    doc.moveTo(M, y).lineTo(der, y).strokeColor(BORDE).lineWidth(0.5).stroke();
  }

  // ----------------------------------------------------------------- TOTAL
  if (y + 34 > PIE) otraHoja();
  y += 8;
  doc
    .fillColor(NEGRO)
    .font("Helvetica-Bold")
    .fontSize(10)
    .text(`${cantTxt(d.unidades)} ${d.unidades === 1 ? "unidad" : "unidades"}`, M + 6, y + 2)
    .text("TOTAL AL COSTO CON IVA", M + 200, y + 2, { width: der - M - 200 - 120, align: "right" })
    .fontSize(12)
    .text(`$ ${plata(d.total)}`, der - 116, y, { width: 110, align: "right" });
  y += 24;
  if (d.renglones.some((r) => !(r.costo > 0))) {
    doc.fillColor(GRIS).font("Helvetica").fontSize(7.5).text("Lo que dice «sin costo» no suma en el total.", M + 6, y, { width: anchoUtil - 12, align: "right" });
    y += 14;
  }

  // V.0.12.187 (Damián: "cuando vuelvo el próximo mes hago el pago").
  if (d.total > 0 && !d.anulado) {
    doc.fillColor(GRIS).font("Helvetica").fontSize(8.5).text(`A pagar por ${limpio(d.para)} a ${limpio(d.de)}, al costo con IVA de la fecha del retiro.`, M + 6, y, { width: anchoUtil - 12, align: "right" });
    y += 16;
  }

  if (d.nota) {
    const alto = doc.font("Helvetica").fontSize(9).heightOfString(limpio(d.nota), { width: anchoUtil });
    if (y + alto + 22 > PIE) otraHoja();
    doc.fillColor(GRIS).font("Helvetica").fontSize(8).text("NOTA", M, y);
    doc.fillColor(NEGRO).font("Helvetica").fontSize(9).text(limpio(d.nota), M, y + 11, { width: anchoUtil });
    y += 18 + alto;
  }
  if (d.recibidoEn && !d.directo) {
    if (y + 16 > PIE) otraHoja();
    doc.fillColor(GRIS).font("Helvetica").fontSize(8.5).text(`Recibido en Punto el ${fechaHora(d.recibidoEn)} por ${limpio(d.recibio) || "-"}.`, M, y, { width: anchoUtil });
    y += 16;
  }
  // Sin esto, reimpreso decía que llegó de menos y que no faltaba nada.
  // Anulado no va: todo volvió a como estaba antes del retiro.
  if (d.resueltos.length && !d.anulado) {
    for (const [i, r] of d.resueltos.entries()) {
      const t = `${cantTxt(r.cant)} de ${limpio(r.cod)}: ${QUE[r.que]}${r.motivo ? `. ${limpio(r.motivo)}` : ""} · ${limpio(r.nombre) || "-"}, ${fechaHora(r.en)}`;
      const alto = doc.font("Helvetica").fontSize(9).heightOfString(t, { width: anchoUtil });
      // El título, en la misma hoja que el primero.
      if (y + alto + (i ? 0 : 11) > PIE) otraHoja();
      if (!i) {
        doc.fillColor(GRIS).font("Helvetica").fontSize(8).text("QUÉ PASÓ CON LO QUE FALTÓ", M, y);
        y += 11;
      }
      doc.fillColor(NEGRO).font("Helvetica").fontSize(9).text(t, M, y, { width: anchoUtil });
      y += alto + 2;
    }
    y += 6;
  }

  // ---------------------------------------------------------------- FIRMAS
  if (y + 96 > PIE) otraHoja();
  const ry = Math.max(y + 8, PIE - 90);
  const mitad = (anchoUtil - 12) / 2;
  [`Entregó (${limpio(d.de)})`, "Retiró"].forEach((t, i) => {
    const x = M + i * (mitad + 12);
    doc.rect(x, ry, mitad, 82).strokeColor(BORDE).lineWidth(1).stroke();
    doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(9).text(t, x + 10, ry + 8);
    const ancho = (mitad - 20 - 20) / 3;
    ["Firma", "Aclaración", "Fecha"].forEach((s, j) => {
      const fx = x + 10 + j * (ancho + 10);
      doc.moveTo(fx, ry + 60).lineTo(fx + ancho, ry + 60).strokeColor(GRIS).lineWidth(0.7).stroke();
      doc.fillColor(GRIS).font("Helvetica").fontSize(7.5).text(s, fx, ry + 65, { width: ancho, align: "center" });
    });
  });

  // ------------------------------------------------------------------- PIE
  const rango = doc.bufferedPageRange();
  for (let i = rango.start; i < rango.start + rango.count; i++) {
    doc.switchToPage(i);
    doc
      .fillColor(GRIS)
      .font("Helvetica")
      .fontSize(7.5)
      .text("Movimiento interno. No válido como factura." + (d.anulado ? " Este retiro está anulado." : ""), M, H - 44, { width: anchoUtil - 100 })
      .text(`${nro(d.numero)} · Hoja ${i - rango.start + 1} de ${rango.count}`, der - 130, H - 44, { width: 130, align: "right" });
  }
  doc.end();
  return listo;
}

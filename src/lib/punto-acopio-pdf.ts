import path from "node:path";
import fs from "node:fs";
import PDFDocument from "pdfkit";
import type { Emisor } from "@/lib/punto-pdf";

// El remito de retiro del acopio (V.0.12.95): lo que el cliente se lleva de
// lo que ya pagó, sin precios, con lo que le queda por retirar y "Recibí
// conforme" para la firma, la aclaración, el DNI y la fecha (como el recibo
// de retiro de cuenta corriente). No es fiscal. Mismo estilo que el remito
// de devolución (src/lib/punto-scrap-pdf.ts).
//
// Sin imports de valores a propósito: lo cargan las pruebas con node solo.

export type DatosRetiroPdf = {
  numero: number;
  /** El número de retiro dentro del acopio (1, 2...). */
  retiro: number;
  en: string;
  /** BA | TS */
  dep: string;
  cliente: string;
  origen: string;
  /** Quién lo entregó (nombre para mostrar). */
  entrego: string;
  lleva: { cod: string; tit: string; cant: number }[];
  queda: { cod: string; tit: string; cant: number }[];
  nota: string;
  /** El retiro se deshizo (un clic equivocado). */
  deshecho: boolean;
};

const ROJO = "#E63020";
const NEGRO = "#111111";
const GRIS = "#666666";
const BORDE = "#DDDDDD";
const ZONA = "America/Argentina/Buenos_Aires";
const DEPOSITO: Record<string, string> = { BA: "Buenos Aires", TS: "Córdoba (Traslasierra)" };

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ZONA });
const cantTxt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000).replace(".", ","));
const limpio = (s: string) => String(s ?? "").replace(/[<>]/g, "").trim();

function logo(): Buffer | null {
  try {
    return fs.readFileSync(path.join(process.cwd(), "public", "brand", "logo.png"));
  } catch {
    return null;
  }
}

export function nombreArchivoRetiro(numero: number, retiro: number): string {
  return `Remito-de-retiro-Acopio-${Math.max(0, Math.round(numero))}-${Math.max(0, Math.round(retiro))}.pdf`;
}

export async function generarRetiroPdf(d: DatosRetiroPdf, emisor: Emisor): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    bufferPages: true,
    info: { Title: `Remito de retiro · Acopio ${d.numero} · Retiro ${d.retiro}`, Author: "Sanitarios Conesa" },
  });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const listo = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const M = 40;
  const W = 595.28;
  const H = 841.89;
  const der = W - M;
  const anchoUtil = W - M * 2;
  const PIE = H - 70;

  const banda = () => {
    if (!d.deshecho) return;
    doc
      .save()
      .rotate(-30, { origin: [W / 2, 430] })
      .fillColor(ROJO)
      .opacity(0.12)
      .font("Helvetica-Bold")
      .fontSize(64)
      .text("DESHECHO", -60, 400, { width: W + 120, align: "center", lineBreak: false })
      .restore()
      .opacity(1);
  };
  banda();

  // ---------------------------------------------------------------- CABECERA
  const tope = 40;
  const altoCab = 112;
  doc.rect(M, tope, anchoUtil, altoCab).strokeColor(BORDE).lineWidth(1).stroke();
  const img = logo();
  if (img) doc.image(img, M + 14, tope + 10, { width: 120 });
  else doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(16).text("SANITARIOS CONESA", M + 14, tope + 18);
  const fiscal = [emisor.razonSocial && emisor.razonSocial !== emisor.nombre ? emisor.razonSocial : "", emisor.cuit ? `CUIT ${emisor.cuit}` : ""]
    .filter(Boolean)
    .join(" · ");
  const lineasEmisor = [fiscal, emisor.direccion, emisor.telefono ? `Tel: ${emisor.telefono}` : "", emisor.email].filter((x): x is string => !!x);
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(8.5).text(emisor.nombre, M + 14, tope + 56, { width: 215 });
  doc.fillColor(GRIS).font("Helvetica").fontSize(7.5).text(lineasEmisor.join("\n"), M + 14, tope + 68, { width: 215, lineGap: 1 });

  const cx = W / 2 - 22;
  doc.rect(cx, tope, 44, 40).fillAndStroke("#FFFFFF", BORDE);
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(24).text("X", cx, tope + 7, { width: 44, align: "center" });
  doc.fillColor(GRIS).font("Helvetica").fontSize(5.5).text("NO VÁLIDO COMO FACTURA", cx - 10, tope + 43, { width: 64, align: "center" });

  const dx = W / 2 + 46;
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(14).text("REMITO DE RETIRO", dx, tope + 14, { width: der - dx - 10 });
  doc
    .font("Helvetica")
    .fontSize(9.5)
    .fillColor(NEGRO)
    .text(`Acopio ${d.numero} · Retiro ${d.retiro}`, dx, tope + 36)
    .fillColor(GRIS)
    .fontSize(8)
    .text(`Fecha: ${fechaHora(d.en)}`, dx, tope + 52)
    .text(`Depósito: ${DEPOSITO[d.dep] ?? d.dep}`, dx, tope + 64)
    .text(`Entregó: ${limpio(d.entrego)}`, dx, tope + 76, { width: der - dx - 10 });

  // --------------------------------------------------------------- CLIENTE
  let y = tope + altoCab + 16;
  doc.rect(M, y, anchoUtil, 46).strokeColor(BORDE).lineWidth(1).stroke();
  doc.fillColor(GRIS).font("Helvetica").fontSize(7.5).text("CLIENTE", M + 12, y + 8);
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(11).text(limpio(d.cliente) || "-", M + 12, y + 19, { width: anchoUtil - 24, lineBreak: false, ellipsis: true });
  doc
    .fillColor(GRIS)
    .font("Helvetica")
    .fontSize(8)
    .text(`Ya pagado con: ${limpio(d.origen)}`, M + 12, y + 33, { width: anchoUtil - 24, lineBreak: false, ellipsis: true });
  y += 62;

  // ------------------------------------------------------------- RENGLONES
  const col = { cant: M + 8, cod: M + 60, tit: M + 150 };
  const anchoTit = der - col.tit - 8;
  const tabla = (titulo: string, filas: { cod: string; tit: string; cant: number }[]) => {
    const encabezado = () => {
      doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(9).text(titulo, M, y);
      y += 14;
      doc.rect(M, y, anchoUtil, 20).fill("#F4F4F4");
      doc.fillColor(GRIS).font("Helvetica-Bold").fontSize(7.5).text("CANT.", col.cant, y + 7).text("CÓDIGO", col.cod, y + 7).text("ARTÍCULO", col.tit, y + 7);
      y += 20;
    };
    encabezado();
    for (const r of filas) {
      doc.font("Helvetica").fontSize(8.5);
      const alto = Math.max(doc.heightOfString(limpio(r.tit) || "-", { width: anchoTit }), 10) + 10;
      if (y + alto > PIE - 150) {
        doc.addPage();
        banda();
        y = M;
        encabezado();
      }
      doc
        .fillColor(NEGRO)
        .font("Helvetica-Bold")
        .fontSize(9)
        .text(cantTxt(r.cant), col.cant, y + 5, { width: 48 })
        .font("Helvetica")
        .fontSize(8.5)
        .text(limpio(r.cod), col.cod, y + 5, { width: col.tit - col.cod - 6, lineBreak: false, ellipsis: true })
        .text(limpio(r.tit) || "-", col.tit, y + 5, { width: anchoTit });
      y += alto;
      doc.moveTo(M, y).lineTo(der, y).strokeColor(BORDE).lineWidth(0.5).stroke();
    }
    y += 14;
  };
  tabla("SE LLEVA", d.lleva);
  if (d.queda.length) tabla("LE QUEDA POR RETIRAR", d.queda);
  else {
    doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(9.5).text("No le queda nada por retirar.", M, y);
    y += 22;
  }

  if (d.nota) {
    doc.fillColor(GRIS).font("Helvetica").fontSize(8).text("NOTA", M, y);
    doc.fillColor(NEGRO).font("Helvetica").fontSize(9).text(limpio(d.nota), M, y + 11, { width: anchoUtil });
    y += 22 + doc.heightOfString(limpio(d.nota), { width: anchoUtil });
  }

  // ------------------------------------------------------ RECIBI CONFORME
  if (y + 110 > PIE) {
    doc.addPage();
    banda();
    y = M;
  }
  const ry = Math.max(y + 16, PIE - 104);
  doc.rect(M, ry, anchoUtil, 94).strokeColor(BORDE).lineWidth(1).stroke();
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(9).text("Recibí conforme la mercadería detallada en «Se lleva»", M + 12, ry + 10);
  const fy = ry + 66;
  const ancho = (anchoUtil - 24 - 30) / 4;
  ["Firma", "Aclaración", "DNI", "Fecha"].forEach((t, i) => {
    const x = M + 12 + i * (ancho + 10);
    doc.moveTo(x, fy).lineTo(x + ancho, fy).strokeColor(GRIS).lineWidth(0.7).stroke();
    doc.fillColor(GRIS).font("Helvetica").fontSize(7.5).text(t, x, fy + 5, { width: ancho, align: "center" });
  });

  // ------------------------------------------------------------------- PIE
  const rango = doc.bufferedPageRange();
  for (let i = rango.start; i < rango.start + rango.count; i++) {
    doc.switchToPage(i);
    doc
      .fillColor(GRIS)
      .font("Helvetica")
      .fontSize(7)
      .text(
        d.deshecho
          ? "Este retiro se deshizo: la mercadería sigue en acopio."
          : "Remito de retiro de mercadería ya pagada. Documento no válido como factura.",
        M,
        H - 50,
        { width: anchoUtil - 60 },
      )
      .text(`Hoja ${i - rango.start + 1} de ${rango.count}`, der - 60, H - 50, { width: 60, align: "right" });
  }
  doc.end();
  return listo;
}

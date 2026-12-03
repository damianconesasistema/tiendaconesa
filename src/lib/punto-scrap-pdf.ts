import path from "node:path";
import fs from "node:fs";
import PDFDocument from "pdfkit";
import type { Emisor } from "@/lib/punto-pdf";

// El remito de devolucion al proveedor (V.0.12.39): lo que estaba en scrap y
// se le devuelve. Letra X, sin precios, con "Recibi conforme" para la firma
// del que lo retira. No es fiscal. Mismo estilo que el recibo de cobranza
// (src/lib/punto-recibo-pdf.ts).
//
// Sin imports de valores a proposito: el simulador lo carga con node solo.

export type DatosDevolucionPdf = {
  numero: number;
  creadoEn: string;
  /** BA | TS */
  dep: string;
  proveedor: string;
  proveedorCuit: string;
  proveedorDomicilio: string;
  renglones: { cod: string; fab: string; tit: string; cant: number; motivo: string }[];
  unidades: number;
  nota: string;
  /** El que lo armo (nombre para mostrar). */
  armo: string;
  anulado: boolean;
  /** La nota de credito, si ya se anoto. */
  ncNumero?: string;
  ncFecha?: string;
  ncNota?: string;
  resolucion?: string;
};

const ROJO = "#E63020";
const NEGRO = "#111111";
const GRIS = "#666666";
const BORDE = "#DDDDDD";
const ZONA = "America/Argentina/Buenos_Aires";
const DEPOSITO: Record<string, string> = { BA: "Buenos Aires", TS: "Córdoba (Traslasierra)" };

const nro = (n: number) => "RD-" + String(Math.max(0, Math.round(n))).padStart(8, "0");
const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: ZONA });
const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ZONA });
const diaTxt = (d: string) => String(d || "").split("-").reverse().join("/");
const cantTxt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000).replace(".", ","));
/** "30-12345678-9"; si no son 11 numeros, como vino. */
const cuitTxt = (d: string) => (/^\d{11}$/.test(d) ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : d);
const limpio = (s: string) => String(s ?? "").replace(/[<>]/g, "").trim();

function logo(): Buffer | null {
  try {
    return fs.readFileSync(path.join(process.cwd(), "public", "brand", "logo.png"));
  } catch {
    return null;
  }
}

export function nombreArchivoDevolucion(numero: number): string {
  return `Remito-de-devolucion-${nro(numero)}.pdf`;
}

export async function generarDevolucionPdf(d: DatosDevolucionPdf, emisor: Emisor): Promise<Buffer> {
  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    bufferPages: true,
    info: { Title: `Remito de devolución ${nro(d.numero)}`, Author: "Sanitarios Conesa" },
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
    if (!d.anulado) return;
    doc
      .save()
      .rotate(-30, { origin: [W / 2, 430] })
      .fillColor(ROJO)
      .opacity(0.12)
      .font("Helvetica-Bold")
      .fontSize(64)
      .text("ANULADO", -60, 400, { width: W + 120, align: "center", lineBreak: false })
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

  // La letra X en su cuadrito, en el medio (como los comprobantes).
  const cx = W / 2 - 22;
  doc.rect(cx, tope, 44, 40).fillAndStroke("#FFFFFF", BORDE);
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(24).text("X", cx, tope + 7, { width: 44, align: "center" });
  doc.fillColor(GRIS).font("Helvetica").fontSize(5.5).text("NO VÁLIDO COMO FACTURA", cx - 10, tope + 43, { width: 64, align: "center" });

  const dx = W / 2 + 46;
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(14).text("REMITO DE DEVOLUCIÓN", dx, tope + 14, { width: der - dx - 10 });
  doc
    .font("Helvetica")
    .fontSize(9.5)
    .fillColor(NEGRO)
    .text(`Nº ${nro(d.numero)}`, dx, tope + 36)
    .fillColor(GRIS)
    .fontSize(8)
    .text(`Fecha: ${fecha(d.creadoEn)}`, dx, tope + 52)
    .text(`Depósito: ${DEPOSITO[d.dep] ?? d.dep}`, dx, tope + 64)
    .text(`Hecho el ${fechaHora(d.creadoEn)} por ${limpio(d.armo)}`, dx, tope + 76, { width: der - dx - 10 });

  // ------------------------------------------------------------ PROVEEDOR
  let y = tope + altoCab + 16;
  const lineasPrv = [d.proveedorCuit ? `CUIT ${cuitTxt(d.proveedorCuit)}` : "", limpio(d.proveedorDomicilio)].filter(Boolean).join(" · ");
  doc.rect(M, y, anchoUtil, 46).strokeColor(BORDE).lineWidth(1).stroke();
  doc.fillColor(GRIS).font("Helvetica").fontSize(7.5).text("SE DEVUELVE A (PROVEEDOR)", M + 12, y + 8);
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(11).text(limpio(d.proveedor) || "-", M + 12, y + 19, { width: anchoUtil - 24, lineBreak: false, ellipsis: true });
  if (lineasPrv) doc.fillColor(GRIS).font("Helvetica").fontSize(8).text(lineasPrv, M + 12, y + 33, { width: anchoUtil - 24, lineBreak: false, ellipsis: true });
  y += 62;

  // ------------------------------------------------------------- RENGLONES
  const col = { cant: M + 8, cod: M + 50, fab: M + 118, tit: M + 206, mot: M + 398 };
  const anchoTit = col.mot - col.tit - 8;
  const anchoMot = der - col.mot - 8;
  const encabezado = () => {
    doc.rect(M, y, anchoUtil, 20).fill("#F4F4F4");
    doc
      .fillColor(GRIS)
      .font("Helvetica-Bold")
      .fontSize(7.5)
      .text("CANT.", col.cant, y + 7)
      .text("CÓDIGO", col.cod, y + 7)
      .text("CÓD. FABRICANTE", col.fab, y + 7)
      .text("DESCRIPCIÓN", col.tit, y + 7)
      .text("MOTIVO", col.mot, y + 7);
    y += 20;
  };
  encabezado();
  for (const r of d.renglones) {
    doc.font("Helvetica").fontSize(8.5);
    const alto = Math.max(
      doc.heightOfString(limpio(r.tit) || "-", { width: anchoTit }),
      doc.heightOfString(limpio(r.motivo) || "-", { width: anchoMot }),
      10,
    ) + 10;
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
      .text(cantTxt(r.cant), col.cant, y + 5, { width: 38 })
      .font("Helvetica")
      .fontSize(8.5)
      .text(limpio(r.cod), col.cod, y + 5, { width: col.fab - col.cod - 6, lineBreak: false, ellipsis: true })
      .text(limpio(r.fab) || "-", col.fab, y + 5, { width: col.tit - col.fab - 6, lineBreak: false, ellipsis: true })
      .text(limpio(r.tit) || "-", col.tit, y + 5, { width: anchoTit })
      .fillColor(GRIS)
      .text(limpio(r.motivo) || "-", col.mot, y + 5, { width: anchoMot });
    y += alto;
    doc.moveTo(M, y).lineTo(der, y).strokeColor(BORDE).lineWidth(0.5).stroke();
  }
  y += 8;
  doc
    .fillColor(NEGRO)
    .font("Helvetica-Bold")
    .fontSize(10.5)
    .text(`Total: ${cantTxt(d.unidades)} ${d.unidades === 1 ? "unidad" : "unidades"} en ${d.renglones.length} ${d.renglones.length === 1 ? "renglón" : "renglones"}`, M, y, {
      width: anchoUtil,
      align: "right",
    });
  y += 24;

  if (d.nota) {
    doc.fillColor(GRIS).font("Helvetica").fontSize(8).text("NOTA", M, y);
    doc.fillColor(NEGRO).font("Helvetica").fontSize(9).text(limpio(d.nota), M, y + 11, { width: anchoUtil });
    y += 22 + doc.heightOfString(limpio(d.nota), { width: anchoUtil });
  }
  if (d.resolucion === "nc" || d.resolucion === "sin-nc") {
    const t =
      d.resolucion === "nc"
        ? `Nota de crédito ${limpio(d.ncNumero ?? "")}${d.ncFecha ? ` del ${diaTxt(d.ncFecha)}` : ""}${d.ncNota ? ` · ${limpio(d.ncNota)}` : ""}`
        : `Resuelto sin nota de crédito: ${limpio(d.ncNota ?? "")}`;
    doc.fillColor(GRIS).font("Helvetica").fontSize(8).text("RESOLUCIÓN DEL PROVEEDOR", M, y);
    doc.fillColor(NEGRO).font("Helvetica").fontSize(9).text(t, M, y + 11, { width: anchoUtil });
    y += 22 + doc.heightOfString(t, { width: anchoUtil });
  }

  // ------------------------------------------------------ RECIBI CONFORME
  if (y + 110 > PIE) {
    doc.addPage();
    banda();
    y = M;
  }
  const ry = Math.max(y + 16, PIE - 104);
  doc.rect(M, ry, anchoUtil, 94).strokeColor(BORDE).lineWidth(1).stroke();
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(9).text("Recibí conforme la mercadería detallada", M + 12, ry + 10);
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
        d.anulado
          ? "Este remito de devolución está ANULADO: la mercadería no salió."
          : "Remito de devolución de mercadería. Documento no válido como factura.",
        M,
        H - 50,
        { width: anchoUtil - 60 },
      )
      .text(`Hoja ${i - rango.start + 1} de ${rango.count}`, der - 60, H - 50, { width: 60, align: "right" });
  }
  doc.end();
  return listo;
}

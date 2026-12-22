import PDFDocument from "pdfkit";
import type { DatosDeLaVenta, RenglonDeLaHoja } from "@/lib/hoja-preparacion-reglas";

// La hoja para preparar un pedido de la tienda, en A4 (Damian, 21/12/2026:
// "hay forma de exportar el detalle de la venta para prepararlo"). Es para el
// que junta la mercaderia: un casillero por cosa a buscar, con su SKU, y los
// combos abiertos en sus piezas. Desde el 22/12/2026 lleva tambien todos los
// datos de la venta: quien compro, el pago, el importe de cada articulo y los
// totales (Damian: "los datos del comprador, ademas de quien recibe. Quiero
// que esten todos los datos de la venta").
//
// El dibujo esta separado de la base para poder sacar una muestra con datos
// inventados, como la etiqueta (etiqueta-envio.ts).

export type DatosHoja = {
  numero: number;
  fecha: string;
  sucursal: string | null;
  pago: { tono: "ok" | "ojo" | "mal"; texto: string };
  /** Quien recibe o retira, con sus datos completos. */
  recibe: { titulo: string; nombre: string; dni: string; telefono: string; horario?: string };
  /** Quien compro, el pago y los totales (datosDeLaVenta). */
  venta: DatosDeLaVenta;
  /** "Retira en el local" o "Envío a domicilio", y los renglones de abajo. */
  entrega: { titulo: string; detalle: string[] };
  notas?: string | null;
  renglones: RenglonDeLaHoja[];
  logo?: Buffer | null;
};

const NEGRO = "#111111";
const GRIS = "#666666";
const LINEA = "#CCCCCC";
const TONOS = { ok: "#0F7A3A", ojo: "#B45309", mal: "#B91C1C" } as const;

export function dibujarHojaPreparacion(d: DatosHoja): Promise<Buffer> {
  const M = 40;
  const doc = new PDFDocument({ size: "A4", margin: 0, info: { Title: `Preparación del pedido #${d.numero}` } });
  const W = doc.page.width;
  const util = W - M * 2;
  const piso = doc.page.height - M;
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const listo = new Promise<Buffer>((r) => doc.on("end", () => r(Buffer.concat(chunks))));

  // Columnas de la tabla: casillero, cantidad, SKU, articulo e importe.
  const xCant = M + 24;
  const xSku = M + 62;
  const xArt = M + 172;
  const aSku = xArt - xSku - 8;
  const aImp = 78;
  const xImp = W - M - aImp;
  const aArt = xImp - xArt - 10;

  let hoja = 1;
  let y = M;

  const titulos = () => {
    doc.font("Helvetica-Bold").fontSize(8).fillColor(GRIS);
    doc.text("CANT.", xCant, y, { lineBreak: false });
    doc.text("SKU", xSku, y, { lineBreak: false });
    doc.text("ARTÍCULO", xArt, y, { lineBreak: false });
    doc.text("IMPORTE", xImp, y, { width: aImp, align: "right", lineBreak: false });
    y += 13;
    doc.moveTo(M, y).lineTo(W - M, y).lineWidth(1).strokeColor(NEGRO).stroke();
  };
  /** Si no entra, hoja nueva con el numero de pedido arriba. */
  const lugar = (alto: number, conTitulos: boolean) => {
    if (y + alto <= piso) return;
    doc.addPage();
    hoja++;
    y = M;
    doc.font("Helvetica-Bold").fontSize(11).fillColor(NEGRO).text(`Pedido #${d.numero} · hoja ${hoja}`, M, y);
    y += 24;
    if (conTitulos) titulos();
  };

  // --- Arriba: logo, titulo y numero.
  const nombreSinLogo = () => doc.font("Helvetica-Bold").fontSize(14).fillColor(NEGRO).text("Sanitarios Conesa", M, M);
  if (d.logo) {
    try {
      doc.image(d.logo, M, M, { width: 110 });
    } catch {
      nombreSinLogo();
    }
  } else nombreSinLogo();
  doc.font("Helvetica").fontSize(9).fillColor(GRIS).text("HOJA DE PREPARACIÓN", M, M, { width: util, align: "right" });
  doc.font("Helvetica-Bold").fontSize(24).fillColor(NEGRO).text(`Pedido #${d.numero}`, M, M + 12, { width: util, align: "right" });
  doc
    .font("Helvetica")
    .fontSize(9)
    .fillColor(GRIS)
    .text([d.fecha, d.sucursal].filter(Boolean).join(" · "), M, M + 40, { width: util, align: "right" });
  y = M + 62;

  // --- Si esta pago, en grande: es lo primero que hay que mirar.
  doc.rect(M, y, util, 24).fill(TONOS[d.pago.tono]);
  doc.font("Helvetica-Bold").fontSize(11).fillColor("#FFFFFF").text(d.pago.texto, M, y + 7, { width: util, align: "center" });
  y += 36;

  // --- Quien lo recibe y donde, en dos columnas.
  const mitad = (util - 20) / 2;
  const bloque = (x: number, titulo: string, fuerte: string, resto: string[]) => {
    doc.font("Helvetica").fontSize(8).fillColor(GRIS).text(titulo, x, y, { width: mitad });
    doc.font("Helvetica-Bold").fontSize(11).fillColor(NEGRO).text(fuerte, x, doc.y + 2, { width: mitad });
    doc.font("Helvetica").fontSize(9.5);
    for (const t of resto) doc.text(t, x, doc.y + 1, { width: mitad });
    return doc.y;
  };
  const y1 = bloque(M, d.recibe.titulo.toUpperCase(), d.recibe.nombre, [
    `DNI: ${d.recibe.dni || "falta"}`,
    `Tel: ${d.recibe.telefono || "falta"}`,
    ...(d.recibe.horario ? [`Horario: ${d.recibe.horario}`] : []),
  ]);
  const y2 = bloque(M + mitad + 20, "ENTREGA", d.entrega.titulo, d.entrega.detalle);
  y = Math.max(y1, y2) + 12;

  // --- Quien compro y como pago: todos los datos de la venta.
  const c = d.venta.compro;
  const y3 = bloque(M, "COMPRÓ", c.nombre || "falta", [
    `DNI: ${c.dni || "falta"}`,
    `Tel: ${c.telefono || "falta"}`,
    `Email: ${c.email || "falta"}`,
  ]);
  const [medio, ...pago] = d.venta.pago;
  const y4 = bloque(M + mitad + 20, "PAGO", medio ?? "", pago);
  y = Math.max(y3, y4) + 12;

  if (d.notas?.trim()) {
    doc.font("Helvetica").fontSize(8).fillColor(GRIS).text("NOTAS DEL CLIENTE", M, y);
    doc.font("Helvetica").fontSize(10).fillColor(NEGRO).text(d.notas.trim(), M, doc.y + 2, { width: util });
    y = doc.y + 12;
  }

  // --- Lo que hay que juntar.
  y += 4;
  titulos();

  const casillero = (x: number, yy: number) => doc.rect(x, yy, 12, 12).lineWidth(1).strokeColor(NEGRO).stroke();
  const alto = (t: string, fuente: string, tam: number, ancho: number) =>
    doc.font(fuente).fontSize(tam).heightOfString(t, { width: ancho });

  for (const r of d.renglones) {
    const esCombo = r.piezas.length > 0;
    const sku = esCombo ? "COMBO" : r.sku;
    const hTit = alto(r.titulo, "Helvetica-Bold", 10.5, aArt);
    const hSku = alto(sku, "Helvetica-Bold", 10.5, aSku);
    const h = Math.max(hTit + (!esCombo && r.fab ? 12 : 0), hSku, 14) + 14;
    // Un combo no arranca al pie de la hoja sin ninguna de sus piezas.
    lugar(h + (esCombo ? 30 : 0), true);
    y += 7;
    if (!esCombo) casillero(M, y);
    doc.font("Helvetica-Bold").fontSize(12).fillColor(NEGRO).text(String(r.cant), xCant, y, { lineBreak: false });
    doc.fontSize(10.5).text(sku, xSku, y + 1, { width: aSku });
    if (r.importe !== null)
      doc.text(`$ ${r.importe.toLocaleString("es-AR")}`, xImp, y + 1, { width: aImp, align: "right", lineBreak: false });
    doc.text(r.titulo, xArt, y + 1, { width: aArt });
    if (!esCombo && r.fab) doc.font("Helvetica").fontSize(8.5).fillColor(GRIS).text(`Cód. de fábrica: ${r.fab}`, xArt, doc.y + 1, { width: aArt });
    y += h - 7;

    for (const p of r.piezas) {
      const tit = p.titulo ?? "No está en Punto con este código: confirmar cuál es";
      const hp = Math.max(alto(tit, "Helvetica", 10, aArt) + (p.fab ? 11 : 0), alto(p.cod, "Helvetica-Bold", 10, aSku), 13) + 8;
      lugar(hp, true);
      y += 2;
      casillero(M, y);
      doc.font("Helvetica-Bold").fontSize(11).fillColor(NEGRO).text(String(p.cant), xCant, y + 1, { lineBreak: false });
      doc.fontSize(10).text(p.cod, xSku, y + 1, { width: aSku });
      doc.font("Helvetica").fillColor(p.titulo ? NEGRO : TONOS.mal).text(tit, xArt, y + 1, { width: aArt });
      if (p.fab) doc.fontSize(8.5).fillColor(GRIS).text(`Cód. de fábrica: ${p.fab}`, xArt, doc.y, { width: aArt });
      y += hp - 2;
    }
    doc.moveTo(M, y).lineTo(W - M, y).lineWidth(0.5).strokeColor(LINEA).stroke();
  }

  // --- Los totales, a la derecha, debajo de los importes.
  lugar(18 * d.venta.totales.length + 10, false);
  y += 8;
  d.venta.totales.forEach((t, i) => {
    const ultimo = i === d.venta.totales.length - 1;
    doc.font(ultimo ? "Helvetica-Bold" : "Helvetica").fontSize(ultimo ? 12 : 10).fillColor(NEGRO);
    doc.text(t.titulo, M, y, { width: util - aImp - 10, align: "right", lineBreak: false });
    doc.text(t.monto, xImp, y, { width: aImp, align: "right", lineBreak: false });
    y += ultimo ? 18 : 15;
  });

  // --- Quien lo preparo y quien lo controlo.
  lugar(70, false);
  y += 44;
  const tercio = (util - 40) / 3;
  ["Preparó", "Controló", "Fecha y hora"].forEach((t, i) => {
    const x = M + i * (tercio + 20);
    doc.moveTo(x, y).lineTo(x + tercio, y).lineWidth(0.7).strokeColor(NEGRO).stroke();
    doc.font("Helvetica").fontSize(8.5).fillColor(GRIS).text(t, x, y + 4, { width: tercio, align: "center" });
  });

  doc.end();
  return listo;
}

import path from "node:path";
import fs from "node:fs";
import PDFDocument from "pdfkit";
import type { Emisor } from "@/lib/punto-pdf";
import type { ResumenDia } from "@/lib/punto-resumen-dia-reglas";

// El detalle de un cierre (o una apertura) de la caja de efectivo, para
// imprimir y entregar a Gerencia (V.0.12.15). Damian, 2/12/2026: "necesito que
// cuando se cierra la caja permita imprimir el detalle de la misma para
// entregar a gerencia". Mismo estilo que el recibo (src/lib/punto-recibo-pdf.ts).
//
// Sin imports de valores de Punto a proposito: se puede armar con node solo.

export type DetalleCierrePdf = {
  sucursalNombre: string;
  tipo: "apertura" | "cierre";
  desde: string | null;
  hasta: string;
  apertura: number;
  ventas: number;
  movimientos: number;
  esperado: number;
  contado: number;
  diferencia: number;
  retiro: number;
  destino: string;
  queda: number;
  billetes: Record<string, number>;
  nota: string;
  /** El que cerro (nombre para mostrar). */
  cerro: string;
  /** V.0.12.25: los dólares de la caja, aparte. */
  usd?: { apertura: number; ventas: number; esperado: number; contado: number; diferencia: number; retiro: number; queda: number };
  anulado: boolean;
  /** Lo cobrado en efectivo en ese tiempo (la nota de credito y lo devuelto, en negativo).
   *  V.0.12.80: clase = facturas y sus notas ("arca") o Recibo X ("x"). */
  ventasDetalle: { hora: string; comprobante: string; cliente: string; monto: number; clase?: "arca" | "x" }[];
  /** V.0.12.80 (Damián: "Una caja, Gerencia desglosa"): de dónde vino el
   *  efectivo. Solo en el que pide Gerencia; null = el PDF de siempre. */
  desglose?: { facturas: number; x: number; aCuenta: number; usd: { facturas: number; x: number } } | null;
  /** V.0.12.188: todo lo del día de la sucursal (no solo el efectivo). */
  dia?: (ResumenDia & { desde: string }) | null;
  /** Los movimientos del efectivo (gastos y retiros en negativo). */
  movimientosDetalle: { hora: string; que: string; detalle: string; usuario: string; monto: number }[];
};

const DENOMINACIONES = [20000, 10000, 2000, 1000, 500, 200, 100, 50, 20, 10];
const ROJO = "#E63020";
const NEGRO = "#111111";
const GRIS = "#666666";
const BORDE = "#DDDDDD";
const ZONA = "America/Argentina/Buenos_Aires";

const pesos = (n: number) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });
// Con guion comun: la letra del PDF (Helvetica) no tiene el signo menos.
const conSigno = (n: number) => (n < 0 ? "- " + pesos(-n) : n > 0 ? "+ " + pesos(n) : pesos(0));
const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ZONA });
const hora = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ZONA });
const diferenciaTxt = (d: number) => (Math.abs(d) < 0.005 ? "Justo" : d < 0 ? "Falta " + pesos(-d) : "Sobra " + pesos(d));

function logo(): Buffer | null {
  try {
    return fs.readFileSync(path.join(process.cwd(), "public", "brand", "logo.png"));
  } catch {
    return null;
  }
}

/** "Cierre-de-caja-CONESA-SRL-02-12-2026.pdf". */
export function nombreArchivoCierre(c: Pick<DetalleCierrePdf, "tipo" | "sucursalNombre" | "hasta">): string {
  const dia = new Date(c.hasta).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: ZONA }).replace(/\//g, "-");
  return `${c.tipo === "apertura" ? "Apertura" : "Cierre"}-de-caja-${c.sucursalNombre.replace(/[^A-Za-z0-9]+/g, "-")}-${dia}.pdf`;
}

export async function generarCierrePdf(c: DetalleCierrePdf, emisor: Emisor): Promise<Buffer> {
  const cierre = c.tipo === "cierre";
  const titulo = cierre ? "CIERRE DE CAJA" : "APERTURA DE CAJA";
  const doc = new PDFDocument({ size: "A4", margin: 0, bufferPages: true, info: { Title: titulo + " · " + c.sucursalNombre, Author: "Sanitarios Conesa" } });
  const chunks: Buffer[] = [];
  doc.on("data", (x: Buffer) => chunks.push(x));
  const listo = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const M = 40;
  const W = 595.28;
  const H = 841.89;
  const der = W - M;
  const ancho = W - M * 2;
  const PIE = H - 60;
  let y = 0;
  /** Nueva hoja si no entra lo que sigue. */
  const lugar = (alto: number) => {
    if (y + alto > PIE) {
      doc.addPage();
      y = M;
    }
  };

  if (c.anulado)
    doc.save().rotate(-30, { origin: [W / 2, 430] }).fillColor(ROJO).opacity(0.12).font("Helvetica-Bold").fontSize(60)
      .text("DADO DE BAJA", -60, 400, { width: W + 120, align: "center", lineBreak: false }).restore().opacity(1);

  // ---------------------------------------------------------------- CABECERA
  const tope = 40;
  const altoCab = 100;
  doc.rect(M, tope, ancho, altoCab).strokeColor(BORDE).lineWidth(1).stroke();
  const img = logo();
  if (img) doc.image(img, M + 14, tope + 10, { width: 120 });
  else doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(16).text("SANITARIOS CONESA", M + 14, tope + 18);
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(8.5).text(emisor.nombre, M + 14, tope + 56, { width: 215 });
  if (emisor.direccion) doc.fillColor(GRIS).font("Helvetica").fontSize(7.5).text(emisor.direccion, M + 14, tope + 68, { width: 215 });
  const dx = W / 2 + 10;
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(15).text(titulo, dx, tope + 14, { width: der - dx - 10 });
  doc.font("Helvetica").fontSize(9.5).fillColor(NEGRO).text(c.sucursalNombre, dx, tope + 36, { width: der - dx - 10 });
  doc.fillColor(GRIS).fontSize(8)
    .text((cierre ? "Cerró: " : "Abrió: ") + fechaHora(c.hasta), dx, tope + 52)
    .text(c.desde && cierre ? "Desde el cierre anterior: " + fechaHora(c.desde) : " ", dx, tope + 64)
    .text((cierre ? "Cerró: " : "Abrió: ") + c.cerro, dx, tope + 76, { width: der - dx - 10 });
  y = tope + altoCab + 18;

  // ---------------------------------------------------------------- RESUMEN
  const fila = (et: string, val: string, fuerte = false, color = NEGRO) => {
    // V.0.12.185: con un destino o una nota larga, el renglón crece.
    doc.font(fuerte ? "Helvetica-Bold" : "Helvetica").fontSize(fuerte ? 11 : 9.5);
    const alto = Math.max(20, Math.ceil(doc.heightOfString(et, { width: ancho - 200 })) + 8);
    lugar(alto);
    doc.fillColor(fuerte ? NEGRO : GRIS).font(fuerte ? "Helvetica-Bold" : "Helvetica").fontSize(fuerte ? 11 : 9.5).text(et, M + 12, y + 4, { width: ancho - 200 });
    doc.fillColor(color).font(fuerte ? "Helvetica-Bold" : "Helvetica").fontSize(fuerte ? 11 : 9.5).text(val, der - 190, y + 4, { width: 178, align: "right" });
    y += alto;
    doc.moveTo(M, y).lineTo(der, y).strokeColor(BORDE).lineWidth(0.5).stroke();
  };
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(10).text(cierre ? "LA CAJA DE EFECTIVO" : "RESUMEN", M, y);
  y += 16;
  if (cierre) {
    fila("Con cuánto abrió", pesos(c.apertura));
    fila("Cobrado en efectivo", conSigno(c.ventas));
    fila("Movimientos del efectivo (gastos, retiros, cobranzas)", conSigno(c.movimientos));
    fila("Tendría que haber", pesos(c.esperado), true);
    fila("Contado", pesos(c.contado), true);
    fila("Diferencia", diferenciaTxt(c.diferencia), true, Math.abs(c.diferencia) < 0.005 ? NEGRO : ROJO);
    fila("Se retiró al cerrar" + (c.destino && c.retiro > 0 ? " (" + c.destino + ")" : ""), pesos(c.retiro));
    fila("Queda para abrir la próxima", pesos(c.queda), true);
  } else {
    if (Math.abs(c.esperado) > 0.004 || Math.abs(c.diferencia) > 0.004) fila("Tendría que haber (lo que quedó del cierre anterior)", pesos(c.esperado));
    fila("Contado al abrir", pesos(c.contado), true);
    if (Math.abs(c.diferencia) > 0.004) fila("Diferencia", diferenciaTxt(c.diferencia), true, ROJO);
  }
  y += 14;

  // ------------------------------------------------------ RESUMEN DEL DÍA
  // V.0.12.188 (Damián: "hagas un resumen de todo", "de cada sucursal").
  const dia = cierre ? c.dia : null;
  if (dia) {
    lugar(90);
    // De la medianoche, salvo que la caja haya quedado abierta de otro día.
    const desdeAyer = new Date(dia.desde).getUTCHours() !== 3 || new Date(dia.desde).getUTCMinutes() !== 0;
    doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(10).text("RESUMEN DEL DÍA", M, y);
    doc.fillColor(GRIS).font("Helvetica").fontSize(8)
      .text("todas las formas de pago, no solo el efectivo" + (desdeAyer ? " · desde el " + hora(dia.desde) : ""), M + 110, y + 1.5);
    y += 16;
    fila("Vendido en el día (" + dia.ventas + (dia.ventas === 1 ? " venta)" : " ventas)"), pesos(dia.vendido), true);
    for (const l of dia.cobrado) fila(`${l.que} (${l.n})`, conSigno(l.monto));
    fila("Total cobrado en ventas", pesos(dia.totalCobrado), true);
    if (Math.abs(dia.usd) > 0.004) fila("Cobrado en dólares", "US$ " + dia.usd.toLocaleString("es-AR", { maximumFractionDigits: 2 }));
    if (dia.cuentaCorriente.n) fila(`Vendido en cuenta corriente, a cobrar (${dia.cuentaCorriente.n})`, pesos(dia.cuentaCorriente.monto));
    for (const l of dia.comprobantes) fila(`${l.que} (${l.n})`, l.monto < 0 ? conSigno(l.monto) : pesos(l.monto));
    for (const l of dia.anotado) fila(`${l.que} (${l.n})`, conSigno(l.monto));
    y += 14;
  }

  // ------------------------------------------------------------- DESGLOSE
  // V.0.12.80 (Damián: "Una caja, Gerencia desglosa"): de dónde vino el
  // efectivo, con lo cobrado de cuenta corriente según lo que canceló.
  const ds = cierre ? c.desglose : null;
  if (ds) {
    lugar(100);
    const us = (n: number) => (Math.abs(n) > 0.004 ? " · US$ " + n.toLocaleString("es-AR", { maximumFractionDigits: 2 }) : "");
    doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(10).text("DE DÓNDE VINO EL EFECTIVO", M, y);
    doc.fillColor(GRIS).font("Helvetica").fontSize(8).text("ventas en efectivo y cobros de cuenta corriente", M + 190, y + 1.5);
    y += 16;
    fila("Facturas y sus notas", conSigno(ds.facturas) + us(ds.usd.facturas));
    fila("Recibo X", conSigno(ds.x) + us(ds.usd.x));
    if (Math.abs(ds.aCuenta) > 0.004) fila("Pagos a cuenta, señas y devoluciones", conSigno(ds.aCuenta));
    fila("Total", conSigno(Math.round((ds.facturas + ds.x + ds.aCuenta) * 100) / 100), true);
    y += 14;
  }

  // ---------------------------------------------------------------- DÓLARES
  // V.0.12.25: los cobros en dólares se cuentan aparte de los pesos.
  const u = c.usd;
  if (u && [u.apertura, u.ventas, u.esperado, u.contado, u.retiro, u.queda].some((n) => Math.abs(n || 0) > 0.004)) {
    const usd = (n: number) => "US$ " + (n || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    lugar(60);
    doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(10).text("DÓLARES (APARTE DE LOS PESOS)", M, y);
    y += 16;
    if (cierre) {
      fila("Con cuántos abrió", usd(u.apertura));
      fila("Cobrados en dólares", usd(u.ventas));
      fila("Tendría que haber", usd(u.esperado), true);
      fila("Contados", usd(u.contado), true);
      fila("Diferencia", (u.diferencia > 0.004 ? "sobran " : u.diferencia < -0.004 ? "faltan " : "") + usd(Math.abs(u.diferencia)), true, Math.abs(u.diferencia) < 0.005 ? NEGRO : ROJO);
      // V.0.12.185 (Damián: "poner la nota que se puso"): adónde fueron.
      const aDonde = u.retiro > 0 ? [c.destino, c.nota].filter(Boolean).join(" · ") : "";
      fila("Se retiraron al cerrar" + (aDonde ? " (" + aDonde + ")" : ""), usd(u.retiro));
      fila("Quedan para abrir la próxima", usd(u.queda), true);
    } else fila("Contados al abrir", usd(u.contado), true);
    y += 14;
  }

  // --------------------------------------------------------------- BILLETES
  lugar(60);
  doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(10).text("BILLETES CONTADOS", M, y);
  y += 16;
  const filasB: [string, number][] = DENOMINACIONES.filter((d) => (c.billetes[String(d)] || 0) > 0).map((d) => [
    pesos(d) + " × " + c.billetes[String(d)],
    d * c.billetes[String(d)],
  ]);
  if ((c.billetes.monedas || 0) > 0) filasB.push(["Monedas y otros", c.billetes.monedas]);
  if (!filasB.length) fila("Sin billetes", pesos(0));
  for (const [et, v] of filasB) fila(et, pesos(v));
  fila("Total contado", pesos(c.contado), true);
  y += 14;

  // ------------------------------------------------------------ LAS LISTAS
  const lista = (tit: string, cab: [string, string, string], filas: [string, string, string, number][], total: number) => {
    lugar(60);
    doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(10).text(tit + " (" + filas.length + ")", M, y);
    y += 16;
    doc.rect(M, y, ancho, 18).fill("#F4F4F4");
    doc.fillColor(GRIS).font("Helvetica-Bold").fontSize(7.5)
      .text(cab[0], M + 8, y + 6).text(cab[1], M + 80, y + 6).text(cab[2], M + 270, y + 6).text("IMPORTE", der - 110, y + 6, { width: 100, align: "right" });
    y += 18;
    if (!filas.length) {
      lugar(18);
      doc.fillColor(GRIS).font("Helvetica").fontSize(8.5).text("No hubo.", M + 8, y + 5);
      y += 18;
    }
    for (const [a, b, d, v] of filas) {
      lugar(18);
      doc.fillColor(NEGRO).font("Helvetica").fontSize(8.5)
        // Un renglon por fila: lo largo se corta con "…" (height + ellipsis).
        .text(a, M + 8, y + 5, { width: 70, height: 11, ellipsis: true })
        .text(b, M + 80, y + 5, { width: 185, height: 11, ellipsis: true })
        .text(d, M + 270, y + 5, { width: ancho - 390, height: 11, ellipsis: true })
        .text(conSigno(v), der - 110, y + 5, { width: 100, align: "right" });
      y += 18;
      doc.moveTo(M, y).lineTo(der, y).strokeColor(BORDE).lineWidth(0.5).stroke();
    }
    lugar(20);
    doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(9.5).text("Total", der - 250, y + 5, { width: 130, align: "right" }).text(conSigno(total), der - 110, y + 5, { width: 100, align: "right" });
    y += 30;
  };
  if (cierre) {
    const filasV = (vs: DetalleCierrePdf["ventasDetalle"]): [string, string, string, number][] =>
      vs.map((v) => [hora(v.hora), v.comprobante, v.cliente, v.monto]);
    const suma = (vs: DetalleCierrePdf["ventasDetalle"]) => Math.round(vs.reduce((a, v) => a + v.monto * 100, 0)) / 100;
    if (c.desglose) {
      // V.0.12.80: las ventas en dos bloques, cada uno con su subtotal.
      const deX = c.ventasDetalle.filter((v) => v.clase === "x");
      const deF = c.ventasDetalle.filter((v) => v.clase !== "x");
      lista("VENTAS EN EFECTIVO · FACTURAS Y SUS NOTAS", ["CUÁNDO", "COMPROBANTE", "CLIENTE"], filasV(deF), suma(deF));
      lista("VENTAS EN EFECTIVO · RECIBO X", ["CUÁNDO", "COMPROBANTE", "CLIENTE"], filasV(deX), suma(deX));
    } else
      lista("VENTAS EN EFECTIVO", ["CUÁNDO", "COMPROBANTE", "CLIENTE"], filasV(c.ventasDetalle), c.ventas);
    lista(
      "MOVIMIENTOS DEL EFECTIVO",
      ["CUÁNDO", "QUÉ", "DETALLE"],
      c.movimientosDetalle.map((m) => [hora(m.hora), m.que + (m.usuario ? " · " + m.usuario : ""), m.detalle, m.monto]),
      c.movimientos,
    );
  }

  if (c.nota) {
    lugar(40);
    doc.fillColor(GRIS).font("Helvetica").fontSize(8).text("NOTA", M, y);
    doc.fillColor(NEGRO).fontSize(9).text(c.nota, M, y + 11, { width: ancho });
    y += 36;
  }

  // ------------------------------------------------------------------ FIRMAS
  lugar(80);
  const fy = Math.max(y + 46, Math.min(PIE - 30, y + 60));
  doc.moveTo(M, fy).lineTo(M + 200, fy).strokeColor(GRIS).lineWidth(0.7).stroke();
  doc.moveTo(der - 200, fy).lineTo(der, fy).strokeColor(GRIS).lineWidth(0.7).stroke();
  doc.fillColor(GRIS).font("Helvetica").fontSize(7.5)
    .text((cierre ? "Cerró" : "Abrió") + ": firma y aclaración", M, fy + 5, { width: 200, align: "center" })
    .text("Recibió Gerencia: firma y aclaración", der - 200, fy + 5, { width: 200, align: "center" });

  // -------------------------------------------------------------------- PIE
  const rango = doc.bufferedPageRange();
  for (let i = rango.start; i < rango.start + rango.count; i++) {
    doc.switchToPage(i);
    doc.fillColor(GRIS).font("Helvetica").fontSize(7)
      .text((c.anulado ? "DADO DE BAJA: no cuenta en la caja. " : "") + titulo.toLowerCase().replace(/^./, (x) => x.toUpperCase()) + " de " + c.sucursalNombre + ". Uso interno: no es un comprobante fiscal.", M, H - 45, { width: ancho - 60 })
      .text(`Hoja ${i - rango.start + 1} de ${rango.count}`, der - 60, H - 45, { width: 60, align: "right" });
  }
  doc.end();
  return listo;
}

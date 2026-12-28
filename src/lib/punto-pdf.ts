import path from "node:path";
import fs from "node:fs";
import PDFDocument from "pdfkit";
import type { DocumentoGuardado } from "@/lib/punto-documentos";
import type { ArcaPunto } from "@/lib/punto-arca";

// Repartir centavos (V.0.11.227). Damian, 24/11/2026: "necesito que se vean
// los precios con lista 2 y con descuento, y luego pones el total, pero el
// descuento que lo haga por item" (factura A y B, presupuesto y sin factura).
// Cada renglon con su descuento redondeado puede no sumar el total del
// comprobante (el que ya tiene ARCA): el centavo que sobra o falta va a los
// renglones que mas cerca estaban de redondear para ese lado. Aca y no en un
// modulo aparte: el simulador y las pruebas cargan este archivo con node solo.
/** Los renglones en centavos enteros que suman exacto `total` (centavos),
 *  moviendo cada uno a lo sumo un centavo de su redondeo para abajo. null si
 *  para llegar haria falta mover mas (ahi se muestra un "Redondeo" aparte). */
export function ajustarCentavos(crudos: readonly number[], total: number): number[] | null {
  const meta = Math.round(total);
  if (!crudos.length) return meta === 0 ? [] : null;
  const base = crudos.map((c) => Math.floor(c));
  let falta = meta - base.reduce((a, b) => a + b, 0);
  if (falta < -crudos.length || falta > crudos.length) return null;
  const orden = crudos
    .map((c, i) => ({ i, frac: c - Math.floor(c) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  const out = base.slice();
  // Para arriba: a los de mayor fraccion. Para abajo: a los de menor.
  for (let j = 0; falta > 0; j++, falta--) out[orden[j].i] += 1;
  for (let j = orden.length - 1; falta < 0; j--, falta++) out[orden[j].i] -= 1;
  return out;
}

/** Lo que autorizo ARCA (datos.arca), si tiene CAE. Aca y no importado de
 *  punto-arca: el PDF no carga lo de ARCA (la base, los certificados) para un
 *  presupuesto. El QR se carga solo si hace falta. */
function arcaDe(datos: unknown): ArcaPunto | null {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) return null;
  const a = (datos as Record<string, unknown>).arca as ArcaPunto | undefined;
  return a && typeof a.cae === "string" && a.cae && Number.isInteger(a.cbteNro) ? a : null;
}

// El PDF de lo que se emite en Punto (presupuestos, facturas internas,
// remitos, pedidos internos). Damian, 22/11/2026: "esto si fue emitido
// tendria que bajar el pdf".
//
// Reglas que no se negocian:
// - Nada de aca es un comprobante fiscal. Las facturas de Punto todavia no
//   van a ARCA: no tienen CAE. Por eso no se imprime ni CUIT ni QR, y la
//   factura sale con la marca de agua "SIN CAE". Una hoja que pareciera una
//   factura valida seria peor que no tener hoja.
// - El costo NUNCA sale en el PDF: va al cliente.
// - Todo sale de lo que quedo guardado al emitir (datos.renglones): si
//   mañana cambia la lista, la hoja de hoy no cambia.

const ROJO = "#E63020";
const NEGRO = "#111111";
const GRIS = "#666666";
const BORDE = "#DDDDDD";

/** Lo que va en el encabezado, de la sucursal (tabla Branch). */
export type Emisor = {
  nombre: string;
  direccion?: string;
  telefono?: string;
  email?: string;
  /** Lo fiscal (V.0.99.98), para la factura con CAE. */
  razonSocial?: string;
  cuit?: string;
  iibb?: string;
  inicioAct?: string;
  /** V.0.12.158: la alícuota de Ingresos Brutos de CABA que rige ese día
   *  (yyyy-mm-dd), si la sucursal es de ahí y Gerencia la cargó. */
  iibbEn?: (dia: string) => { pct: number; convenio: boolean } | null;
};

/** Lo que va en el recuadro de la Ley 27.743. */
export type Transparencia = { iva: number; iibb?: { pct: number; convenio: boolean } | null };

const ANCHO_CUADRO = 222;
/** V.0.12.158: el recuadro del "Régimen de Transparencia Fiscal al
 *  Consumidor", abajo a la izquierda de la Factura B (RG ARCA 5614/2024: el
 *  título, el IVA contenido y los otros impuestos nacionales). Lo que vende
 *  Conesa no lleva impuestos internos: los otros van en cero. En CABA, además,
 *  la alícuota de Ingresos Brutos (Res. AGIP 169/2026). Con dibujar en false
 *  solo mide. Devuelve el alto. La factura de la tienda usa este mismo. */
export function cuadroTransparencia(doc: PDFKit.PDFDocument, x: number, y: number, t: Transparencia, dibujar = true): number {
  const plata = (n: number) =>
    "$ " + n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const lineas: [string, boolean][] = [
    ["Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)", true],
    [`IVA Contenido: ${plata(t.iva)}`, false],
    [`Otros Impuestos Nacionales Indirectos: ${plata(0)}`, false],
  ];
  if (t.iibb) {
    lineas.push([`ALÍCUOTA ISIB CABA ${t.iibb.pct.toFixed(2).replace(".", ",")}%`, false]);
    if (t.iibb.convenio) lineas.push(["APLICABLE SOBRE INGRESOS BRUTOS ATRIBUIDOS A CABA", false]);
  }
  const ancho = ANCHO_CUADRO - 12;
  let alto = 5;
  for (const [txt, fuerte] of lineas) {
    doc.font(fuerte ? "Helvetica-Bold" : "Helvetica").fontSize(7);
    if (dibujar) doc.fillColor(fuerte ? NEGRO : GRIS).text(txt, x + 6, y + alto, { width: ancho });
    alto += doc.heightOfString(txt, { width: ancho }) + 1.5;
  }
  alto += 2;
  if (dibujar) doc.rect(x, y, ANCHO_CUADRO, alto).strokeColor(BORDE).lineWidth(1).stroke();
  return alto;
}

/** La condicion de IVA del receptor, como la manda Punto a ARCA. */
const COND_IVA: Record<number, string> = {
  1: "IVA Responsable Inscripto",
  4: "IVA Sujeto Exento",
  5: "Consumidor Final",
  6: "Responsable Monotributo",
  7: "Sujeto No Categorizado",
};

type Renglon = { cod: string; tit: string; cant: number; contado: number; iva?: number };
type Datos = {
  cliente?: { n?: string; t?: string; doc?: string };
  forma?: string;
  /** V.0.12.108: las dos formas de pago (ver src/lib/punto-pago-mixto.ts). */
  pagos?: unknown;
  recargo?: number;
  desc?: number;
  deposito?: string;
  renglones?: Renglon[];
  bruto?: number;
  descuento?: number;
  /** V.0.12.29: lo que se redondeó el total al peso. */
  redondeo?: number;
  editado?: { en: string; por: string; veces: number } | null;
  /** Notas de credito y de debito: la factura que modifican. */
  facturaNro?: string;
  motivo?: string;
  /** V.0.11.302: la factura que salio de un pedido interno. */
  dePedido?: { id: string; nro: string } | null;
  /** V.0.12.36: las anotaciones del pie (src/lib/punto-nota-pie.ts). */
  notaPie?: string;
};

/** V.0.11.302: lo vendido en cuenta corriente (la misma regla que
 *  esCuentaCorriente de src/lib/punto-cobranzas-reglas.ts; copiada para que
 *  el PDF no cargue otro modulo). */
const esFormaCC = (f: unknown) => typeof f === "string" && (/^\s*08\s*[-.]/.test(f) || /cuenta\s+corriente/i.test(f));
const VENTAS_CC = ["factura", "pedido-interno", "sin-comprobante"];

const TITULO: Record<string, string> = {
  presupuesto: "Presupuesto",
  factura: "Factura",
  remito: "Remito",
  "pedido-interno": "Pedido interno",
  // V.0.11.229 (Damian: "entregar sin comprobante no pongas eso, tiene que
  // ser un recibo X"): el papel de lo vendido sin factura es un Recibo X.
  "sin-comprobante": "Recibo",
  "nota-credito": "Nota de crédito",
  "nota-debito": "Nota de débito",
};

/** "Factura B", "Presupuesto"... como se llama el papel. */
export function tituloDe(d: Pick<DocumentoGuardado, "tipo" | "letra">): string {
  const t = TITULO[d.tipo] ?? "Comprobante";
  const conLetra = d.tipo === "factura" || d.tipo === "nota-credito" || d.tipo === "nota-debito";
  return conLetra && d.letra ? `${t} ${d.letra}` : t;
}

/** "0003-00003301", o "P-2842" en la venta sin comprobante. */
export function numeroDe(d: Pick<DocumentoGuardado, "nroTexto">): string {
  return String(d.nroTexto || "").replace(/^[A-Z] /, "");
}

/** El nombre del archivo, sin nada que un sistema de archivos rechace. */
export function nombreArchivo(d: DocumentoGuardado): string {
  const base = `${tituloDe(d)} ${numeroDe(d)}`
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 _.-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
  return `${base || "comprobante"}.pdf`;
}

function pesos(n: number): string {
  return n.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 });
}

const ZONA = "America/Argentina/Buenos_Aires";
function fecha(iso: string): string {
  return new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: ZONA });
}
function hora(iso: string): string {
  return new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ZONA });
}

/** "01-Efectivo" -> "Efectivo". */
const sinPrefijo = (s: string) => String(s || "").replace(/^\d+[-.]\s*/, "");

/** V.0.12.108: la forma de pago como sale en el papel. Cobrada con dos (ver
 *  src/lib/punto-pago-mixto.ts), las dos con su monto: "Efectivo $ 100.000,00 +
 *  Transferencia $ 700,00". Vive acá y no en las reglas: este archivo no
 *  importa nada de @/lib para que las pruebas lo carguen con node solo. */
export function textoFormasPago(datos: { forma?: unknown; pagos?: unknown }, aPesos: (n: number) => string = pesos): string {
  if (Array.isArray(datos.pagos) && datos.pagos.length)
    return datos.pagos
      .map((p) => {
        const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
        return sinPrefijo(String(o.forma ?? "")) + " " + aPesos(Number(o.monto) || 0);
      })
      .join(" + ");
  return typeof datos.forma === "string" ? sinPrefijo(datos.forma) : "";
}

function logo(): Buffer | null {
  try {
    return fs.readFileSync(path.join(process.cwd(), "public", "brand", "logo.png"));
  } catch {
    return null;
  }
}

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

type Opciones = {
  /** V.0.11.229: el remito de esa venta, para que firme el que recibe: los
   *  mismos articulos y cantidades, sin precios. No es otro comprobante (no
   *  tiene numero propio ni mueve stock: eso ya lo hizo la venta). */
  remito?: boolean;
  /** V.0.11.239: el domicilio del cliente (de su ficha), para el remito. */
  entrega?: { domicilio?: string; localidad?: string; provincia?: string; cuit?: string } | null;
};

// V.0.12.92. Damian, 11/12/2026, con un presupuesto de 19 articulos que salia
// en dos hojas y la segunda traia solo el total: "hay forma de que salga todo
// en una hoja, evitemos que sean 2". Se arma con los renglones comodos; si no
// entra en una hoja, se van juntando de a poco. La letra nunca baja de 7,5.
type Densidad = {
  letra: number;
  /** Lo que se suma al alto del texto, y el alto minimo del texto. */
  aire: number;
  minimo: number;
  /** El codigo ocupa lo justo, y la descripcion gana ese lugar. */
  justo: boolean;
};
const DENSIDADES: Densidad[] = [
  { letra: 8, aire: 8, minimo: 16, justo: false },
  { letra: 8, aire: 8, minimo: 0, justo: true },
  { letra: 8, aire: 5, minimo: 0, justo: true },
  { letra: 7.5, aire: 6, minimo: 0, justo: true },
  { letra: 7.5, aire: 3.5, minimo: 0, justo: true },
];

/** El PDF, en la menor cantidad de hojas posible. La factura con CAE tambien
 *  (V.0.12.93, Damian: "Sí, aplicalo"): cambia el papel, no lo que tiene ARCA. */
export async function generarPdfPunto(d: DocumentoGuardado, emisor: Emisor, opciones: Opciones = {}): Promise<Buffer> {
  let mejor: { pdf: Buffer; hojas: number } | null = null;
  for (const den of DENSIDADES) {
    const r = await armarPdf(d, emisor, opciones, den);
    if (!mejor || r.hojas < mejor.hojas) mejor = r;
    if (mejor.hojas === 1) break;
  }
  return mejor!.pdf;
}

async function armarPdf(d: DocumentoGuardado, emisor: Emisor, opciones: Opciones, den: Densidad): Promise<{ pdf: Buffer; hojas: number }> {
  const dt = (d.datos && typeof d.datos === "object" ? d.datos : {}) as Datos;
  const renglones = Array.isArray(dt.renglones) ? dt.renglones : [];
  const cli = dt.cliente ?? {};

  // bufferPages: el pie ("Hoja 1 de 3") se escribe al final, en cada hoja.
  const doc = new PDFDocument({ size: "A4", margin: 0, bufferPages: true, info: { Title: `${tituloDe(d)} ${numeroDe(d)}`, Author: "Sanitarios Conesa" } });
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
  // Las notas de credito y de debito (V.0.99.96) van como la factura: internas, sin CAE.
  // Damian, 24/11/2026: "falta la posibilidad de hacer REMITO, no la veo en
  // cada comprobante". El remito es no fiscal aunque la venta tenga CAE.
  const remito = !!opciones.remito;
  const arca = remito ? null : arcaDe(d.datos);
  // Interna = sin CAE. La que autorizo ARCA (V.0.99.98) es la de verdad.
  const esFactura = (d.tipo === "factura" || d.tipo === "nota-credito" || d.tipo === "nota-debito") && !arca && !remito;
  // El Recibo X (lo vendido sin factura, V.0.11.229) lleva la caja de la X
  // como el presupuesto: no fiscal.
  const letra = remito ? "X" : d.letra || (d.tipo === "sin-comprobante" ? "X" : "");
  // La Factura A con CAE: los renglones sin IVA y el IVA discriminado abajo.
  const sinIva = !!arca && letra === "A";

  // Marca de agua de la factura interna: en todas las hojas, abajo de todo.
  const marcaDeAgua = () => {
    if (!esFactura) return;
    doc
      .save()
      .rotate(-30, { origin: [W / 2, 430] })
      .fillColor(ROJO)
      .opacity(0.1)
      .font("Helvetica-Bold")
      .fontSize(38)
      .text("SIN CAE · SIN VALOR FISCAL", -60, 410, { width: W + 120, align: "center", lineBreak: false })
      .restore()
      .opacity(1);
  };
  marcaDeAgua();

  // ---------------------------------------------------------------- CABECERA
  const tope = 40;
  const altoCab = 108;
  const cajaX = W / 2 - 25;
  doc.rect(M, tope, anchoUtil, altoCab).strokeColor(BORDE).lineWidth(1).stroke();
  if (letra) doc.moveTo(W / 2, tope + 38).lineTo(W / 2, tope + altoCab).strokeColor(BORDE).stroke();

  const img = logo();
  if (img) doc.image(img, M + 14, tope + 10, { width: 120 });
  else doc.fillColor(NEGRO).font("Helvetica-Bold").fontSize(16).text("SANITARIOS CONESA", M + 14, tope + 18);

  const lineasEmisor = [emisor.direccion, emisor.telefono ? `Tel: ${emisor.telefono}` : "", emisor.email].filter(
    (x): x is string => !!x,
  );
  doc
    .fillColor(NEGRO)
    .font("Helvetica-Bold")
    .fontSize(8.5)
    .text(arca && emisor.razonSocial ? emisor.razonSocial : emisor.nombre, M + 14, tope + 56, { width: 215 });
  doc
    .fillColor(GRIS)
    .font("Helvetica")
    .fontSize(7.5)
    .text((arca ? [...lineasEmisor.slice(0, 1), "IVA Responsable Inscripto", ...lineasEmisor.slice(1)] : lineasEmisor).join("\n"), M + 14, tope + 68, {
      width: 215,
      lineGap: 1,
    });

  // Derecha: que es, que numero, que dia.
  const dx = letra ? cajaX + 66 : W / 2 + 10;
  doc
    .fillColor(NEGRO)
    .font("Helvetica-Bold")
    .fontSize(15)
    .text(remito ? "REMITO" : tituloDe(d).toUpperCase(), dx, tope + 14, { width: der - dx - 10 });
  doc
    .font("Helvetica")
    .fontSize(9.5)
    .fillColor(NEGRO)
    .text(
      remito
        ? `De ${tituloDe(d)} ${d.letra ? numeroDe(d) : `P-${d.pedido}`}`
        : d.letra
          ? `Nº ${numeroDe(d)}`
          : `Pedido P-${d.pedido}`,
      dx,
      tope + 36,
    )
    .fillColor(GRIS)
    .fontSize(8)
    .text(`Fecha: ${fecha(d.createdAt)} · ${hora(d.createdAt)}`, dx, tope + 52)
    .text(arca ? `CUIT: ${emisor.cuit || arca.cuit}` : d.letra ? `Pedido P-${d.pedido}` : `Vendedor: ${d.vendedor}`, dx, tope + 64)
    .text(
      arca
        ? `Ing. Brutos: ${emisor.iibb || "-"} · Inicio act.: ${emisor.inicioAct || "-"}`
        : d.letra
          ? `Vendedor: ${d.vendedor}`
          : "",
      dx,
      tope + 76,
      { width: der - dx - 10 },
    );
  if (arca) doc.text(`Pedido P-${d.pedido} · Vendedor: ${d.vendedor}`, dx, tope + 88, { width: der - dx - 10 });
  if (dt.editado && dt.editado.en)
    doc.text(`Modificado el ${fecha(dt.editado.en)} · ${hora(dt.editado.en)}`, dx, tope + 88, { width: der - dx - 10 });

  // La letra en su recuadro, al medio, como cualquier comprobante.
  if (letra) {
    doc.rect(cajaX, tope - 10, 50, 48).fillAndStroke("#FFFFFF", NEGRO);
    doc
      .fillColor(NEGRO)
      .font("Helvetica-Bold")
      .fontSize(28)
      .text(letra, cajaX, tope - 4, { width: 50, align: "center" });
    doc
      .font("Helvetica")
      .fontSize(5.5)
      .fillColor(GRIS)
      .text(arca ? `COD. ${String(arca.cbteTipo).padStart(3, "0")}` : esFactura ? "INTERNA" : "NO FISCAL", cajaX, tope + 28, {
        width: 50,
        align: "center",
      });
  }

  // --------------------------------------------------- BANDA DE ADVERTENCIA
  let y = tope + altoCab + 10;
  doc.rect(M, y, anchoUtil, 20).fillColor(esFactura || d.eliminado ? ROJO : NEGRO).fill();
  doc
    .fillColor("#FFFFFF")
    .font("Helvetica-Bold")
    .fontSize(8)
    .text(
      (d.eliminado ? `ELIMINADO EL ${fecha(d.eliminado.en)} · ` : "") +
        (arca
          ? `ORIGINAL · COMPROBANTE AUTORIZADO POR ARCA${dt.facturaNro ? ` · DE LA FACTURA ${dt.facturaNro}` : ""}`
          : esFactura
            ? "COMPROBANTE INTERNO SIN CAE · NO VÁLIDO COMO FACTURA"
            : "DOCUMENTO NO VÁLIDO COMO FACTURA"),
      M,
      y + 6.5,
      { width: anchoUtil, align: "center" },
    );

  // ---------------------------------------------------------------- CLIENTE
  y += 30;
  // V.0.11.239 (Damian, con un remito de proveedor de modelo: "ahi tenes un
  // ejemplo de remito como son"): el destinatario con su documento, su
  // condicion, la condicion de venta, el domicilio de entrega y el transporte.
  const altoCliente = remito ? 82 : 50;
  doc.rect(M, y, anchoUtil, altoCliente).strokeColor(BORDE).lineWidth(1).stroke();
  doc.fillColor(GRIS).font("Helvetica").fontSize(7).text(remito ? "DESTINATARIO" : "CLIENTE", M + 12, y + 8);
  doc
    .fillColor(NEGRO)
    .font("Helvetica-Bold")
    .fontSize(10)
    .text(cli.n || d.cliente || "Consumidor final", M + 12, y + 19, { width: anchoUtil - 24, lineBreak: false, ellipsis: true });
  const docArca = arca
    ? arca.docTipo === 80
      ? `CUIT: ${arca.docNro.replace(/^(\d{2})(\d{8})(\d)$/, "$1-$2-$3")}`
      : arca.docTipo === 96
        ? `DNI: ${arca.docNro}`
        : ""
    : "";
  const sobreCliente = [
    arca ? docArca : cli.doc && cli.doc !== "—" ? `Doc.: ${cli.doc}` : "",
    arca ? COND_IVA[arca.condIva] || "" : cli.t || "",
    // V.0.12.108: con dos formas de pago, las dos con su monto.
    dt.forma ? `Forma de pago: ${textoFormasPago(dt, pesos)}` : "",
    dt.motivo ? `Motivo: ${dt.motivo}` : "",
    dt.dePedido && dt.dePedido.nro ? `Del pedido interno ${dt.dePedido.nro}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  if (!remito) doc.font("Helvetica").fontSize(8).fillColor(GRIS).text(sobreCliente, M + 12, y + 34, { width: anchoUtil - 24 });
  if (remito) {
    const ent = opciones.entrega || {};
    const docRem = ent.cuit ? `CUIT: ${ent.cuit.replace(/^(\d{2})(\d{8})(\d)$/, "$1-$2-$3")}` : cli.doc && cli.doc !== "—" ? `Doc.: ${cli.doc}` : "";
    const lineaDoc = [docRem, cli.t || "", dt.forma ? `Condición de venta: ${textoFormasPago(dt, pesos)}` : ""].filter(Boolean).join(" · ");
    const dom = [ent.domicilio, ent.localidad, ent.provincia].map((x) => String(x || "").trim()).filter(Boolean).join(", ");
    doc.font("Helvetica").fontSize(8).fillColor(GRIS).text(lineaDoc, M + 12, y + 34, { width: anchoUtil - 24 });
    doc.text(`Domicilio de entrega: ${dom || "_______________________________________________"}`, M + 12, y + 48, { width: anchoUtil - 24 });
    doc.text("Transporte: _______________________________________________", M + 12, y + 62, { width: anchoUtil - 24 });
    y += altoCliente - 50;
  }

  // ----------------------------------------------------------------- DETALLE
  y += 64;
  // V.0.11.227: con descuento, cada renglon lo lleva puesto ("el descuento
  // que lo haga por item"): el precio de lista, el precio con el descuento y
  // el importe con el descuento. Abajo, el total.
  const pctDto = !remito && num(dt.desc) > 0 && num(dt.descuento) > 0.004 ? num(dt.desc) : 0;
  const porItem = pctDto > 0;
  const anchoTot = porItem ? 78 : 85;
  const anchoUnit = porItem ? 70 : 80;
  const anchoDto = porItem ? 70 : 0;
  const anchoCant = porItem ? 32 : 40;
  // El codigo mas largo manda: con codigos de 4 o 5 numeros sobraba medio
  // renglon y las descripciones se partian en dos.
  doc.font("Helvetica").fontSize(den.letra - 1);
  const anchoCod = den.justo
    ? Math.min(78, Math.max(40, ...renglones.map((r) => Math.ceil(doc.widthOfString(String(r.cod ?? ""))) + 2)))
    : 78;
  const col = {
    cod: remito ? M + 92 : M + 10,
    desc: remito ? M + 102 + anchoCod : M + 14 + anchoCod,
    // El remito: sin precios; la cantidad adelante, como en los remitos.
    cant: remito ? M + 4 : der - anchoTot - anchoDto - anchoUnit - anchoCant - (porItem ? 20 : 15),
    unit: der - anchoTot - anchoDto - anchoUnit - (porItem ? 15 : 10),
    dto: der - anchoTot - anchoDto - 10,
    tot: der - anchoTot - 8,
  };
  const anchoDesc = remito ? der - col.desc - 10 : col.cant - col.desc - 10;
  const PIE = H - (den.justo ? 58 : 70); // hasta donde puede llegar un renglon (el pie va en H - 50)

  const cabeceraTabla = () => {
    doc.rect(M, y, anchoUtil, 20).fillColor("#F5F5F5").fill();
    doc.fillColor(GRIS).font("Helvetica-Bold").fontSize(7.5);
    if (remito) {
      doc.text("CANT.", col.cant, y + 7, { width: anchoCant, align: "right" });
      doc.text("U.M.", M + 54, y + 7, { width: 34 });
      doc.text("CÓDIGO", col.cod, y + 7, { width: 84 });
      doc.text("DETALLE", col.desc, y + 7, { width: anchoDesc });
      y += 20;
      return;
    }
    doc.text("CÓDIGO", col.cod, y + 7, { width: 78 });
    doc.text("DESCRIPCIÓN", col.desc, y + 7, { width: anchoDesc });
    doc.text("CANT.", col.cant, y + 7, { width: anchoCant, align: "right" });
    if (porItem) {
      const pctTxt = String(pctDto).replace(".", ",") + "%";
      // "P. LISTA UNIT." (Damian, 24/11/2026: "P. LISTA UNIT. que diga el PDF").
      doc.text(sinIva ? "LISTA UNIT. S/IVA" : "P. LISTA UNIT.", col.unit, y + 7, { width: anchoUnit, align: "right" });
      doc.text(sinIva ? `CON ${pctTxt} S/IVA` : `CON ${pctTxt}`, col.dto, y + 7, { width: anchoDto, align: "right" });
    } else doc.text(sinIva ? "P. UNIT. S/IVA" : "P. UNIT.", col.unit, y + 7, { width: anchoUnit, align: "right" });
    doc.text(sinIva ? "IMPORTE S/IVA" : "IMPORTE", col.tot, y + 7, { width: anchoTot, align: "right" });
    y += 20;
  };
  let pagina = 1;
  /** conTabla = false: para el total o la firma, sin titulos de columnas
   *  arriba de nada. */
  const otraHoja = (conTabla = true) => {
    doc.addPage({ size: "A4", margin: 0 });
    pagina++;
    marcaDeAgua();
    y = 40;
    doc
      .fillColor(GRIS)
      .font("Helvetica")
      .fontSize(8)
      .text(`${tituloDe(d)} ${numeroDe(d)} · sigue (hoja ${pagina})`, M, y, { width: anchoUtil });
    y += 18;
    if (conTabla) cabeceraTabla();
  };

  cabeceraTabla();
  const bruto = num(dt.bruto) || renglones.reduce((a, r) => a + num(r.contado) * num(r.cant), 0);
  const descuento = num(dt.descuento);
  // V.0.12.29: el total va redondeado al peso; ese redondeo no es recargo.
  const redPeso = Math.abs(num(dt.redondeo)) <= 0.5 ? num(dt.redondeo) : 0;
  const recargo = Math.round((d.total - redPeso - (bruto - descuento)) * 100) / 100;
  const unitDe = (r: Renglon) =>
    sinIva ? Math.round((num(r.contado) / (1 + (num(r.iva) || 21) / 100)) * 100) / 100 : num(r.contado);
  // Con descuento por renglon: lo que tienen que sumar los renglones es lo
  // que dice el comprobante (sin IVA en la A: el neto que tiene ARCA, si no
  // hay recargo de por medio).
  const crudos = renglones.map((r) => unitDe(r) * num(r.cant) * (1 - pctDto / 100) * 100);
  const meta = !porItem
    ? null
    : sinIva
      ? arca && Math.abs(recargo) < 0.5
        ? Math.round(arca.neto * 100)
        : null
      : Math.round((bruto - descuento) * 100);
  const importesCent = porItem ? ((meta != null && ajustarCentavos(crudos, meta)) || crudos.map((c) => Math.round(c))) : null;
  let netoRenglones = 0;
  for (const [i, r] of renglones.entries()) {
    const cant = num(r.cant);
    const unit = unitDe(r);
    const importe = importesCent ? importesCent[i] / 100 : unit * cant;
    netoRenglones += importe;
    const tit = String(r.tit ?? "");
    doc.font("Helvetica").fontSize(den.letra);
    const alto = Math.max(den.minimo, doc.heightOfString(tit, { width: anchoDesc })) + den.aire;
    if (y + alto > PIE) otraHoja();
    // Despues de otraHoja(), que cambia la altura.
    const yt = y + den.aire / 2;
    doc
      .fillColor(GRIS)
      .font("Helvetica")
      .fontSize(den.letra - 1)
      .text(String(r.cod ?? ""), col.cod, yt + 1, { width: anchoCod, lineBreak: false, ellipsis: true });
    doc.fillColor(NEGRO).fontSize(den.letra).text(tit, col.desc, yt, { width: anchoDesc });
    // V.0.12.26: con decimales, como se escribe acá (0,5).
    doc.text(cant.toLocaleString("es-AR", { maximumFractionDigits: 3 }), col.cant, yt, { width: anchoCant, align: "right" });
    if (remito) doc.fillColor(GRIS).fontSize(den.letra - 0.5).text("UNI", M + 54, yt + 1, { width: 34 }).fillColor(NEGRO).fontSize(den.letra);
    if (!remito) {
      doc.text(pesos(unit), col.unit, yt, { width: anchoUnit, align: "right" });
      if (porItem)
        doc.text(pesos(Math.round(unit * (1 - pctDto / 100) * 100) / 100), col.dto, yt, { width: anchoDto, align: "right" });
      doc.text(pesos(importe), col.tot, yt, { width: anchoTot, align: "right" });
    }
    y += alto;
    doc.moveTo(M, y).lineTo(der, y).strokeColor("#EEEEEE").lineWidth(0.5).stroke();
  }

  // ------------------------------------------- EL REMITO: UNIDADES Y FIRMA
  if (remito) {
    const unidades = renglones.reduce((a, r) => a + num(r.cant), 0);
    if (y + 160 > PIE) otraHoja(false);
    y += 12;
    doc
      .font("Helvetica-Bold")
      .fontSize(10)
      .fillColor(NEGRO)
      .text("CANTIDAD DE UNIDADES", M, y, { width: anchoUtil - 110, align: "right" })
      .text((Math.round(unidades * 1000) / 1000).toLocaleString("es-AR", { maximumFractionDigits: 3 }), der - 105, y, { width: 105, align: "right" });
    // V.0.11.238 (Damian: "los remitos salen sin precio siempre, si con total
    // como valor declarado sin impuesto"): el total de la venta sin IVA. En
    // la factura con CAE, el neto que tiene ARCA; si no, renglon por
    // renglon con su IVA.
    const arcaVenta = arcaDe(d.datos);
    const conIva = renglones.reduce((a, r) => a + num(r.contado) * num(r.cant), 0);
    const sinIvaR = renglones.reduce((a, r) => a + (num(r.contado) * num(r.cant)) / (1 + (num(r.iva) || 21) / 100), 0);
    const declarado = arcaVenta
      ? arcaVenta.neto
      : Math.round((conIva > 0 ? d.total * (sinIvaR / conIva) : 0) * 100) / 100;
    y += 18;
    doc
      .font("Helvetica")
      .fontSize(9)
      .fillColor(GRIS)
      .text("IMPORTE DECLARADO (sin impuestos)", M, y, { width: anchoUtil - 110, align: "right" })
      .font("Helvetica-Bold")
      .fillColor(NEGRO)
      .text(pesos(declarado), der - 105, y, { width: 105, align: "right" });
    y += 26;
    doc.rect(M, y, anchoUtil, 86).strokeColor(BORDE).lineWidth(1).stroke();
    doc.font("Helvetica-Bold").fontSize(9).fillColor(NEGRO).text("RECIBÍ CONFORME", M + 12, y + 10);
    const linea = (x: number, ancho: number, etq: string) => {
      doc.moveTo(x, y + 62).lineTo(x + ancho, y + 62).strokeColor(GRIS).lineWidth(0.6).stroke();
      doc.font("Helvetica").fontSize(7.5).fillColor(GRIS).text(etq, x, y + 66, { width: ancho, align: "center" });
    };
    const ancho = (anchoUtil - 24 - 30) / 4;
    linea(M + 12, ancho, "Firma");
    linea(M + 12 + (ancho + 10), ancho, "Aclaración");
    linea(M + 12 + (ancho + 10) * 2, ancho, "DNI");
    linea(M + 12 + (ancho + 10) * 3, ancho, "Fecha");
    y += 96;
  }

  // ----------------------------------------------------------------- TOTALES
  if (!remito) {
  // Los precios de los renglones son los de contado. Abajo, lo que los
  // lleva al total: el descuento y el recargo de la forma de pago.
  // En la A, el subtotal sin IVA y el ajuste solo si hubo descuento o recargo
  // de verdad: si no, la diferencia de centavos de redondear cada renglon
  // aparecia como "Descuento -$ 0,01".
  // Con el descuento por renglon (V.0.11.227) ya no es un ajuste de abajo.
  const hayAjuste = (descuento > 0.004 && !porItem) || Math.abs(recargo) >= 0.5;
  const filas: [string, string, boolean][] = sinIva
    ? hayAjuste
      ? [["Subtotal sin IVA", pesos(netoRenglones), false]]
      : []
    : porItem
      ? Math.abs(recargo) >= 0.5
        ? [["Subtotal", pesos(bruto - descuento), false]]
        : []
      : [["Subtotal", pesos(bruto), false]];
  if (!sinIva && descuento > 0.004 && !porItem) filas.push([`Descuento ${num(dt.desc) ? num(dt.desc) + "%" : ""}`.trim(), `- ${pesos(descuento)}`, false]);
  // Lo que no entro repartiendo de a un centavo por renglon.
  if (porItem && !sinIva) {
    const redondeo = Math.round((bruto - descuento - netoRenglones + redPeso) * 100) / 100;
    if (Math.abs(redondeo) >= 0.01) filas.push(["Redondeo", pesos(redondeo), false]);
  } else if (!sinIva && Math.abs(redPeso) >= 0.01) filas.push(["Redondeo", pesos(redPeso), false]);
  if (!sinIva && Math.abs(recargo) >= 0.5)
    filas.push([`${recargo > 0 ? "Recargo" : "Ajuste"} ${dt.forma ? sinPrefijo(dt.forma) : "forma de pago"}`, pesos(recargo), false]);
  if (arca && letra === "A") {
    // El descuento o el recargo de la forma de pago, sin IVA.
    const ajuste = Math.round((arca.neto - netoRenglones) * 100) / 100;
    if (hayAjuste && Math.abs(ajuste) >= 0.01)
      filas.push([ajuste < 0 ? "Descuento sin IVA" : `Recargo ${dt.forma ? sinPrefijo(dt.forma) : "forma de pago"} sin IVA`, pesos(ajuste), false]);
    else if (porItem && Math.abs(ajuste) >= 0.01) filas.push(["Redondeo sin IVA", pesos(ajuste), false]);
    filas.push(["Neto gravado", pesos(arca.neto), false]);
    for (const a of arca.alicuotas) filas.push([`IVA ${String(a.pct).replace(".", ",")} %`, pesos(a.importe), false]);
  }
  filas.push(["TOTAL", pesos(d.total), true]);
  // Lo que se ahorro, ya puesto en cada renglon (en la A, sin IVA como los renglones).
  if (porItem) {
    const listaRenglones = renglones.reduce((a, r) => a + unitDe(r) * num(r.cant), 0);
    const ahorro = sinIva ? Math.round((listaRenglones - netoRenglones) * 100) / 100 : descuento;
    filas.push([`Descuento ${String(pctDto).replace(".", ",")}% ya aplicado en cada artículo${sinIva ? " (sin IVA)" : ""}`, pesos(ahorro), false]);
  }
  // V.0.12.158: el IVA contenido va en el recuadro de la ley, a la izquierda.
  // La alicuota de CABA, solo al consumidor final (5).
  const ley: Transparencia | null =
    arca && letra === "B"
      ? { iva: arca.iva, iibb: arca.condIva === 5 && emisor.iibbEn ? emisor.iibbEn(arca.fecha) : null }
      : null;
  const altoLey = ley ? cuadroTransparencia(doc, M, 0, ley, false) : 0;

  // Lo que ocupan de verdad (cada fila 14; el total, con su raya, 27).
  const altoTotales = Math.max(filas.length * 14 + 13, altoLey);
  // "Descuento 12% ya aplicado en cada articulo (sin IVA)" en una linea: en
  // dos, la segunda caia encima de la fila de abajo.
  const anchoEtq = 280;
  if (y + 14 + altoTotales > PIE) otraHoja(false);
  y += 14;
  const finLey = y + altoLey;
  if (ley) cuadroTransparencia(doc, M, y, ley);
  const tx = der - 230;
  for (const [etq, valor, fuerte] of filas) {
    if (fuerte) {
      doc.moveTo(tx, y).lineTo(der, y).strokeColor(BORDE).lineWidth(1).stroke();
      y += 7;
    }
    doc
      .font(fuerte ? "Helvetica-Bold" : "Helvetica")
      .fontSize(fuerte ? 12 : 8.5)
      .fillColor(fuerte ? NEGRO : GRIS)
      .text(etq, tx + 125 - anchoEtq, y, { width: anchoEtq, align: "right" })
      .fillColor(NEGRO)
      .text(valor, tx + 130, y, { width: 100, align: "right" });
    y += fuerte ? 20 : 14;
  }
  y = Math.max(y, finLey);

  }

  // --------------------------------------------------------- CAE Y QR (ARCA)
  if (arca) {
    if (y + 96 > PIE) otraHoja(false);
    y += 10;
    doc.rect(M, y, anchoUtil, 84).strokeColor(BORDE).lineWidth(1).stroke();
    try {
      const { pngQr } = await import("@/lib/afip/qr");
      const qr = await pngQr({
        fecha: new Date(arca.fecha + "T12:00:00"),
        cuit: arca.cuit,
        ptoVta: arca.ptoVta,
        tipoCmp: arca.cbteTipo,
        nroCmp: arca.cbteNro,
        importe: d.total,
        tipoDocRec: arca.docTipo,
        nroDocRec: arca.docNro,
        cae: arca.cae,
      });
      doc.image(qr, M + 8, y + 7, { width: 70 });
    } catch {
      // Sin QR el CAE igual vale; se ve abajo.
    }
    const vto = arca.caeVto.split("-").reverse().join("/");
    doc
      .fillColor(NEGRO)
      .font("Helvetica-Bold")
      .fontSize(10)
      .text(`CAE Nº ${arca.cae}`, M + 92, y + 16)
      .font("Helvetica")
      .fontSize(8.5)
      .text(`Vencimiento del CAE: ${vto}`, M + 92, y + 32)
      .fillColor(GRIS)
      .fontSize(7.5)
      .text("Comprobante autorizado por ARCA. Escaneá el QR para verificarlo.", M + 92, y + 50, { width: anchoUtil - 110 });
    y += 84;
  }

  // ------------------------------- CUENTA CORRIENTE: FIRMA DE QUIEN RETIRA
  // V.0.11.302. Damian, 27/11/2026: "cuando es con cuenta corriente la
  // persona retira no paga pero se lleva el producto, tiene que tener un
  // detalle de lo que se lleva, valorizado y tiene que firmar el recibo de
  // retiro". El detalle con precios y el total ya estan arriba; aca, lo que
  // firma. La factura que sale despues de ese pedido (al pagar) no lo lleva.
  if (!remito && !d.eliminado && VENTAS_CC.includes(d.tipo) && esFormaCC(dt.forma) && !dt.dePedido) {
    if (y + 118 > PIE) otraHoja(false);
    y += 14;
    doc.rect(M, y, anchoUtil, 104).strokeColor(NEGRO).lineWidth(1).stroke();
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor(NEGRO).text("RECIBO DE RETIRO · CUENTA CORRIENTE", M + 12, y + 10);
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor(GRIS)
      .text(
        `Recibí conforme la mercadería detallada arriba. Queda a pagar en cuenta corriente: ${pesos(d.total)}.`,
        M + 12,
        y + 25,
        { width: anchoUtil - 24 },
      );
    const ancho = (anchoUtil - 24 - 30) / 4;
    const lineaFirma = (x: number, etq: string) => {
      doc.moveTo(x, y + 78).lineTo(x + ancho, y + 78).strokeColor(GRIS).lineWidth(0.6).stroke();
      doc.font("Helvetica").fontSize(7.5).fillColor(GRIS).text(etq, x, y + 82, { width: ancho, align: "center" });
    };
    lineaFirma(M + 12, "Firma de quien retira");
    lineaFirma(M + 12 + (ancho + 10), "Aclaración");
    lineaFirma(M + 12 + (ancho + 10) * 2, "DNI");
    lineaFirma(M + 12 + (ancho + 10) * 3, "Fecha");
    y += 104;
  }

  // ------------------------------------------- ANOTACIONES, AL PIE DEL PAPEL
  // V.0.12.36. Damian, 3/12/2026: "en los recibos y facturas [...] la
  // posibilidad de hacer unas anotaciones para que salgan en el pie del PDF".
  // Las escribe el que vende o el que cobra y las ve el cliente: abajo de
  // todo, en la ultima hoja. El remito no las lleva (es para el que recibe la
  // mercaderia). Solo en el papel: a ARCA no va nada de esto.
  const notaPie = remito ? "" : String(dt.notaPie ?? "").replace(/[<>]/g, "").trim().slice(0, 400);
  if (notaPie) {
    doc.font("Helvetica").fontSize(8.5);
    const alto = Math.ceil(doc.heightOfString(notaPie, { width: anchoUtil - 24, lineGap: 1 })) + 30;
    if (y + 14 + alto > PIE) otraHoja(false);
    const yn = Math.max(y + 14, PIE - alto);
    doc.rect(M, yn, anchoUtil, alto).strokeColor(BORDE).lineWidth(1).stroke();
    doc.fillColor(GRIS).font("Helvetica-Bold").fontSize(7).text("OBSERVACIONES", M + 12, yn + 9);
    doc.fillColor(NEGRO).font("Helvetica").fontSize(8.5).text(notaPie, M + 12, yn + 21, { width: anchoUtil - 24, lineGap: 1 });
    y = yn + alto;
  }

  // ------------------------------------------------------------------- PIE
  // En todas las hojas: que es y que no es este papel.
  const rango = doc.bufferedPageRange();
  const hojas = rango.count;
  for (let i = rango.start; i < rango.start + rango.count; i++) {
    doc.switchToPage(i);
    doc
      .fillColor(GRIS)
      .font("Helvetica")
      .fontSize(7)
      .text(
        arca
          ? `${tituloDe(d)} ${numeroDe(d)} · CAE ${arca.cae}`
          : esFactura
            ? "Comprobante interno del sistema Punto. Todavía no fue autorizado por ARCA: no tiene CAE y no es válido como factura."
            : "Documento no válido como factura.",
        M,
        H - 50,
        { width: anchoUtil - 60, lineBreak: true },
      )
      .text(`Hoja ${i - rango.start + 1} de ${rango.count}`, der - 60, H - 50, { width: 60, align: "right" });
  }

  doc.end();
  return { pdf: await listo, hojas };
}

import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";

// El "Recibo de entrega de producto" de MercadoPago, completado con los datos
// del pedido, para que lo firme quien recibe: el que retira en el local o el
// que abre la puerta en un envio (Damian, 21/12/2026: "completado para que
// firme el cliente", "o quien recibe en este caso").
//
// Es la prueba que pide MercadoPago si el titular de la tarjeta desconoce el
// pago (contracargo): "MercadoPago presentara este documento". Damian lo pidio
// el 16/11/2026: "este formulario tendria que salir para imprimir cuando la
// gente quiere retirar del local".
//
// Se escribe ENCIMA del PDF original de MercadoPago
// (public/formularios/recibo-entrega-mercadopago.pdf), no se dibuja uno
// parecido: tiene que ser su formulario. Va en mayusculas porque el
// formulario pide "letra mayuscula de imprenta". La firma queda en blanco:
// la pone el que retira, delante del vendedor, que corrobora el DNI.

export type ArticuloRecibo = { qty: number; title: string; sku?: string | null };

export type DatosRecibo = {
  /** Los datos de quien recibe: es lo que pide el formulario. */
  nombre: string;
  dni: string | null;
  telefono: string;
  /** "RETIRA EN EL LOCAL: ..." */
  direccion: string;
  articulos: ArticuloRecibo[];
  numeroOperacion: string;
  apodoComprador: string;
  apodoVendedor: string;
  lugar: string;
  /** null: se deja la raya para escribirla a mano. En un envio se imprime
   *  antes de saber que dia se entrega. */
  fecha: Date | null;
  /** "Compró: ..." (quienComproEnElRecibo): quien hizo el pedido, aunque lo
   *  reciba otra persona. */
  compro?: string | null;
};

// Donde va cada dato, en puntos desde abajo a la izquierda (hoja carta,
// 612 x 792). Medido sobre el formulario: el texto arranca a la derecha de
// cada titulo, sobre su misma linea.
const POS = {
  nombre: { x: 162, y: 557, ancho: 370 },
  dni: { x: 186, y: 516, ancho: 135 },
  telefono: { x: 375, y: 516, ancho: 158 },
  direccion: { x: 268, y: 474, ancho: 264 },
  articulo: { x: 120, y: 396, ancho: 176 },
  operacion: { x: 399, y: 389, ancho: 134 },
  apodoComprador: { x: 160, y: 270, ancho: 370 },
  apodoVendedor: { x: 154, y: 241, ancho: 376 },
  lugarFecha: { x: 141, y: 214, ancho: 389 },
  // El espacio en blanco arriba de "Apodo comprador".
  compro: { x: 84, y: 296, ancho: 448 },
  // El hueco del formulario entre "Lugar y fecha" y la firma.
  detalle: { x: 84, y: 199, ancho: 266 },
} as const;

const TINTA = rgb(0.07, 0.07, 0.25);

/** Los renglones que entran en ese hueco sin pisar la linea de abajo. */
const RENGLONES = 8;

/** Lo que se escribe de los articulos. Uno solo entra en su casillero. Si son
 *  mas, el casillero dice cuantos y la lista entera va al lado de la firma:
 *  antes decia "4 UNIDADES: COMBO..." y cortaba, y quien firmaba parecia
 *  recibir cuatro combos (Damian, 21/12/2026). Si no entran todos, el ultimo
 *  renglon dice cuantos faltan y sus codigos. */
export function articulosDelRecibo(articulos: readonly ArticuloRecibo[]): { casillero: string; detalle: string[] } {
  const nombre = (a: ArticuloRecibo) => (a.sku ? `${a.sku} · ${a.title}` : a.title);
  if (articulos.length <= 1) {
    const a = articulos[0];
    return { casillero: a ? `${a.qty > 1 ? `${a.qty} × ` : ""}${nombre(a)}` : "", detalle: [] };
  }
  const unidades = articulos.reduce((s, a) => s + a.qty, 0);
  const enTotal = unidades === articulos.length ? "" : ` (${unidades} unidades)`;
  const entran = articulos.length <= RENGLONES ? articulos.length : RENGLONES - 1;
  const detalle = articulos.slice(0, entran).map((a) => `${a.qty} × ${nombre(a)}`);
  const resto = articulos.slice(entran);
  if (resto.length)
    detalle.push(
      `Y ${resto.length} artículos más: ${resto.map((a) => `${a.qty > 1 ? `${a.qty} × ` : ""}${a.sku || a.title}`).join(", ")}`,
    );
  return { casillero: `${articulos.length} artículos${enTotal}. Detalle abajo`, detalle };
}

/** Quien hizo el pedido, para el recibo (Damian, 22/12/2026, sobre uno que
 *  recibia otra persona: "aca deberias poner la persona que compro original
 *  y la persona que recibe"). Quien recibe va arriba, en el lugar del
 *  formulario: es quien firma. */
export function quienComproEnElRecibo(c: { firstName: string; lastName: string; dni: string | null; phone: string }): string {
  const nombre = `${c.firstName} ${c.lastName}`.replace(/\s+/g, " ").trim();
  return [`Compró: ${nombre}`, c.dni?.trim() && `DNI ${c.dni.trim()}`, c.phone?.trim() && `Tel. ${c.phone.trim()}`]
    .filter(Boolean)
    .join(" · ");
}

/** La letra del PDF no tiene todos los simbolos: uno que no conoce ("→")
 *  cortaba el recibo entero. Se sacan. */
function imprimible(font: PDFFont, texto: string): string {
  const tiene = new Set(font.getCharacterSet());
  return [...texto].filter((c) => /\s/.test(c) || tiene.has(c.codePointAt(0) ?? 0)).join("");
}

/** Achica la letra hasta que entre en el ancho, y si ni asi entra, corta. */
function escribir(
  page: ReturnType<PDFDocument["getPages"]>[number],
  font: PDFFont,
  texto: string,
  p: { x: number; y: number; ancho: number },
  tam = 11,
  minimo = 7,
) {
  let t = imprimible(font, texto.toUpperCase()).replace(/\s+/g, " ").trim();
  if (!t) return;
  let s = tam;
  while (s > minimo && font.widthOfTextAtSize(t, s) > p.ancho) s -= 0.5;
  while (t.length > 1 && font.widthOfTextAtSize(t, s) > p.ancho) t = t.slice(0, -2) + "…";
  page.drawText(t, { x: p.x, y: p.y, size: s, font, color: TINTA });
}

/** Parte un texto en renglones que entren en el ancho. */
function renglones(font: PDFFont, texto: string, ancho: number, tam: number): string[] {
  const salida: string[] = [];
  let linea = "";
  for (const palabra of imprimible(font, texto.toUpperCase()).split(/\s+/).filter(Boolean)) {
    const prueba = linea ? `${linea} ${palabra}` : palabra;
    if (font.widthOfTextAtSize(prueba, tam) <= ancho) linea = prueba;
    else {
      if (linea) salida.push(linea);
      linea = palabra;
    }
  }
  if (linea) salida.push(linea);
  return salida;
}

export async function llenarReciboMP(plantilla: Uint8Array, d: DatosRecibo): Promise<Buffer> {
  const doc = await PDFDocument.load(plantilla);
  const page = doc.getPages()[0];
  const font = await doc.embedFont(StandardFonts.HelveticaBold);

  escribir(page, font, d.nombre, POS.nombre);
  escribir(page, font, d.dni ?? "", POS.dni);
  escribir(page, font, d.telefono, POS.telefono);
  escribir(page, font, d.direccion, POS.direccion, 9, 6.5);

  // El casillero va en dos renglones como mucho: es una caja chica y un
  // tercero pisa la linea de abajo. Si no entra todo, termina en "…".
  const { casillero, detalle } = articulosDelRecibo(d.articulos);
  const tam = 7.5;
  const lineas = renglones(font, casillero, POS.articulo.ancho, tam);
  const muestra = lineas.slice(0, 2);
  if (lineas.length > 2) {
    let ult = muestra[1];
    while (ult.length > 1 && font.widthOfTextAtSize(`${ult}…`, tam) > POS.articulo.ancho)
      ult = ult.slice(0, -1);
    muestra[1] = `${ult.trimEnd()}…`;
  }
  muestra.forEach((l, i) =>
    page.drawText(l, {
      x: POS.articulo.x,
      y: POS.articulo.y - i * (tam + 2),
      size: tam,
      font,
      color: TINTA,
    }),
  );

  escribir(page, font, d.numeroOperacion, POS.operacion, 10, 7);
  if (d.compro) escribir(page, font, d.compro, POS.compro, 10, 7);
  escribir(page, font, d.apodoComprador, POS.apodoComprador, 10);
  escribir(page, font, d.apodoVendedor, POS.apodoVendedor, 10);
  escribir(
    page,
    font,
    `${d.lugar}, ${
      d.fecha
        ? d.fecha.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })
        : "____ / ____ / ________"
    }`,
    POS.lugarFecha,
    10,
  );
  if (detalle.length) {
    const { x, y, ancho } = POS.detalle;
    const poner = (l: string, i: number, sangria = 0) =>
      escribir(page, font, l, { x: x + sangria, y: y - i * 7.6, ancho: ancho - sangria }, 7, 5.5);
    poner("Artículos que recibe:", 0);
    // Con pocos articulos hay lugar para el nombre entero, en mas de un
    // renglon. Si asi no entran, uno por renglon y se achica o se corta.
    const enteros = detalle.flatMap((l) =>
      renglones(font, l, ancho - 10, 7).map((texto, k) => ({ texto, sangria: k ? 10 : 0 })),
    );
    if (enteros.length <= RENGLONES) enteros.forEach((r, i) => poner(r.texto, i + 1, r.sangria));
    else detalle.forEach((l, i) => poner(l, i + 1));
  }

  return Buffer.from(await doc.save());
}

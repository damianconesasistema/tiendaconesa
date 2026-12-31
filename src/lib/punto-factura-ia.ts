// La cabecera de una factura de compra leída con la IA (V.0.12.55).
//
// Por qué: una factura escaneada (PRECONS manda el papel) la lee la IA, y
// hasta acá volvían solo los renglones. Sin el CUIT del proveedor, el CUIT
// al que está hecha y el número, Punto no sabía de quién era, a qué
// depósito entraba ni si ya se había cargado: no sumaba el stock. Y los
// descuentos de toda la factura ("Descuento del 10% por Condición de Pago
// Contado Efectivo", "del 3% por Retiro de fábrica") venían como renglones
// con el precio negativo, o no venían.
//
// Lo que contesta la IA no se cree sin mirar: un CUIT tiene que tener el
// dígito verificador bien, el número la forma de un comprobante y el
// descuento un porcentaje entre 0 y 100. Lo que no cumple, no está.

export type DescuentoFactura = { detalle: string; pct: number };
export type FacturaIA = {
  /** V.0.12.203: NC / ND si es una nota de crédito o de débito. */
  clase?: "NC" | "ND";
  numero?: string;
  /** V.0.12.74 (subir la factura en la ficha del proveedor): la cabecera
   *  completa. Tipo A, B, C, M, E o X; fechas AAAA-MM-DD; montos al centavo;
   *  dtoPago = el descuento por pagar antes de una fecha que NO está restado
   *  en el total (en %). */
  tipo?: string;
  fecha?: string;
  vence?: string;
  neto?: number;
  iva?: number;
  total?: number;
  dtoPago?: number;
  cuitEmisor?: string;
  cuitCliente?: string;
  descuentos: DescuentoFactura[];
};

/** El CUIT en once números, si el verificador da; si no, "". */
export function cuitValido(s: unknown): string {
  const d = String(s ?? "").replace(/\D/g, "");
  if (d.length !== 11) return "";
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  let suma = 0;
  for (let i = 0; i < 10; i++) suma += +d[i] * pesos[i];
  let v = 11 - (suma % 11);
  if (v === 11) v = 0;
  if (v === 10) return "";
  return v === +d[10] ? d : "";
}

/** "0004-00009427": punto de venta (4 o 5) y número (8), con los ceros. */
export function numeroComprobante(s: unknown): string {
  const m = String(s ?? "").match(/(\d{1,5})\s*-\s*(\d{1,8})(?!\d)/);
  if (!m) return "";
  const pv = m[1].length === 5 ? m[1] : m[1].padStart(4, "0");
  return pv + "-" + m[2].padStart(8, "0");
}

/** Un importe como lo escribe la IA o el papel: "1234.56", "1.234.567,89",
 *  "$ 1,234,567.89". Si hay punto y coma, el último es el de los decimales;
 *  varios puntos (o varias comas) solos son de miles. NaN si no se entiende. */
export function montoDeIA(s: unknown): number {
  if (typeof s === "number") return Number.isFinite(s) ? s : NaN;
  let t = String(s ?? "").replace(/[$\s]/g, "");
  if (!t || !/^-?[\d.,]+$/.test(t)) return NaN;
  // Un solo punto (o coma) con tres cifras detrás es de miles: en plata no
  // hay tres decimales ("121.000" del papel son ciento veintiún mil).
  if (/^-?\d{1,3}[.,]\d{3}$/.test(t)) t = t.replace(/[.,]/, "");
  const ip = t.lastIndexOf("."), ic = t.lastIndexOf(",");
  if (ip >= 0 && ic >= 0) {
    const dec = ip > ic ? "." : ",";
    t = t.split(dec === "." ? "," : ".").join("").replace(dec, ".");
  } else if (ic >= 0) {
    t = (t.match(/,/g) || []).length > 1 ? t.split(",").join("") : t.replace(",", ".");
  } else if ((t.match(/\./g) || []).length > 1) {
    t = t.split(".").join("");
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

/** Una fecha "AAAA-MM-DD" o "D/M/AAAA" (también con guiones o año de dos
 *  cifras) que exista; "" si no. */
export function diaDeIA(s: unknown): string {
  const t = String(s ?? "").trim();
  let a: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (iso) {
    a = +iso[1]; m = +iso[2]; d = +iso[3];
  } else {
    const x = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})$/.exec(t);
    if (!x) return "";
    d = +x[1]; m = +x[2]; a = x[3].length === 2 ? 2000 + +x[3] : +x[3];
  }
  if (a < 2000 || a > 2100) return "";
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return "";
  return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const TIPOS_IA = ["A", "B", "C", "M", "E", "X"];

/** "10", "3,00", "12.5 %": el número; NaN si no hay. */
function porcentaje(s: unknown): number {
  if (typeof s === "number") return s;
  const t = String(s ?? "").replace("%", "").trim().replace(",", ".");
  return t && /^\d+(\.\d+)?$/.test(t) ? +t : NaN;
}

/** Lo que vale de lo que dijo la IA de la factura; null si no queda nada. */
export function facturaDeIA(c: unknown): FacturaIA | null {
  if (!c || typeof c !== "object" || Array.isArray(c)) return null;
  const o = c as Record<string, unknown>;
  const f: FacturaIA = { descuentos: [] };
  const nota = /cr[eé]d|^nc$/i.test(String(o.clase ?? "")) ? "NC" : /d[eé]b|^nd$/i.test(String(o.clase ?? "")) ? "ND" : null;
  if (nota) f.clase = nota;
  const numero = numeroComprobante(o.numero);
  if (numero) f.numero = numero;
  const tipo = String(o.tipo ?? "").trim().toUpperCase();
  if (TIPOS_IA.includes(tipo)) f.tipo = tipo;
  const fecha = diaDeIA(o.fecha);
  if (fecha) f.fecha = fecha;
  const vence = diaDeIA(o.vence ?? o.vencimiento);
  if (vence) f.vence = vence;
  // El neto y el total en 0 son "no se leyó"; el IVA en 0 puede ser cierto (factura C).
  // Una nota de crédito puede venir impresa en negativo: acá va el importe.
  const plata = (x: unknown) => (nota ? Math.abs(montoDeIA(x)) : montoDeIA(x));
  const neto = plata(o.neto), iva = plata(o.iva), total = plata(o.total);
  if (neto > 0 && neto < 1e12) f.neto = Math.round(neto * 100) / 100;
  if (iva >= 0 && iva < 1e12) f.iva = Math.round(iva * 100) / 100;
  if (total > 0 && total < 1e12) f.total = Math.round(total * 100) / 100;
  const dto = porcentaje(o.dto_pago ?? o.dtoPago);
  if (dto > 0 && dto < 100) f.dtoPago = Math.round(dto * 100) / 100;
  const emisor = cuitValido(o.cuit_emisor ?? o.cuitEmisor);
  const cliente = cuitValido(o.cuit_cliente ?? o.cuitCliente);
  if (emisor) f.cuitEmisor = emisor;
  if (cliente && cliente !== emisor) f.cuitCliente = cliente;
  const ds = Array.isArray(o.descuentos) ? o.descuentos : [];
  for (const d of ds) {
    if (f.descuentos.length >= 6) break;
    if (!d || typeof d !== "object") continue;
    const x = d as Record<string, unknown>;
    const detalle = String(x.detalle ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    let pct = porcentaje(x.porcentaje ?? x.pct);
    if (!(pct > 0)) {
      const m = detalle.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/);
      pct = m ? +m[1].replace(",", ".") : NaN;
    }
    if (!(pct > 0 && pct < 100)) continue;
    f.descuentos.push({ detalle, pct: Math.round(pct * 100) / 100 });
  }
  const algo = f.numero || f.tipo || f.fecha || f.vence || f.neto != null || f.iva != null || f.total != null || f.dtoPago;
  return algo || f.cuitEmisor || f.cuitCliente || f.descuentos.length ? f : null;
}

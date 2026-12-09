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
  numero?: string;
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
  const numero = numeroComprobante(o.numero);
  if (numero) f.numero = numero;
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
  return f.numero || f.cuitEmisor || f.cuitCliente || f.descuentos.length ? f : null;
}

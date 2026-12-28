// Régimen de Transparencia Fiscal al Consumidor (Ley 27.743), V.0.12.158.
// Damián, 28/12/2026: "eso hay que tener en cuenta en la facturación";
// "Facturas y tienda".
//
// - Factura B (RG ARCA 5614/2024): el recuadro con el IVA contenido. Lo dibuja
//   cuadroTransparencia (src/lib/punto-pdf.ts), igual en Punto y en la tienda.
// - CABA (Res. AGIP 169/2026 y 339/2026): desde el 1/1/2027, la alícuota de
//   Ingresos Brutos al consumidor final. La carga Gerencia: la dice el
//   contador, acá no hay ninguna escrita. Sin cargar, no se imprime nada.
// - Precio publicado (Res. 4/2025): el precio sin impuestos nacionales, en
//   letra más chica que el final.
//
// Sin importar nada: lo usan el servidor, el navegador y las pruebas.

/** Lo que rige desde un día. "convenio": tributa por Convenio Multilateral. */
export type VigenciaIibb = { desde: string; pct: number; convenio: boolean };
/** Por sucursal de Punto. Cada cambio se suma con su fecha: la factura vieja
 *  que se vuelve a bajar conserva la alícuota de su día. */
export type IibbCaba = Record<string, VigenciaIibb[]>;

export const CLAVE_IIBB_CABA = "punto.iibb.caba";
/** Las que están en la Ciudad. Traslasierra es Córdoba: no va. */
export const SUCURSALES_CABA: readonly string[] = ["srl", "cnc"];
const PCT_MAXIMO = 20;

/** Un día que existe, yyyy-mm-dd. */
function esDia(x: unknown): x is string {
  if (typeof x !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const d = new Date(x + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x;
}

function pctDe(x: unknown): number | null {
  const n = typeof x === "number" ? x : typeof x === "string" && x.trim() ? Number(x.trim().replace(",", ".")) : Number.NaN;
  return Number.isFinite(n) && n > 0 && n <= PCT_MAXIMO ? Math.round(n * 100) / 100 : null;
}

const porFecha = (a: VigenciaIibb, b: VigenciaIibb) => (a.desde < b.desde ? -1 : a.desde > b.desde ? 1 : 0);

/** Lo guardado, sin lo que no se entienda. */
export function limpiarIibbCaba(x: unknown): IibbCaba {
  const out: IibbCaba = {};
  if (!x || typeof x !== "object" || Array.isArray(x)) return out;
  for (const s of SUCURSALES_CABA) {
    const l = (x as Record<string, unknown>)[s];
    if (!Array.isArray(l)) continue;
    const buenas: VigenciaIibb[] = [];
    for (const v of l as Record<string, unknown>[]) {
      const pct = v && typeof v === "object" ? pctDe(v.pct) : null;
      if (pct != null && esDia(v.desde)) buenas.push({ desde: v.desde, pct, convenio: v.convenio === true });
    }
    if (buenas.length) out[s] = buenas.sort(porFecha);
  }
  return out;
}

/** Lo que mandó la pantalla, o por qué no se puede guardar. */
export function revisarIibb(x: unknown): { sucursal: string; v: VigenciaIibb } | string {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  if (typeof o.sucursal !== "string" || !SUCURSALES_CABA.includes(o.sucursal)) return "Es solo para las sucursales de CABA.";
  const pct = pctDe(o.pct);
  if (pct == null) return `Poné la alícuota que te dijo el contador: más de 0 y hasta ${PCT_MAXIMO} %.`;
  if (!esDia(o.desde)) return "Poné desde qué fecha va.";
  // Cambia lo que se imprime: que lo elijan, no se supone.
  if (typeof o.convenio !== "boolean") return "Elegí si tributa por Convenio Multilateral.";
  return { sucursal: o.sucursal, v: { desde: o.desde, pct, convenio: o.convenio } };
}

/** Suma la vigencia (o corrige la de esa misma fecha). */
export function ponerIibb(c: IibbCaba, sucursal: string, v: VigenciaIibb): IibbCaba {
  return { ...c, [sucursal]: [...(c[sucursal] ?? []).filter((y) => y.desde !== v.desde), v].sort(porFecha) };
}
export function sacarIibb(c: IibbCaba, sucursal: string, desde: string): IibbCaba {
  return { ...c, [sucursal]: (c[sucursal] ?? []).filter((y) => y.desde !== desde) };
}

/** La que rige ese día (yyyy-mm-dd), o null si todavía no hay. */
export function iibbVigente(l: readonly VigenciaIibb[] | undefined, dia: string): VigenciaIibb | null {
  let r: VigenciaIibb | null = null;
  for (const v of l ?? []) if (v.desde <= dia && (!r || v.desde > r.desde)) r = v;
  return r;
}

/** El IVA de un artículo; sin el dato, el general. */
const ivaDe = (iva: number | null | undefined) => (typeof iva === "number" && Number.isFinite(iva) && iva >= 0 ? iva : 21);

/** El importe neto, sin el IVA, en pesos enteros como los precios de la
 *  tienda. Null si no hay precio. */
export function precioSinImpuestos(precio: number | null | undefined, iva: number | null | undefined): number | null {
  if (typeof precio !== "number" || !Number.isFinite(precio) || precio <= 0) return null;
  return Math.round(precio / (1 + ivaDe(iva) / 100));
}

/** El IVA que resulta de un combo: con piezas al 21 % es 21. */
export function ivaDeLasPiezas(piezas: readonly { precio: number; iva: number | null | undefined }[]): number {
  const total = piezas.reduce((a, p) => a + p.precio, 0);
  const neto = piezas.reduce((a, p) => a + p.precio / (1 + ivaDe(p.iva) / 100), 0);
  return total > 0 && neto > 0 ? Math.round((total / neto - 1) * 1e6) / 1e4 : 21;
}

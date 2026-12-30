// Los impuestos, retenciones y comisiones del banco, leídos de una captura
// (V.0.12.196).
//
// Damián, 30/12/2026, con la captura de los movimientos del banco: "tenemos
// esos impuestos que se debitaron cuando se cobró el cheque, hay alguna forma
// de hacerlo más masivo?". Hasta acá se copiaban a mano, de a un día.
//
// La captura, el PDF del extracto o el texto copiado van a la IA
// (leer-comprobante.ts, leerPagoConIA) y vuelve la lista de lo que el banco
// descontó solo. No se guarda nada acá: la pantalla los muestra, el que anota
// revisa y toca Guardar (limpiarDescuentosExtracto, punto-cuentas-reglas.ts).
//
// Lo que contesta la IA no se cree sin mirar: el tipo sale de cómo lo escribe
// el banco, tiene que haber salido plata, y sin un día o un monto claros no
// se muestra (se cuenta aparte, para avisar).
//
// Sin ningún import a propósito: lo prueba node --test
// (scripts/pruebas/punto-extracto-ia.test.ts) sin compilar nada.

/** Los id de DESCUENTOS_BANCO (punto-cuentas-reglas.ts). */
export type ClaseDescuento = "comision" | "cheque" | "iva" | "iibb" | "otro";
export type DescuentoLeido = {
  /** AAAA-MM-DD. */
  fecha: string;
  que: ClaseDescuento;
  /** Como lo escribe el banco. */
  texto: string;
  /** Lo que descontó, en positivo. */
  monto: number;
};
export type ExtractoLeido = {
  filas: DescuentoLeido[];
  /** Los otros movimientos que había (cheques, transferencias, ingresos). */
  otros: number;
  /** Descuentos con el día o el monto que no se leyó bien. */
  sinLeer: number;
};

const MAX_FILAS = 400;
const plano = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const textoDe = (x: unknown): string =>
  typeof x === "string" ? x.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 80) : "";

/** Qué descuento es. Manda lo que escribió el banco; si no alcanza, lo que
 *  dijo la IA. Null = no es un descuento (un cheque, una transferencia...). */
export function claseDescuento(texto: string, ia: unknown): ClaseDescuento | null {
  const t = plano(texto);
  if (/sircreb|sirtac|\bi\.?i\.?b\.?b\b|\bing\w*\.? ?(brutos|br\b)/.test(t)) return "iibb";
  if (/\bi\.?v\.?a\b/.test(t)) return /percep|retenc|\bret\b|\bperc\b/.test(t) ? "otro" : "iva";
  if (/25\.?413|\bimp(uestos?|tos?|s)?\b.*(cheque|deb|cred|operac)/.test(t)) return "cheque";
  if (/comisi|\bcom\.|mantenimiento|arancel/.test(t)) return "comision";
  if (/transf|cheque|echeq|deposito|extraccion|\bpago\b|compra/.test(t)) return null;
  const k = typeof ia === "string" ? plano(ia).trim() : "";
  // "impuesto_cheque" sin que el banco diga "impuesto" ni "ley" no alcanza.
  return k === "comision" || k === "iibb" || k === "iva" || k === "otro" ? k : null;
}

/** El monto con su signo, en centavos enteros; null si no se entiende. */
function montoConSigno(x: unknown): number | null {
  if (typeof x === "number") return Number.isFinite(x) && Math.abs(x) < 1e10 ? Math.round(x * 100) : null;
  if (typeof x !== "string" || !/\d/.test(x)) return null;
  let t = x.replace(/[^0-9.,]/g, "");
  const coma = t.lastIndexOf(","), punto = t.lastIndexOf(".");
  if (coma >= 0 && punto >= 0) t = coma > punto ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (coma >= 0) t = t.replace(/,/g, (_, i: number) => (i === coma ? "." : ""));
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  if (!Number.isFinite(n) || n >= 1e10) return null;
  return Math.round(n * 100) * (/[-−–]/.test(x) ? -1 : 1);
}

function diaValido(x: unknown, hoy: string): string {
  const s = typeof x === "string" ? x.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const t = Date.parse(s + "T12:00:00Z");
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== s) return "";
  const dias = (Date.parse(hoy + "T12:00:00Z") - t) / 864e5;
  return dias >= 0 && dias <= 366 ? s : "";
}

/** Lo que contestó la IA, revisado. Null = no contestó una lista. */
export function extractoDeIA(crudo: unknown, hoy: string): ExtractoLeido | null {
  if (!crudo || typeof crudo !== "object" || Array.isArray(crudo)) return null;
  const o = crudo as Record<string, unknown>;
  if (!Array.isArray(o.filas)) return null;
  const n = Number(o.otros);
  const r: ExtractoLeido = { filas: [], otros: Number.isInteger(n) && n > 0 && n < 10_000 ? n : 0, sinLeer: 0 };
  for (const x of o.filas.slice(0, MAX_FILAS)) {
    const f = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
    const texto = textoDe(f.detalle), que = claseDescuento(texto, f.tipo), monto = montoConSigno(f.monto), fecha = diaValido(f.fecha, hoy);
    if (!que || (monto !== null && monto > 0)) { r.otros++; continue; }
    if (!monto || !fecha) { r.sinLeer++; continue; }
    r.filas.push({ fecha, que, texto, monto: -monto / 100 });
  }
  r.sinLeer += Math.max(0, o.filas.length - MAX_FILAS);
  return r;
}

/** Lo que se le pide a la IA. */
export function instruccionesExtracto(hoy: string): string {
  return [
    "Sos el que controla el extracto del banco de una casa de sanitarios en Argentina.",
    "",
    "Te paso una captura de los movimientos de la cuenta (la app del banco o de Mercado Pago), el PDF del extracto o el texto copiado. Sacá SOLO lo que el banco descontó por su cuenta: impuestos, retenciones, percepciones, comisiones, sellados y el IVA de esas comisiones.",
    "",
    "Devolvé SOLO un JSON con esta forma, sin texto alrededor y sin markdown:",
    "",
    '{"filas":[{"fecha":"2026-11-05","detalle":"Impuesto sobre operaciones de débito","monto":"-12.34","tipo":"impuesto_cheque"}],"otros":3}',
    "",
    "Reglas, y son estrictas:",
    "- PROHIBIDO inventar. Lo que no se lea con seguridad va \"\".",
    "- Una fila por cada renglón del banco, en el mismo orden. Si dos renglones son iguales, van los dos. No sumes ni juntes.",
    "- \"fecha\": la de ese renglón, AAAA-MM-DD. Hoy es " + hoy + ": si el año no figura, es el más reciente que no sea futuro.",
    "- \"detalle\": como lo escribe el banco, aunque esté cortado con puntos suspensivos.",
    "- \"monto\": el número solo, sin $ y sin separador de miles: si dice 1.234,56 poné 1234.56. Con el signo menos si la plata SALIÓ de la cuenta (en rojo, con flecha para abajo o en la columna de débitos) y sin signo si ENTRÓ (una devolución).",
    "- \"tipo\": uno de estos: impuesto_cheque (el impuesto a los débitos y créditos, Ley 25.413, \"impuesto sobre operaciones\"), iibb (Ingresos Brutos, SIRCREB, SIRTAC), iva (el IVA de una comisión), comision (comisiones, mantenimiento, aranceles), otro (sellado, percepción u otro descuento del banco).",
    "- NO son descuentos: cheques, eCheqs, transferencias, depósitos, extracciones, compras, pagos. Esos no van en \"filas\": contalos en \"otros\".",
    "- Si arriba de la lista hay abierta una ventana con el detalle de un movimiento (\"Detalles del movimiento\"), es uno de los renglones de la lista: va una sola vez. Si en la lista no se ve, tomalo de la ventana.",
    "- Un renglón cortado por el borde de la captura, al que no se le ve el monto o la fecha, no va.",
    "- Si no es un extracto ni una lista de movimientos, devolvé {\"filas\":[],\"otros\":0}.",
  ].join("\n");
}

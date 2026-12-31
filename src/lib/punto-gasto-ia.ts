// El comprobante de un gasto leído con la IA (V.0.12.62).
//
// Damián, 9/12/2026: "en la parte de gastos, cuando se carga un gasto, que yo
// adjunte una foto y me lea los datos del comprobante y me lo cargues
// automáticamente"; "que se adjunte un comprobante o una foto o los datos de
// la transferencia que se hizo o el pago que se realizó".
//
// La foto, el PDF, la captura de la transferencia o el texto copiado del pago
// van a la IA (leer-comprobante.ts, leerPagoConIA) y lo que vuelve completa
// el formulario de "Anotar movimiento de plata". No se guarda nada solo: el
// que anota revisa y toca Guardar.
//
// Lo que contesta la IA no se cree sin mirar: el monto tiene que ser un
// número de verdad, la fecha no puede ser futura ni de hace más de un año, el
// rubro tiene que estar en la lista y el IVA no puede ser más que el total.
// Lo que no pasa, queda vacío.
//
// Sin ningún import a propósito: lo prueba node --test
// (scripts/pruebas/punto-gasto-ia.test.ts) sin compilar nada.

export type GastoLeido = {
  monto: number | null;
  /** AAAA-MM-DD, o "" si no se leyó o no sirve. */
  fecha: string;
  /** V.0.12.71: de un cheque o eCheq, el día que se cobra (puede ser futuro). */
  cobro: string;
  /** A quién se le pagó, qué fue y el comprobante, listo para "Detalle". */
  detalle: string;
  /** V.0.12.208: solo a quién, para buscar cómo se anotó la vez pasada. */
  aQuien: string;
  /** Uno de la lista de rubros, o "". */
  rubro: string;
  /** El IVA discriminado de una factura A. */
  iva: number | null;
  medio: string;
  /** El banco o la billetera de donde salió la plata, como lo dice el papel. */
  banco: string;
  cuit: string;
};

export const MEDIOS: readonly string[] = ["efectivo", "transferencia", "debito", "credito", "mercadopago", "cheque"];

/** El monto más grande que se acepta (el mismo tope que un movimiento). */
const TOPE = 1e10;

const plano = (s: string): string =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

const textoDe = (x: unknown, max: number): string =>
  typeof x === "string" || typeof x === "number"
    ? String(x).replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max)
    : "";

/** "12.345,67", "$ 12345.67", "1,234.50" o un número: el número, o null. */
export function numeroDeIA(x: unknown): number | null {
  let n: number;
  if (typeof x === "number") n = x;
  else if (typeof x === "string") {
    let t = x.replace(/[^0-9.,-]/g, "");
    if (!/\d/.test(t)) return null;
    const coma = t.lastIndexOf(","), punto = t.lastIndexOf(".");
    if (coma >= 0 && punto >= 0) {
      // Las dos: la que está más a la derecha es la de los decimales.
      t = coma > punto ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
    } else if (coma >= 0) {
      t = t.replace(/,/g, (m, i: number) => (i === coma ? "." : ""));
    } else if (punto >= 0 && /^-?\d{1,3}(\.\d{3})+$/.test(t)) {
      t = t.replace(/\./g, "");   // 1.234.567: los puntos son los miles
    }
    n = Number(t);
  } else return null;
  if (!Number.isFinite(n) || n <= 0 || n >= TOPE) return null;
  return Math.round(n * 100) / 100;
}

function diaValido(x: unknown, hoy: string): string {
  const s = typeof x === "string" ? x.trim().slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const t = Date.parse(s + "T12:00:00Z");
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== s) return "";
  const dias = (Date.parse(hoy + "T12:00:00Z") - t) / 864e5;
  return dias >= 0 && dias <= 366 ? s : "";
}

/** El mismo control que punto-factura-ia.ts (cuitValido): el dígito
 *  verificador. Copiado para que este archivo no importe nada. */
function cuitBien(x: unknown): string {
  const d = String(x ?? "").replace(/\D/g, "");
  if (d.length !== 11) return "";
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  let suma = 0;
  for (let i = 0; i < 10; i++) suma += +d[i] * pesos[i];
  let v = 11 - (suma % 11);
  if (v === 11) v = 0;
  return v !== 10 && v === +d[10] ? d : "";
}

/** V.0.12.71: el día de cobro de un cheque o eCheq: hasta un año para atrás o para adelante. */
function diaCobro(x: unknown, hoy: string): string {
  const s = typeof x === "string" ? x.trim().slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const t = Date.parse(s + "T12:00:00Z");
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== s) return "";
  return Math.abs((t - Date.parse(hoy + "T12:00:00Z")) / 864e5) <= 366 ? s : "";
}

/** Lo que contestó la IA, revisado. null = no leyó nada que sirva. */
export function gastoDeIA(crudo: unknown, op: { rubros: readonly string[]; hoy: string }): GastoLeido | null {
  if (!crudo || typeof crudo !== "object" || Array.isArray(crudo)) return null;
  const o = crudo as Record<string, unknown>;
  const monto = numeroDeIA(o.monto);
  const aQuien = textoDe(o.a_quien, 120);
  // V.0.12.208: "Varios" es el motivo que ponen las transferencias por defecto.
  const dice = textoDe(o.concepto, 100), concepto = plano(dice) === "varios" ? "" : dice;
  if (monto == null && !aQuien && !concepto) return null;
  const comprobante = textoDe(o.comprobante, 30);
  const numero = textoDe(o.numero, 40);
  const ref = [comprobante, numero].filter(Boolean).join(" ");
  const quePago = [aQuien, concepto].filter(Boolean).join(" — ");
  const detalle = (quePago ? quePago + (ref ? " (" + ref + ")" : "") : ref).slice(0, 200);
  const r = plano(textoDe(o.rubro, 60));
  const rubro = (r && op.rubros.find((x) => plano(x) === r)) || "";
  const iva = numeroDeIA(o.iva);
  const medio = plano(textoDe(o.medio, 30)).replace(/\s+/g, "");
  return {
    monto,
    fecha: diaValido(o.fecha, op.hoy),
    cobro: diaCobro(o.cobro, op.hoy),
    detalle,
    aQuien,
    rubro,
    iva: iva != null && monto != null && iva < monto ? iva : null,
    medio: MEDIOS.includes(medio) ? medio : "",
    banco: textoDe(o.banco, 40),
    cuit: cuitBien(o.cuit),
  };
}

/**
 * V.0.12.208. Damián, 31/12/2026, por la transferencia a un comisionista (el
 * comprobante solo dice "Varios"): "y dejalo para futuros también que se pueda
 * hacer". Al que ya se le pagó, el rubro va como la última vez y también la
 * palabra de adelante del nombre ("Comisionista ..."). Si el comprobante dice
 * de qué es, manda el comprobante. null = no hay un pago anterior que sirva.
 * `gastos`: solo los de las cuentas que ese usuario ve.
 */
export function comoLaVezPasada(
  g: Pick<GastoLeido, "aQuien" | "detalle" | "rubro">,
  gastos: readonly { fecha: string; rubro: string; detalle: string; anulado: boolean }[],
  rubros: readonly string[],
): { rubro: string; detalle: string } | null {
  const suyas = palabras(g.aQuien).filter((w) => w.length > 1 && !NO_DICEN.has(w));
  if (suyas.length < 2) return null;
  let ult: (typeof gastos)[number] | null = null;
  for (const m of gastos) {
    if (m.anulado || !rubros.includes(m.rubro) || (ult && ult.fecha >= m.fecha)) continue;
    const de = palabras(m.detalle);
    if (suyas.every((w) => de.includes(w))) ult = m;
  }
  if (!ult) return null;
  const donde = plano(ult.detalle).indexOf(plano(g.aQuien));
  const delante = donde > 0 ? ult.detalle.trim().slice(0, donde) : "";
  const copia = /^[A-Za-zÀ-ÿ]{4,25} $/.test(delante) && g.detalle.startsWith(g.aQuien);
  return {
    rubro: g.rubro && plano(g.rubro) !== "varios" ? g.rubro : ult.rubro,
    detalle: ((copia ? delante : "") + g.detalle).slice(0, 200),
  };
}

type CuentaParaSugerir = { id: string; sucursal: string; tipo: string; nombre: string; banco?: string | null };

const NO_DICEN = new Set(["banco", "de", "la", "del", "el", "los", "s", "a", "sa", "sau", "cuenta", "argentina", "billetera"]);
const APODOS: Record<string, string> = { bancor: "cordoba", bna: "nacion", mp: "mercado", mercadopago: "mercado" };
const palabras = (s: string) => plano(s).split(/[^a-z0-9]+/).filter(Boolean);

/** La cuenta de donde salió la plata, si el comprobante lo dice y hay una sola
 *  que coincide (si hay dos, la de la razón social elegida). El efectivo no se
 *  cambia solo. null = no se toca la que está elegida. */
export function cuentaSugerida(
  banco: string,
  medio: string,
  cuentas: readonly CuentaParaSugerir[],
  sucursal: string,
): string | null {
  if (medio === "efectivo") return null;
  const p = palabras(banco).filter((w) => !NO_DICEN.has(w));
  const clave = p.length ? APODOS[p[0]] || p[0] : medio === "mercadopago" ? "mercado" : "";
  if (!clave) return null;
  const van = cuentas.filter((c) => c.tipo !== "efectivo" && c.tipo !== "fuerte" && palabras(c.nombre + " " + (c.banco || "")).map((w) => APODOS[w] || w).includes(clave));
  if (van.length === 1) return van[0].id;
  const deEsa = van.filter((c) => c.sucursal === sucursal);
  return deEsa.length === 1 ? deEsa[0].id : null;
}

/** Lo que se le pide a la IA. Los rubros van en la instrucción para que elija
 *  uno de la lista y no invente otro. */
export function instruccionesGasto(rubros: readonly string[]): string {
  return [
    "Sos el que anota los gastos de una casa de sanitarios en Argentina.",
    "",
    "Te paso el comprobante de un pago que hizo la empresa: una factura, un ticket, un recibo, el comprobante o la captura de una transferencia, o el texto copiado de un pago. Sacá los datos del pago.",
    "",
    "Devolvé SOLO un JSON con esta forma, sin texto alrededor y sin markdown:",
    "",
    '{"monto":"60500.00","fecha":"2026-12-07","a_quien":"Estación de Servicio S.A.","concepto":"Nafta súper 40 litros","comprobante":"Factura A","numero":"0004-00001234","cuit":"30-12345678-9","iva":"10500.00","medio":"transferencia","banco":"Banco de Córdoba","rubro":"Combustible","cobro":""}',
    "",
    "Reglas, y son estrictas:",
    "- PROHIBIDO inventar. Lo que no esté o no se lea con seguridad va \"\".",
    "- \"monto\": el TOTAL pagado, con IVA incluido. En una transferencia, el importe transferido. El número solo, sin $ y sin separador de miles: si dice 1.234,56 poné 1234.56.",
    "- \"fecha\": la del pago (o la de la factura si no hay otra), AAAA-MM-DD. En un cheque o un eCheq, la de emisión.",
    "- \"cobro\": SOLO si es un cheque o un eCheq: la fecha de pago del cheque (el día que se cobra y se debita), AAAA-MM-DD, aunque sea más adelante. Si no es un cheque, \"\".",
    "- \"a_quien\": a quién se le pagó: el que hizo la factura, o el destinatario de la transferencia. Nunca Sanitarios Conesa, que es la que paga.",
    "- \"concepto\": qué se compró o qué se pagó, en pocas palabras. Si no lo dice, \"\".",
    "- \"comprobante\": Factura A, Factura B, Factura C, Ticket, Recibo, Transferencia, eCheq, Cheque u otro.",
    "- \"numero\": el punto de venta y el número de la factura, el número de operación de la transferencia o el número del cheque o eCheq.",
    "- \"cuit\": el CUIT de a quién se le pagó.",
    "- \"iva\": solo en una Factura A con el IVA discriminado: el IVA total (si hay varias alícuotas, la suma). Si no, \"\".",
    "- \"medio\": uno de estos: efectivo, transferencia, debito, credito, mercadopago, cheque. Si no se sabe, \"\".",
    "- \"banco\": el banco o la billetera DESDE donde salió la plata, si se ve (por ejemplo \"Banco Nación\", \"Mercado Pago\"). No el del que la recibió. Si no se ve, \"\".",
    "- \"rubro\": el que mejor corresponda de esta lista, escrito igual: " + rubros.join(", ") + ". Si ninguno corresponde claro, \"\".",
    ...(rubros.includes("Fletes") ? ["- Un flete, un comisionista, una encomienda o una mudanza: \"rubro\" es \"Fletes\"."] : []),
    "- Si no es el comprobante de un pago, devolvé {\"monto\":\"\"}.",
  ].join("\n");
}

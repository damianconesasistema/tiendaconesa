// Las facturas de cada proveedor (V.0.11.285): las reglas, sin base.
//
// Damián, 26/11/2026, con "Agendar un pago" abierto: "acá que se pueda elegir
// las facturas que tenga cargadas del proveedor, la idea es que en cada
// proveedor podamos cargar el número de factura para tener en la agenda de
// pagos" y "hay [proveedores] que en la factura, en el total, me hacen
// descuento por pago en término: ahí tendría que aparecer para agregar un
// descuento por pago".
//
// Se cargan en la ficha del proveedor o solas al agendar un pago con un
// número de factura en el concepto. Al agendar se eligen de la lista: el
// concepto, el monto, el vencimiento y el descuento por pago en término
// salen de la factura.
//
// Sin ningún import a propósito: lo usan la ruta, el servidor de prueba y
// las pruebas con node solo.

export type FacturaPrv = {
  id: string;
  /** El proveedor de la lista, si se eligió de ahí. */
  proveedorId: string | null;
  proveedor: string;
  /** A, B, C, M, E, X o "" (sin decir). */
  tipo: string;
  /** "0001-00001234" (o como venga, si no tiene esa forma). */
  nro: string;
  /** YYYY-MM-DD o "". */
  fecha: string;
  vence: string;
  /** El total de la factura. 0 = no se dijo. */
  monto: number;
  /** V.0.12.157: en qué está hecha. Las cargadas antes no lo tienen: pesos. */
  moneda?: "ARS" | "USD";
  /** Descuento por pago en término, en %. 0 = no tiene. */
  dtoPago: number;
  nota: string;
  por: string;
  creado: string;
  /** V.0.12.74 (subida con el archivo). Las cargadas antes no los tienen:
   *  0 / "" = no se dijo. */
  neto?: number;
  iva?: number;
  /** Once números, o "". */
  cuitEmisor?: string;
  cuitCliente?: string;
  /** El nombre del archivo guardado (tabla PuntoFacturaPrvArchivo), o "". */
  archivo?: string;
};

export const TIPOS_FACTURA = ["A", "B", "C", "M", "E", "X"] as const;
export const MAX_FACTURAS_PRV = 5000;

const texto = (x: unknown, max: number): string =>
  typeof x === "string" ? x.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "";
const dia = (x: unknown): string | null => {
  if (x == null || x === "") return "";
  return typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x + "T12:00:00Z")) ? x : null;
};

/** La clave del proveedor: sin acentos, mayúsculas, solo letras y números
 *  ("FV S.A." = "fv sa" = "FV SA"). */
export function clavePrv(s: unknown): string {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** El número como lo escriben las facturas: punto de venta de 4 (o 5) y
 *  número de 8. "1-1234" = "0001-00001234"; "0001000001234" también. Si no
 *  tiene esa forma, como vino (mayúsculas, sin espacios de más). */
export function nroFactura(x: unknown): string {
  const s = texto(x, 40).toUpperCase();
  if (!s) return "";
  const m = /(\d{1,5})\s*[-/]\s*(\d{1,8})(?!\d)/.exec(s);
  if (m) return m[1].padStart(m[1].length > 4 ? 5 : 4, "0") + "-" + m[2].padStart(8, "0");
  const d = s.replace(/\D/g, "");
  if (d.length >= 9 && d.length <= 13 && d.length === s.replace(/[\s.]/g, "").length)
    return d.slice(0, d.length - 8).padStart(4, "0") + "-" + d.slice(-8);
  return s.slice(0, 30);
}

/** El número de factura que aparece en un texto ("Factura A 0001-00001234,
 *  saldo..."). "" si no hay. */
export function nroEnTexto(t: unknown): string {
  const m = /(\d{1,5})\s*-\s*(\d{1,8})(?!\d)/.exec(String(t ?? ""));
  return m ? nroFactura(m[0]) : "";
}

/** El tipo que aparece en un texto ("Factura A ...", "FC B ..."). */
export function tipoEnTexto(t: unknown): string {
  const m = /\b(?:factura|fact|fc|f)\.?\s*([ABCMEX])\b/i.exec(String(t ?? ""));
  return m ? m[1].toUpperCase() : "";
}

/** Cómo va en el concepto del pago. */
export const conceptoDeFactura = (f: Pick<FacturaPrv, "tipo" | "nro">): string => `Factura ${f.tipo ? f.tipo + " " : ""}${f.nro}`;

/** La misma factura: mismo proveedor, tipo y número. */
export const mismaFactura = (a: Pick<FacturaPrv, "proveedor" | "tipo" | "nro">, b: Pick<FacturaPrv, "proveedor" | "tipo" | "nro">): boolean =>
  clavePrv(a.proveedor) === clavePrv(b.proveedor) && a.nro === b.nro && (a.tipo === b.tipo || !a.tipo || !b.tipo);

export type PedidoFactura = Omit<FacturaPrv, "id" | "por" | "creado" | "archivo" | "moneda" | "neto" | "iva" | "cuitEmisor" | "cuitCliente"> & {
  moneda: "ARS" | "USD";
  neto: number;
  iva: number;
  cuitEmisor: string;
  cuitCliente: string;
};

/** Una factura que llega de la página, limpia. String = el error. */
export function limpiarFactura(x: unknown): PedidoFactura | string {
  if (!x || typeof x !== "object") return "No entendí la factura.";
  const o = x as Record<string, unknown>;
  const proveedor = texto(o.proveedor, 120);
  if (!proveedor) return "Decí de qué proveedor es la factura.";
  const nro = nroFactura(o.nro);
  if (!nro) return "Poné el número de la factura (por ejemplo 0001-00001234).";
  const tipo = texto(o.tipo, 2).toUpperCase();
  if (tipo && !(TIPOS_FACTURA as readonly string[]).includes(tipo)) return "El tipo de factura es A, B, C, M, E o X.";
  const fecha = dia(o.fecha), vence = dia(o.vence);
  if (fecha == null) return "La fecha de la factura no se entiende.";
  if (vence == null) return "El vencimiento de la factura no se entiende.";
  const monto = o.monto == null || o.monto === "" ? 0 : typeof o.monto === "number" ? o.monto : Number.NaN;
  if (!Number.isFinite(monto) || monto < 0 || monto >= 1e12) return "El total de la factura tiene que ser un número (o nada).";
  const moneda = o.moneda == null || o.moneda === "" ? "ARS" : o.moneda;
  if (moneda !== "ARS" && moneda !== "USD") return "Elegí si la factura es en pesos o en dólares.";
  const dtoPago = o.dtoPago == null || o.dtoPago === "" ? 0 : typeof o.dtoPago === "number" ? o.dtoPago : Number.NaN;
  if (!Number.isFinite(dtoPago) || dtoPago < 0 || dtoPago >= 100) return "El descuento por pago en término va de 0 a 99,99 %.";
  const plata = (v: unknown): number => (v == null || v === "" ? 0 : typeof v === "number" ? v : Number.NaN);
  const neto = plata(o.neto), iva = plata(o.iva);
  if (!Number.isFinite(neto) || neto < 0 || neto >= 1e12) return "El neto de la factura tiene que ser un número (o nada).";
  if (!Number.isFinite(iva) || iva < 0 || iva >= 1e12) return "El IVA de la factura tiene que ser un número (o nada).";
  const cuit = (v: unknown): string => {
    const d = String(v ?? "").replace(/\D/g, "");
    return d.length === 11 ? d : "";
  };
  const pid = texto(o.proveedorId, 60);
  return {
    proveedorId: pid || null,
    proveedor,
    tipo,
    nro,
    fecha,
    vence,
    monto: Math.round(monto * 100) / 100,
    moneda,
    dtoPago: Math.round(dtoPago * 100) / 100,
    nota: texto(o.nota, 200),
    neto: Math.round(neto * 100) / 100,
    iva: Math.round(iva * 100) / 100,
    cuitEmisor: cuit(o.cuitEmisor),
    cuitCliente: cuit(o.cuitCliente),
  };
}

/** Lo que se paga con el descuento por pago en término (al centavo). */
export const conDescuentoPago = (monto: number, dto: number): number =>
  Math.round(Math.round(monto * 100) * (1 - (dto > 0 && dto < 100 ? dto : 0) / 100)) / 100;

// ------------------------------------------ V.0.12.74: la unión con los pagos
// Damián, 10/12/2026: "cuando tengo un eCheq luego tengo que asociarla a la
// factura que voy a subir cuando me la manden". Un pago de la agenda queda
// unido a una o varias facturas de su proveedor (PuntoPago.facturas, los
// números) y, como antes, a la que tenga el número en el concepto.

export const MAX_FACTURAS_POR_PAGO = 20;

/** Los números de factura que elige la página para un pago. String = el error. */
export function limpiarNros(x: unknown): string[] | string {
  if (!Array.isArray(x)) return "No entendí qué facturas elegiste.";
  const nros = [...new Set(x.map((n) => nroFactura(n)).filter(Boolean))];
  if (nros.length > MAX_FACTURAS_POR_PAGO) return "Son demasiadas facturas para un pago.";
  return nros;
}

/** Lo que leyó la IA al subir la factura (los renglones, para Adjuntar). */
export function limpiarLectura(x: unknown): { filas: string[][]; factura: Record<string, unknown> | null } | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  const celda = (c: unknown): string => (c == null ? "" : String(c).slice(0, 300));
  const filas = (Array.isArray(o.filas) ? o.filas : [])
    .slice(0, 2000)
    .filter((f): f is unknown[] => Array.isArray(f))
    .map((f) => f.slice(0, 12).map(celda));
  const factura = o.factura && typeof o.factura === "object" && !Array.isArray(o.factura) ? (o.factura as Record<string, unknown>) : null;
  return filas.length || factura ? { filas, factura } : null;
}

export type PagoParaReparto = {
  id: string;
  version: number;
  /** pendiente | pagado | anulado */
  estado: string;
  monto: number;
  /** V.0.12.157: "USD" = en dólares; pesos: los que salieron al pagarlo. */
  moneda?: string;
  pesos?: number | null;
  montoPagado: number | null;
  pagadoDia: string | null;
  vence: string;
  forma: string;
  concepto: string;
  facturas: string[];
  sucursal: string;
};

/** Las facturas de un pago: las elegidas y la que tenga el número en el concepto. */
export function facturasDelPago(p: Pick<PagoParaReparto, "concepto" | "facturas">): string[] {
  const nros = (p.facturas || []).map((n) => nroFactura(n));
  const delConcepto = nroEnTexto(p.concepto);
  if (delConcepto) nros.push(delConcepto);
  return [...new Set(nros.filter(Boolean))];
}

export type PagoDeFactura = {
  id: string;
  estado: "pendiente" | "pagado";
  dia: string;
  forma: string;
  monto: number;
  /** Solo si el monto es en dólares. */
  moneda?: "USD";
  /** V.0.12.157: es en la otra moneda y no se sabe a cuánto: se nombra, pero
   *  no descuenta de lo que falta. */
  aparte?: true;
};
export type EstadoFactura = {
  /** El total, o el total con el descuento por pago en término. 0 = sin total. */
  aPagar: number;
  pagado: number;
  agendado: number;
  /** null = la factura no tiene total. */
  falta: number | null;
  pagos: PagoDeFactura[];
};

/** Cuánto está pagada cada factura. Cada pago se reparte entre SUS facturas,
 *  de la más vieja a la más nueva (las sin total al final, con lo que quede);
 *  los pagados por el día de pago y después los pendientes por vencimiento.
 *  Lo que sobra de un pagado queda a favor. Una diferencia de hasta $ 1
 *  cuenta como pagada (en dólares, tiene que dar justo). Todo en centavos.
 *  V.0.12.157: cada pago va primero a las facturas de su moneda. Uno en dólares
 *  cubre una en pesos por los pesos que salieron de la cuenta; si no se sabe a
 *  cuánto, va aparte. */
export function repartirPagos(
  facturas: Pick<FacturaPrv, "nro" | "fecha" | "creado" | "monto" | "moneda" | "dtoPago">[],
  pagos: PagoParaReparto[],
): { porNro: Record<string, EstadoFactura>; aFavor: Record<string, number>; sinFactura: string[] } {
  const c = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100);
  type Cuenta = { aPagar: number; pagado: number; agendado: number; pagos: PagoDeFactura[]; orden: string; usd: boolean };
  const cuentas = new Map<string, Cuenta>();
  for (const f of facturas) {
    if (!f.nro || cuentas.has(f.nro)) continue;
    const aPagar = f.dtoPago > 0 ? c(conDescuentoPago(f.monto, f.dtoPago)) : c(f.monto);
    cuentas.set(f.nro, { aPagar: Math.max(0, aPagar), pagado: 0, agendado: 0, pagos: [], orden: (f.fecha || f.creado || "") + " " + f.nro, usd: f.moneda === "USD" });
  }
  const vivos = pagos.filter((p) => p.estado === "pagado" || p.estado === "pendiente");
  const clave = (p: PagoParaReparto) => (p.estado === "pagado" ? "0 " + (p.pagadoDia || "") : "1 " + (p.vence || "")) + " " + p.id;
  vivos.sort((a, b) => (clave(a) < clave(b) ? -1 : clave(a) > clave(b) ? 1 : 0));
  const aFavor: Record<string, number> = {};
  const sinFactura: string[] = [];
  for (const p of vivos) {
    const pagado = p.estado === "pagado";
    const nros = facturasDelPago(p);
    if (!nros.length) {
      if (pagado) sinFactura.push(p.id);
      continue;
    }
    const suyas = nros.map((n) => cuentas.get(n)).filter((x): x is Cuenta => !!x);
    if (!suyas.length) continue;
    suyas.sort((a, b) => (a.aPagar > 0 ? 0 : 1) - (b.aPagar > 0 ? 0 : 1) || (a.orden < b.orden ? -1 : a.orden > b.orden ? 1 : 0));
    const usd = p.moneda === "USD", total = c(pagado && p.montoPagado != null ? p.montoPagado : p.monto);
    const cambio = usd && pagado && p.pesos && total > 0 ? c(p.pesos) / total : 0;
    suyas.sort((a, b) => (a.usd === usd ? 0 : 1) - (b.usd === usd ? 0 : 1));
    let resto = total, enPesos = false, aparte = false;
    for (const f of suyas) {
      if (resto <= 0) break;
      if (f.usd !== usd && !cambio) {
        f.pagos.push({ id: p.id, estado: pagado ? "pagado" : "pendiente", dia: (pagado ? p.pagadoDia : p.vence) || "", forma: p.forma, monto: resto / 100, ...(usd ? { moneda: "USD" as const } : {}), aparte: true });
        aparte = true;
        continue;
      }
      if (f.usd !== usd && !enPesos) {
        resto = Math.round(resto * cambio);
        enPesos = true;
      }
      const toma = f.aPagar > 0 ? Math.min(resto, Math.max(0, f.aPagar - f.pagado - f.agendado)) : resto;
      if (toma <= 0) continue;
      if (pagado) f.pagado += toma;
      else f.agendado += toma;
      f.pagos.push({ id: p.id, estado: pagado ? "pagado" : "pendiente", dia: (pagado ? p.pagadoDia : p.vence) || "", forma: p.forma, monto: toma / 100, ...(f.usd ? { moneda: "USD" as const } : {}) });
      resto -= toma;
    }
    if (enPesos) resto = Math.round(resto / cambio);
    if (pagado && resto > 0 && !aparte) aFavor[p.id] = resto / 100;
  }
  const porNro: Record<string, EstadoFactura> = {};
  for (const [nro, f] of cuentas) {
    const falta = f.aPagar > 0 ? (f.aPagar - f.pagado <= (f.usd ? 0 : 100) ? 0 : f.aPagar - f.pagado) / 100 : null;
    porNro[nro] = { aPagar: f.aPagar / 100, pagado: f.pagado / 100, agendado: f.agendado / 100, falta, pagos: f.pagos };
  }
  return { porNro, aFavor, sinFactura };
}

/** Lo que dice "Agendar un pago" de una factura: "pagado" solo si no le
 *  falta nada (o, sin total, si todos sus pagos están pagados); "pendiente"
 *  si tiene algo agendado; "" si todavía hay que agendarle algo. */
export function agendaDeFactura(e: EstadoFactura, unidos: { estado: string }[]): "" | "pendiente" | "pagado" {
  if (e.falta === 0) return "pagado";
  if (unidos.some((p) => p.estado === "pendiente")) return "pendiente";
  if (e.falta === null && unidos.length && unidos.every((p) => p.estado === "pagado")) return "pagado";
  return "";
}

/** La factura ya cargada que completa una carga: la misma (proveedor, tipo y
 *  número) o, al subirla con el papel (deCualquierTipo), la del mismo
 *  proveedor y número aunque se haya cargado con otro tipo (la carga a mano
 *  arranca en A). */
export function facturaParaCompletar<T extends Pick<FacturaPrv, "proveedor" | "tipo" | "nro">>(
  lista: T[],
  p: Pick<FacturaPrv, "proveedor" | "tipo" | "nro">,
  deCualquierTipo: boolean,
): T | undefined {
  const misma = lista.find((f) => mismaFactura(f, p));
  if (misma || !deCualquierTipo) return misma;
  const k = clavePrv(p.proveedor);
  return lista.find((f) => clavePrv(f.proveedor) === k && f.nro === p.nro);
}

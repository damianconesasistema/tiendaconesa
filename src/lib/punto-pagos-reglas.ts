// La agenda de pagos a proveedores de Punto (V.0.11.257, migracion 60).
//
// Damian, 24/11/2026: "NECESITO EN PROVEEDORES AGENDAS DE PAGO Y SETEARLAS
// CON FECHAS Y QUE ME AVISE EL SISTEMA QUE TENGO QUE REALIZAR PAGOS". Se
// cargan a mano (no salen solos del pedido a proveedor): a quien, cuanto,
// cuando vence y, si va en cuotas, cada cuantos dias. Al pagarlo se anota en
// la cuenta de donde sale la plata (Gerencia → Cuentas y gastos) como "pago a
// proveedor"; si sale del efectivo, la caja lo descuenta.
//
// Aca solo las reglas: que se acepta, las cuotas, que vence y el aviso. La
// base esta en src/lib/punto-pagos.ts. Sin ningun import (solo tipos) a proposito: lo usan
// la ruta, el servidor de prueba y las pruebas con node solo.

import type { NotaDePago } from "@/lib/punto-facturas-prv-reglas";

export const SUCURSALES_PAGO = ["srl", "cnc", "tsl"] as const;
/** Como se piensa pagar ("" = sin decir). */
// V.0.12.65: también Mercado Pago (así "Pagar" propone la cuenta de Mercado Pago).
// V.0.12.162 (Damián: "falta el débito automático como forma de pago").
export const FORMAS_PAGO = ["transferencia", "debito", "efectivo", "mercadopago", "cheque", "echeq", "otro"] as const;
export type FormaPago = (typeof FORMAS_PAGO)[number] | "";
/** V.0.12.66: qué se agenda. Un pago a proveedor (la mercadería: no es gasto)
 *  o un gasto con su rubro (alquiler, luz, impuestos, sueldos). Al pagarlo se
 *  anota en la cuenta con ese tipo. */
// V.0.12.68 (Damián, por voz: separar proveedores, gastos del negocio y
// gastos personales): un gasto personal no es del negocio; al pagarlo va
// como retiro, así no cambia el resultado del mes. Lo ve solo Gerencia.
export const TIPOS_AGENDA = ["pago-proveedor", "gasto", "personal"] as const;
export type TipoAgenda = (typeof TIPOS_AGENDA)[number];
/** Con qué tipo se anota en la cuenta al pagarlo. */
export function tipoMovimientoDe(t: TipoAgenda): "pago-proveedor" | "gasto" | "retiro" {
  return t === "gasto" ? "gasto" : t === "personal" ? "retiro" : "pago-proveedor";
}
/** El mismo dia, n meses despues (o el ultimo del mes, si no lo tiene). */
function sumarMeses(dia: string, n: number): string {
  const [a, m, d] = dia.split("-").map(Number);
  const t = a * 12 + m - 1 + n, anio = Math.floor(t / 12), mes = (t % 12) + 1;
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return `${anio}-${String(mes).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}
/** V.0.12.68: el mismo dia del mes siguiente (o el ultimo, si no lo tiene). */
export const mesSiguiente = (dia: string): string => sumarMeses(dia, 1);
/** V.0.12.174 (Damián: "esta y las que faltan"): qué pasa con las fechas de
 *  las cuotas que siguen a la que se cambia. "corre": los mismos días que se
 *  movió ella; "mes": una por mes desde ella; "dias": cada tantos días. */
export const FECHAS_CUOTAS = ["corre", "mes", "dias"] as const;
export type FechasCuotas = (typeof FECHAS_CUOTAS)[number];
export function fechasQueSiguen(antes: string, ahora: string, siguen: readonly string[], fechas: FechasCuotas, cada: number): string[] {
  if (fechas === "mes") return siguen.map((_, i) => sumarMeses(ahora, i + 1));
  if (fechas === "dias") return siguen.map((_, i) => sumarDias(ahora, (i + 1) * cada));
  const corre = diasEntre(antes, ahora);
  return siguen.map((f) => (corre ? sumarDias(f, corre) : f));
}
/** V.0.12.171 (Damián: "eso sería en lo que es servicios de factura, así que no
 *  aplicaría a todos"): los rubros que llegan con boleta y pueden traer dos
 *  vencimientos. Por palabra entera: "Gastos bancarios" no es "Gas". */
const DE_SERVICIO = new Set("luz gas agua internet telefono telefonos telefonia celular celulares cable electricidad cloaca cloacas servicio servicios".split(" "));
export const esServicio = (rubro: string): boolean =>
  String(rubro ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z]+/).some((x) => DE_SERVICIO.has(x));
/** V.0.12.170: el 2º vencimiento del mes que viene. "" si no tiene, o si por
 *  ser un mes corto cae el mismo día que el primero. */
export function segundoDelMesQueViene(vence: string, vence2: string): string {
  const v = vence2 ? mesSiguiente(vence2) : "";
  return v > mesSiguiente(vence) ? v : "";
}
/** V.0.12.162 (Damián: "hacerlo en 4 cuotas o más y que sea semanal"; eligió
 *  que el mes sume siempre lo mismo): un pago de todos los meses repartido en
 *  las semanas del mes. mes: el que se reparte; dia: 0 domingo a 6 sábado;
 *  total: el del mes entero. */
export type SemanaPago = { mes: string; dia: number; total: number };
const diaDeSemana = (d: string): number => new Date(d + "T12:00:00Z").getUTCDay();
/** Ese día y el mismo de las semanas que siguen, hasta fin de su mes. */
export function semanasDesde(desde: string): string[] {
  const l = [desde];
  for (let d = sumarDias(desde, 7); d.slice(0, 7) === desde.slice(0, 7); d = sumarDias(d, 7)) l.push(d);
  return l;
}
/** Todos los sábados (o el día que sea) de ese mes: 4 o 5. */
export function semanasDelMes(mes: string, dia: number): string[] {
  const uno = mes + "-01";
  return semanasDesde(sumarDias(uno, (dia - diaDeSemana(uno) + 7) % 7));
}
/** Reparte lo que falta del mes en esas fechas. "otros": lo del mes que no se
 *  toca (lo pagado y lo que vence antes). String = el error. */
export function planSemanas(
  total: number,
  fechas: readonly string[],
  otros: readonly { cuota: number; monto: number; vence: string }[],
  cuota: number,
  moneda: MonedaPago,
): { cuota: number; monto: number; vence: string }[] | string {
  const libres = fechas.filter((f) => !otros.some((o) => o.vence === f));
  if (!libres.length) return "Ese día ya tiene otro pago de este mes: elegí otra fecha.";
  const ya = otros.reduce((s, o) => s + aCentavos(o.monto), 0), falta = aCentavos(total) - ya;
  if (falta < libres.length)
    return ya ? `De ese mes ya hay ${plataTxt(dePesos(ya), moneda)} pagados o que vencen antes: el total tiene que ser más que eso.` : "El monto no alcanza para repartirlo por semana.";
  const base = Math.floor(falta / libres.length);
  let n = cuota - 1;
  return libres.map((vence, i) => {
    do n++; while (otros.some((o) => o.cuota === n));
    return { cuota: n, monto: dePesos(i === libres.length - 1 ? falta - base * (libres.length - 1) : base), vence };
  });
}
export type EstadoPago = "pendiente" | "pagado" | "anulado";
/** V.0.12.157 (Damián: "se puede agendar pagos en dólares si hay deuda en
 *  dólares"): cada pago en su moneda. Las cuentas de Punto son todas en pesos:
 *  al pagar uno en dólares se dice cuántos pesos salieron. Un total nunca
 *  mezcla las dos. */
export const MONEDAS_PAGO = ["ARS", "USD"] as const;
export type MonedaPago = (typeof MONEDAS_PAGO)[number];

export const MONTO_MAXIMO = 1e10;
export const CUOTAS_MAXIMO = 36;
/** Si no se dice otra cosa, empieza a avisar 3 dias antes. */
export const AVISAR_DEFAULT = 3;
/** V.0.12.69 (Damián: "que se pueda setear, que me avise tres, un día antes,
 *  el mismo día"): cuántos días antes avisa, en general (lo elige Gerencia).
 *  String = el error. */
export function limpiarAvisarGeneral(x: unknown): number | string {
  const n = typeof x === "number" ? x : typeof x === "string" && x.trim() ? Number(x) : Number.NaN;
  if (!Number.isInteger(n) || n < 0 || n > AVISAR_MAXIMO) return `El aviso va de 0 (el mismo día) a ${AVISAR_MAXIMO} días antes.`;
  return n;
}
export const AVISAR_MAXIMO = 60;

export type Pago = {
  id: string;
  /** El de la carga: las cuotas de una misma carga lo comparten. */
  grupo: string;
  cuota: number;
  cuotas: number;
  proveedorId: string | null;
  /** A quién se le paga: el proveedor, o en un gasto el que cobra (EPEC, ARCA...). */
  proveedor: string;
  /** La razon social que paga: srl | cnc | tsl. */
  sucursal: string;
  concepto: string;
  /** En la moneda del pago (como montoPagado). */
  monto: number;
  moneda: MonedaPago;
  /** YYYY-MM-DD. */
  vence: string;
  /** V.0.12.170: el 2º vencimiento de un servicio; "" = tiene uno solo. */
  vence2: string;
  forma: FormaPago;
  /** V.0.12.154: el N° de cheque o eCheq; "" = no lleva, o falta cargarlo. */
  nroCheque: string;
  /** V.0.12.66: pago a proveedor o gasto; el rubro, solo en un gasto. */
  tipo: TipoAgenda;
  rubro: string;
  /** V.0.12.68: se repite todos los meses (al pagarlo se agenda el siguiente). */
  repetir: boolean;
  /** V.0.12.162: el mes va repartido por semana (este es uno de sus pagos). Al
   *  cerrarse el último se agendan los del mes siguiente. */
  semana?: SemanaPago | null;
  /** Cuantos dias antes empieza a avisar. */
  avisar: number;
  nota: string;
  estado: EstadoPago;
  version: number;
  creadoPor: string;
  creadoEn: string;
  /** YYYY-MM-DD en que se pago. */
  pagadoDia: string | null;
  pagadoPor: string | null;
  montoPagado: number | null;
  /** Pagado en dólares: los pesos que salieron de la cuenta (null = no se anotó). */
  pesos: number | null;
  /** De donde salio la plata (null = se marco sin anotarlo en una cuenta). */
  cuentaId: string | null;
  /** La marca del pago: el grupo del movimiento en la cuenta. */
  marcaPago: string | null;
  /** V.0.12.65: si el movimiento de ese pago tiene el comprobante adjunto. */
  comprobante?: boolean;
  /** V.0.12.71: pagado con varios eCheq, los grupos que tienen comprobante. */
  comprobantes?: string[];
  anuladoPor: string | null;
  motivo: string | null;
  /** V.0.12.74: los números de las facturas del proveedor que paga (además
   *  de la que tenga el número en el concepto). */
  facturas: string[];
  /** V.0.12.203: las notas de crédito y débito que ya están en el monto. */
  notas?: NotaDePago[];
  /** V.0.12.205: de un sueldo pagado, lo que ya se le había adelantado. */
  adelantado?: number;
};

/** V.0.12.203: con notas, el monto sale de ellas: para cambiar eso (o a quién,
 *  o la moneda) primero hay que sacarlas. null = se puede. */
type LoQueAtan = Pick<DatosPago, "monto" | "moneda" | "proveedor" | "tipo" | "sucursal">;
export const trabaPorNotas = (antes: LoQueAtan & Pick<Pago, "notas">, ahora: LoQueAtan & { porSemana?: true }): string | null =>
  antes.notas?.length &&
  (ahora.porSemana || aCentavos(antes.monto) !== aCentavos(ahora.monto) || (["moneda", "proveedor", "tipo", "sucursal"] as const).some((k) => antes[k] !== ahora[k]))
    ? "Ese pago tiene notas de crédito o débito: para cambiarle el monto, la moneda, el proveedor o quién paga, sacalas primero con «NC / ND»."
    : null;

/** Lo que llega de la pagina para cargar uno (o varios, en cuotas). */
export type PedidoPago = {
  idLocal: string;
  proveedorId: string | null;
  proveedor: string;
  sucursal: string;
  concepto: string;
  /** El total: en cuotas se reparte. */
  monto: number;
  moneda: MonedaPago;
  /** El vencimiento de la primera. */
  vence: string;
  vence2: string;
  forma: FormaPago;
  /** El de la primera cuota (los de todas, en nrosCheque). */
  nroCheque: string;
  tipo: TipoAgenda;
  rubro: string;
  repetir: boolean;
  avisar: number;
  nota: string;
  cuotas: number;
  /** V.0.12.154: el N° de cheque o eCheq de cada cuota, en orden. */
  nrosCheque: string[];
  /** Cada cuantos dias vence la siguiente cuota. */
  cada: number;
  /** V.0.12.162: por semana; cuotas y cada salen de la fecha. */
  semana?: SemanaPago;
};

/** Lo que se puede cambiar de uno pendiente. */
export type CambioPago = {
  id: string;
  version: number;
  proveedorId: string | null;
  proveedor: string;
  sucursal: string;
  concepto: string;
  monto: number;
  moneda: MonedaPago;
  vence: string;
  vence2: string;
  forma: FormaPago;
  nroCheque: string;
  tipo: TipoAgenda;
  rubro: string;
  repetir: boolean;
  avisar: number;
  nota: string;
  /** V.0.12.162: repartido por semana (el monto es el total del mes). */
  porSemana?: true;
  /** De uno que ya va por semana, o en cuotas (V.0.12.174): el cambio va a
   *  este y a los que siguen. */
  siguen?: true;
  /** En cuotas, las fechas de las que siguen (sin decirlo, "corre"). */
  fechas?: FechasCuotas;
  cada?: number;
};

/** V.0.12.71 (Damián: "se hacen 3 cheques, son 3 comprobantes de eCheq con
 *  diferentes fechas"): uno de los eCheq de un pago. */
export type ParteCheque = { monto: number; cobro: string | null; detalle: string };
export const PARTES_MAXIMO = 12;

/** V.0.12.71: el IVA de un gasto pagado en varios eCheq, repartido en
 *  proporcion al monto de cada uno (lo que sobra de redondear, en el ultimo). */
export function repartirIva(iva: number, montos: readonly number[]): number[] {
  const total = montos.reduce((s, m) => s + aCentavos(m), 0);
  const iv = aCentavos(iva);
  if (!iv || !total) return montos.map(() => 0);
  let usado = 0;
  return montos.map((m, i) => {
    const c = i === montos.length - 1 ? iv - usado : Math.floor((iv * aCentavos(m)) / total);
    usado += c;
    return dePesos(c);
  });
}

/** Lo que llega de la pagina para marcarlo pagado. */
export type PedidoPagar = {
  id: string;
  version: number;
  /** La marca del pago: el mismo pedido repetido no paga dos veces. */
  idLocal: string;
  /** null = sin anotarlo en una cuenta. */
  cuentaId: string | null;
  monto: number;
  /** V.0.12.157: de un pago en dólares, los pesos que salen de la cuenta (el
   *  IVA y los eCheq van en esos pesos). null = el pago es en pesos, o no se
   *  anota en una cuenta. */
  pesos: number | null;
  /** YYYY-MM-DD, o null = hoy. */
  dia: string | null;
  detalle: string;
  /** V.0.12.66: el IVA incluido (un gasto con factura A); 0 si no hay. */
  iva: number;
  /** V.0.12.67: el dia que el eCheq (o el cheque diferido) se debita de la
   *  cuenta; null = sale el dia del pago. */
  cobro: string | null;
  /** V.0.12.71: pagado con varios eCheq (cada uno con su monto y su dia de
   *  cobro); [] = un solo pago. Suman el monto. */
  partes: ParteCheque[];
  /** V.0.12.155: es el valor de la boleta (la luz cambia todos los meses):
   *  queda ese monto, sin un resto pendiente. Solo en gastos. */
  final: boolean;
};

/** V.0.12.155: corregir el monto de un gasto ya pagado. */
export type Correccion = {
  id: string;
  version: number;
  monto: number;
  /** null = el IVA queda como estaba. */
  iva: number | null;
  /** V.0.12.157: de uno en dólares, los pesos que salieron de la cuenta. */
  pesos?: number;
};

export const aCentavos = (n: number): number => Math.round((Number(n) || 0) * 100);
export const dePesos = (c: number): number => Math.round(c) / 100;
/** "$ 1.234,50", para los avisos y la Actividad. */
export const pesosTxt = (n: number): string =>
  `$ ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "US$ 1.234,50" o "$ 1.234,50", según la moneda del pago. */
export const plataTxt = (n: number, moneda: MonedaPago): string => (moneda === "USD" ? "US" : "") + pesosTxt(n);
/** A cuánto se tomó cada dólar. */
export const cotizacionDe = (pesos: number, dolares: number): number => (dolares > 0 ? dePesos(aCentavos(pesos / dolares)) : 0);
/** "US$ 1.000,00 a $ 1.500,00": va en el detalle del movimiento de la cuenta. */
export const dolaresTxt = (dolares: number, pesos: number): string => `${plataTxt(dolares, "USD")} a ${pesosTxt(cotizacionDe(pesos, dolares))}`;

const TRES_HORAS = 3 * 60 * 60 * 1000;
const UN_DIA = 24 * 60 * 60 * 1000;
/** El dia (YYYY-MM-DD) de ese instante en Argentina. */
export function diaAR(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  return new Date(t - TRES_HORAS).toISOString().slice(0, 10);
}
export const hoyAR = (): string => diaAR(new Date().toISOString());

export const esDia = (x: unknown): x is string =>
  typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && new Date(x + "T12:00:00Z").toISOString().slice(0, 10) === x;

/** Ese dia mas n dias (n puede ser negativo). */
export function sumarDias(dia: string, n: number): string {
  return new Date(Date.parse(dia + "T12:00:00Z") + Math.round(n) * UN_DIA).toISOString().slice(0, 10);
}
/** Cuantos dias van de un dia al otro (negativo si el segundo es antes). */
export function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(hasta + "T12:00:00Z") - Date.parse(desde + "T12:00:00Z")) / UN_DIA);
}

/** Texto para la pagina: va adentro de innerHTML, sin < ni >. */
const texto = (x: unknown, max: number): string =>
  typeof x === "string" ? x.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "";
const idDe = (x: unknown): string | null => {
  const s = typeof x === "string" ? x.trim().slice(0, 40) : "";
  return /^[A-Za-z0-9_-]+$/.test(s) ? s : null;
};
const montoDe = (x: unknown): number | string => {
  const m = typeof x === "number" ? x : typeof x === "string" && x.trim() ? Number(x) : Number.NaN;
  if (!Number.isFinite(m) || m <= 0) return "El monto tiene que ser mayor que cero.";
  if (m > MONTO_MAXIMO) return "El monto es demasiado grande.";
  const c = aCentavos(m);
  return c > 0 ? dePesos(c) : "El monto tiene que ser mayor que cero.";
};
/** Los pesos que salen por un pago en dólares; null = no vinieron. */
const pesosDe = (x: unknown, dolares: number): number | null | string => {
  if (x == null || x === "") return null;
  const p = montoDe(x);
  if (typeof p === "string") return "Poné cuántos pesos salieron de la cuenta por esos dólares.";
  return p > dolares ? p : "Los pesos que salieron no pueden ser menos que los dólares: fijate a cuánto se tomó el dólar.";
};
const enteroDe = (x: unknown, def: number): number => {
  if (x == null || x === "") return def;
  const n = Number(x);
  return Number.isFinite(n) ? Math.round(n) : Number.NaN;
};

/** V.0.12.154 (Damián: "cuando es por eCheq agregar el número de cheque o
 *  eCheq"): las formas que llevan número. */
export const llevaNroCheque = (f: FormaPago): boolean => f === "cheque" || f === "echeq";
/** El número sin el "N°" ni "eCheq" adelante (los pone la página). */
const nroChequeDe = (x: unknown): string =>
  texto(typeof x === "number" ? String(x) : x, 60).replace(/^(?:(?:e-?cheq|cheque|n[°º]|nro\b\.?|n[uú]mero|#)[\s:]*)+/i, "").slice(0, 40).trim();

/** Lo comun a cargar y a cambiar. String = el error. */
function limpiarDatos(o: Record<string, unknown>): Omit<CambioPago, "id" | "version"> | string {
  const tipo = o.tipo == null || o.tipo === "" ? "pago-proveedor" : String(o.tipo);
  if (!(TIPOS_AGENDA as readonly string[]).includes(tipo)) return "Elegí qué es: un pago a proveedor, un gasto o un gasto personal.";
  // V.0.12.152: el personal también puede llevar rubro (el Internet de la casa),
  // pero no hace falta.
  const rubro = tipo === "pago-proveedor" ? "" : texto(o.rubro, 40);
  if (tipo === "gasto" && !rubro) return "Elegí el rubro del gasto.";
  const proveedor = texto(o.proveedor, 120);
  if (!proveedor) return tipo === "pago-proveedor" ? "Decí a qué proveedor hay que pagarle." : "Decí a quién hay que pagarle.";
  const proveedorId = o.proveedorId == null || o.proveedorId === "" ? null : idDe(o.proveedorId);
  if (o.proveedorId != null && o.proveedorId !== "" && !proveedorId) return "No reconozco ese proveedor: elegilo de nuevo.";
  const sucursal = String(o.sucursal ?? "");
  if (!(SUCURSALES_PAGO as readonly string[]).includes(sucursal)) return "Elegí qué razón social paga.";
  const monto = montoDe(o.monto);
  if (typeof monto === "string") return monto;
  const moneda = (o.moneda == null || o.moneda === "" ? "ARS" : o.moneda) as MonedaPago;
  if (!MONEDAS_PAGO.includes(moneda)) return "Elegí si el pago es en pesos o en dólares.";
  if (!esDia(o.vence)) return "Poné la fecha en que vence.";
  const vence = o.vence;
  if (vence < "2020-01-01" || vence > "2099-12-31") return "La fecha de vencimiento no se entiende.";
  // V.0.12.170: hasta cuándo se puede pagar un servicio que trae dos fechas.
  const vence2 = o.vence2 == null ? "" : String(o.vence2);
  if (vence2) {
    if (!esDia(vence2)) return "La fecha del 2º vencimiento no se entiende.";
    if (!esServicio(rubro)) return "El 2º vencimiento es para las boletas de servicios: luz, gas, agua, internet y teléfono.";
    if (esSi(o.repetir) && esSi(o.porSemana)) return "Un gasto que se paga por semana no lleva 2º vencimiento.";
    if (vence2 <= vence) return "El 2º vencimiento tiene que ser después del primero.";
    if (diasEntre(vence, vence2) > 90) return "El 2º vencimiento queda a más de 90 días del primero: fijate la fecha.";
  }
  const forma = String(o.forma ?? "") as FormaPago;
  if (forma && !(FORMAS_PAGO as readonly string[]).includes(forma)) return "Elegí cómo se paga.";
  const avisar = enteroDe(o.avisar, AVISAR_DEFAULT);
  if (!Number.isInteger(avisar) || avisar < 0 || avisar > AVISAR_MAXIMO)
    return `Los días de aviso van de 0 (el mismo día) a ${AVISAR_MAXIMO}.`;
  return {
    proveedorId, proveedor, sucursal, concepto: texto(o.concepto, 120), monto, moneda, vence, vence2, forma,
    nroCheque: llevaNroCheque(forma) ? nroChequeDe(o.nroCheque) : "",
    tipo: tipo as TipoAgenda, rubro, repetir: o.repetir === true || o.repetir === "true", avisar, nota: texto(o.nota, 300),
  };
}

/**
 * V.0.12.148. Damián, 24/12/2026: "en a quién se paga debería agregarse... creo
 * que debería separar lo que es proveedores de gastos". A quién se le pagan los
 * gastos: una lista aparte de la de proveedores, con su rubro y la razón social
 * que lo paga ("" = cualquiera).
 */
export interface Destino {
  nombre: string;
  tipo: "gasto" | "personal";
  rubro: string;
  sucursal: string;
}
export const DESTINOS_MAXIMO = 300;
const sinTildes = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const mismoDestino = (a: Pick<Destino, "nombre" | "tipo">, b: Pick<Destino, "nombre" | "tipo">) =>
  a.tipo === b.tipo && sinTildes(a.nombre) === sinTildes(b.nombre);
const enOrden = (l: Destino[]) => l.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

export function limpiarDestino(x: unknown): Destino | string {
  if (!x || typeof x !== "object") return "No entendí a quién se le paga.";
  const o = x as Record<string, unknown>;
  const nombre = texto(o.nombre, 120);
  if (!nombre) return "Escribí a quién se le paga.";
  if (o.tipo !== "gasto" && o.tipo !== "personal") return "Elegí si es un gasto del negocio o uno personal.";
  const sucursal = o.sucursal == null ? "" : String(o.sucursal);
  if (sucursal && !(SUCURSALES_PAGO as readonly string[]).includes(sucursal)) return "No reconozco esa razón social.";
  return { nombre, tipo: o.tipo, rubro: texto(o.rubro, 40), sucursal };
}

/** Lo guardado en la configuración. null = todavía no hay nada (o no se lee). */
export function destinosGuardados(valor: string): Destino[] | null {
  let l: unknown;
  try {
    l = JSON.parse(valor);
  } catch {
    return null;
  }
  if (!Array.isArray(l)) return null;
  return l.map(limpiarDestino).filter((d): d is Destino => typeof d !== "string");
}

/** Suma los de los gastos recién agendados. El que ya está queda como estaba. */
export function sumarDestinos(
  lista: readonly Destino[],
  pagos: readonly Pick<DatosPago, "proveedor" | "tipo" | "rubro" | "sucursal">[],
): Destino[] {
  const l = [...lista];
  for (const p of pagos) {
    const d = limpiarDestino({ nombre: p.proveedor, tipo: p.tipo, rubro: p.rubro, sucursal: p.sucursal });
    if (typeof d === "string" || l.length >= DESTINOS_MAXIMO || l.some((x) => mismoDestino(x, d))) continue;
    l.push(d);
  }
  return enOrden(l);
}

/** Gerencia agrega (antes = null), cambia o quita (nuevo = null) uno. */
export function cambiarDestino(
  lista: readonly Destino[],
  antes: Pick<Destino, "nombre" | "tipo"> | null,
  nuevo: Destino | null,
): Destino[] | string {
  if (antes && !lista.some((x) => mismoDestino(x, antes))) return `${antes.nombre} ya no está en la lista: volvé a abrirla.`;
  const resto = antes ? lista.filter((x) => !mismoDestino(x, antes)) : [...lista];
  if (!nuevo) return antes ? resto : "Falta a quién quitar de la lista.";
  if (resto.some((x) => mismoDestino(x, nuevo))) return `${nuevo.nombre} ya está en la lista.`;
  if (resto.length >= DESTINOS_MAXIMO) return `La lista llega hasta ${DESTINOS_MAXIMO}: quitá alguno que no se use.`;
  return enOrden([...resto, nuevo]);
}

const esSi = (x: unknown) => x === true || x === "true";
/** Lo que viene de la pagina para cargar un pago. String = el error. */
export function limpiarPedidoPago(x: unknown): PedidoPago | string {
  if (!x || typeof x !== "object") return "No entendí el pago.";
  const o = x as Record<string, unknown>;
  const idLocal = typeof o.idLocal === "string" ? o.idLocal : "";
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(idLocal)) return "Falta la marca del pago: recargá la página.";
  const d = limpiarDatos(o);
  if (typeof d === "string") return d;
  // V.0.12.162: por semana. Las fechas salen de la primera: el mismo día de
  // cada semana, hasta fin de mes.
  if (d.repetir && esSi(o.porSemana)) {
    const fechas = semanasDesde(d.vence);
    if (aCentavos(d.monto) < 5) return "El monto no alcanza para repartirlo por semana.";
    return {
      idLocal, ...d, cuotas: fechas.length, nrosCheque: fechas.map((_, i) => (i ? "" : d.nroCheque)), cada: 7,
      semana: { mes: d.vence.slice(0, 7), dia: diaDeSemana(d.vence), total: d.monto },
    };
  }
  const cuotas = enteroDe(o.cuotas, 1);
  if (!Number.isInteger(cuotas) || cuotas < 1 || cuotas > CUOTAS_MAXIMO) return `Las cuotas van de 1 a ${CUOTAS_MAXIMO}.`;
  const cada = enteroDe(o.cada, 30);
  if (cuotas > 1 && (!Number.isInteger(cada) || cada < 1 || cada > 366)) return "Decí cada cuántos días vence la siguiente cuota (de 1 a 366).";
  if (aCentavos(d.monto) < cuotas) return "El monto no alcanza para tantas cuotas.";
  if (d.vence2 && cuotas > 1) return "Un pago en cuotas no lleva 2º vencimiento: cada cuota tiene su fecha.";
  if (d.repetir && cuotas > 1) return "Un pago que se repite todos los meses va en una sola cuota.";
  // V.0.12.154: cada cuota es un cheque distinto, con su número.
  const nros = Array.isArray(o.nrosCheque) ? o.nrosCheque : [d.nroCheque];
  const nrosCheque = Array.from({ length: cuotas }, (_, i) => (llevaNroCheque(d.forma) ? nroChequeDe(nros[i]) : ""));
  const repetido = nrosCheque.find((n, i) => n && nrosCheque.indexOf(n) !== i);
  if (repetido) return `El N° ${repetido} está en dos cuotas: cada cheque lleva el suyo.`;
  return { idLocal, ...d, nroCheque: nrosCheque[0], cuotas, nrosCheque, cada: cuotas > 1 ? cada : 30 };
}

/** Lo que viene de la pagina para cambiar uno pendiente. String = el error. */
export function limpiarCambioPago(x: unknown): CambioPago | string {
  if (!x || typeof x !== "object") return "No entendí el cambio.";
  const o = x as Record<string, unknown>;
  const id = idDe(o.id);
  if (!id) return "Falta qué pago cambiar.";
  const version = Number(o.version);
  if (!Number.isInteger(version) || version < 1) return "Falta la versión del pago: recargá la página.";
  const d = limpiarDatos(o);
  if (typeof d === "string") return d;
  if (d.repetir && esSi(o.porSemana) && aCentavos(d.monto) < 5) return "El monto no alcanza para repartirlo por semana.";
  const siguen = esSi(o.siguen), fechas = siguen && o.fechas ? (String(o.fechas) as FechasCuotas) : undefined;
  if (fechas && !FECHAS_CUOTAS.includes(fechas)) return "Elegí qué pasa con las fechas de las cuotas que faltan.";
  const cada = fechas === "dias" ? Number(o.cada) : 0;
  if (fechas === "dias" && !(Number.isInteger(cada) && cada >= 1 && cada <= 366)) return "Poné cada cuántos días vence una cuota (de 1 a 366).";
  return {
    id, version, ...d, ...(d.repetir && esSi(o.porSemana) ? { porSemana: true as const } : {}),
    ...(siguen ? { siguen: true as const } : {}), ...(fechas ? { fechas } : {}), ...(cada ? { cada } : {}),
  };
}

/** Lo que viene de la pagina para marcarlo pagado. String = el error. */
export function limpiarPedidoPagar(x: unknown, hoy: string): PedidoPagar | string {
  if (!x || typeof x !== "object") return "No entendí el pago.";
  const o = x as Record<string, unknown>;
  const id = idDe(o.id);
  if (!id) return "Falta qué pago marcar.";
  const version = Number(o.version);
  if (!Number.isInteger(version) || version < 1) return "Falta la versión del pago: recargá la página.";
  const idLocal = typeof o.idLocal === "string" ? o.idLocal : "";
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(idLocal)) return "Falta la marca del pago: recargá la página.";
  const cuentaId = o.cuentaId == null || o.cuentaId === "" ? null : idDe(o.cuentaId);
  if (o.cuentaId != null && o.cuentaId !== "" && !cuentaId) return "No reconozco esa cuenta: elegila de nuevo.";
  const monto = montoDe(o.monto);
  if (typeof monto === "string") return monto;
  const pesos = pesosDe(o.pesos, monto);
  if (typeof pesos === "string") return pesos;
  // Lo que sale de la cuenta, siempre en pesos.
  const sale = pesos ?? monto;
  let dia: string | null = null;
  if (o.dia != null && o.dia !== "") {
    if (!esDia(o.dia)) return "La fecha del pago no se entiende.";
    if (o.dia > hoy) return "La fecha del pago no puede ser de más adelante.";
    dia = o.dia === hoy ? null : o.dia;
  }
  let iva = 0;
  if (o.iva != null && o.iva !== "" && o.iva !== 0) {
    const n = typeof o.iva === "number" ? o.iva : Number(o.iva);
    if (!Number.isFinite(n) || n < 0) return "El IVA no se entiende.";
    iva = dePesos(aCentavos(n));
    if (aCentavos(iva) >= aCentavos(sale)) return "El IVA no puede ser igual o mayor que lo pagado.";
  }
  // V.0.12.67 (Damián: el eCheq se descuenta "el día de cobro"): el
  // movimiento de la cuenta va ese día; hasta entonces no baja el saldo.
  let cobro: string | null = null;
  if (o.cobro != null && o.cobro !== "") {
    if (!esDia(o.cobro)) return "La fecha de cobro no se entiende.";
    const pago = dia ?? hoy;
    if (o.cobro < pago) return "El eCheq no se puede cobrar antes del día del pago.";
    if (o.cobro > sumarDias(hoy, 366)) return "La fecha de cobro tiene que estar dentro del año.";
    if (!cuentaId) return "Para que se descuente el día de cobro, elegí la cuenta del banco.";
    cobro = o.cobro === pago ? null : o.cobro;
  }
  // V.0.12.71: varios eCheq, cada uno con su monto y su día de cobro.
  const partes: ParteCheque[] = [];
  if (Array.isArray(o.partes) && o.partes.length) {
    if (o.partes.length < 2 || o.partes.length > PARTES_MAXIMO) return `Varios eCheq van de 2 a ${PARTES_MAXIMO}.`;
    if (!cuentaId) return "Para anotar los eCheq, elegí la cuenta del banco.";
    const pago = dia ?? hoy;
    let suma = 0;
    for (const [i, x] of o.partes.entries()) {
      const q = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
      const m = montoDe(q.monto);
      if (typeof m === "string") return `El eCheq ${i + 1}: ${m.charAt(0).toLowerCase()}${m.slice(1)}`;
      let c: string | null = null;
      if (q.cobro != null && q.cobro !== "") {
        if (!esDia(q.cobro)) return `El eCheq ${i + 1}: la fecha de cobro no se entiende.`;
        if (q.cobro < pago) return `El eCheq ${i + 1} no se puede cobrar antes del día del pago.`;
        if (q.cobro > sumarDias(hoy, 366)) return `El eCheq ${i + 1}: la fecha de cobro tiene que estar dentro del año.`;
        c = q.cobro === pago ? null : q.cobro;
      }
      suma += aCentavos(m);
      partes.push({ monto: m, cobro: c, detalle: texto(q.detalle, 200) });
    }
    if (suma !== aCentavos(sale)) return "El total no coincide con la suma de los eCheq.";
    cobro = null;
  }
  return { id, version, idLocal, cuentaId, monto, pesos, dia, detalle: texto(o.detalle, 200), iva, cobro, partes, final: o.final === true };
}

/** V.0.12.155: lo que viene para corregir lo pagado. String = el error. */
export function limpiarCorreccion(x: unknown): Correccion | string {
  if (!x || typeof x !== "object") return "No entendí la corrección.";
  const o = x as Record<string, unknown>;
  const id = idDe(o.id);
  if (!id) return "Falta qué pago corregir.";
  const version = Number(o.version);
  if (!Number.isInteger(version) || version < 1) return "Falta la versión del pago: recargá la página.";
  const monto = montoDe(o.monto);
  if (typeof monto === "string") return monto;
  const pesos = pesosDe(o.pesos, monto);
  if (typeof pesos === "string") return pesos;
  const r: Correccion = { id, version, monto, iva: null, ...(pesos == null ? {} : { pesos }) };
  if (o.iva == null || o.iva === "") return r;
  const iva = dePesos(aCentavos(Number(o.iva)));
  if (!Number.isFinite(Number(o.iva)) || iva < 0 || iva >= (pesos ?? monto)) return "El IVA tiene que ser menor que lo pagado.";
  return { ...r, iva };
}

/** Las cuotas de una carga: el total repartido en centavos (lo que sobra va
 *  en la ultima) y cada una "cada" dias despues de la anterior. */
export function armarCuotas(p: Pick<PedidoPago, "monto" | "vence" | "cuotas" | "cada">): { cuota: number; monto: number; vence: string }[] {
  const total = aCentavos(p.monto);
  const base = Math.floor(total / p.cuotas);
  return Array.from({ length: p.cuotas }, (_, i) => ({
    cuota: i + 1,
    monto: dePesos(i === p.cuotas - 1 ? total - base * (p.cuotas - 1) : base),
    vence: sumarDias(p.vence, i * p.cada),
  }));
}

export type Situacion = "vencido" | "hoy" | "pronto" | "despues" | "pagado" | "anulado";

/** V.0.12.170 (Damián: "para que sepas hasta cuándo podés pagar"): la fecha que
 *  manda hoy. Pasado el primer vencimiento, el segundo si lo tiene. */
type ConVence = Pick<Pago, "estado" | "vence" | "avisar"> & { vence2?: string };
export const venceAhora = (p: Pick<ConVence, "vence" | "vence2">, hoy: string): string => (p.vence2 && p.vence < hoy ? p.vence2 : p.vence);

/** Donde esta ese pago hoy: vencido, vence hoy, pronto (ya entro en los dias
 *  de aviso, o ya paso el primero y corre el segundo), despues, o ya pagado /
 *  anulado. */
export function situacion(p: ConVence, hoy: string): Situacion {
  if (p.estado !== "pendiente") return p.estado;
  const v = venceAhora(p, hoy), faltan = diasEntre(hoy, v);
  if (faltan < 0) return "vencido";
  if (faltan === 0) return "hoy";
  return v !== p.vence || faltan <= p.avisar ? "pronto" : "despues";
}

/** Los pesos y, aparte, los dólares (usd va solo si hay). */
export type Montos = { total: number; usd?: number };
type ConMonto = { monto: number; moneda?: MonedaPago };
const montosDe = (l: readonly ConMonto[]): Montos => {
  const suma = (usd: boolean) => l.reduce((s, p) => s + ((p.moneda === "USD") === usd ? aCentavos(p.monto) : 0), 0);
  const usd = suma(true);
  return { total: dePesos(suma(false)), ...(usd ? { usd: dePesos(usd) } : {}) };
};
export type Resumen = Record<"vencido" | "hoy" | "pronto" | "despues", { n: number } & Montos>;

/** Cuantos y cuanto en cada situacion (solo los pendientes). */
export function resumenAgenda(pagos: readonly (ConVence & ConMonto)[], hoy: string): Resumen {
  const r: Resumen = { vencido: { n: 0, total: 0 }, hoy: { n: 0, total: 0 }, pronto: { n: 0, total: 0 }, despues: { n: 0, total: 0 } };
  for (const k of Object.keys(r) as (keyof Resumen)[]) {
    const l = pagos.filter((p) => situacion(p, hoy) === k);
    r[k] = { n: l.length, ...montosDe(l) };
  }
  return r;
}

/** V.0.12.163 (Damián: "debería ser independiente por sucursal"): el aviso,
 *  cada razón social por su lado. Solo las que tienen algún pago.
 *  V.0.12.174 (Damián: los gastos, "solo en gerencia"): prv, cuántos vencidos o
 *  de hoy son de proveedores (la marca de esa solapa); gastos, si entre los que
 *  se avisan hay alguno que no lo es. */
type AvisoSucursal = { resumen: Resumen; quienes: QuienesAviso; prv: number; gastos: boolean };
export function avisoPorSucursal(
  pagos: readonly (ConVence & Pick<Pago, "proveedor" | "sucursal"> & { tipo?: string } & ConMonto)[],
  hoy: string,
): Record<string, AvisoSucursal> {
  const r: Record<string, AvisoSucursal> = {};
  const esPrv = (p: { tipo?: string }) => !p.tipo || p.tipo === "pago-proveedor";
  for (const s of new Set(pagos.map((p) => p.sucursal))) {
    const l = pagos.filter((p) => p.sucursal === s);
    r[s] = {
      resumen: resumenAgenda(l, hoy), quienes: quienesAviso(l, hoy),
      prv: l.filter((p) => esPrv(p) && ["vencido", "hoy"].includes(situacion(p, hoy))).length,
      gastos: l.some((p) => !esPrv(p) && ["vencido", "hoy", "pronto"].includes(situacion(p, hoy))),
    };
  }
  return r;
}

/** V.0.11.284: a quién hay que pagarle, para el aviso de arriba. Por
 *  proveedor dentro de cada situación (vencido, hoy, pronto): cuántos, cuánto
 *  y el vencimiento más cercano. Los primeros "tope" y cuántos quedan. */
export type QuienAviso = { proveedor: string; n: number; vence: string } & Montos;
export type QuienesAviso = Record<"vencido" | "hoy" | "pronto", { lista: QuienAviso[]; mas: number }>;
export function quienesAviso(
  pagos: readonly (ConVence & Pick<Pago, "proveedor"> & ConMonto)[],
  hoy: string,
  tope = 6,
): QuienesAviso {
  const grupos: Record<string, Map<string, { l: ConMonto[]; vence: string }>> = { vencido: new Map(), hoy: new Map(), pronto: new Map() };
  for (const p of pagos) {
    const s = situacion(p, hoy);
    if (s !== "vencido" && s !== "hoy" && s !== "pronto") continue;
    const k = String(p.proveedor || "").trim() || "Sin proveedor";
    const v = venceAhora(p, hoy), g = grupos[s].get(k) ?? { l: [], vence: v };
    g.l.push(p);
    if (v < g.vence) g.vence = v;
    grupos[s].set(k, g);
  }
  const r = {} as QuienesAviso;
  for (const s of ["vencido", "hoy", "pronto"] as const) {
    const todos = [...grupos[s]]
      .map(([proveedor, g]) => ({ proveedor, n: g.l.length, ...montosDe(g.l), vence: g.vence }))
      .sort((a, b) => (a.vence < b.vence ? -1 : a.vence > b.vence ? 1 : b.total - a.total || (b.usd ?? 0) - (a.usd ?? 0)));
    r[s] = { lista: todos.slice(0, tope), mas: Math.max(0, todos.length - tope) };
  }
  return r;
}

/** V.0.12.72: el aviso que llega al celular cada mañana (Damián eligió
 *  "Notificación de Punto" en vez de WhatsApp). Lo mismo que la franja de
 *  arriba: vencidos, los que vencen hoy y los que ya entraron en sus días de
 *  aviso. null = no hay nada que avisar (ese día no llega nada). */
export function avisoPush(
  pagos: readonly (ConVence & Pick<Pago, "proveedor"> & ConMonto)[],
  hoy: string,
): { titulo: string; cuerpo: string } | null {
  const r = resumenAgenda(pagos, hoy);
  if (!r.vencido.n && !r.hoy.n && !r.pronto.n) return null;
  const q = quienesAviso(pagos, hoy, 3);
  const entero = (n: number) => `$ ${Math.round(n).toLocaleString("es-AR", { maximumFractionDigits: 0 })}`;
  const plata = (x: Montos) => [x.total || !x.usd ? entero(x.total) : "", x.usd ? "US" + entero(x.usd) : ""].filter(Boolean).join(" + ");
  const dia = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7);
  const titulo = [
    r.vencido.n ? `${r.vencido.n} ${r.vencido.n === 1 ? "vencido" : "vencidos"}` : "",
    r.hoy.n ? `${r.hoy.n} ${r.hoy.n === 1 ? "vence" : "vencen"} hoy` : "",
    r.pronto.n ? `${r.pronto.n} por vencer` : "",
  ].filter(Boolean).join(", ");
  const linea = (nombre: string, s: "vencido" | "hoy" | "pronto") =>
    q[s].lista.length
      ? `${nombre}: ${q[s].lista.map((x) => `${x.proveedor} ${plata(x)}${s === "hoy" ? "" : ` (${dia(x.vence)})`}`).join(" · ")}` +
        (q[s].mas ? ` y ${q[s].mas} más` : "")
      : "";
  return {
    titulo: `Pagos: ${titulo}`,
    cuerpo: [linea("Vencidos", "vencido"), linea("Hoy", "hoy"), linea("Por vencer", "pronto")].filter(Boolean).join("\n"),
  };
}

/** Lo que queda pendiente si se paga menos de lo agendado (0 si se pago todo
 *  o mas: un recargo o intereses). */
export const restoDe = (agendado: number, pagado: number): number => dePesos(Math.max(0, aCentavos(agendado) - aCentavos(pagado)));

/** El detalle del movimiento en la cuenta: "PROVEEDOR · concepto · cuota 2/3". */
export function detalleMovimiento(p: Pick<Pago, "proveedor" | "concepto" | "cuota" | "cuotas"> & { semanaMes?: string | null }, extra: string): string {
  return [p.proveedor, p.concepto, p.semanaMes || p.cuotas > 1 ? `${p.semanaMes ? "semana" : "cuota"} ${p.cuota}/${p.cuotas}` : "", extra]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 200);
}

// ---------------------------------------------------------------- por Excel
// V.0.12.85 (Damián, 10/12/2026: "que la agenda de pago de proveedores y de
// todo de gastos también se pueda exportar por Excel y PDF y poder subir si
// modifico algo también"). La página baja la agenda (un renglón por pago, con
// su Código), y al subirla manda los renglones tal cual: acá se compara con lo
// que hay AHORA en la agenda y se arma la revisión. Nada se guarda hasta que
// se aplica lo tildado. Solo toca pendientes: uno ya pagado movió plata y se
// cambia con Deshacer. Un renglón sin Código es un pago nuevo. Los que no
// están en el Excel quedan como están (nunca se borra por faltar).

export const EXCEL_MAXIMO = 500;
const FILAS_MAXIMO = 5000;

/** El día de una celda: el número de la planilla o escrito como acá (15/12/2026). */
export function fechaDeExcel(v: unknown): string | null {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    // Excel cuenta los días desde el 30/12/1899.
    const d = new Date((Math.floor(Number(s)) - 25569) * UN_DIA).toISOString().slice(0, 10);
    return d >= "2020-01-01" && d <= "2099-12-31" ? d : null;
  }
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const aca = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/.exec(s);
  const [a, m, d] = iso ? [iso[1], iso[2], iso[3]] : aca ? [aca[3].length === 2 ? "20" + aca[3] : aca[3], aca[2], aca[1]] : ["", "", ""];
  if (!a || Number(m) < 1 || Number(m) > 12 || Number(d) < 1 || Number(d) > 31) return null;
  const dia = `${a}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  return esDia(dia) ? dia : null;
}

/** "US$ 500", "U$S 500", "USD 500": un monto escrito en dólares. */
const DOLAR_ESCRITO = /^\s*(?:us\s*\$|u\s*\$\s*s|usd)/i;
/** El número de una celda: de la planilla, o escrito como acá ("$ 1.234,50"). */
export function numeroDeExcel(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = typeof v === "string" ? v.replace(DOLAR_ESCRITO, "").replace(/[\s$]/g, "") : "";
  if (!/^-?[\d.,]*\d[\d.,]*$/.test(s)) return null;
  // Con coma, la coma es el decimal. Sin coma, 250.000 y 1.250.000 son miles.
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Para comparar textos: sin tildes, mayúsculas, espacios ni signos. */
const pelado = (v: unknown): string =>
  String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

const QUE_EXCEL: Record<TipoAgenda, string> = { "pago-proveedor": "Proveedor", gasto: "Gasto", personal: "Personal" };
const FORMA_EXCEL: Record<FormaPago, string> = {
  "": "Sin decir", transferencia: "Transferencia", debito: "Débito automático", efectivo: "Efectivo", mercadopago: "Mercado Pago", cheque: "Cheque", echeq: "eCheq", otro: "Otro",
};
const PAGA_EXCEL: Record<string, string> = { srl: "CONESA SRL", cnc: "SANITARIOS CNC", tsl: "TRASLASIERRA" };

function tipoDeExcel(v: unknown): TipoAgenda | null {
  const s = pelado(v);
  if (s.includes("personal")) return "personal";
  if (s.startsWith("gasto")) return "gasto";
  return s.startsWith("prov") || s.startsWith("pagoaprov") || s === "pagoproveedor" ? "pago-proveedor" : null;
}
function formaDeExcel(v: unknown): FormaPago | null {
  const s = pelado(v);
  if (!s || s === "sindecir") return "";
  if (s === "mp") return "mercadopago";
  return (Object.keys(FORMA_EXCEL) as FormaPago[]).find((k) => k && (k === s || pelado(FORMA_EXCEL[k]) === s)) ?? null;
}
/** "" = no dice; null = no se entiende. */
function monedaDeExcel(v: unknown): MonedaPago | "" | null {
  const s = pelado(v);
  if (!s) return String(v ?? "").includes("$") ? "ARS" : "";
  if (["ars", "peso", "pesos"].includes(s)) return "ARS";
  return ["usd", "us", "dolar", "dolares"].includes(s) ? "USD" : null;
}
const sucursalDeExcel = (v: unknown): string | null => {
  const s = pelado(v);
  return SUCURSALES_PAGO.find((k) => k === s || pelado(PAGA_EXCEL[k]) === s) ?? null;
};
function siNoDeExcel(v: unknown): boolean | null {
  const s = pelado(v);
  if (!s || s === "no" || s === "n" || s === "0") return false;
  return ["si", "s", "x", "1", "true", "mensual", "todoslosmeses"].includes(s) ? true : null;
}

/** Lo que se puede tocar por Excel: lo mismo que en el formulario. */
export type DatosPago = Omit<CambioPago, "id" | "version" | "porSemana" | "siguen" | "fechas" | "cada">;
/** V.0.12.174: cómo queda una de las cuotas que faltan (f) al cambiar otra con
 *  "esta y las que faltan". Qué es, el rubro, a quién y quién paga quedan
 *  iguales; lo demás cambia solo si se cambió en esa, así cada una conserva lo
 *  suyo. El N° de cheque y si se repite son siempre de cada una. */
export function cuotaQueSigue(antes: DatosPago, ahora: DatosPago, f: DatosPago, vence: string): DatosPago {
  const plata = ahora.monto !== antes.monto || ahora.moneda !== antes.moneda ? ahora : f;
  const forma = ahora.forma !== antes.forma ? ahora.forma : f.forma;
  return {
    ...f,
    proveedorId: ahora.proveedorId, proveedor: ahora.proveedor, sucursal: ahora.sucursal, tipo: ahora.tipo, rubro: ahora.rubro,
    concepto: ahora.concepto !== antes.concepto ? ahora.concepto : f.concepto,
    monto: plata.monto, moneda: plata.moneda, forma, nroCheque: llevaNroCheque(forma) ? f.nroCheque : "",
    avisar: ahora.avisar !== antes.avisar ? ahora.avisar : f.avisar,
    nota: ahora.nota !== antes.nota ? ahora.nota : f.nota,
    vence, vence2: f.vence2 && esServicio(ahora.rubro) ? sumarDias(f.vence2, diasEntre(f.vence, vence)) : "",
  };
}
export type CampoCambiado = { campo: string; antes: string; ahora: string };
const diaTxt = (d: string) => d.split("-").reverse().join("/");
/** Qué cambia de un pago a otro, en palabras (la revisión y la Actividad). */
export function queCambia(a: DatosPago, b: DatosPago): CampoCambiado[] {
  const ver: [string, (p: DatosPago) => string][] = [
    ["Vence", (p) => diaTxt(p.vence)],
    ["2º vencimiento", (p) => (p.vence2 ? diaTxt(p.vence2) : "")],
    ["A quién", (p) => p.proveedor],
    ["Concepto", (p) => p.concepto],
    ["Monto", (p) => plataTxt(p.monto, p.moneda)],
    ["Qué es", (p) => QUE_EXCEL[p.tipo]],
    ["Rubro", (p) => p.rubro],
    ["Paga", (p) => PAGA_EXCEL[p.sucursal] ?? p.sucursal],
    ["Forma", (p) => FORMA_EXCEL[p.forma]],
    ["N° de cheque", (p) => p.nroCheque],
    ["Se repite", (p) => (p.repetir ? "todos los meses" : "no")],
    ["Avisar", (p) => (p.avisar === 0 ? "el mismo día" : p.avisar === 1 ? "1 día antes" : `${p.avisar} días antes`)],
    ["Nota", (p) => p.nota],
  ];
  return ver.map(([campo, f]) => ({ campo, antes: f(a), ahora: f(b) })).filter((x) => x.antes !== x.ahora);
}

export type RenglonExcel = {
  /** El renglón del Excel (el 1 son los títulos). */
  fila: number;
  que: "cambio" | "nuevo" | "error";
  titulo: string;
  cambios: CampoCambiado[];
  avisos: string[];
  /** Puede estar bien, pero hay que mirarlo: no va tildado de entrada. */
  dudoso: boolean;
  error?: string;
  /** Lo que hay que mandar para aplicarlo (sin esto, no se puede). */
  datos?: DatosPago & { id?: string; version?: number };
};
export type RevisionExcel = { renglones: RenglonExcel[]; iguales: number; cerrados: number; salteados: number };

/** Los títulos que baja la página, por como empiezan. */
const COLUMNAS_EXCEL: Record<string, string> = {
  vence: "vence", "2vencimiento": "vence2", aquien: "proveedor", concepto: "concepto", monto: "monto", moneda: "moneda", quees: "tipo", rubro: "rubro", paga: "sucursal",
  forma: "forma", ndecheque: "nroCheque", serepite: "repetir", avisar: "avisar", nota: "nota", situacion: "situacion", codigo: "codigo",
};

/** Compara el Excel con la agenda de ahora. String = no es ese Excel.
 *  `pagos`: los que ese usuario ve; `rubros`: los que puede usar; `noPuede`:
 *  por qué ese usuario no puede dejarlo así (null = puede). */
export function revisarExcelPagos(
  filas: unknown,
  ctx: { pagos: readonly Pago[]; rubros: readonly string[]; rubrosPersonales: readonly string[]; avisar: number; noPuede: (p: DatosPago) => string | null; nombreRubro?: (x: string) => string },
): RevisionExcel | string {
  if (!Array.isArray(filas) || filas.length < 1 || !filas.every(Array.isArray)) return "No pude leer ese Excel.";
  if (filas.length > FILAS_MAXIMO) return `Ese Excel tiene más de ${FILAS_MAXIMO} renglones: subilo por partes.`;
  const col: Record<string, number> = {};
  (filas[0] as unknown[]).forEach((t, i) => {
    const s = pelado(t), k = Object.keys(COLUMNAS_EXCEL).find((c) => s === c || ((c === "avisar" || c === "codigo") && s.startsWith(c)));
    if (k && col[COLUMNAS_EXCEL[k]] == null) col[COLUMNAS_EXCEL[k]] = i;
  });
  if (col.proveedor == null && col.vence == null && col.monto == null)
    return "Ese no parece el Excel de la agenda: bajalo con el botón Excel de la agenda de pagos, cambiá lo que haga falta y subilo.";
  if (col.codigo == null) return "A ese Excel le falta la columna «Código» (va oculta, al final): sin eso no sé qué pago es cada renglón. Bajalo de nuevo de la agenda.";
  const porId = new Map(ctx.pagos.map((p) => [p.id, p]));
  // V.0.12.150: el Código baja oculto. Si copian un renglón, viene repetido: el
  // pago es el que quedó como estaba (o el primero) y las copias son nuevos.
  const original = new Map<string, number>(), exactos = new Set<string>();
  filas.slice(1).forEach((cruda, i) => {
    const f = cruda as unknown[], id = texto(String(f[col.codigo] ?? ""), 60).split(".")[0], p = porId.get(id);
    if (!p) return;
    const v = (k: string) => (col[k] == null ? null : (f[col[k]] ?? ""));
    const comoEstaba =
      (v("vence") === null || fechaDeExcel(v("vence")) === p.vence) &&
      (v("monto") === null || numeroDeExcel(v("monto")) === p.monto) &&
      (v("proveedor") === null || texto(String(v("proveedor")), 120) === p.proveedor) &&
      (v("concepto") === null || texto(String(v("concepto")), 120) === p.concepto);
    if (!original.has(id)) original.set(id, i);
    else if (comoEstaba && !exactos.has(id)) original.set(id, i);
    if (comoEstaba) exactos.add(id);
  });
  const r: RevisionExcel = { renglones: [], iguales: 0, cerrados: 0, salteados: 0 };
  filas.slice(1).forEach((cruda, i) => {
    const f = cruda as unknown[];
    const hay = (k: string) => col[k] != null;
    const celda = (k: string): unknown => (hay(k) ? (f[col[k]] ?? "") : "");
    const t = (k: string, max: number) => texto(String(celda(k) ?? ""), max);
    const codigo = t("codigo", 60);
    const [id, v] = codigo.split(".");
    const copia = original.has(id) && original.get(id) !== i;
    const p = codigo && !copia ? porId.get(id) : undefined;
    const quien = t("proveedor", 120) || p?.proveedor || "";
    const base = { fila: i + 2, titulo: [quien || "Sin nombre", t("concepto", 120)].filter(Boolean).join(" · "), cambios: [], avisos: [], dudoso: false };
    const mal = (error: string) => r.renglones.push({ ...base, que: "error", error });
    if (!codigo && !t("proveedor", 120) && !fechaDeExcel(celda("vence"))) {
      // Un total escrito abajo, una nota suelta.
      if (f.some((c) => String(c ?? "").trim())) r.salteados++;
      return;
    }
    if (codigo && !copia && !p) return void mal("Ese pago no está en la agenda (o lo maneja Gerencia). Si es uno nuevo, escribilo en un renglón vacío, abajo de todo.");
    if (p && p.estado !== "pendiente") return void r.cerrados++;
    const sit = pelado(celda("situacion"));
    if (p && (sit.startsWith("pagad") || /^(anulad|eliminad)/.test(sit)))
      return void mal(sit.startsWith("pagad") ? "Para marcarlo pagado usá el botón Pagar de la agenda (así se anota en la cuenta)." : "Para eliminarlo usá el botón Eliminar de la agenda.");

    // Lo que no tiene columna queda como estaba (o, en uno nuevo, vacío).
    const vence = hay("vence") ? fechaDeExcel(celda("vence")) : (p?.vence ?? null);
    if (!vence) return void mal(`No entiendo la fecha en que vence${t("vence", 30) ? ` («${t("vence", 30)}»)` : ""}: ponela así, 15/12/2026.`);
    // V.0.12.170: sin la columna (un Excel bajado antes), el que tenía; vacía, no tiene.
    const vence2 = !hay("vence2") ? (p?.vence2 ?? "") : t("vence2", 30) ? fechaDeExcel(celda("vence2")) : "";
    if (vence2 == null) return void mal(`No entiendo el 2º vencimiento («${t("vence2", 30)}»): ponelo así, 15/12/2026, o dejalo vacío.`);
    if (vence2 && p?.semana) return void mal("Un gasto que se paga por semana no lleva 2º vencimiento.");
    const monto = hay("monto") ? numeroDeExcel(celda("monto")) : (p?.monto ?? null);
    if (monto == null) return void mal(`No entiendo el monto${t("monto", 30) ? ` («${t("monto", 30)}»)` : ""}.`);
    // V.0.12.157: sin la columna (un Excel bajado antes) o vacía, la que tenía.
    const dice = monedaDeExcel(celda("moneda")), enDolares = DOLAR_ESCRITO.test(t("monto", 30));
    if (dice == null) return void mal(`No entiendo la moneda («${t("moneda", 30)}»): va pesos o dólares.`);
    if (dice === "ARS" && enDolares) return void mal(`El monto dice «${t("monto", 30)}» y la moneda, pesos: corregí una de las dos.`);
    const moneda = dice || (enDolares ? "USD" : (p?.moneda ?? "ARS"));
    const rubroEsc = t("rubro", 40);
    const tipo = pelado(celda("tipo")) ? tipoDeExcel(celda("tipo")) : (p?.tipo ?? (rubroEsc ? "gasto" : "pago-proveedor"));
    if (!tipo) return void mal(`No entiendo «Qué es» («${t("tipo", 30)}»): va Proveedor, Gasto o Personal.`);
    let rubro = p?.rubro ?? "";
    if (hay("rubro")) rubro = rubroEsc;
    if (tipo !== "pago-proveedor" && rubro && rubro !== p?.rubro) {
      const de = (tipo === "personal" ? ctx.rubrosPersonales : ctx.rubros).find((x) => pelado(x) === pelado(ctx.nombreRubro ? ctx.nombreRubro(rubro) : rubro));
      if (!de) return void mal(`«${rubro}» no está en la lista de rubros ${tipo === "personal" ? "personales" : "de gasto"} (Gerencia → Cuentas y gastos → Rubros de gasto).`);
      rubro = de;
    }
    const sucursal = pelado(celda("sucursal")) ? sucursalDeExcel(celda("sucursal")) : (p?.sucursal ?? null);
    if (!sucursal) return void mal("Decí qué razón social paga: CONESA SRL, SANITARIOS CNC o TRASLASIERRA.");
    const forma = hay("forma") ? formaDeExcel(celda("forma")) : (p?.forma ?? "");
    if (forma == null) return void mal(`No entiendo la forma de pago («${t("forma", 30)}»): ${Object.values(FORMA_EXCEL).slice(1).join(", ")}.`);
    // V.0.12.154: sin la columna (un Excel bajado antes) queda el que tenía.
    const nroCheque = hay("nroCheque") ? nroChequeDe(celda("nroCheque")) : (p?.nroCheque ?? "");
    if (nroCheque && !llevaNroCheque(forma) && nroCheque !== p?.nroCheque)
      return void mal(`Tiene N° de cheque («${nroCheque}») pero la forma no es eCheq ni Cheque: corregí una de las dos.`);
    const repetir = hay("repetir") ? siNoDeExcel(celda("repetir")) : (p?.repetir ?? false);
    if (repetir == null) return void mal(`No entiendo «Se repite» («${t("repetir", 30)}»): va sí o no.`);
    if (p?.semana && repetir !== p.repetir) return void mal("Ese gasto se paga por semana: cómo se repite se cambia con Editar o Eliminar en la agenda.");
    const avisarEsc = t("avisar", 20);
    const avisar = avisarEsc ? Number((/^\d+/.exec(avisarEsc) ?? ["x"])[0]) : (p?.avisar ?? ctx.avisar);
    const d = limpiarDatos({
      proveedorId: p && quien === p.proveedor ? p.proveedorId : null,
      proveedor: hay("proveedor") ? t("proveedor", 120) : p?.proveedor,
      sucursal, concepto: hay("concepto") ? t("concepto", 120) : p?.concepto, monto, moneda, vence, vence2, forma, nroCheque, tipo, rubro, repetir, avisar,
      nota: hay("nota") ? t("nota", 300) : p?.nota,
    });
    if (typeof d === "string") return void mal(d);
    const no = ctx.noPuede(d);
    if (no) return void mal(no);
    if (p) {
      const cambios = queCambia(p, d);
      if (!cambios.length) return void r.iguales++;
      const traba = trabaPorNotas(p, d);
      if (traba) return void mal(traba);
      const viejo = Number(v) !== p.version;
      r.renglones.push({
        ...base, que: "cambio", cambios, dudoso: viejo,
        avisos: viejo ? ["Lo cambiaron en Punto después de bajar este Excel: fijate que el cambio siga valiendo."] : [],
        datos: { id: p.id, version: p.version, ...d },
      });
      return;
    }
    const igual = ctx.pagos.find(
      (x) => x.estado !== "anulado" && pelado(x.proveedor) === pelado(d.proveedor) && x.vence === d.vence && x.moneda === d.moneda && aCentavos(x.monto) === aCentavos(d.monto),
    );
    r.renglones.push({
      ...base, que: "nuevo", dudoso: !!igual,
      avisos: (copia ? ["Es copia de otro renglón: se agenda como un pago nuevo."] : []).concat(igual ? [`Ya hay uno igual ${igual.estado === "pagado" ? "ya pagado" : "agendado"} (mismo nombre, vencimiento y monto).`] : []),
      cambios: [{ campo: "Vence", antes: "", ahora: diaTxt(d.vence) + (d.vence2 ? ` (2º ${diaTxt(d.vence2)})` : "") }, { campo: "Monto", antes: "", ahora: plataTxt(d.monto, d.moneda) }],
      datos: d,
    });
  });
  return r;
}

/** Lo tildado de la revisión, para guardar todo junto. String = el error (y
 *  no se guarda ninguno). */
export function limpiarExcelPagos(x: unknown): { cambios: CambioPago[]; nuevos: PedidoPago[] } | string {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const cs = Array.isArray(o.cambios) ? o.cambios : [], ns = Array.isArray(o.nuevos) ? o.nuevos : [];
  if (!cs.length && !ns.length) return "No hay nada tildado para aplicar.";
  if (cs.length + ns.length > EXCEL_MAXIMO) return `De a ${EXCEL_MAXIMO} pagos como mucho: destildá algunos y subí el resto después.`;
  const quien = (y: unknown) => texto((y as Record<string, unknown> | null)?.proveedor, 60) || "Un renglón";
  const cambios: CambioPago[] = [], nuevos: PedidoPago[] = [];
  const ids = new Set<string>();
  for (const y of cs) {
    const c = limpiarCambioPago(y);
    if (typeof c === "string") return `${quien(y)}: ${c}`;
    if (ids.has(c.id)) return `${quien(y)} está dos veces en lo que mandaste.`;
    ids.add(c.id);
    cambios.push(c);
  }
  for (const y of ns) {
    const n = limpiarPedidoPago({ ...(y as Record<string, unknown>), cuotas: 1 });
    if (typeof n === "string") return `${quien(y)}: ${n}`;
    if (ids.has(n.idLocal)) return `${quien(y)} está dos veces en lo que mandaste.`;
    ids.add(n.idLocal);
    nuevos.push(n);
  }
  return { cambios, nuevos };
}

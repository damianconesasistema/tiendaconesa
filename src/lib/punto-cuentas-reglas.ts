// Las reglas de las cuentas y los movimientos de plata de Punto (Gerencia,
// parte 1: cuentas y gastos). Ver
// docs/superpowers/specs/2026-11-24-gerencia-cuentas-gastos-design.md.
//
// Damian, 24/11/2026: "en gerencia necesito que tenga un lugar donde sea los
// gastos diarios y los gastos mensuales de cada sucursal"; "puede ser
// efectivo, la caja de mercado pago, la caja de los bancos: eso debemos
// asociarlo y que vos ya lo computes". Cada razon social (srl, cnc, tsl)
// tiene sus cuentas; cada movimiento dice de que cuenta sale o entra.
//
// Sin ningun import a proposito: lo usan la ruta /sistema/cuentas, la capa de
// base (src/lib/punto-cuentas.ts) y las pruebas con node solo
// (scripts/pruebas/punto-cuentas.test.ts).
//
// Reglas que salen de aca:
// - La plata se suma en centavos enteros; vuelve en pesos con 2 decimales.
// - Los dias y los meses son de Argentina (UTC-3 fijo, sin horario de
//   verano): un gasto a las 22:30 del 24 es del 24.
// - Un movimiento anulado no suma en ningun lado (se ve, tachado).
// - El cajero (permiso "caja" sin "cuentas") solo mueve el efectivo de su
//   sucursal; gerencia ("cuentas"), cualquier cuenta.

/** V.0.12.205: "fuerte" es la caja fuerte del negocio: billetes que no están en
 *  el mostrador. No se cobra en ella, no se abre ni se cierra, y la ve Gerencia. */
export type TipoCuenta = "efectivo" | "fuerte" | "mercadopago" | "banco";
/** Una cuenta que es plata en billetes: ni un cheque ni un impuesto del banco. */
export const esBilletes = (tipo: string): boolean => tipo === "efectivo" || tipo === "fuerte";
export type ClaseBanco = "ca" | "cc";
// V.0.12.10: "devolucion" es la plata que se le devuelve a un cliente de lo
// que tenia a favor (src/lib/punto-cobranzas.ts, devolverSaldo). Monto
// negativo. No es gasto y no se anota a mano: no va en TIPOS_MOVIMIENTO.
export type TipoMovimiento = "gasto" | "pago-proveedor" | "retiro" | "cobranza" | "sena" | "transferencia" | "ajuste" | "devolucion";

export const SUCURSALES_CUENTAS = ["srl", "cnc", "tsl"] as const;
export const TIPOS_CUENTA: readonly TipoCuenta[] = ["efectivo", "fuerte", "mercadopago", "banco"];
export const TIPOS_MOVIMIENTO: readonly TipoMovimiento[] = [
  "gasto", "pago-proveedor", "retiro", "cobranza", "sena", "transferencia", "ajuste",
];

/** Los rubros de gasto con los que arranca (se pueden cambiar en Gerencia). */
export const RUBROS_BASE: readonly string[] = [
  "Alquiler", "Luz", "Gas", "Agua", "Internet y teléfono", "Sueldos", "Cargas sociales", "Impuestos",
  "Gastos bancarios", "Honorarios del contador", "Publicidad", "Fletes", "Combustible", "Limpieza",
  "Librería", "Mantenimiento", "Varios",
];

/**
 * V.0.12.152. Damián, 24/12/2026: "Internet se paga en el negocio y en la casa
 * como gasto personal... quiero que me lo diferencies" y "agregame obra social
 * como gasto personal". Los rubros de los gastos personales, aparte de los del
 * negocio (también se pueden agregar y cambiar en Gerencia).
 */
export const RUBROS_PERSONALES_BASE: readonly string[] = [
  "Obra social", "Internet y teléfono", "Luz", "Gas", "Agua", "Impuestos", "Colegio", "Tarjeta", "Varios",
];
export const RUBROS_MAXIMO = 60;
/** V.0.12.174 (Damián: "ordená siempre alfabéticamente los menús"): como salen
 *  en todos los menús, también los agregados a mano. */
export const rubrosEnOrden = (l: readonly string[]): string[] => [...l].sort((a, b) => a.localeCompare(b, "es"));
/** Las palabras de los rubros, bien escritas: con ellas se corrigen las tildes
 *  y los errores de tipeo. Una que no está acá queda como se escribió. */
const PALABRAS_RUBRO: readonly string[] = (
  "alquiler alquileres luz gas agua internet teléfono teléfonos celular sueldo sueldos carga cargas social sociales impuesto impuestos " +
  "gasto gastos bancario bancarios honorarios contador publicidad flete fletes combustible limpieza librería mantenimiento varios " +
  "crédito créditos financiero financieros financiación préstamo préstamos matafuego matafuegos seguro seguros tarjeta tarjetas " +
  "comisión comisiones colegio expensas jardinería ferretería electricidad electricista plomería pintura vehículo vehículos camión " +
  "camioneta papelería farmacia médico veterinaria municipal municipales retención retenciones capacitación alarma cámaras vigilancia " +
  "computación informática página energía jubilación indemnización construcción reparación reparaciones cafetería supermercado mercadería " +
  "viáticos patente patentes autónomos monotributo aguinaldo vacaciones hipotecario educación gimnasio nafta embalaje envíos trámites " +
  "escribanía abogado multas intereses uniformes herramientas insumos muebles maquinaria suscripción suscripciones obra y e de del la el los las en"
).split(" ");
const SIGLAS_RUBRO = new Set(["IVA", "IIBB", "ABL", "ART", "ARCA", "AFIP", "OSDE", "SRL", "SA"]);
const sinTildes = (x: string) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const BIEN_ESCRITA = new Map(PALABRAS_RUBRO.map((p) => [sinTildes(p), p]));
/** V.0.12.169: las que además aparecen en el concepto de un pago. */
const PALABRAS_CONCEPTO: readonly string[] = (
  "factura facturas nota notas recibo recibos remito remitos ticket pago pagos saldo saldos deuda deudas anticipo anticipos seña cuota cuotas " +
  "resumen resúmenes período períodos vencimiento vencimientos plan planes refinanciación parcial total mensual semanal quincena semana semanas " +
  "mes meses día días año años enero febrero marzo abril mayo junio julio agosto septiembre setiembre octubre noviembre diciembre lunes martes " +
  "miércoles jueves viernes sábado domingo varias tasa tasas grupo banco compra compras materiales artículos productos repuestos caño caños " +
  "arreglo arreglos service servicio servicios técnico técnica prepaga cuenta cuentas corriente cheque cheques transferencia transferencias " +
  "efectivo débito automático primer primera primero segunda segundo tercer tercera último última nuevo nueva local negocio casa depósito " +
  "contrato trabajo trabajos mano instalación empleado empleados renta rentas ingresos brutos ganancias bienes personales pendiente pendientes " +
  "adelanto adelantos con sin por para al que lo un una más menos hasta desde entre según"
).split(" ");
const DE_CONCEPTO = new Map([...BIEN_ESCRITA, ...PALABRAS_CONCEPTO.map((p) => [sinTildes(p), p] as const)]);
/** ¿Se diferencian en una sola letra: de más, de menos, cambiada, o dos dadas vuelta? */
function aUnaLetra(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length)
    return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
/** Esa palabra bien escrita, si está en la lista o si es un error de tipeo de
 *  una sola de ellas; si no, null. */
function bienEscrita(p: string, lista: ReadonlyMap<string, string>): string | null {
  const k = sinTildes(p), bien = lista.get(k);
  if (bien || k.length < 7) return bien ?? null;
  const cerca = [...lista.keys()].filter((c) => c[0] === k[0] && c.slice(-2) === k.slice(-2) && aUnaLetra(k, c));
  return cerca.length === 1 ? lista.get(cerca[0])! : null;
}
/**
 * V.0.12.167. Damián, con «CREDIDTO FINANCIERO» en la lista: "fijate de poner
 * todo en minúscula siempre y si hay un error ortográfico arreglalo". Como los
 * demás rubros: la primera letra en mayúscula y el resto en minúscula, salvo
 * las siglas y los nombres propios. Un error de tipeo se corrige solo en
 * palabras largas, si hay una sola a una letra de distancia y empieza y termina
 * igual (un plural o un femenino no son un error).
 */
export function nombreRubro(x: string): string {
  const r = x.replace(/\s+/g, " ").trim().replace(/\p{L}+/gu, (p) =>
    SIGLAS_RUBRO.has(p) ? p : bienEscrita(p, BIEN_ESCRITA) ?? (p === p.toUpperCase() ? p.toLowerCase() : p));
  return r.charAt(0).toUpperCase() + r.slice(1);
}
const SIGLAS_CONCEPTO = new Set([...SIGLAS_RUBRO, "EPEC", "ANSES", "ARBA", "AGIP", "UOCRA", "UTEDYC", "CUIT", "USD", "LED", "DNI"]);
/**
 * V.0.12.169. Lo mismo con el concepto de un pago («CARGA DE MATAFUEGO»). Acá
 * hay nombres (de un banco, de una persona): la palabra que no está en la lista
 * queda con la inicial en mayúscula. La letra y el número de una factura no se
 * tocan.
 */
export function conceptoPago(x: string): string {
  const t = x.replace(/\s+/g, " ").trim();
  const r = t.replace(/\p{L}+/gu, (p, i: number) => {
    if (SIGLAS_CONCEPTO.has(p)) return p;
    if (/^echeqs?$/i.test(p)) return "eCheq" + p.slice(5).toLowerCase();
    if (p.length === 1) {
      // «pago a cuenta», «luz e internet»; la A de «Factura A» queda.
      const suelta = /^[aeouy]$/i.test(p) && /^ \p{L}/u.test(t.slice(i + 1)) && !/(factura|fact|fc|nota|recibo|ticket)s?\.? $/i.test(t.slice(0, i));
      return suelta ? p.toLowerCase() : p;
    }
    const bien = bienEscrita(p, DE_CONCEPTO);
    if (bien) return bien;
    if (p !== p.toUpperCase()) return p;
    if (/\d/.test(t[i - 1] ?? "")) return p.toLowerCase();
    // Sin vocales es una sigla o una medida (PVC, FV, KG).
    return /[AEIOUÁÉÍÓÚÜ]/.test(p) ? p.charAt(0) + p.slice(1).toLowerCase() : p;
  });
  return r.startsWith("eCheq") ? r : r.charAt(0).toUpperCase() + r.slice(1);
}
/** Un rubro escrito a mano, sumado a la lista. Si ya estaba (sin mirar
 *  mayúsculas ni tildes), queda el que estaba. String = el error. */
export function sumarRubro(lista: readonly string[], nombre: unknown): { rubro: string; rubros: string[]; nuevo: boolean } | string {
  const rubro = nombreRubro(texto(nombre, 40));
  if (!rubro) return "Escribí el nombre del rubro.";
  const ya = lista.find((x) => llaveRubro(x) === llaveRubro(rubro));
  if (ya) return { rubro: ya, rubros: [...lista], nuevo: false };
  if (lista.length >= RUBROS_MAXIMO) return `La lista de rubros llega hasta ${RUBROS_MAXIMO}: sacá alguno que no se use.`;
  return { rubro, rubros: [...lista, rubro], nuevo: true };
}

/**
 * V.0.12.15. Damián: "sueldos y alquiler no lo muestres a vendedor, solo a
 * gerencia; honorarios del contador, cargas sociales, etc.". Estos los anota y
 * los ve solo Gerencia; la caja anota los gastos del día (fletes, nafta...).
 */
export const RUBROS_DE_GERENCIA: readonly string[] = [
  "Alquiler", "Luz", "Gas", "Agua", "Internet y teléfono", "Sueldos", "Cargas sociales", "Impuestos",
  "Gastos bancarios", "Honorarios del contador", "Publicidad",
];

/**
 * V.0.12.18. Damián: "al lado de descuento, para elegir la caja: efectivo,
 * Mercado Pago, Banco Santander, Banco BBVA" (SRL: efectivo, Mercado Pago y
 * Santander; CNC: efectivo, Mercado Pago y BBVA). Por qué esa cuenta no sirve
 * para cobrar esa venta, o null si sirve. Lo mira el servidor antes de emitir.
 */
export function cajaParaCobro(
  c: Pick<Cuenta, "sucursal" | "tipo" | "activa"> | null,
  sucursal: string,
  forma: string,
): string | null {
  const NO = " No se emitió nada.";
  if (!c) return "Esa caja ya no está: elegila de nuevo." + NO;
  if (!c.activa) return "Esa caja está dada de baja: elegí otra." + NO;
  if (c.sucursal !== sucursal) return "Esa caja es de otra sucursal: elegí una de esta." + NO;
  const f = String(forma || "");
  if (/^\s*08\s*[-.]/.test(f) || /cuenta\s+corriente/i.test(f))
    return "En cuenta corriente no entra plata: no va caja." + NO;
  const efectivo = /^\s*01\s*[-.]/.test(f) || /efectivo/i.test(f);
  if (efectivo && c.tipo !== "efectivo") return "En efectivo la plata entra en la caja de efectivo." + NO;
  if (c.tipo === "fuerte") return "En la caja fuerte no se cobra: elegí Mercado Pago o un banco." + NO;
  if (!efectivo && c.tipo === "efectivo")
    return "Lo que no es efectivo entra en Mercado Pago o en un banco, no en la caja de efectivo." + NO;
  return null;
}

/** Como lo ve el que no es Gerencia: sin el rubro ni el detalle. */
export const GASTO_DE_GERENCIA = "Gasto de Gerencia";

const llaveRubro = (r: string) =>
  r.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
const LLAVES_GERENCIA = new Set(RUBROS_DE_GERENCIA.map(llaveRubro));

/** V.0.12.172 (Damián: "el aguinaldo sería aguinaldo y sueldo sería otra
 *  aparte"): un rubro nuevo con lo que cobra la gente se cuida como Sueldos. */
const DE_LA_GENTE = /\b(sueldos?|aguinaldos?|vacaciones|jornal|jornales|indemnizacion|indemnizaciones)\b/;

/** ¿Ese rubro es de los que anota y ve solo Gerencia? (sin mirar mayúsculas ni tildes) */
export function esRubroDeGerencia(rubro: string): boolean {
  const r = llaveRubro(String(rubro ?? ""));
  return LLAVES_GERENCIA.has(r) || DE_LA_GENTE.test(r);
}

/** Para el que no es Gerencia: los gastos de Gerencia salen sin rubro ni detalle. */
export function ocultarRubrosDeGerencia<T extends { tipo: string; rubro: string; detalle: string }>(lista: readonly T[]): T[] {
  return lista.map((m) => (m.tipo === "gasto" && esRubroDeGerencia(m.rubro) ? { ...m, rubro: GASTO_DE_GERENCIA, detalle: "", adjunto: null } : m));
}

/** El monto mas grande que se acepta en un movimiento (diez mil millones). */
export const MONTO_MAXIMO = 1e10;

export type Cuenta = {
  id: string;
  sucursal: string;
  tipo: TipoCuenta;
  nombre: string;
  banco: string;
  clase: ClaseBanco | null;
  saldoInicial: number;
  /** YYYY-MM-DD: desde que dia cuentan los movimientos. */
  desde: string;
  activa: boolean;
  /** V.0.12.76, solo efectivo: "" todos los comprobantes, "arca" facturas y
   *  sus notas, "x" Recibo X y pedidos internos (ver punto-cajas-reglas.ts). */
  comprobantes: "" | "arca" | "x";
};

/** Lo que hace falta para elegir una cuenta en el cobro o el pago, sin
 *  saldos. V.0.12.76: con para qué es la caja de efectivo (el aviso del cobro
 *  de cuenta corriente lo necesita para saber si la razón social está partida). */
export function cuentaParaElegir(c: Cuenta): Pick<Cuenta, "id" | "sucursal" | "tipo" | "nombre" | "banco" | "comprobantes"> {
  return { id: c.id, sucursal: c.sucursal, tipo: c.tipo, nombre: c.nombre, banco: c.banco, comprobantes: c.comprobantes };
}

export type Movimiento = {
  id: string;
  grupo: string;
  /** ISO. */
  fecha: string;
  cuentaId: string;
  sucursal: string;
  tipo: TipoMovimiento;
  /** + entra a la cuenta, - sale. */
  monto: number;
  rubro: string;
  detalle: string;
  iva: number;
  reparto: Record<string, number> | null;
  usuario: string;
  anulado: boolean;
  /** V.0.11.262: sacado de la lista (siempre anulado tambien). */
  eliminado: boolean;
  /** V.0.12.62: el comprobante adjunto (el archivo va aparte: GET ?adjunto=grupo). */
  adjunto?: { tipo: string; nombre: string } | null;
};

export type PedidoMovimiento = {
  idLocal: string;
  tipo: TipoMovimiento;
  cuentaId: string;
  cuentaDestinoId: string | null;
  /** Siempre mayor que cero: el signo lo pone el tipo (signoOrigen). */
  monto: number;
  /** Solo en un ajuste. */
  sentido: "entra" | "sale" | null;
  rubro: string;
  detalle: string;
  iva: number;
  reparto: Record<string, number> | null;
  /** ISO, o null = ahora. */
  fecha: string | null;
};

export type ResumenGastos = {
  porSucursal: Record<string, { total: number; porRubro: Record<string, number>; porDia: Record<string, number> }>;
};

export const aCentavos = (n: number): number => Math.round((Number(n) || 0) * 100);
export const dePesos = (c: number): number => Math.round(c) / 100;

const TRES_HORAS = 3 * 60 * 60 * 1000;
/** El dia (YYYY-MM-DD) de ese instante en Argentina. */
export function diaAR(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  return new Date(t - TRES_HORAS).toISOString().slice(0, 10);
}
/** El mes (YYYY-MM) de ese instante en Argentina. */
export const mesAR = (iso: string): string => diaAR(iso).slice(0, 7);

/** Texto para la pagina: va adentro de innerHTML, sin < ni >. */
const texto = (x: unknown, max: number): string =>
  typeof x === "string" ? x.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "";

const esDia = (x: unknown): x is string => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x) && diaAR(x + "T12:00:00Z") === x;

/** Lo que viene de la pagina para una cuenta. String = el error. */
export function limpiarCuenta(x: unknown): Omit<Cuenta, "id"> | string {
  if (!x || typeof x !== "object") return "No entendí la cuenta.";
  const o = x as Record<string, unknown>;
  const sucursal = String(o.sucursal ?? "");
  if (!(SUCURSALES_CUENTAS as readonly string[]).includes(sucursal)) return "Elegí de qué razón social es la cuenta.";
  const tipo = String(o.tipo ?? "") as TipoCuenta;
  if (!TIPOS_CUENTA.includes(tipo)) return "Elegí si es efectivo, la caja fuerte, Mercado Pago o un banco.";
  const nombre = texto(o.nombre, 60);
  if (!nombre) return "Ponele un nombre a la cuenta.";
  const banco = tipo === "banco" ? texto(o.banco, 60) : "";
  if (tipo === "banco" && !banco) return "Poné de qué banco es.";
  const clase = tipo === "banco" ? (o.clase === "cc" ? "cc" : o.clase === "ca" ? "ca" : null) : null;
  if (tipo === "banco" && !clase) return "Elegí si es caja de ahorro o cuenta corriente.";
  const saldo = Number(o.saldoInicial ?? 0);
  if (!Number.isFinite(saldo) || Math.abs(saldo) > MONTO_MAXIMO) return "El saldo con el que arranca no es un número válido.";
  const desde = o.desde;
  if (!esDia(desde)) return "Poné desde qué día cuenta el saldo.";
  // V.0.12.76: solo una caja de efectivo se parte por comprobante.
  const comprobantes = tipo === "efectivo" && (o.comprobantes === "arca" || o.comprobantes === "x") ? o.comprobantes : "";
  return { sucursal, tipo, nombre, banco, clase, saldoInicial: dePesos(aCentavos(saldo)), desde, activa: o.activa !== false, comprobantes };
}

/** Lo que viene de la pagina para un movimiento. String = el error. */
export function limpiarPedidoMovimiento(x: unknown): PedidoMovimiento | string {
  if (!x || typeof x !== "object") return "No entendí el movimiento.";
  const o = x as Record<string, unknown>;
  const idLocal = typeof o.idLocal === "string" ? o.idLocal : "";
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(idLocal)) return "Falta la marca del movimiento: recargá la página.";
  const tipo = String(o.tipo ?? "") as TipoMovimiento;
  if (!TIPOS_MOVIMIENTO.includes(tipo)) return "Elegí qué es: gasto, pago a proveedor, retiro, cobranza, seña o pasar a otra cuenta.";
  const cuentaId = typeof o.cuentaId === "string" ? o.cuentaId.trim().slice(0, 40) : "";
  if (!cuentaId) return "Elegí de qué cuenta.";
  const m = typeof o.monto === "number" ? o.monto : Number.NaN;
  if (!Number.isFinite(m) || m <= 0) return "El monto tiene que ser mayor que cero.";
  if (m > MONTO_MAXIMO) return "El monto es demasiado grande.";
  const monto = dePesos(aCentavos(m));
  if (!(monto > 0)) return "El monto tiene que ser mayor que cero.";
  let cuentaDestinoId: string | null = null;
  if (tipo === "transferencia") {
    cuentaDestinoId = typeof o.cuentaDestinoId === "string" ? o.cuentaDestinoId.trim().slice(0, 40) : "";
    if (!cuentaDestinoId) return "Elegí a qué cuenta pasa la plata.";
    if (cuentaDestinoId === cuentaId) return "La cuenta de destino tiene que ser otra.";
  }
  let sentido: "entra" | "sale" | null = null;
  if (tipo === "ajuste") {
    if (o.sentido !== "entra" && o.sentido !== "sale") return "En un ajuste, decí si la plata entra o sale.";
    sentido = o.sentido;
  }
  const rubro = tipo === "gasto" ? nombreRubro(texto(o.rubro, 40)) : "";
  if (tipo === "gasto" && !rubro) return "Elegí el rubro del gasto.";
  const detalle = texto(o.detalle, 200);
  const ivaN = o.iva == null || o.iva === "" ? 0 : Number(o.iva);
  if (!Number.isFinite(ivaN) || ivaN < 0) return "El IVA no es un número válido.";
  const iva = dePesos(aCentavos(ivaN));
  if (iva >= monto && iva > 0) return "El IVA tiene que ser menor que el monto.";
  let reparto: Record<string, number> | null = null;
  if (o.reparto != null) {
    if (tipo !== "gasto") return "Solo un gasto se puede repartir entre razones sociales.";
    if (typeof o.reparto !== "object") return "No entendí el reparto.";
    const r: Record<string, number> = {};
    let suma = 0;
    for (const [k, v] of Object.entries(o.reparto as Record<string, unknown>)) {
      if (!(SUCURSALES_CUENTAS as readonly string[]).includes(k)) return "El reparto tiene una razón social que no existe.";
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1 || n > 100) return "Cada parte del reparto es un porcentaje entero de 1 a 100.";
      r[k] = n;
      suma += n;
    }
    if (suma !== 100) return "El reparto tiene que sumar 100%.";
    reparto = r;
  }
  let fecha: string | null = null;
  if (o.fecha != null && o.fecha !== "") {
    const t = typeof o.fecha === "string" ? Date.parse(o.fecha) : Number.NaN;
    if (!Number.isFinite(t)) return "La fecha no se entiende.";
    if (t > Date.now() + 24 * 60 * 60 * 1000) return "La fecha no puede ser de más adelante.";
    fecha = new Date(t).toISOString();
  }
  return { idLocal, tipo, cuentaId, cuentaDestinoId, monto, sentido, rubro, detalle, iva, reparto, fecha };
}

/**
 * V.0.12.181. Damián, 29/12/2026: "cuando se cobra un cheque a veces se cobran
 * impuestos, que son retenciones... agregar esos montos de descuentos que se
 * hacen, para que quede alineado 100% con el banco"; "debería ser manual
 * porque no hay forma de deducirlo". Lo que el banco (o Mercado Pago) descuenta
 * solo: se copia del extracto. Cada uno es un gasto de esa cuenta en su rubro.
 */
export const DESCUENTOS_BANCO: readonly { id: string; nombre: string; rubro: string }[] = [
  { id: "comision", nombre: "Comisión", rubro: "Gastos bancarios" },
  { id: "cheque", nombre: "Impuesto al cheque (débitos y créditos)", rubro: "Impuestos" },
  { id: "iva", nombre: "IVA de la comisión", rubro: "Impuestos" },
  { id: "iibb", nombre: "Retención de Ingresos Brutos", rubro: "Retenciones" },
  { id: "otro", nombre: "Otro descuento", rubro: "Gastos bancarios" },
];

const UN_ANIO = 367 * 24 * 60 * 60 * 1000;

/** Lo que viene de la pagina: {idLocal, cuentaId, fecha?, detalle?, otro?,
 *  montos: {comision, cheque, ...}}. Un pedido por descuento, o el error. */
export function limpiarDescuentosBanco(x: unknown): PedidoMovimiento[] | string {
  if (!x || typeof x !== "object") return "No entendí los descuentos.";
  const o = x as Record<string, unknown>;
  const base = typeof o.idLocal === "string" ? o.idLocal : "";
  if (!/^[A-Za-z0-9_-]{6,50}$/.test(base)) return "Falta la marca del formulario: recargá la página.";
  const montos = o.montos && typeof o.montos === "object" ? (o.montos as Record<string, unknown>) : {};
  if (Object.keys(montos).some((k) => !DESCUENTOS_BANCO.some((d) => d.id === k))) return "Hay un descuento que no existe: recargá la página.";
  // V.0.12.196: el día puede ser de antes del arranque de la cuenta (queda como
  // gasto y no cambia el saldo). El año a medio escribir (0026), no.
  if (typeof o.fecha === "string" && Date.parse(o.fecha) < Date.now() - UN_ANIO) return "Ese día es de hace más de un año: revisá la fecha.";
  const extra = texto(o.detalle, 100);
  const otro = texto(o.otro, 60);
  const pedidos: PedidoMovimiento[] = [];
  for (const d of DESCUENTOS_BANCO) {
    const m = montos[d.id];
    if (m == null || m === "" || m === 0) continue;
    if (d.id === "otro" && !otro) return "Escribí qué es el otro descuento.";
    const p = limpiarPedidoMovimiento({
      idLocal: `${base}-${d.id}`,
      tipo: "gasto",
      cuentaId: o.cuentaId,
      monto: m,
      rubro: d.rubro,
      detalle: (d.id === "otro" ? otro : d.nombre) + (extra ? ` · ${extra}` : ""),
      fecha: o.fecha,
    });
    if (typeof p === "string") return `${d.nombre}: ${p}`;
    pedidos.push(p);
  }
  return pedidos.length ? pedidos : "Poné al menos un monto.";
}

const enPesos = (c: number): string => dePesos(c).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * V.0.12.196. Damián, 30/12/2026, con la captura del banco: "hay alguna forma
 * de hacerlo más masivo?". Los que se leyeron de la captura o del extracto
 * (punto-extracto-ia.ts), ya revisados: {idLocal, cuentaId, lineas: [{fecha,
 * que, monto, nombre?}]}. Un gasto por día y por tipo, con cada débito en el
 * detalle ("· 3 débitos: 1,00 + 2,00 + 3,00"): la lista no se llena de
 * renglones de dos pesos y se sabe cuáles ya están. O todos o ninguno.
 */
export function limpiarDescuentosExtracto(x: unknown, hoy: string): PedidoMovimiento[] | string {
  if (!x || typeof x !== "object") return "No entendí los descuentos.";
  const o = x as Record<string, unknown>;
  const base = typeof o.idLocal === "string" ? o.idLocal : "";
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(base)) return "Falta la marca del formulario: recargá la página.";
  const lineas = Array.isArray(o.lineas) ? o.lineas : [];
  if (!lineas.length) return "Dejá tildado al menos uno.";
  if (lineas.length > 1000) return "Son demasiados juntos: guardalos en dos veces.";
  const grupos = new Map<string, { dia: string; tipo: number; nombre: string; montos: number[] }>();
  const mas = Date.parse(hoy + "T12:00:00Z") - UN_ANIO;
  for (const l of lineas) {
    const f = l && typeof l === "object" ? (l as Record<string, unknown>) : {};
    const tipo = DESCUENTOS_BANCO.findIndex((d) => d.id === f.que);
    if (tipo < 0) return "Hay un descuento que no existe: recargá la página.";
    if (!esDia(f.fecha) || f.fecha > hoy || Date.parse(f.fecha + "T12:00:00Z") < mas) return "Hay un descuento con una fecha que no sirve: destildalo y cargalo a mano.";
    const m = typeof f.monto === "number" && f.monto > 0 && f.monto <= MONTO_MAXIMO ? aCentavos(f.monto) : 0;
    if (!m) return "Hay un descuento con un monto que no se entiende: destildalo y cargalo a mano.";
    const nombre = DESCUENTOS_BANCO[tipo].id === "otro" ? texto(f.nombre, 60) : DESCUENTOS_BANCO[tipo].nombre;
    if (!nombre) return "Falta qué es uno de los descuentos: destildalo y cargalo a mano.";
    const k = `${f.fecha}|${tipo}|${nombre.toLowerCase()}`;
    const g = grupos.get(k) ?? { dia: f.fecha, tipo, nombre, montos: [] };
    g.montos.push(m);
    grupos.set(k, g);
  }
  const pedidos: PedidoMovimiento[] = [];
  const nro = new Map<string, number>();
  const orden = [...grupos.values()].sort((a, b) => a.dia.localeCompare(b.dia) || a.tipo - b.tipo || a.nombre.localeCompare(b.nombre, "es"));
  for (const g of orden) {
    const d = DESCUENTOS_BANCO[g.tipo];
    // El detalle entra en 200 letras: si son muchos, van en más de un gasto.
    for (let i = 0; i < g.montos.length; ) {
      let n = 1;
      const detalle = (k: number) => (k === 1 ? g.nombre : `${g.nombre} · ${k} débitos: ${g.montos.slice(i, i + k).map(enPesos).join(" + ")}`);
      while (i + n < g.montos.length && detalle(n + 1).length <= 200) n++;
      const marca = `${base}-${g.dia.replace(/-/g, "")}-${d.id}`;
      const v = (nro.get(marca) ?? 0) + 1;
      nro.set(marca, v);
      const p = limpiarPedidoMovimiento({
        idLocal: v === 1 ? marca : `${marca}-${v}`,
        tipo: "gasto",
        cuentaId: o.cuentaId,
        monto: dePesos(g.montos.slice(i, i + n).reduce((a, c) => a + c, 0)),
        rubro: d.rubro,
        detalle: detalle(n),
        fecha: g.dia === hoy ? null : `${g.dia}T15:00:00.000Z`,   // las 12 del mediodía
      });
      if (typeof p === "string") return `${g.nombre}: ${p}`;
      pedidos.push(p);
      i += n;
    }
  }
  return pedidos;
}

/** Los débitos que junta ese gasto, en centavos. Si no los dice (o no suman
 *  lo mismo), es uno solo. */
export function partesDescuento(detalle: string, monto: number): number[] {
  const total = Math.abs(aCentavos(monto));
  const m = /· (\d+) débitos: ([\d.,+ ]+)$/.exec(detalle);
  if (!m) return [total];
  const partes = m[2].split("+").map((x) => aCentavos(Number(x.trim().replace(/\./g, "").replace(",", "."))));
  return partes.length === Number(m[1]) && partes.reduce((a, c) => a + c, 0) === total ? partes : [total];
}

/** Cuántos débitos hay ya anotados en esa cuenta por día y por monto
 *  ("2026-12-29|321": 2), para no anotar dos veces la misma captura. */
export function anotadosPorDia(movs: readonly Movimiento[], cuentaId: string): Record<string, number> {
  const r: Record<string, number> = {};
  for (const m of movs) {
    if (m.cuentaId !== cuentaId || m.tipo !== "gasto" || m.anulado) continue;
    const dia = diaAR(m.fecha);
    for (const c of partesDescuento(m.detalle, m.monto)) r[`${dia}|${c}`] = (r[`${dia}|${c}`] ?? 0) + 1;
  }
  return r;
}

/**
 * V.0.12.197. Damián, 30/12/2026: "tiene que coincidir el saldo de la cuenta
 * con Punto". Un débito de antes del arranque no baja el saldo; pero si el
 * saldo se cargó a la tarde y el banco lo cobró esa noche, ese saldo no lo
 * tenía. Cuánto corregir el saldo de arranque (en negativo) para que Punto
 * quede en lo que dice el banco; 0 = ya coincide; null = la diferencia no
 * puede ser de esos débitos (sobra, o falta más que todos juntos): no se toca.
 */
export function correccionArranque(queda: number, antes: readonly number[], banco: number): number | null {
  if (!Number.isFinite(banco)) return null;
  const dif = aCentavos(banco) - aCentavos(queda);
  if (dif === 0) return 0;
  return dif < 0 && -dif <= antes.reduce((a, x) => a + aCentavos(x), 0) ? dePesos(dif) : null;
}

/** Si lo guardado con esa marca son esos mismos descuentos (el reintento). */
export function mismosDescuentos(guardados: readonly Movimiento[], pedidos: readonly PedidoMovimiento[]): boolean {
  return (
    guardados.length === pedidos.length &&
    pedidos.every((p) => mismoPedido(guardados.filter((m) => m.grupo === p.idLocal), p))
  );
}

/** Si la cuenta de origen recibe o pierde plata. La pata de destino de una
 *  transferencia siempre recibe (+1). */
export function signoOrigen(p: PedidoMovimiento): 1 | -1 {
  if (p.tipo === "cobranza" || p.tipo === "sena") return 1;
  if (p.tipo === "ajuste") return p.sentido === "entra" ? 1 : -1;
  return -1;
}

/** Reparte centavos por porcentaje (mayor resto): las partes suman el total.
 *  El centavo que sobra va a la de mayor resto; empatadas, en el orden de
 *  SUCURSALES_CUENTAS. */
export function repartir(montoCent: number, reparto: Record<string, number>): Record<string, number> {
  const total = Math.round(montoCent);
  const claves = Object.keys(reparto).sort(
    (a, b) => (SUCURSALES_CUENTAS as readonly string[]).indexOf(a) - (SUCURSALES_CUENTAS as readonly string[]).indexOf(b),
  );
  const out: Record<string, number> = {};
  const restos: { k: string; resto: number; i: number }[] = [];
  let usado = 0;
  claves.forEach((k, i) => {
    const exacto = (total * reparto[k]) / 100;
    const base = Math.floor(exacto);
    out[k] = base;
    usado += base;
    restos.push({ k, resto: exacto - base, i });
  });
  restos.sort((a, b) => b.resto - a.resto || a.i - b.i);
  for (let j = 0; usado < total && j < restos.length; j++, usado++) out[restos[j].k] += 1;
  return out;
}

/** El saldo de la cuenta: lo inicial mas sus movimientos no anulados desde
 *  `desde` (y hasta `hastaDia`, si viene). */
export function saldoDe(cuenta: Cuenta, movs: readonly Movimiento[], hastaDia?: string): number {
  let c = aCentavos(cuenta.saldoInicial);
  for (const m of movs) {
    if (m.cuentaId !== cuenta.id || m.anulado) continue;
    const d = diaAR(m.fecha);
    if (d < cuenta.desde || (hastaDia && d > hastaDia)) continue;
    c += aCentavos(m.monto);
  }
  return dePesos(c);
}

/** V.0.12.60: lo cobrado en ventas en una cuenta en un dia (la caja que
 *  eligio el que cobro). La nota de credito viene en negativo. Lo arma
 *  ventasCobradasPorCuenta (punto-cuentas.ts) con las reglas del cierre de
 *  caja (punto-cierres.ts). */
export type VentaCobrada = { cuentaId: string; dia: string; monto: number; n: number };

/** V.0.12.60. Damián: "debería yo setearlo a mano y después con los
 *  descuentos, las transferencias... debería ir descontando; si tengo un
 *  ingreso de alguien que me transfiere, también debería agregarlo". El saldo
 *  de la cuenta: con lo que arranco, mas lo anotado, mas las ventas cobradas
 *  en ella desde el dia de arranque. */
export function saldoConVentas(
  cuenta: Cuenta,
  movs: readonly Movimiento[],
  ventas: readonly VentaCobrada[],
  /** V.0.12.67: lo anotado para despues de este dia (un eCheq que se debita
   *  el dia de cobro) no baja el saldo: queda en `aDebitar` (en negativo). */
  hoy?: string,
): { inicial: number; anotado: number; ventas: number; n: number; saldo: number; aDebitar: number } {
  const base = aCentavos(cuenta.saldoInicial);
  const anotado = aCentavos(saldoDe(cuenta, movs, hoy)) - base;
  const aDebitar = hoy ? aCentavos(saldoDe(cuenta, movs)) - base - anotado : 0;
  let v = 0;
  let n = 0;
  for (const x of ventas) {
    if (x.cuentaId !== cuenta.id || x.dia < cuenta.desde) continue;
    v += aCentavos(x.monto);
    n += Math.max(0, Math.round(x.n) || 0);
  }
  return { inicial: dePesos(base), anotado: dePesos(anotado), ventas: dePesos(v), n, saldo: dePesos(base + anotado + v), aDebitar: dePesos(aDebitar) };
}

/** V.0.12.179: lo cobrado en ventas en esa cuenta entre esos dos dias
 *  (inclusive), desde el dia en que arranco (como el saldo). */
export function ventasEntre(
  cuenta: Cuenta,
  ventas: readonly VentaCobrada[],
  desde: string,
  hasta: string,
): { monto: number; n: number } {
  let v = 0;
  let n = 0;
  for (const x of ventas) {
    if (x.cuentaId !== cuenta.id || x.dia < cuenta.desde || x.dia < desde || x.dia > hasta) continue;
    v += aCentavos(x.monto);
    n += Math.max(0, Math.round(x.n) || 0);
  }
  return { monto: dePesos(v), n };
}

/** V.0.12.60, "Emparejar con el banco": el ajuste que deja el saldo de Punto
 *  igual a lo que dice el banco. Null si ya coincide al centavo; un texto si
 *  lo del banco no es un numero que sirva. */
export function ajusteParaEmparejar(
  saldoPunto: number,
  real: number,
): { sentido: "entra" | "sale"; monto: number } | null | string {
  if (typeof real !== "number" || !Number.isFinite(real)) return "Escribí cuánto dice el banco.";
  if (Math.abs(real) > MONTO_MAXIMO) return "Ese número es demasiado grande.";
  const dif = aCentavos(real) - aCentavos(saldoPunto);
  if (dif === 0) return null;
  return { sentido: dif > 0 ? "entra" : "sale", monto: dePesos(Math.abs(dif)) };
}

/** Los gastos entre esos dos dias (inclusive), por razon social, rubro y
 *  dia. Solo los de tipo gasto: un pago a proveedor no es gasto (la
 *  mercaderia ya esta en el costo) y un retiro tampoco. */
export function resumenGastos(
  movs: readonly Movimiento[],
  cuentas: readonly Cuenta[],
  desdeDia: string,
  hastaDia: string,
): ResumenGastos {
  const suc = new Map(cuentas.map((c) => [c.id, c.sucursal]));
  const cent: Record<string, { total: number; porRubro: Record<string, number>; porDia: Record<string, number> }> = {};
  const sumar = (s: string, rubro: string, dia: string, c: number) => {
    const x = (cent[s] ??= { total: 0, porRubro: {}, porDia: {} });
    x.total += c;
    x.porRubro[rubro] = (x.porRubro[rubro] ?? 0) + c;
    x.porDia[dia] = (x.porDia[dia] ?? 0) + c;
  };
  for (const m of movs) {
    if (m.tipo !== "gasto" || m.anulado) continue;
    const dia = diaAR(m.fecha);
    if (dia < desdeDia || dia > hastaDia) continue;
    const importe = -aCentavos(m.monto);
    const rubro = m.rubro || "Varios";
    if (m.reparto) {
      for (const [s, c] of Object.entries(repartir(importe, m.reparto))) sumar(s, rubro, dia, c);
    } else {
      sumar(suc.get(m.cuentaId) ?? m.sucursal, rubro, dia, importe);
    }
  }
  const porSucursal: ResumenGastos["porSucursal"] = {};
  for (const [s, x] of Object.entries(cent)) {
    const enPesos = (r: Record<string, number>) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, dePesos(v)]));
    porSucursal[s] = { total: dePesos(x.total), porRubro: enPesos(x.porRubro), porDia: enPesos(x.porDia) };
  }
  return { porSucursal };
}

/** Si lo ya guardado con ese idLocal es el mismo pedido (misma cuenta de
 *  origen, mismo tipo y mismo monto). Un reintento despues de cambiar el
 *  formulario no tiene que devolver lo viejo como "ya estaba". */
export function mismoPedido(guardados: readonly Movimiento[], p: PedidoMovimiento): boolean {
  const o = guardados.find((m) => m.cuentaId === p.cuentaId);
  return !!o && o.tipo === p.tipo && aCentavos(Math.abs(o.monto)) === aCentavos(p.monto);
}

/** Si ese usuario puede hacer ese movimiento. null = puede; si no, el motivo. */
export function puedeMover(
  // V.0.11.233: las sucursales del usuario (null = cualquiera).
  yo: { permisos: readonly string[]; sucursales: readonly string[] | null },
  pedido: PedidoMovimiento,
  origen: Cuenta,
  destino: Cuenta | null,
): string | null {
  if (!origen.activa || (destino && !destino.activa)) return "Esa cuenta está dada de baja.";
  if (yo.permisos.includes("cuentas")) return null;
  if (!yo.permisos.includes("caja")) return "Tu usuario no puede anotar movimientos de plata.";
  if (origen.tipo !== "efectivo") return "Desde la caja solo se anota lo que sale o entra del efectivo.";
  if (yo.sucursales && !yo.sucursales.includes(origen.sucursal)) return "Esa caja es de otra sucursal.";
  if (pedido.reparto) return "Repartir un gasto entre razones sociales se hace desde Gerencia.";
  // Lo que el formulario de Caja no ofrece tampoco se acepta a mano: otro dia
  // cambiaria un mes ya cerrado y el cajero no lo veria ni podria anularlo.
  if (pedido.fecha) return "Desde la caja se anota con la fecha de hoy. Otro día, desde Gerencia.";
  if (pedido.tipo === "ajuste") return "Los ajustes se hacen desde Gerencia.";
  if (pedido.iva > 0) return "El IVA de un gasto se carga desde Gerencia.";
  if (pedido.tipo === "gasto" && esRubroDeGerencia(pedido.rubro)) return "Ese gasto lo anota Gerencia.";
  if (pedido.tipo === "transferencia" && (!destino || destino.sucursal !== origen.sucursal))
    return "Desde la caja solo se pasa plata a una cuenta de la misma sucursal.";
  return null;
}

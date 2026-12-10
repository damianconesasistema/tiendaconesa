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
// base esta en src/lib/punto-pagos.ts. Sin ningun import a proposito: lo usan
// la ruta, el servidor de prueba y las pruebas con node solo.

export const SUCURSALES_PAGO = ["srl", "cnc", "tsl"] as const;
/** Como se piensa pagar ("" = sin decir). */
// V.0.12.65: también Mercado Pago (así "Pagar" propone la cuenta de Mercado Pago).
export const FORMAS_PAGO = ["transferencia", "efectivo", "mercadopago", "cheque", "echeq", "otro"] as const;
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
/** V.0.12.68: el mismo dia del mes siguiente (o el ultimo, si no lo tiene). */
export function mesSiguiente(dia: string): string {
  const [a, m, d] = dia.split("-").map(Number);
  const anio = m === 12 ? a + 1 : a, mes = m === 12 ? 1 : m + 1;
  const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
  return `${anio}-${String(mes).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}
export type EstadoPago = "pendiente" | "pagado" | "anulado";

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
  monto: number;
  /** YYYY-MM-DD. */
  vence: string;
  forma: FormaPago;
  /** V.0.12.66: pago a proveedor o gasto; el rubro, solo en un gasto. */
  tipo: TipoAgenda;
  rubro: string;
  /** V.0.12.68: se repite todos los meses (al pagarlo se agenda el siguiente). */
  repetir: boolean;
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
};

/** Lo que llega de la pagina para cargar uno (o varios, en cuotas). */
export type PedidoPago = {
  idLocal: string;
  proveedorId: string | null;
  proveedor: string;
  sucursal: string;
  concepto: string;
  /** El total: en cuotas se reparte. */
  monto: number;
  /** El vencimiento de la primera. */
  vence: string;
  forma: FormaPago;
  tipo: TipoAgenda;
  rubro: string;
  repetir: boolean;
  avisar: number;
  nota: string;
  cuotas: number;
  /** Cada cuantos dias vence la siguiente cuota. */
  cada: number;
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
  vence: string;
  forma: FormaPago;
  tipo: TipoAgenda;
  rubro: string;
  repetir: boolean;
  avisar: number;
  nota: string;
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
};

export const aCentavos = (n: number): number => Math.round((Number(n) || 0) * 100);
export const dePesos = (c: number): number => Math.round(c) / 100;
/** "$ 1.234,50", para los avisos y la Actividad. */
export const pesosTxt = (n: number): string =>
  `$ ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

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
const enteroDe = (x: unknown, def: number): number => {
  if (x == null || x === "") return def;
  const n = Number(x);
  return Number.isFinite(n) ? Math.round(n) : Number.NaN;
};

/** Lo comun a cargar y a cambiar. String = el error. */
function limpiarDatos(o: Record<string, unknown>): Omit<CambioPago, "id" | "version"> | string {
  const tipo = o.tipo == null || o.tipo === "" ? "pago-proveedor" : String(o.tipo);
  if (!(TIPOS_AGENDA as readonly string[]).includes(tipo)) return "Elegí qué es: un pago a proveedor, un gasto o un gasto personal.";
  const rubro = tipo === "gasto" ? texto(o.rubro, 40) : "";
  if (tipo === "gasto" && !rubro) return "Elegí el rubro del gasto.";
  const proveedor = texto(o.proveedor, 120);
  if (!proveedor) return tipo === "pago-proveedor" ? "Decí a qué proveedor hay que pagarle." : "Decí a quién hay que pagarle.";
  const proveedorId = o.proveedorId == null || o.proveedorId === "" ? null : idDe(o.proveedorId);
  if (o.proveedorId != null && o.proveedorId !== "" && !proveedorId) return "No reconozco ese proveedor: elegilo de nuevo.";
  const sucursal = String(o.sucursal ?? "");
  if (!(SUCURSALES_PAGO as readonly string[]).includes(sucursal)) return "Elegí qué razón social paga.";
  const monto = montoDe(o.monto);
  if (typeof monto === "string") return monto;
  if (!esDia(o.vence)) return "Poné la fecha en que vence.";
  const vence = o.vence;
  if (vence < "2020-01-01" || vence > "2099-12-31") return "La fecha de vencimiento no se entiende.";
  const forma = String(o.forma ?? "") as FormaPago;
  if (forma && !(FORMAS_PAGO as readonly string[]).includes(forma)) return "Elegí cómo se paga.";
  const avisar = enteroDe(o.avisar, AVISAR_DEFAULT);
  if (!Number.isInteger(avisar) || avisar < 0 || avisar > AVISAR_MAXIMO)
    return `Los días de aviso van de 0 (el mismo día) a ${AVISAR_MAXIMO}.`;
  return {
    proveedorId, proveedor, sucursal, concepto: texto(o.concepto, 120), monto, vence, forma,
    tipo: tipo as TipoAgenda, rubro, repetir: o.repetir === true || o.repetir === "true", avisar, nota: texto(o.nota, 300),
  };
}

/** Lo que viene de la pagina para cargar un pago. String = el error. */
export function limpiarPedidoPago(x: unknown): PedidoPago | string {
  if (!x || typeof x !== "object") return "No entendí el pago.";
  const o = x as Record<string, unknown>;
  const idLocal = typeof o.idLocal === "string" ? o.idLocal : "";
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(idLocal)) return "Falta la marca del pago: recargá la página.";
  const d = limpiarDatos(o);
  if (typeof d === "string") return d;
  const cuotas = enteroDe(o.cuotas, 1);
  if (!Number.isInteger(cuotas) || cuotas < 1 || cuotas > CUOTAS_MAXIMO) return `Las cuotas van de 1 a ${CUOTAS_MAXIMO}.`;
  const cada = enteroDe(o.cada, 30);
  if (cuotas > 1 && (!Number.isInteger(cada) || cada < 1 || cada > 366)) return "Decí cada cuántos días vence la siguiente cuota (de 1 a 366).";
  if (aCentavos(d.monto) < cuotas) return "El monto no alcanza para tantas cuotas.";
  if (d.repetir && cuotas > 1) return "Un pago que se repite todos los meses va en una sola cuota.";
  return { idLocal, ...d, cuotas, cada: cuotas > 1 ? cada : 30 };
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
  return { id, version, ...d };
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
    if (aCentavos(iva) >= aCentavos(monto)) return "El IVA no puede ser igual o mayor que lo pagado.";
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
    if (suma !== aCentavos(monto)) return "El total no coincide con la suma de los eCheq.";
    cobro = null;
  }
  return { id, version, idLocal, cuentaId, monto, dia, detalle: texto(o.detalle, 200), iva, cobro, partes };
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

/** Donde esta ese pago hoy: vencido, vence hoy, pronto (ya entro en los dias
 *  de aviso), despues, o ya pagado / anulado. */
export function situacion(p: Pick<Pago, "estado" | "vence" | "avisar">, hoy: string): Situacion {
  if (p.estado !== "pendiente") return p.estado;
  const faltan = diasEntre(hoy, p.vence);
  if (faltan < 0) return "vencido";
  if (faltan === 0) return "hoy";
  return faltan <= p.avisar ? "pronto" : "despues";
}

export type Resumen = Record<"vencido" | "hoy" | "pronto" | "despues", { n: number; total: number }>;

/** Cuantos y cuanto en cada situacion (solo los pendientes). */
export function resumenAgenda(pagos: readonly Pick<Pago, "estado" | "vence" | "avisar" | "monto">[], hoy: string): Resumen {
  const r: Resumen = { vencido: { n: 0, total: 0 }, hoy: { n: 0, total: 0 }, pronto: { n: 0, total: 0 }, despues: { n: 0, total: 0 } };
  const cent: Record<string, number> = { vencido: 0, hoy: 0, pronto: 0, despues: 0 };
  for (const p of pagos) {
    const s = situacion(p, hoy);
    if (s === "pagado" || s === "anulado") continue;
    r[s].n++;
    cent[s] += aCentavos(p.monto);
  }
  for (const k of Object.keys(r) as (keyof Resumen)[]) r[k].total = dePesos(cent[k]);
  return r;
}

/** V.0.11.284: a quién hay que pagarle, para el aviso de arriba. Por
 *  proveedor dentro de cada situación (vencido, hoy, pronto): cuántos, cuánto
 *  y el vencimiento más cercano. Los primeros "tope" y cuántos quedan. */
export type QuienAviso = { proveedor: string; n: number; total: number; vence: string };
export type QuienesAviso = Record<"vencido" | "hoy" | "pronto", { lista: QuienAviso[]; mas: number }>;
export function quienesAviso(
  pagos: readonly Pick<Pago, "estado" | "vence" | "avisar" | "monto" | "proveedor">[],
  hoy: string,
  tope = 6,
): QuienesAviso {
  const grupos: Record<string, Map<string, { n: number; cent: number; vence: string }>> = { vencido: new Map(), hoy: new Map(), pronto: new Map() };
  for (const p of pagos) {
    const s = situacion(p, hoy);
    if (s !== "vencido" && s !== "hoy" && s !== "pronto") continue;
    const k = String(p.proveedor || "").trim() || "Sin proveedor";
    const g = grupos[s].get(k) ?? { n: 0, cent: 0, vence: p.vence };
    g.n++;
    g.cent += aCentavos(p.monto);
    if (p.vence < g.vence) g.vence = p.vence;
    grupos[s].set(k, g);
  }
  const r = {} as QuienesAviso;
  for (const s of ["vencido", "hoy", "pronto"] as const) {
    const todos = [...grupos[s]]
      .map(([proveedor, g]) => ({ proveedor, n: g.n, total: dePesos(g.cent), vence: g.vence }))
      .sort((a, b) => (a.vence < b.vence ? -1 : a.vence > b.vence ? 1 : b.total - a.total));
    r[s] = { lista: todos.slice(0, tope), mas: Math.max(0, todos.length - tope) };
  }
  return r;
}

/** V.0.12.72: el aviso que llega al celular cada mañana (Damián eligió
 *  "Notificación de Punto" en vez de WhatsApp). Lo mismo que la franja de
 *  arriba: vencidos, los que vencen hoy y los que ya entraron en sus días de
 *  aviso. null = no hay nada que avisar (ese día no llega nada). */
export function avisoPush(
  pagos: readonly Pick<Pago, "estado" | "vence" | "avisar" | "monto" | "proveedor">[],
  hoy: string,
): { titulo: string; cuerpo: string } | null {
  const r = resumenAgenda(pagos, hoy);
  if (!r.vencido.n && !r.hoy.n && !r.pronto.n) return null;
  const q = quienesAviso(pagos, hoy, 3);
  const plata = (n: number) => `$ ${Math.round(n).toLocaleString("es-AR", { maximumFractionDigits: 0 })}`;
  const dia = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7);
  const titulo = [
    r.vencido.n ? `${r.vencido.n} ${r.vencido.n === 1 ? "vencido" : "vencidos"}` : "",
    r.hoy.n ? `${r.hoy.n} ${r.hoy.n === 1 ? "vence" : "vencen"} hoy` : "",
    r.pronto.n ? `${r.pronto.n} por vencer` : "",
  ].filter(Boolean).join(", ");
  const linea = (nombre: string, s: "vencido" | "hoy" | "pronto") =>
    q[s].lista.length
      ? `${nombre}: ${q[s].lista.map((x) => `${x.proveedor} ${plata(x.total)}${s === "hoy" ? "" : ` (${dia(x.vence)})`}`).join(" · ")}` +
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
export function detalleMovimiento(p: Pick<Pago, "proveedor" | "concepto" | "cuota" | "cuotas">, extra: string): string {
  return [p.proveedor, p.concepto, p.cuotas > 1 ? `cuota ${p.cuota}/${p.cuotas}` : "", extra]
    .filter(Boolean)
    .join(" · ")
    .slice(0, 200);
}

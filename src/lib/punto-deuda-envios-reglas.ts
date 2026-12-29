// La mercadería retirada por pagar (docs/superpowers/specs/
// 2026-12-29-mercaderia-por-pagar-design.md). Damián, 29/12/2026: "yo voy a la
// SRL y retiro X mercadería, después voy a CNC... y necesito, cuando sacás, que
// me diga el costo de esa mercadería para que yo cuando vuelvo el próximo mes
// hago el pago, siempre del costo más IVA".
//
// - La deuda sale de los retiros (PuntoTransferencia): la que se la llevó le
//   debe a la de donde salió, al costo con IVA de ese día, menos lo que volvió.
//   Lo que se perdió en el viaje se debe; lo anulado, no.
// - V.0.12.190, "entre las tres sucursales": cada una con cada una. Si dos se
//   deben entre sí se ven las dos deudas, sin descontar una de la otra.
// - Un pago es un pase entre cuentas con una marca (marcaDePago). No hay otro
//   registro: si se anula en Cuentas y gastos, la deuda vuelve sola.
// - Un pago parcial cubre primero los retiros más viejos.
//
// Sin imports a propósito: lo cargan las pruebas con node solo.

export type RenglonDeuda = { cant: number; costo: number };
export type EnvioDeuda = {
  id: string;
  numero: number;
  creadoEn: string;
  /** De dónde salió: a quién se le debe. */
  sucursal: string;
  /** Quién se la llevó: la que debe. */
  para: string;
  lleva: string;
  estado: string;
  renglones: RenglonDeuda[];
  resoluciones: { i: number; cant: number; que: string }[];
  anulado: boolean;
};
/** sucursal: la que cobró; deudor: la que pagó; cuenta: la caja donde entró. */
export type PagoHecho = { sucursal: string; deudor: string; monto: number; fecha: string; detalle: string; usuario: string; cuenta: string };
export type RetiroDebe = { id: string; numero: number; creadoEn: string; lleva: string; estado: string; total: number; pagado: number; debe: number; sinCosto: number };
/** deudor le debe a sucursal. */
export type Deuda = { sucursal: string; deudor: string; total: number; pagado: number; debe: number; aFavor: number; remitos: RetiroDebe[]; pagos: PagoHecho[] };
export type Cubierto = { numero: number; monto: number; completo: boolean };
type Suc = "srl" | "cnc" | "tsl";
/** de: a quién se le paga; deudor: quién paga. */
export type PedidoPago = { idLocal: string; de: Suc; deudor: Suc; monto: number; cuentaId: string; cuentaDestinoId: string; nota: string };
export type CuentaPago = { sucursal: string; nombre: string; activa: boolean; desde: string };

const SUCS: readonly Suc[] = ["srl", "cnc", "tsl"];
const cent = (n: number): number => Math.round((Number(n) || 0) * 100);
const pesos = (c: number): number => Math.round(c) / 100;
const plata = (n: number): string => "$ " + n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nro = (n: number): string => "TR-" + String(n).padStart(8, "0");
const dia = (d: string): string => d.split("-").reverse().join("/");

/** Lo que se debe de ese retiro. */
export function valorDe(e: EnvioDeuda): number {
  if (e.anulado) return 0;
  return pesos(
    e.renglones.reduce((s, r, i) => {
      const volvio = e.resoluciones.reduce((v, x) => v + (x.i === i && x.que === "vuelve" ? Number(x.cant) || 0 : 0), 0);
      return s + cent(Math.max(0, (Number(r.cant) || 0) - volvio) * (Number(r.costo) || 0));
    }, 0),
  );
}

/** Lo que deudor le debe a sucursal, retiro por retiro. */
export function deudaDe(envios: readonly EnvioDeuda[], pagos: readonly PagoHecho[], sucursal: string, deudor: string): Deuda {
  const suyos = pagos.filter((p) => p.sucursal === sucursal && p.deudor === deudor);
  const pagado = suyos.reduce((s, p) => s + cent(p.monto), 0);
  let queda = pagado;
  let total = 0;
  const remitos = envios
    .filter((e) => e.sucursal === sucursal && e.para === deudor && !e.anulado)
    .sort((a, b) => a.numero - b.numero)
    .map((e) => {
      const t = cent(valorDe(e));
      const p = Math.min(t, queda);
      queda -= p;
      total += t;
      return {
        id: e.id, numero: e.numero, creadoEn: e.creadoEn, lleva: e.lleva, estado: e.estado,
        total: pesos(t), pagado: pesos(p), debe: pesos(t - p), sinCosto: e.renglones.filter((r) => !(r.costo > 0)).length,
      };
    });
  return { sucursal, deudor, total: pesos(total), pagado: pesos(pagado), debe: pesos(Math.max(0, total - pagado)), aFavor: pesos(Math.max(0, pagado - total)), remitos, pagos: suyos };
}

/** Las que tienen algún retiro o algún pago, cada una con cada una. */
export function deudasDe(envios: readonly EnvioDeuda[], pagos: readonly PagoHecho[]): Deuda[] {
  return SUCS.flatMap((s) => SUCS.filter((d) => d !== s).map((d) => deudaDe(envios, pagos, s, d))).filter((d) => d.remitos.length || d.pagos.length);
}

/** Qué retiros cubre un pago de ese monto, del más viejo al más nuevo. */
export function cubreElPago(remitos: readonly { numero: number; debe: number }[], monto: number): Cubierto[] {
  const out: Cubierto[] = [];
  let queda = cent(monto);
  for (const r of remitos) {
    const d = cent(r.debe);
    if (!(queda > 0)) break;
    if (!(d > 0)) continue;
    const p = Math.min(d, queda);
    queda -= p;
    out.push({ numero: r.numero, monto: pesos(p), completo: p === d });
  }
  return out;
}

/** Lo que dice el movimiento en las dos cajas (hasta 200 letras). */
export function detalleDelPago(acreedor: string, cubre: readonly Cubierto[], nota: string): string {
  const uno = (c: Cubierto) => (c.completo ? "" : "parte de ") + nro(c.numero);
  const cuales = cubre.length > 6 ? cubre.slice(0, 5).map(uno).join(", ") + ` y ${cubre.length - 5} más` : cubre.map(uno).join(", ");
  return [`Mercadería de ${acreedor}`, cuales, nota].filter(Boolean).join(" · ").slice(0, 200);
}

export const MARCA_PAGO = "tfpago-";
/** Lo que paga Traslasierra va sin decirlo, como lo guardado antes de la V.0.12.190. */
export const marcaDePago = (sucursal: string, deudor: string, idLocal: string): string =>
  `${MARCA_PAGO}${sucursal}${deudor === "tsl" ? "" : "_" + deudor}-${idLocal}`;
/** A quién y de quién es ese pago, o null si la marca no es de un pago. */
export function parDePago(marca: string): { sucursal: Suc; deudor: Suc } | null {
  const m = /^tfpago-(srl|cnc|tsl)(?:_(srl|cnc|tsl))?-/.exec(marca);
  if (!m) return null;
  const sucursal = m[1] as Suc, deudor = (m[2] ?? "tsl") as Suc;
  return sucursal === deudor ? null : { sucursal, deudor };
}

/** Lo que viene de la página para pagar. String = el error. */
export function limpiarPagoDeuda(x: unknown): PedidoPago | string {
  if (!x || typeof x !== "object") return "No entendí el pago.";
  const o = x as Record<string, unknown>;
  const idLocal = typeof o.idLocal === "string" ? o.idLocal : "";
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(idLocal)) return "Falta la marca del pago: recargá la página.";
  const de = SUCS.find((s) => s === o.de), deudor = SUCS.find((s) => s === (o.deudor ?? "tsl"));
  if (!de) return "Elegí a quién le pagás.";
  if (!deudor) return "Elegí quién paga.";
  if (de === deudor) return "Una sucursal no se paga a sí misma: recargá la página.";
  const m = typeof o.monto === "number" && Number.isFinite(o.monto) ? cent(o.monto) : 0;
  if (!(m > 0) || m > 1e12) return "Revisá el monto: tiene que ser mayor que cero.";
  const id = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 40) : "");
  const cuentaId = id(o.cuentaId);
  if (!cuentaId) return "Elegí de qué caja sale la plata.";
  const cuentaDestinoId = id(o.cuentaDestinoId);
  if (!cuentaDestinoId) return "Elegí a qué caja entra la plata.";
  const nota = typeof o.nota === "string" ? o.nota.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 100) : "";
  return { idLocal, de, deudor, monto: pesos(m), cuentaId, cuentaDestinoId, nota };
}

/** Por qué no se puede hacer ese pago, o null. */
export function porQueNoSePaga(
  p: { de: string; deudor: string; monto: number },
  d: Deuda,
  origen: CuentaPago,
  destino: CuentaPago,
  hoy: string,
  nombres: { acreedor: string; deudor: string },
): string | null {
  const nombre = nombres.acreedor;
  if (origen.sucursal !== p.deudor) return `La plata tiene que salir de una caja de ${nombres.deudor}.`;
  if (destino.sucursal !== p.de) return `La plata tiene que entrar en una caja de ${nombre}.`;
  for (const c of [origen, destino]) {
    if (!c.activa) return `${c.nombre} está dada de baja: elegí otra caja.`;
    // Antes de su arranque el pago no movería el saldo.
    if (hoy < c.desde) return `${c.nombre} arranca el ${dia(c.desde)}: hacé el pago desde ese día, así mueve el saldo.`;
  }
  if (!(d.debe > 0)) return `A ${nombre} no se le debe nada: recargá la página.`;
  if (cent(p.monto) > cent(d.debe)) return `A ${nombre} se le deben ${plata(d.debe)}: no se puede pagar más que eso.`;
  return null;
}

// La mercadería de Buenos Aires por pagar (docs/superpowers/specs/
// 2026-12-29-mercaderia-por-pagar-design.md). Damián, 29/12/2026: "yo voy a la
// SRL y retiro X mercadería, después voy a CNC... y necesito, cuando sacás, que
// me diga el costo de esa mercadería para que yo cuando vuelvo el próximo mes
// hago el pago, siempre del costo más IVA".
//
// - La deuda de Traslasierra sale de los retiros (PuntoTransferencia): lo que
//   salió al costo con IVA de ese día, menos lo que volvió a Buenos Aires. Lo
//   que se perdió en el viaje se debe; lo anulado, no.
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
  sucursal: string;
  lleva: string;
  estado: string;
  renglones: RenglonDeuda[];
  resoluciones: { i: number; cant: number; que: string }[];
  anulado: boolean;
};
/** cuenta: la caja donde entró. */
export type PagoHecho = { sucursal: string; monto: number; fecha: string; detalle: string; usuario: string; cuenta: string };
export type RetiroDebe = { id: string; numero: number; creadoEn: string; lleva: string; estado: string; total: number; pagado: number; debe: number; sinCosto: number };
export type Deuda = { sucursal: string; total: number; pagado: number; debe: number; aFavor: number; remitos: RetiroDebe[]; pagos: PagoHecho[] };
export type Cubierto = { numero: number; monto: number; completo: boolean };
export type PedidoPago = { idLocal: string; de: "srl" | "cnc"; monto: number; cuentaId: string; cuentaDestinoId: string; nota: string };
export type CuentaPago = { sucursal: string; nombre: string; activa: boolean; desde: string };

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

/** Lo que Traslasierra le debe a esa razón social, retiro por retiro. */
export function deudaDe(envios: readonly EnvioDeuda[], pagos: readonly PagoHecho[], sucursal: string): Deuda {
  const suyos = pagos.filter((p) => p.sucursal === sucursal);
  const pagado = suyos.reduce((s, p) => s + cent(p.monto), 0);
  let queda = pagado;
  let total = 0;
  const remitos = envios
    .filter((e) => e.sucursal === sucursal && !e.anulado)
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
  return { sucursal, total: pesos(total), pagado: pesos(pagado), debe: pesos(Math.max(0, total - pagado)), aFavor: pesos(Math.max(0, pagado - total)), remitos, pagos: suyos };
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
export function detalleDelPago(cubre: readonly Cubierto[], nota: string): string {
  const uno = (c: Cubierto) => (c.completo ? "" : "parte de ") + nro(c.numero);
  const cuales = cubre.length > 6 ? cubre.slice(0, 5).map(uno).join(", ") + ` y ${cubre.length - 5} más` : cubre.map(uno).join(", ");
  return ["Mercadería de Buenos Aires", cuales, nota].filter(Boolean).join(" · ").slice(0, 200);
}

export const MARCA_PAGO = "tfpago-";
export const marcaDePago = (sucursal: string, idLocal: string): string => `${MARCA_PAGO}${sucursal}-${idLocal}`;
export const sucursalDePago = (marca: string): "srl" | "cnc" | null => {
  const m = /^tfpago-(srl|cnc)-/.exec(marca);
  return m ? (m[1] as "srl" | "cnc") : null;
};

/** Lo que viene de la página para pagar. String = el error. */
export function limpiarPagoDeuda(x: unknown): PedidoPago | string {
  if (!x || typeof x !== "object") return "No entendí el pago.";
  const o = x as Record<string, unknown>;
  const idLocal = typeof o.idLocal === "string" ? o.idLocal : "";
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(idLocal)) return "Falta la marca del pago: recargá la página.";
  if (o.de !== "srl" && o.de !== "cnc") return "Elegí a quién le pagás: CONESA SRL o SANITARIOS CNC.";
  const m = typeof o.monto === "number" && Number.isFinite(o.monto) ? cent(o.monto) : 0;
  if (!(m > 0) || m > 1e12) return "Revisá el monto: tiene que ser mayor que cero.";
  const id = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 40) : "");
  const cuentaId = id(o.cuentaId);
  if (!cuentaId) return "Elegí de qué caja sale la plata.";
  const cuentaDestinoId = id(o.cuentaDestinoId);
  if (!cuentaDestinoId) return "Elegí a qué caja entra la plata.";
  const nota = typeof o.nota === "string" ? o.nota.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 100) : "";
  return { idLocal, de: o.de, monto: pesos(m), cuentaId, cuentaDestinoId, nota };
}

/** Por qué no se puede hacer ese pago, o null. */
export function porQueNoSePaga(p: { de: string; monto: number }, d: Deuda, origen: CuentaPago, destino: CuentaPago, hoy: string, nombre: string): string | null {
  if (origen.sucursal !== "tsl") return "La plata tiene que salir de una caja de Traslasierra.";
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

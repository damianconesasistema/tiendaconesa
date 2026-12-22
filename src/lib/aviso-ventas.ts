// Cuando suena el cartel de "venta nueva" del panel, y que dice el mail de la
// venta para la tienda.
//
// V.0.12.127 (Damian, 22/12/2026: "figura como pagado en mercadopago y en la
// tienda no"): el pedido se guarda cuando el cliente va a pagar, y el cartel
// sonaba en ese momento. Se abria el panel y decia "Sin pagar" mientras
// Mercado Pago ya lo estaba cobrando. Ahora un pedido de Mercado Pago avisa
// cuando se paga; los demas (transferencia a coordinar), al hacerse, como
// siempre. Sin imports a proposito: lo usan las pruebas.

export type PedidoAviso = {
  number: number;
  total: number;
  cliente: string;
  paymentMethod: string | null;
  mpStatus: string | null;
  createdAt: Date;
  paidAt: Date | null;
  updatedAt: Date;
};

export type Aviso = {
  number: number;
  total: number;
  cliente: string;
  /** Que se sabe del pago, para el cartel. Vacio si no es de Mercado Pago. */
  pago: string;
  /** Cuando paso lo que se avisa (ISO). El panel lo guarda como "ya visto". */
  fecha: string;
};

function esDeMercadoPago(medio: string | null): boolean {
  return (medio ?? "").startsWith("mp_");
}

/** Cuando hay que avisar de un pedido, o null si todavia no. Uno aprobado que
 *  quedo "a revisar" (entro menos plata, o en mas cuotas) no tiene fecha de
 *  pago: avisa con la de su ultimo cambio, para que alguien lo mire. */
function momento(o: PedidoAviso): { cuando: Date; pago: string } | null {
  if (!esDeMercadoPago(o.paymentMethod)) return { cuando: o.createdAt, pago: "" };
  if (o.paidAt) return { cuando: o.paidAt, pago: "Pagado con Mercado Pago" };
  if (o.mpStatus === "approved") return { cuando: o.updatedAt, pago: "Mercado Pago lo aprobó: a revisar" };
  return null;
}

/** Los pedidos de los que hay que avisar despues de `desde`, del mas nuevo al
 *  mas viejo. */
export function avisosDesde(pedidos: readonly PedidoAviso[], desde: Date): Aviso[] {
  const t = desde.getTime();
  return pedidos
    .map((o) => ({ o, m: momento(o) }))
    .filter((x): x is { o: PedidoAviso; m: { cuando: Date; pago: string } } => !!x.m && x.m.cuando.getTime() > t)
    .sort((a, b) => b.m.cuando.getTime() - a.m.cuando.getTime())
    .map(({ o, m }) => ({ number: o.number, total: o.total, cliente: o.cliente, pago: m.pago, fecha: m.cuando.toISOString() }));
}

/** El asunto del mail que le llega a la tienda cuando se hace un pedido. Uno
 *  de Mercado Pago todavia no esta pago cuando sale ese mail. */
export function asuntoVentaInterna(x: { numero: number; total: string; nombre: string; esperaPago: boolean }): string {
  return x.esperaPago
    ? `PEDIDO #${x.numero} · ESPERANDO EL PAGO · ${x.total} · ${x.nombre}`
    : `VENTA #${x.numero} · ${x.total} · ${x.nombre}`;
}

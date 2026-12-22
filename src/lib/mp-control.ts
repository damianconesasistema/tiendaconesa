// Cada pedido de Mercado Pago, comparado con lo que dice Mercado Pago
// (Damian, 21/12/2026: "siempre chequea contra mercadopago").
//
// La tienda se enteraba de un pago solo por el aviso que manda Mercado Pago.
// Si ese aviso se perdia, el pedido quedaba sin pagar para siempre; y un
// intento abandonado se veia igual que una venta. Ahora, al abrir los
// pedidos, se le pregunta a la cuenta del local por cada uno. A Mercado Pago
// solo se le consulta: no se cobra, ni se devuelve, ni se cambia nada ahi.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { buscarPagosDelPedido, getPayment } from "@/lib/mercadopago";
import { controlarPago, estadoAlPagar, pagoEnCamino, problemaDelPagoMp, type ControlMp, type PagoMp } from "@/lib/mp-detalle";

/** Guarda en el pedido lo que Mercado Pago dice de un pago. Lo usan el aviso
 *  (api/mercadopago/webhook) y el control de aca abajo: una sola regla. */
export async function aplicarPagoMp(paymentId: string, sucursal: string | null): Promise<void> {
  const r = await getPayment(paymentId, sucursal);
  if (!r.ok || !r.payment) return;
  const p = r.payment;

  const orderNumber = Number(p.externalReference);
  if (!Number.isFinite(orderNumber)) return;

  const order = await prisma.order.findUnique({
    where: { number: orderNumber },
    select: { id: true, status: true, paidAt: true, total: true, paymentMethod: true },
  });
  if (!order) return;

  // V.0.11.303: aprobado por MercadoPago no alcanza para darlo por pagado.
  // Tiene que haber entrado el total del pedido y en las cuotas que el
  // cliente eligio (y pago con su recargo). Si no, queda sin confirmar y con
  // la razon a la vista en el pedido, para que lo mire una persona.
  const revisar = p.status === "approved" ? problemaDelPagoMp(p.raw, order.total, order.paymentMethod) : null;
  const approved = p.status === "approved" && !revisar;
  await prisma.order.update({
    where: { id: order.id },
    data: {
      mpPaymentId: p.id,
      mpStatus: p.status,
      mpStatusDetail: revisar ? `REVISAR: ${revisar}` : p.statusDetail,
      mpPaymentType: p.paymentType,
      mpRawResponse: JSON.stringify(p.raw ?? {}),
      ...(approved && !order.paidAt ? { paidAt: new Date(), status: estadoAlPagar(order.status) } : {}),
    },
  });
  // V.0.12.127: lo que se habia consultado antes de este aviso ya no vale. Si
  // no, por hasta 45 segundos seguia diciendo "Sin pagar" al lado de
  // "confirmado".
  guardado.delete(order.id);
}

const DIAS = 90;
const CUANTOS = 25;
/** Cuanto vale una respuesta antes de volver a preguntar. Si Mercado Pago no
 *  contesto, menos: lo justo para no trabar cada pantalla mientras esta caido.
 *  Lo mismo mientras el pago esta por entrar. */
const VALE_MS = 45_000;
const VALE_CORTO_MS = 15_000;

const SIN_RESPUESTA: ControlMp = {
  estado: "sin_respuesta",
  texto: "No pude preguntarle a Mercado Pago. Lo que figura acá es lo último que avisó.",
  id: null,
  monto: null,
  mpStatus: null,
};

const guardado = new Map<string, { hasta: number; control: ControlMp }>();

/** El control de los pedidos que cumplen `where`, por id. Solo los hechos para
 *  pagar con Mercado Pago, de los ultimos dias y con su local. Si Mercado Pago
 *  tiene algo que la tienda no sabia, lo guarda: por eso va ANTES de leer los
 *  pedidos para mostrarlos. Nunca tira error: sin respuesta, lo dice. */
export async function controlarConMercadoPago(where: Prisma.OrderWhereInput): Promise<Map<string, ControlMp>> {
  const salida = new Map<string, ControlMp>();
  try {
    const pedidos = await prisma.order.findMany({
      where: {
        AND: [
          where,
          {
            paymentMethod: { startsWith: "mp_" },
            branchId: { not: null },
            createdAt: { gte: new Date(Date.now() - DIAS * 86_400_000) },
          },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: CUANTOS,
      select: {
        id: true,
        number: true,
        total: true,
        paymentMethod: true,
        createdAt: true,
        mpPaymentId: true,
        mpStatus: true,
        branch: { select: { slug: true } },
      },
    });
    await Promise.all(
      pedidos.map(async (o) => {
        const antes = guardado.get(o.id);
        if (antes && antes.hasta > Date.now()) {
          salida.set(o.id, antes.control);
          return;
        }
        const control = await controlarUno(o).catch(() => SIN_RESPUESTA);
        salida.set(o.id, control);
        // Sin respuesta, o con el pago por entrar: se vuelve a preguntar
        // enseguida, para que el pago se vea apenas Mercado Pago lo aprueba.
        const vale = control.estado === "sin_respuesta" || pagoEnCamino(control.estado) ? VALE_CORTO_MS : VALE_MS;
        guardado.set(o.id, { hasta: Date.now() + vale, control });
      }),
    );
  } catch {
    /* sin base no hay que controlar: la pantalla ya lo va a decir */
  }
  return salida;
}

async function controlarUno(o: {
  number: number;
  total: number;
  paymentMethod: string | null;
  createdAt: Date;
  mpPaymentId: string | null;
  mpStatus: string | null;
  branch: { slug: string } | null;
}): Promise<ControlMp> {
  const local = o.branch?.slug ?? null;
  const pagos = await buscarPagosDelPedido(o.number, local);
  if (!pagos) return SIN_RESPUESTA;
  let control = controlarPago(pagos, o);
  // La busqueda puede tardar unos segundos en mostrar un pago recien hecho. Si
  // la tienda ya conoce la operacion, se pregunta por ella antes de decir que
  // no esta pago.
  if ((control.estado === "sin_pago" || control.estado === "esperando") && o.mpPaymentId) {
    const r = await getPayment(o.mpPaymentId, local);
    if (!r.ok || !r.payment) return SIN_RESPUESTA;
    control = controlarPago([r.payment.raw as PagoMp], o);
  }
  if (control.id && (control.id !== o.mpPaymentId || control.mpStatus !== o.mpStatus))
    await aplicarPagoMp(control.id, local);
  return control;
}

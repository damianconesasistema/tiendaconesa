// POST /api/mercadopago/webhook
// MercadoPago notifica aquí cuando hay novedades de un pago.
// Formato: query ?type=payment&data.id=XXX  (o body { type, data: { id } })
import { NextResponse, type NextRequest } from "next/server";
import { mpConfigurado } from "@/lib/mercadopago";
import { aplicarPagoMp } from "@/lib/mp-control";

export const dynamic = "force-dynamic";

async function handle(req: NextRequest) {
  const url = req.nextUrl;

  // De que sucursal es este aviso. Va pegado en la direccion porque el aviso
  // lo manda MercadoPago desde sus servidores y no el navegador del cliente:
  // aca no llega nuestro dominio. Sin esto no sabriamos con que clave
  // preguntar por el pago, y preguntar con la clave equivocada da "no
  // existe": el pedido quedaria sin marcar como pagado.
  //
  // Los avisos de preferencias creadas antes de este cambio no lo traen.
  // Esos van con la clave de siempre, que es la que los cobro.
  const sucursal = url.searchParams.get("suc");

  if (!mpConfigurado(sucursal)) return NextResponse.json({ ok: true });
  const type =
    url.searchParams.get("type") || url.searchParams.get("topic") || "";
  let paymentId =
    url.searchParams.get("data.id") || url.searchParams.get("id") || "";

  // Algunos avisos vienen en el body
  if (!paymentId || !type) {
    try {
      const body = (await req.json()) as {
        type?: string;
        topic?: string;
        data?: { id?: string | number };
        resource?: string;
      };
      if (body?.data?.id) paymentId = String(body.data.id);
      if (body?.resource && /\d+$/.test(body.resource))
        paymentId = body.resource.match(/\d+$/)?.[0] ?? paymentId;
    } catch {
      /* sin body */
    }
  }

  const isPayment =
    type.includes("payment") || url.searchParams.get("topic") === "payment";

  if (isPayment && paymentId) {
    try {
      await aplicarPagoMp(paymentId, sucursal);
    } catch {
      // Igual respondemos 200 para que MP no reintente en loop. Si se perdio,
      // lo encuentra el control al abrir los pedidos (src/lib/mp-control.ts).
    }
  }

  // Siempre 200: MP espera 200/201, sino reintenta.
  return NextResponse.json({ ok: true });
}

export async function POST(req: NextRequest) {
  return handle(req);
}

export async function GET(req: NextRequest) {
  return handle(req);
}

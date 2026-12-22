// GET /api/admin/pedidos/nuevos?desde=<ISO>
//
// Devuelve las ventas de las que hay que avisar DESPUÉS de esa fecha. Lo usa
// el panel para avisar cuando entra una venta sin tener que recargar la página.
// Uno de Mercado Pago avisa cuando se paga, no cuando el cliente va a pagar
// (V.0.12.127, src/lib/aviso-ventas.ts).
//
// Si no viene `desde`, solo informa desde cuándo mirar: sirve para que el
// panel fije el punto de partida sin disparar una alerta de entrada.
import { NextResponse, type NextRequest } from "next/server";
import { sesionDe } from "@/lib/admin-auth";
import { prisma } from "@/lib/db";
import { avisosDesde } from "@/lib/aviso-ventas";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const session = await sesionDe("pedidos");
  if (!session) {
    return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401 });
  }

  const desdeRaw = req.nextUrl.searchParams.get("desde");
  const desde = desdeRaw ? new Date(desdeRaw) : null;
  const desdeValido = desde && !Number.isNaN(desde.getTime()) ? desde : null;

  // El punto de partida es ahora: lo que pase de aca en adelante se avisa.
  const ahora = new Date().toISOString();
  if (!desdeValido) {
    return NextResponse.json({ ok: true, nuevos: [], ultimaFecha: ahora });
  }

  // Los creados o pagados despues: un pedido de Mercado Pago se crea antes y
  // se paga despues. Tambien los que cambiaron, por uno aprobado que quedo
  // "a revisar" (sin fecha de pago).
  const pedidos = await prisma.order.findMany({
    where: {
      OR: [
        { createdAt: { gt: desdeValido } },
        { paidAt: { gt: desdeValido } },
        { mpStatus: "approved", paidAt: null, updatedAt: { gt: desdeValido } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      number: true,
      total: true,
      paymentMethod: true,
      mpStatus: true,
      createdAt: true,
      paidAt: true,
      updatedAt: true,
      customer: { select: { firstName: true, lastName: true } },
    },
  });

  return NextResponse.json({
    ok: true,
    nuevos: avisosDesde(
      pedidos.map((o) => ({
        ...o,
        cliente: `${o.customer.firstName} ${o.customer.lastName}`.trim(),
      })),
      desdeValido,
    ).slice(0, 10),
    ultimaFecha: ahora,
  });
}

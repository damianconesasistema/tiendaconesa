import { NextRequest, NextResponse } from "next/server";
import { sesionDe } from "@/lib/admin-auth";
import { prisma } from "@/lib/db";
import { extensionFacturaGbp } from "@/lib/factura-gbp";

// Abre la factura de GBP adjunta al pedido (src/lib/factura-gbp.ts), tal
// cual se subio. El nombre del archivo sale del numero de pedido: el que
// subieron puede traer cualquier cosa y no va en el encabezado.

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await sesionDe("pedidos");
  if (!session) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const { id } = await params;
  const f = await prisma.facturaAdjunta.findUnique({
    where: { orderId: id },
    select: { datos: true, tipo: true, order: { select: { number: true } } },
  });
  if (!f) return NextResponse.json({ error: "Este pedido no tiene la factura de GBP adjunta" }, { status: 404 });

  return new NextResponse(new Uint8Array(f.datos), {
    headers: {
      "Content-Type": f.tipo,
      "Content-Disposition": `inline; filename="factura-gbp-pedido-${f.order.number}.${extensionFacturaGbp(f.tipo)}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

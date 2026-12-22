import { NextRequest, NextResponse } from "next/server";
import path from "node:path";
import fs from "node:fs";
import { sesionDe } from "@/lib/admin-auth";
import { prisma } from "@/lib/db";
import { business } from "@/lib/business";
import { fechaHoraPedido } from "@/lib/order";
import { piezasParaBuscar, skuDelRenglon } from "@/lib/sku";
import { quienRecibe } from "@/lib/quien-recibe";
import { leerArticulos } from "@/lib/punto-articulos";
import { dibujarHojaPreparacion } from "@/lib/hoja-preparacion";
import { avisoDePago, datosDeLaVenta, renglonesParaPreparar } from "@/lib/hoja-preparacion-reglas";
import { leerDetallePago, nombreMedioDePago } from "@/lib/mp-detalle";

// La hoja para preparar el pedido. Que lleva esta en
// src/lib/hoja-preparacion-reglas.ts y el dibujo en hoja-preparacion.ts; aca
// solo se juntan los datos. No cambia nada del pedido.

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await sesionDe("pedidos");
  if (!session)
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const { id } = await params;
  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      customer: true,
      branch: true,
      items: { include: { product: { select: { sku: true, itemId: true, codigoSistema: true } } } },
    },
  });
  if (!order)
    return NextResponse.json({ error: "Pedido inexistente" }, { status: 404 });

  // Los nombres de las piezas salen de Punto. Si no se pudo leer, no se saca
  // la hoja: diria "no está en Punto" de todas y no seria verdad.
  let punto: Map<string, Awaited<ReturnType<typeof leerArticulos>>["articulos"][number]>;
  try {
    const { articulos } = await leerArticulos();
    punto = new Map(articulos.filter((a) => a && !a.eliminado).map((a) => [String(a.cod).trim(), a]));
  } catch {
    return NextResponse.json(
      { error: "No se pudieron leer los artículos de Punto. Probá de nuevo en un rato." },
      { status: 503 },
    );
  }

  let logo: Buffer | null = null;
  try {
    logo = fs.readFileSync(path.join(process.cwd(), "public", "brand", "logo.png"));
  } catch {
    logo = null;
  }

  const b = order.branch;
  const local = b
    ? [b.address, b.city].filter(Boolean).join(", ")
    : `${business.address.street}, ${business.address.city}`;
  const zona = order.zonaEnvio === "CABA" ? "Capital" : order.zonaEnvio;
  const entrega =
    order.shipping === "retiro"
      ? { titulo: "Retira en el local", detalle: [local] }
      : {
          titulo: `Envío a domicilio${zona ? ` · ${zona}` : ""}`,
          detalle: [
            [[order.street, order.streetNumber].filter(Boolean).join(" "), order.floor].filter(Boolean).join(", "),
            [order.locality, order.province, order.postalCode ? `CP ${order.postalCode}` : null].filter(Boolean).join(" · "),
            order.reference ? `Ref: ${order.reference}` : "",
          ].filter(Boolean),
        };

  const recibe = quienRecibe(order);
  const pdf = await dibujarHojaPreparacion({
    numero: order.number,
    fecha: fechaHoraPedido(order.createdAt),
    sucursal: b?.name ?? null,
    pago: avisoDePago(order),
    recibe: { titulo: order.shipping === "retiro" ? "Retira" : "Recibe", ...recibe },
    // Todos los datos de la venta: quien compro, el pago y los totales.
    venta: datosDeLaVenta(
      { ...order, medio: nombreMedioDePago(order.paymentMethod) },
      order.mpPaymentId ? leerDetallePago(order.mpRawResponse) : null,
    ),
    entrega,
    notas: order.notes,
    renglones: renglonesParaPreparar(
      order.items.map((i) => ({
        qty: i.qty,
        title: i.title,
        price: i.price,
        sku: skuDelRenglon(i),
        // Escrito a mano al cambiarlo: la ficha es la del articulo de antes,
        // asi que no se buscan sus piezas ni su codigo de fabricante.
        piezas: i.product && i.skuManual == null ? piezasParaBuscar(i.product) : null,
        product: i.skuManual == null ? i.product : null,
      })),
      punto,
    ),
    logo,
  });

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="preparacion-pedido-${order.number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}

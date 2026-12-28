import { prisma } from "@/lib/db";
import { DOC } from "@/lib/afip/config";
import { numeroFormateado } from "@/lib/afip/factura";
import { generarFacturaPdf } from "@/lib/afip/pdf";
import { iibbVigente } from "@/lib/transparencia-fiscal";
import { leerIibbCaba } from "@/lib/transparencia-guardar";

// Arma el PDF de un comprobante (factura o nota de crédito) a partir de lo
// guardado en el pedido.
//
// Vive acá y no en la ruta porque lo usan tres lugares: la descarga del
// panel, el link público que se le manda al cliente, y el adjunto del mail.

export type TipoComprobante = "factura" | "nc";

/** Los renglones del detalle del comprobante: los articulos y, si se cobro,
 *  el envio.
 *
 *  El envio se cobra junto con la compra en Buenos Aires desde el
 *  16/11/2026. El importe que va a ARCA ya es order.total, que lo incluye:
 *  este renglon es solo para que el detalle del PDF sume ese total. Sin envio
 *  cobrado no aparece, y las facturas de antes salen iguales que siempre. */
export function renglonesDelPedido(order: {
  shippingCost: number;
  zonaEnvio: string | null;
  items: {
    title: string;
    qty: number;
    price: number;
    product: { sku: string | null; itemId: string } | null;
  }[];
}): { codigo: string; titulo: string; qty: number; precio: number }[] {
  const renglones = order.items.map((it) => ({
    codigo: it.product?.sku || it.product?.itemId || "-",
    titulo: it.title,
    qty: it.qty,
    precio: it.price,
  }));
  if (order.shippingCost > 0)
    renglones.push({
      codigo: "ENVIO",
      titulo: `Envío ${order.zonaEnvio === "CABA" ? "Capital" : (order.zonaEnvio ?? "a domicilio")}`,
      qty: 1,
      precio: order.shippingCost,
    });
  return renglones;
}

export async function pdfDeComprobante(
  orderId: string,
  tipo: TipoComprobante = "factura",
): Promise<{ pdf: Buffer; nombre: string } | { error: string }> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { customer: true, items: { include: { product: true } }, branch: { select: { slug: true } } },
  });
  if (!order) return { error: "Pedido inexistente" };

  const esNc = tipo === "nc";
  const cbteTipo = esNc ? order.ncTipo : order.cbteTipo;
  const cbteNro = esNc ? order.ncNro : order.cbteNro;
  const cae = esNc ? order.ncCae : order.cae;
  const caeVto = esNc ? order.ncCaeVto : order.caeVto;
  const fecha = (esNc ? order.ncAt : order.facturadoAt) ?? order.createdAt;

  if (!cae || !cbteNro || !cbteTipo || !order.ptoVta)
    return {
      error: esNc
        ? "Este pedido no tiene nota de crédito"
        : "Este pedido todavía no está facturado",
    };

  const dni = (order.customer.dni || "").replace(/\D/g, "");

  // V.0.12.158: los pedidos de Buenos Aires los factura CONESA SRL, en CABA.
  const caba = order.branch?.slug === "bsas" ? await leerIibbCaba().catch(() => null) : null;
  const dia = fecha.toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

  const pdf = await generarFacturaPdf({
    iibb: caba ? iibbVigente(caba.srl, dia) : null,
    cbteTipo,
    ptoVta: order.ptoVta,
    cbteNro,
    fecha,
    cae,
    caeVto: caeVto ?? new Date(),
    neto: order.facturaNeto ?? 0,
    iva: order.facturaIva ?? 0,
    total: order.total,
    comprador: {
      nombre: `${order.customer.firstName} ${order.customer.lastName}`.trim(),
      docTipo: dni ? DOC.DNI : DOC.CONSUMIDOR_FINAL,
      docNro: dni || "0",
      domicilio:
        order.shipping === "envio"
          ? [order.street, order.streetNumber, order.locality]
              .filter(Boolean)
              .join(" ")
          : undefined,
      condicionIva: "Consumidor Final",
    },
    items: renglonesDelPedido(order),
    orderNumber: order.number,
    asociado:
      esNc && order.cbteNro && order.cbteTipo
        ? {
            tipo: order.cbteTipo,
            numero: numeroFormateado(order.ptoVta, order.cbteNro),
            fecha: order.facturadoAt ?? order.createdAt,
          }
        : undefined,
  });

  const prefijo = esNc ? "nota-credito" : "factura";
  return {
    pdf,
    nombre: `${prefijo}-${numeroFormateado(order.ptoVta, cbteNro)}.pdf`,
  };
}

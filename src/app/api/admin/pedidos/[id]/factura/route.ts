import { NextRequest, NextResponse } from "next/server";
import { sesionDe } from "@/lib/admin-auth";
import { pdfDeComprobante } from "@/lib/afip/armar-pdf";

// Descarga el PDF de la factura de un pedido.
//
// El PDF se arma en el momento a partir de lo guardado (CAE, numero, totales),
// no se almacena: mientras esten esos datos, siempre sale igual, y asi no hay
// archivos que respaldar ni que se desincronicen. Es el mismo que se le manda
// al cliente (src/lib/afip/armar-pdf.ts).

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await sesionDe("pedidos");
  if (!session)
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const { id } = await params;
  const r = await pdfDeComprobante(id, "factura");
  if ("error" in r)
    return NextResponse.json(
      { error: r.error },
      { status: r.error === "Pedido inexistente" ? 404 : 400 },
    );

  return new NextResponse(new Uint8Array(r.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${r.nombre}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

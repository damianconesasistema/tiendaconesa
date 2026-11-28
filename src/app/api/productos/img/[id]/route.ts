// GET /api/productos/img/[id]
// Sirve una imagen puntual de la galeria por su id (para los thumbnails).
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const image = await prisma.productImage.findUnique({
    where: { id },
    select: { data: true, contentType: true, updatedAt: true },
  });
  if (!image) return new Response("Sin imagen", { status: 404 });

  const body = new Uint8Array(image.data);
  return new Response(body, {
    status: 200,
    headers: {
      // V.0.11.303: solo como imagen. Un "tipo" guardado de otra cosa (una
      // pagina, por ejemplo, metida con un respaldo armado a mano) se baja
      // como archivo y no se abre; y aunque se abriera, no corre nada.
      "Content-Type": /^image\/(jpeg|png|webp|gif|avif)$/i.test(image.contentType)
        ? image.contentType
        : "application/octet-stream",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "public, max-age=31536000, immutable",
      "Last-Modified": image.updatedAt.toUTCString(),
    },
  });
}

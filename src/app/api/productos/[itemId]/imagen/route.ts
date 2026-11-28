// GET /api/productos/[itemId]/imagen
// Sirve la imagen del producto guardada en la DB (tabla ProductImage).
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { codigoDeAhora, codigoDeLaUrl } from "@/lib/codigo-viejo";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ itemId: string }> },
) {
  const { itemId } = await params;

  // Se prueban todas las formas del mismo codigo, y despues la traduccion
  // del codigo viejo. Hace falta por el carrito: vive en el navegador del
  // cliente y guarda el codigo que tenia el articulo cuando lo agrego. La
  // migracion 25 los renombro a todos, asi que el que tenia algo en el
  // carrito de antes ve el casillero de la foto vacio.
  const posibles = codigoDeLaUrl(itemId);
  const nuevo = codigoDeAhora(itemId);
  if (nuevo) posibles.push(nuevo);

  const product = await prisma.product.findFirst({
    where: { itemId: { in: posibles } },
    select: { id: true },
  });
  if (!product) {
    return new Response("No encontrado", { status: 404 });
  }

  const image = await prisma.productImage.findFirst({
    where: { productId: product.id },
    orderBy: { position: "asc" },
    select: { data: true, contentType: true, updatedAt: true },
  });
  if (!image) {
    return new Response("Sin imagen", { status: 404 });
  }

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
      // Cache agresiva: el ?v cambia cuando se actualiza la imagen
      "Cache-Control": "public, max-age=31536000, immutable",
      "Last-Modified": image.updatedAt.toUTCString(),
    },
  });
}

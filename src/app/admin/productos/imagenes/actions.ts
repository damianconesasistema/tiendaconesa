"use server";

import { rutaFoto } from "@/lib/rutas-producto";
import { revalidatePath } from "next/cache";
import { sesionDe } from "@/lib/admin-auth";
import { prisma } from "@/lib/db";
import { processProductImage } from "@/lib/image-processing";
import { sincronizarSucursalPrincipal } from "@/lib/espejo-sucursal";
import { codigoDeAhora } from "@/lib/codigo-viejo";
import { conRegistro } from "@/lib/actividad";

export type ImageMatch = {
  key: string; // nombre de archivo sin extension (normalizado)
  itemId: string | null;
  title: string | null;
  matchedBy: "sku" | "codigo" | null;
};

// Dado un conjunto de "keys" (nombres de archivo sin extension), resuelve
// con que producto matchea cada uno: primero por SKU, luego por itemId (codigo).
async function matchImageFilenames__(
  keys: string[],
): Promise<{ ok: boolean; error?: string; matches?: ImageMatch[] }> {
  const session = await sesionDe("productos");
  if (!session) return { ok: false, error: "No autorizado" };

  const uniqueKeys = Array.from(new Set(keys.map((k) => k.trim()))).filter(
    Boolean,
  );
  if (uniqueKeys.length === 0) return { ok: true, matches: [] };

  // Buscar por SKU
  const bySku = await prisma.product.findMany({
    where: { sku: { in: uniqueKeys } },
    select: { sku: true, itemId: true, title: true },
  });
  const skuMap = new Map(bySku.map((p) => [p.sku!, p]));

  // Para los que no matchearon por SKU, buscar por itemId
  const remaining = uniqueKeys.filter((k) => !skuMap.has(k));
  const byItem = await prisma.product.findMany({
    where: { itemId: { in: remaining } },
    select: { itemId: true, title: true },
  });
  const itemMap = new Map(byItem.map((p) => [p.itemId, p]));

  // Las fotos viejas estan guardadas con el nombre de antes
  // (HEINEKEN-8354.jpg) y el codigo ahora es el numero solo. Para las que
  // no engancharon, se prueba traduciendo el nombre del archivo: si no,
  // una carpeta entera de fotos aparece como que no corresponde a nada.
  const traducidas = new Map<string, string>();
  for (const k of remaining) {
    if (itemMap.has(k)) continue;
    const n = codigoDeAhora(k);
    if (n) traducidas.set(k, n);
  }
  if (traducidas.size) {
    const porNumero = await prisma.product.findMany({
      where: { itemId: { in: Array.from(new Set(traducidas.values())) } },
      select: { itemId: true, title: true },
    });
    const mapa = new Map(porNumero.map((p) => [p.itemId, p]));
    for (const [viejo, numero] of traducidas) {
      const p = mapa.get(numero);
      if (p) itemMap.set(viejo, p);
    }
  }

  const matches: ImageMatch[] = uniqueKeys.map((key) => {
    const s = skuMap.get(key);
    if (s)
      return { key, itemId: s.itemId, title: s.title, matchedBy: "sku" };
    const i = itemMap.get(key);
    if (i)
      return { key, itemId: i.itemId, title: i.title, matchedBy: "codigo" };
    return { key, itemId: null, title: null, matchedBy: null };
  });

  return { ok: true, matches };
}

// Sube UNA imagen a un producto (por itemId) para el flujo masivo.
// No revalida en cada llamada; el componente llama a finishImageBulk al final.
async function uploadOneImage__(
  itemId: string,
  formData: FormData,
): Promise<{ ok: boolean; error?: string }> {
  const session = await sesionDe("productos");
  if (!session) return { ok: false, error: "No autorizado" };

  const file = formData.get("image");
  if (!(file instanceof File) || file.size === 0)
    return { ok: false, error: "Archivo vacío" };
  if (file.size > 10 * 1024 * 1024)
    return { ok: false, error: "Supera 10 MB" };
  if (!file.type.startsWith("image/"))
    return { ok: false, error: "No es imagen" };

  try {
    const raw = Buffer.from(await file.arrayBuffer());
    const processed = await processProductImage(raw);
    const product = await prisma.product.findUnique({
      where: { itemId },
      select: { id: true },
    });
    if (!product) return { ok: false, error: "Producto no encontrado" };

    // Agrega la imagen al final de la galeria del producto.
    const existing = await prisma.productImage.count({
      where: { productId: product.id },
    });
    await prisma.productImage.create({
      data: {
        productId: product.id,
        data: processed.data,
        contentType: processed.contentType,
        position: existing,
      },
    });
    await prisma.product.update({
      where: { itemId },
      data: { imageUrl: rutaFoto(itemId, Date.now()) },
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

// Revalida las paginas una vez terminada la carga masiva.
async function finishImageBulk__(): Promise<{ ok: true }> {
  // V.0.11.303: tambien esta pide el permiso (antes la podia llamar cualquiera).
  if (!(await sesionDe("productos"))) throw new Error("No autorizado");
  // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
  revalidatePath("/tienda");
  revalidatePath("/");
  return { ok: true };
}

// ---- Registro de actividad (src/lib/actividad.ts): cada accion, si sale
// bien, queda anotada con el usuario que la hizo. Damian, 19/11/2026:
// "quiero que cada modificacion ... quede asentado con el usuario que toco".
export async function matchImageFilenames(...a: Parameters<typeof matchImageFilenames__>): ReturnType<typeof matchImageFilenames__> {
  return conRegistro("matchImageFilenames", a, () => matchImageFilenames__(...a));
}
export async function uploadOneImage(...a: Parameters<typeof uploadOneImage__>): ReturnType<typeof uploadOneImage__> {
  return conRegistro("uploadOneImage", a, () => uploadOneImage__(...a));
}
export async function finishImageBulk(...a: Parameters<typeof finishImageBulk__>): ReturnType<typeof finishImageBulk__> {
  return conRegistro("finishImageBulk", a, () => finishImageBulk__(...a));
}

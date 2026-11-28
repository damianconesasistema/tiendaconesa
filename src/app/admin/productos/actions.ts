"use server";

import { rutaAdminProducto, rutaFoto, rutaProducto } from "@/lib/rutas-producto";
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { sesionDe } from "@/lib/admin-auth";
import { prisma } from "@/lib/db";
import {
  MAX_PRODUCT_IMAGES,
  type ProductImageInfo,
} from "@/lib/product-images";
import { processProductImage } from "@/lib/image-processing";
import { formatShipping } from "@/lib/shipping";
import { detectarMarca } from "@/lib/marcas";
import { getMarcas, detectarMarcaDB, marcaValidaDB } from "@/lib/marcas-server";
import { sincronizarSucursalPrincipal } from "@/lib/espejo-sucursal";
import {
  guardarComercial,
  agregarALaSucursal,
  todaviaNoPorSucursal,
  sucursalDeEdicion,
} from "@/lib/precios-sucursal";
import { subrubroValido } from "@/lib/subrubros";
import { tituloEnLinea } from "@/lib/titulo-en-linea";
import { todosLosRubros } from "@/lib/rubros";
import { getRubrosExtra } from "@/lib/rubros-server";
import { whereDelLocal } from "@/lib/filtro-productos";
import { codigoEntreParentesis } from "@/lib/codigo-entre-parentesis";
import { conRegistro } from "@/lib/actividad";

type UpdateResult = { ok?: true; error?: string };

// Crear un producto manualmente desde el panel.
// Devuelve el itemId generado para poder redirigir a la ficha (y subir foto).

async function createProduct__(
  prevState: unknown,
  formData: FormData,
): Promise<{ ok?: true; itemId?: string; error?: string }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };

  const title = tituloEnLinea(String(formData.get("title") || ""));
  if (!title) return { error: "El título es obligatorio" };

  // Los rubros de la lista y los agregados a mano (src/lib/rubros.ts).
  const rubrosExtra = await getRubrosExtra();
  let category = String(formData.get("category") || "otros").trim();
  if (!todosLosRubros(rubrosExtra).some((r) => r.slug === category)) category = "otros";
  const subcategory = subrubroValido(
    category,
    String(formData.get("subcategory") || "").trim() || null,
    rubrosExtra,
  );

  const description =
    String(formData.get("description") || "").trim() || null;
  const memoRaw = formData.get("memo");
  const memo =
    memoRaw != null && String(memoRaw).trim() !== ""
      ? String(memoRaw).trim()
      : null;
  const skuRaw = formData.get("sku");
  const sku =
    skuRaw != null && String(skuRaw).trim() !== ""
      ? String(skuRaw).trim()
      : null;

  const priceRaw = Number(formData.get("price") || 0);
  if (!Number.isFinite(priceRaw) || priceRaw < 0)
    return { error: "Precio inválido" };
  const price = Math.round(priceRaw);

  const salePriceRaw = formData.get("salePrice");
  const salePrice =
    salePriceRaw && String(salePriceRaw).trim() !== ""
      ? Math.round(Number(salePriceRaw))
      : null;
  if (salePrice !== null && (!Number.isFinite(salePrice) || salePrice < 0))
    return { error: "Precio de oferta inválido" };
  if (salePrice !== null && salePrice >= price)
    return { error: "La oferta tiene que ser MENOR que el precio: es el precio rebajado que paga el cliente. El precio normal, el que sale tachado, va en Precio." };

  const stock = Math.max(0, Math.floor(Number(formData.get("stock") || 0)));
  const active = formData.get("active") === "on";
  const featured = formData.get("featured") === "on";
  const shippingType = formatShipping(
    formData.getAll("shippingType").map((v) => String(v)),
  );

  // Marca: la que eligieron en el formulario y, si no, la que diga el titulo
  const brandElegida = String(formData.get("brand") || "").trim();
  const brand =
    brandElegida && (await marcaValidaDB(brandElegida))
      ? brandElegida
      : await detectarMarcaDB(title);

  // itemId unico para productos cargados a mano
  const itemId = `MAN-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`.toUpperCase();

  try {
    await prisma.product.create({
      data: {
        itemId,
        sku,
        title,
        category,
        subcategory,
        brand,
        description,
        price,
        salePrice,
        stock,
        active,
        featured,
        memo,
        shippingType,
      },
    });
    // El articulo queda dado de alta en el local que se esta editando: sin
    // fila no aparece ni en su panel ni en su tienda. Publicado o no, segun
    // la casilla "Activo" del formulario.
    await agregarALaSucursal([itemId], active);

    // Primer registro en el historial de precios
    await prisma.priceHistory.create({
      data: {
        productId: (
          await prisma.product.findUniqueOrThrow({
            where: { itemId },
            select: { id: true },
          })
        ).id,
        price,
        salePrice,
        note: "Alta manual",
        source: "manual",
      },
    });
  } catch (e) {
    const msg = (e as Error).message;
    if (msg.includes("Unique constraint") && msg.includes("sku"))
      return { error: "Ese SKU ya está en uso en otro producto" };
    return { error: `Error al crear: ${msg}` };
  }

  // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
  revalidatePath("/tienda");
  revalidatePath("/");

  return { ok: true, itemId };
}

// Loguea un cambio en el historial de precios de un producto.
// Se llama internamente desde updateProduct / quickUpdate cuando cambia price o salePrice.
async function logPriceChange(opts: {
  itemId: string;
  newPrice: number;
  newSalePrice: number | null;
  source: "manual" | "excel" | "bulk" | "quick";
  note?: string | null;
}) {
  try {
    const current = await prisma.product.findUnique({
      where: { itemId: opts.itemId },
      select: { id: true, price: true, salePrice: true },
    });
    if (!current) return;
    const changed =
      current.price !== opts.newPrice ||
      (current.salePrice ?? null) !== (opts.newSalePrice ?? null);
    if (!changed) return;
    await prisma.priceHistory.create({
      data: {
        productId: current.id,
        price: opts.newPrice,
        salePrice: opts.newSalePrice,
        source: opts.source,
        note: opts.note ?? null,
      },
    });
  } catch {
    // No queremos que un fallo del log rompa la actualizacion
  }
}

// Edicion completa desde la ficha
async function updateProduct__(
  prevState: unknown,
  formData: FormData,
): Promise<UpdateResult> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };

  const itemId = String(formData.get("itemId") || "");
  if (!itemId) return { error: "itemId requerido" };

  const bloqueado = await assertUnlocked(itemId);
  if (bloqueado) return { error: bloqueado };

  const title = tituloEnLinea(String(formData.get("title") || ""));
  const category = String(formData.get("category") || "otros");
  // Solo si es un subrubro de ESE rubro: si se cambio el rubro y quedo uno
  // viejo colgado, se guarda vacio.
  const subcategory = subrubroValido(
    category,
    String(formData.get("subcategory") || "").trim() || null,
    await getRubrosExtra(),
  );
  const brandRaw = String(formData.get("brand") || "").trim();
  const brand = brandRaw && (await marcaValidaDB(brandRaw)) ? brandRaw : null;
  const description = String(formData.get("description") || "").trim() || null;
  const priceRaw = Number(formData.get("price") || 0);
  const salePriceRaw = formData.get("salePrice");
  const salePrice =
    salePriceRaw && String(salePriceRaw).trim() !== ""
      ? Number(salePriceRaw)
      : null;
  const stock = Math.max(0, Math.floor(Number(formData.get("stock") || 0)));
  const active = formData.get("active") === "on";
  const featured = formData.get("featured") === "on";
  const memoRaw = formData.get("memo");
  const memo =
    memoRaw != null && String(memoRaw).trim() !== ""
      ? String(memoRaw).trim()
      : null;
  const skuRaw = formData.get("sku");
  const sku =
    skuRaw != null && String(skuRaw).trim() !== ""
      ? String(skuRaw).trim()
      : null;
  // El codigo de fabrica. Si el campo no vino (otra pantalla), no se toca.
  const fabricanteRaw = formData.get("codigoFabricante");
  const codigoFabricante =
    fabricanteRaw === null ? undefined : String(fabricanteRaw).replace(/\s+/g, " ").trim().slice(0, 40) || null;
  const shippingType = formatShipping(
    formData.getAll("shippingType").map((v) => String(v)),
  );

  if (!title) return { error: "El título es obligatorio" };
  if (!Number.isFinite(priceRaw) || priceRaw < 0)
    return { error: "Precio inválido" };
  if (salePrice !== null && (!Number.isFinite(salePrice) || salePrice < 0))
    return { error: "Precio de oferta inválido" };
  if (salePrice !== null && salePrice >= priceRaw)
    return { error: "La oferta tiene que ser MENOR que el precio: es el precio rebajado que paga el cliente. El precio normal, el que sale tachado, va en Precio." };

  const newPrice = Math.round(priceRaw);
  const newSalePrice = salePrice !== null ? Math.round(salePrice) : null;

  try {
    await logPriceChange({
      itemId,
      newPrice,
      newSalePrice,
      source: "manual",
    });
    // El articulo: lo que vale para los dos locales.
    await prisma.product.update({
      where: { itemId },
      data: {
        title,
        sku,
        category,
        subcategory,
        brand,
        description,
        featured,
        memo,
        shippingType,
        // FV: si el campo quedo vacio, el codigo de fabricante es el SKU
        // (Damian, 19/11/2026: "a FV agregale el codigo de fabricante que es
        // el mismo que SKU"). Ver src/lib/fv-codigo-una-vez.ts.
        ...(codigoFabricante !== undefined
          ? {
              // Las demas: el que viene entre parentesis en el titulo ("(455)"
              // de Mi Pileta). Ver src/lib/codigo-entre-parentesis.ts.
              codigoFabricante:
                codigoFabricante ?? (brand === "fv" && sku ? sku.slice(0, 40) : codigoEntreParentesis(title)),
            }
          : {}),
      },
    });
    // El precio, la oferta, el stock y si se muestra: del local que se
    // esta editando. Ver src/lib/precios-sucursal.ts.
    await guardarComercial([itemId], {
      price: newPrice,
      salePrice: newSalePrice,
      stock,
      active,
    });
  } catch (e) {
    const msg = (e as Error).message;
    if (msg.includes("Unique constraint") && msg.includes("sku"))
      return { error: "Ese SKU ya está en uso en otro producto" };
    return { error: `Error al guardar: ${msg}` };
  }

  // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
  revalidatePath(rutaAdminProducto(itemId));
  revalidatePath("/tienda");
  revalidatePath(rutaProducto(itemId));
  revalidatePath("/");

  return { ok: true };
}

// Edicion rapida desde la lista (un solo campo)
type QuickField = "price" | "salePrice" | "stock" | "active" | "featured";

async function quickUpdate__(
  itemId: string,
  field: QuickField,
  value: string | number | boolean | null,
): Promise<UpdateResult> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  if (!itemId) return { error: "itemId requerido" };

  const bloqueado = await assertUnlocked(itemId);
  if (bloqueado) return { error: bloqueado };

  const data: Record<string, number | boolean | null> = {};

  if (field === "price") {
    const n = Number(value);
    if (!Number.isFinite(n) || n < 0) return { error: "Precio inválido" };
    data.price = Math.round(n);
  } else if (field === "salePrice") {
    if (value === "" || value === null) {
      data.salePrice = null;
    } else {
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0)
        return { error: "Precio oferta inválido" };
      const existing = await prisma.product.findUnique({
        where: { itemId },
        select: { price: true },
      });
      if (existing && n >= existing.price)
        return { error: "La oferta tiene que ser MENOR que el precio: es el precio rebajado que paga el cliente. El precio normal, el que sale tachado, va en Precio." };
      data.salePrice = Math.round(n);
    }
  } else if (field === "stock") {
    const n = Math.max(0, Math.floor(Number(value || 0)));
    if (!Number.isFinite(n)) return { error: "Stock inválido" };
    data.stock = n;
  } else if (field === "active") {
    data.active = Boolean(value);
  } else if (field === "featured") {
    data.featured = Boolean(value);
  } else {
    return { error: "Campo no soportado" };
  }

  try {
    // Si cambia precio o oferta, loguear primero el estado nuevo
    if (field === "price" || field === "salePrice") {
      const current = await prisma.product.findUnique({
        where: { itemId },
        select: { price: true, salePrice: true },
      });
      if (current) {
        const nextPrice =
          field === "price" ? (data.price as number) : current.price;
        const nextSale =
          field === "salePrice"
            ? (data.salePrice as number | null)
            : current.salePrice;
        await logPriceChange({
          itemId,
          newPrice: nextPrice,
          newSalePrice: nextSale,
          source: "quick",
        });
      }
    }
    if (field === "featured") {
      // Destacado es del articulo: aparece en la portada, que es una sola.
      await prisma.product.update({ where: { itemId }, data });
    } else {
      await guardarComercial([itemId], data);
    }
  } catch (e) {
    return { error: `Error al guardar: ${(e as Error).message}` };
  }

  // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
  revalidatePath(rutaAdminProducto(itemId));
  revalidatePath("/tienda");
  revalidatePath(rutaProducto(itemId));
  revalidatePath("/");

  return { ok: true };
}

// Registrar manualmente un precio pasado en el historial.
// Sirve para cargar datos previos ("este producto antes lo vendía a X")
// sin tener que modificar el precio actual del producto.
async function addHistoricalPrice__(
  itemId: string,
  price: number,
  salePrice: number | null,
  note: string | null,
): Promise<UpdateResult> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  if (!Number.isFinite(price) || price < 0)
    return { error: "Precio inválido" };
  if (salePrice !== null && (!Number.isFinite(salePrice) || salePrice < 0))
    return { error: "Precio de oferta inválido" };
  if (salePrice !== null && salePrice >= price)
    return { error: "La oferta tiene que ser MENOR que el precio: es el precio rebajado que paga el cliente. El precio normal, el que sale tachado, va en Precio." };

  const p = await prisma.product.findUnique({
    where: { itemId },
    select: { id: true },
  });
  if (!p) return { error: "Producto no encontrado" };

  await prisma.priceHistory.create({
    data: {
      productId: p.id,
      price: Math.round(price),
      salePrice: salePrice !== null ? Math.round(salePrice) : null,
      note: note && note.trim() ? note.trim() : null,
      source: "manual",
    },
  });
  revalidatePath(rutaAdminProducto(itemId));
  return { ok: true };
}

// Eliminar una entrada del historial (en caso de error de carga)
async function deleteHistoryEntry__(
  entryId: string,
  itemId: string,
): Promise<UpdateResult> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  await prisma.priceHistory.delete({ where: { id: entryId } });
  revalidatePath(rutaAdminProducto(itemId));
  return { ok: true };
}

// Acciones en bulk: pausar / activar / destacar muchos a la vez
type BulkAction = "activate" | "pause" | "feature" | "unfeature";

/** Aplica la accion en lote a estos articulos, los que no tienen candado.
 *
 *  Activar y pausar es del LOCAL: va a su fila (guardarComercial), y solo a
 *  las que ese local ya tiene cargadas. Antes escribia el articulo, que es el
 *  catalogo de Traslasierra: en el panel de Buenos Aires "activar 40" no
 *  activaba nada en Buenos Aires. Destacar es del articulo (la portada es una
 *  sola), asi que sigue yendo ahi. */
async function aplicarEnLote(
  itemIds: string[],
  action: BulkAction,
): Promise<{ ok?: true; error?: string; count?: number }> {
  if (!["activate", "pause", "feature", "unfeature"].includes(action))
    return { error: "Acción no soportada" };
  // locked: false => los bloqueados con candado quedan intactos
  const sueltos = (
    await prisma.product.findMany({
      where: { itemId: { in: itemIds }, locked: false },
      select: { itemId: true },
    })
  ).map((p) => p.itemId);
  if (sueltos.length === 0) return { ok: true, count: 0 };

  let count: number;
  if (action === "activate" || action === "pause") {
    const r = await guardarComercial(
      sueltos,
      { active: action === "activate" },
      { crearSiFalta: false },
    );
    count = r.guardados.length;
  } else {
    const r = await prisma.product.updateMany({
      where: { itemId: { in: sueltos } },
      data: { featured: action === "feature" },
    });
    count = r.count;
  }
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
  revalidatePath("/tienda");
  revalidatePath("/");
  return { ok: true, count };
}

async function bulkUpdate__(
  itemIds: string[],
  action: BulkAction,
): Promise<{ ok?: true; error?: string; count?: number }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  if (!itemIds.length) return { error: "Ningún producto seleccionado" };
  try {
    return await aplicarEnLote(itemIds, action);
  } catch (e) {
    return { error: `Error al actualizar: ${(e as Error).message}` };
  }
}

// Acción masiva sobre TODOS los productos que coinciden con el filtro
// actual (no solo los de la página visible). Sirve para "pausar todos".
type ProductFilter = { q?: string; cat?: string; filter?: string; marca?: string };

// `excluir` son los itemId que el admin destildo a mano estando en modo
// "todos los que coinciden". Sin esto, destildar uno hacia perder la
// seleccion completa y caia a los de la pagina visible.
function buildProductWhere(f: ProductFilter, excluir: string[] = []) {
  const where: {
    itemId?: { not: string; notIn?: string[] };
    title?: { contains: string; mode: "insensitive" };
    category?: string;
    active?: boolean;
    featured?: boolean;
    stock?: { lt: number };
    salePrice?: { not: null };
    brand?: string | null;
  } = {
    itemId: {
      not: "__RESET_PRICES_MARKER__",
      ...(excluir.length ? { notIn: excluir } : {}),
    },
  };
  if (f.q) where.title = { contains: f.q, mode: "insensitive" };
  if (f.cat) where.category = f.cat;
  // "sin-marca" es su propio filtro: sirve para encontrar lo que falta etiquetar
  if (f.marca) where.brand = f.marca === "sin-marca" ? null : f.marca;
  if (f.filter === "low-stock") {
    where.active = true;
    where.stock = { lt: 5 };
  } else if (f.filter === "inactive") where.active = false;
  else if (f.filter === "featured") where.featured = true;
  else if (f.filter === "on-sale") where.salePrice = { not: null };
  return where;
}

async function bulkUpdateAll__(
  filter: ProductFilter,
  action: BulkAction,
  excluir: string[] = [],
): Promise<{ ok?: true; error?: string; count?: number }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  const local = await sucursalDeEdicion();
  if (!local) return { error: "Entrá al panel de un local para editar en lote." };

  try {
    // Los mismos que muestra la lista de ESTE local con ese filtro: el filtro
    // es el de la lista (src/lib/filtro-productos.ts), sobre la tabla del
    // local. Antes filtraba sobre el articulo, con el estado y el stock de
    // Traslasierra.
    const filas = await prisma.branchProduct.findMany({
      where: whereDelLocal(local.id, filter, excluir),
      select: { product: { select: { itemId: true } } },
    });
    return await aplicarEnLote(
      filas.map((f) => f.product.itemId),
      action,
    );
  } catch (e) {
    return { error: `Error al actualizar: ${(e as Error).message}` };
  }
}

// --- Redactar descripcion con IA ---
// Busca el producto en internet (Gemini + google_search) y arma el texto.
// No guarda nada: devuelve el texto para que el admin lo revise y edite
// antes de apretar Guardar. La IA se puede equivocar, asi que la ultima
// palabra siempre la tiene la persona.
async function redactarDescripcionIA__(
  titulo: string,
  categoria: string,
): Promise<{
  ok?: true;
  texto?: string;
  fuentes?: string[];
  error?: string;
  conBusqueda?: boolean;
}> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  const { redactarDescripcion } = await import("@/lib/gemini");
  return redactarDescripcion(titulo, categoria);
}

// --- Restaurar productos borrados desde el catalogo original ---
// src/data/products.json tiene los 779 productos del catalogo original con sus
// precios reales. Si se borraron por accidente, esto los vuelve a crear.
// SOLO crea los que faltan: nunca pisa un producto que ya existe en la DB,
// asi los que sobrevivieron conservan sus precios, ofertas y estado.

type RestoreStats = {
  ok?: true;
  error?: string;
  enJson?: number;
  yaExisten?: number;
  faltantes?: number;
  restaurados?: number;
};

// Se importa como modulo (NO se lee con fs en runtime): asi queda incrustado
// en el build y funciona siempre, sin depender de que el archivo fuente este
// presente en el servidor ni de cual sea el process.cwd().
async function leerCatalogoOriginal() {
  const mod = await import("@/data/products.json");
  const data = (mod.default ?? mod) as Array<{
    itemId: string;
    title: string;
    price: number;
    salePrice: number | null;
    stock: number;
    category: string;
    status?: string;
  }>;
  return data;
}

// Solo cuenta: no toca nada. Sirve para mostrar el preview antes de restaurar.
async function previewRestore__(): Promise<RestoreStats> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  try {
    const catalogo = await leerCatalogoOriginal();
    const ids = catalogo.map((p) => p.itemId);
    const existentes = await prisma.product.findMany({
      where: { itemId: { in: ids } },
      select: { itemId: true },
    });
    const yaExisten = existentes.length;
    return {
      ok: true,
      enJson: catalogo.length,
      yaExisten,
      faltantes: catalogo.length - yaExisten,
    };
  } catch (e) {
    return { error: `Error al leer el catálogo: ${(e as Error).message}` };
  }
}

async function restoreMissingProducts__(): Promise<RestoreStats> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  // Esta pantalla todavia escribe sobre el articulo y no sobre el local.
  // Ver src/lib/precios-sucursal.ts.
  const noPorAhora = await todaviaNoPorSucursal("Restaurar productos");
  if (noPorAhora) return { error: noPorAhora };
  try {
    const catalogo = await leerCatalogoOriginal();
    const ids = catalogo.map((p) => p.itemId);
    const existentes = await prisma.product.findMany({
      where: { itemId: { in: ids } },
      select: { itemId: true },
    });
    const yaHay = new Set(existentes.map((e) => e.itemId));
    const faltantes = catalogo.filter((p) => !yaHay.has(p.itemId));

    if (!faltantes.length) {
      return {
        ok: true,
        enJson: catalogo.length,
        yaExisten: yaHay.size,
        faltantes: 0,
        restaurados: 0,
      };
    }

    // createMany + skipDuplicates: no puede pisar nada existente.
    const r = await prisma.product.createMany({
      data: faltantes.map((p) => ({
        itemId: p.itemId,
        title: p.title,
        category: p.category || "otros",
        price: Math.round(p.price || 0),
        salePrice: p.salePrice ? Math.round(p.salePrice) : null,
        stock: p.stock > 0 ? p.stock : 0,
        // Se restauran PAUSADOS a proposito: que el admin revise precio y
        // stock antes de que vuelvan a aparecer en la tienda.
        active: false,
        featured: false,
      })),
      skipDuplicates: true,
    });

    // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
    revalidatePath("/tienda");
    revalidatePath("/");
    return {
      ok: true,
      enJson: catalogo.length,
      yaExisten: yaHay.size,
      faltantes: faltantes.length,
      restaurados: r.count,
    };
  } catch (e) {
    return { error: `Error al restaurar: ${(e as Error).message}` };
  }
}

// --- Restaurar desde un archivo de backup (el JSON de /api/.../backup) ---
// A diferencia de restoreMissingProducts (que lee el catalogo original y por
// lo tanto NO tiene los articulos de alta manual), esto restaura exactamente
// lo que habia cuando se hizo el backup, fotos incluidas si el backup las trae.
//
// Por defecto SOLO crea los que faltan. Con pisarExistentes=true tambien
// actualiza los que ya estan (ojo: sobrescribe precios y estado actuales).

type BackupFoto = { position: number; contentType: string; data: string };
type BackupProducto = {
  itemId: string;
  sku: string | null;
  title: string;
  description: string | null;
  category: string;
  price: number;
  salePrice: number | null;
  stock: number;
  active: boolean;
  featured: boolean;
  locked?: boolean;
  memo: string | null;
  shippingType: string | null;
  imageUrl: string | null;
  fotos?: BackupFoto[];
};

async function restoreFromBackup__(
  json: string,
  pisarExistentes = false,
): Promise<{
  ok?: true;
  error?: string;
  creados?: number;
  actualizados?: number;
  fotos?: number;
  enBackup?: number;
}> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  // Esta pantalla todavia escribe sobre el articulo y no sobre el local.
  // Ver src/lib/precios-sucursal.ts.
  const noPorAhora = await todaviaNoPorSucursal("Restaurar desde un respaldo");
  if (noPorAhora) return { error: noPorAhora };

  let parsed: { formato?: string; productos?: BackupProducto[] };
  try {
    parsed = JSON.parse(json);
  } catch {
    return { error: "El archivo no es un JSON válido" };
  }
  if (parsed.formato !== "conesa-backup-productos" || !parsed.productos) {
    return {
      error:
        "Ese archivo no es un backup de Conesa. Usá el que baja el botón 'Backup'.",
    };
  }

  const productos = parsed.productos;
  let creados = 0;
  let actualizados = 0;
  let fotos = 0;

  try {
    for (const p of productos) {
      if (!p.itemId || !p.title) continue;

      const existe = await prisma.product.findUnique({
        where: { itemId: p.itemId },
        select: { id: true },
      });

      if (existe && !pisarExistentes) continue;

      const data = {
        title: p.title,
        description: p.description ?? null,
        category: p.category || "otros",
        price: Math.round(p.price || 0),
        salePrice: p.salePrice != null ? Math.round(p.salePrice) : null,
        stock: Math.max(0, Math.floor(p.stock || 0)),
        active: !!p.active,
        featured: !!p.featured,
        locked: !!p.locked,
        memo: p.memo ?? null,
        shippingType: p.shippingType ?? "ambos",
        imageUrl: p.imageUrl ?? null,
        // sku es unique: si choca con otro producto lo dejamos vacio
        sku: p.sku ?? null,
      };

      let productId: string;
      if (existe) {
        const up = await prisma.product.update({
          where: { itemId: p.itemId },
          data,
          select: { id: true },
        });
        productId = up.id;
        actualizados++;
      } else {
        const cr = await prisma.product.create({
          data: { itemId: p.itemId, ...data },
          select: { id: true },
        });
        productId = cr.id;
        creados++;
      }

      // Fotos: solo si el backup las trae y el producto no tiene ninguna,
      // para no duplicar galerias al re-restaurar.
      if (p.fotos && p.fotos.length) {
        const yaTiene = await prisma.productImage.count({ where: { productId } });
        if (yaTiene === 0) {
          for (const f of p.fotos) {
            await prisma.productImage.create({
              data: {
                productId,
                data: Buffer.from(f.data, "base64"),
                // V.0.11.303: solo tipos de imagen (lo demas, como foto comun).
                contentType: /^image\/(jpeg|png|webp|gif|avif)$/i.test(String(f.contentType ?? ""))
                  ? f.contentType
                  : "image/jpeg",
                position: f.position ?? 0,
              },
            });
            fotos++;
          }
          await prisma.product.update({
            where: { id: productId },
            data: {
              imageUrl: rutaFoto(p.itemId, Date.now()),
            },
          });
        }
      }
    }

    // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
    revalidatePath("/tienda");
    revalidatePath("/");
    return {
      ok: true,
      creados,
      actualizados,
      fotos,
      enBackup: productos.length,
    };
  } catch (e) {
    return { error: `Error al restaurar: ${(e as Error).message}` };
  }
}

// --- Duplicar publicacion ---
// Copia un producto entero (campos + galeria de fotos) con un itemId nuevo.
// Queda PAUSADO y sin candado, listo para editar y publicar.

async function duplicateProduct__(
  itemId: string,
): Promise<{ ok?: true; error?: string; itemId?: string }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  // Esta pantalla todavia escribe sobre el articulo y no sobre el local.
  // Ver src/lib/precios-sucursal.ts.
  const noPorAhora = await todaviaNoPorSucursal("Duplicar un producto");
  if (noPorAhora) return { error: noPorAhora };

  try {
    const orig = await prisma.product.findUnique({
      where: { itemId },
      include: { images: { orderBy: { position: "asc" } } },
    });
    if (!orig) return { error: "El producto no existe" };

    // itemId nuevo y unico. COPIA-<timestamp36>-<random> es corto y no choca.
    const nuevoItemId = `COPIA-${Date.now().toString(36).toUpperCase()}-${Math.random()
      .toString(36)
      .slice(2, 6)
      .toUpperCase()}`;

    const copia = await prisma.product.create({
      data: {
        itemId: nuevoItemId,
        // sku es unique: no se copia, lo completa el admin
        sku: null,
        title: `${orig.title} (copia)`,
        description: orig.description,
        category: orig.category,
        price: orig.price,
        salePrice: orig.salePrice,
        stock: orig.stock,
        // Pausado y sin destacar: que no salga solo a la tienda
        active: false,
        featured: false,
        locked: false,
        memo: orig.memo,
        shippingType: orig.shippingType,
        imageUrl: null,
      },
      select: { id: true },
    });

    // Copiar la galeria de fotos
    for (const img of orig.images) {
      await prisma.productImage.create({
        data: {
          productId: copia.id,
          data: img.data,
          contentType: img.contentType,
          position: img.position,
        },
      });
    }
    if (orig.images.length) {
      await prisma.product.update({
        where: { id: copia.id },
        data: {
          imageUrl: rutaFoto(nuevoItemId, Date.now()),
        },
      });
    }

    // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
    return { ok: true, itemId: nuevoItemId };
  } catch (e) {
    return { error: `Error al duplicar: ${(e as Error).message}` };
  }
}

// --- Candado (locked) ---
// Un producto con locked=true no se puede editar ni eliminar. Es la red de
// seguridad contra cambios masivos accidentales: las acciones masivas lo
// saltean en vez de tocarlo, y las individuales devuelven error.

// Devuelve un mensaje de error si el producto esta bloqueado; null si se puede tocar.
async function assertUnlocked(itemId: string): Promise<string | null> {
  const p = await prisma.product.findUnique({
    where: { itemId },
    select: { locked: true, title: true },
  });
  if (!p) return "El producto no existe";
  if (p.locked)
    return `"${p.title}" está bloqueado con candado 🔒. Quitá el candado para poder modificarlo.`;
  return null;
}

async function setProductLocked__(
  itemId: string,
  locked: boolean,
): Promise<{ ok?: true; error?: string }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  if (!itemId) return { error: "itemId requerido" };
  try {
    await prisma.product.update({ where: { itemId }, data: { locked } });
    // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
    return { ok: true };
  } catch (e) {
    return { error: `Error: ${(e as Error).message}` };
  }
}

// Candado masivo sobre los seleccionados o sobre todo el filtro.
async function bulkSetLocked__(
  itemIds: string[],
  locked: boolean,
): Promise<{ ok?: true; error?: string; count?: number }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  if (!itemIds.length) return { error: "Ningún producto seleccionado" };
  try {
    const r = await prisma.product.updateMany({
      where: { itemId: { in: itemIds } },
      data: { locked },
    });
    // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
    return { ok: true, count: r.count };
  } catch (e) {
    return { error: `Error: ${(e as Error).message}` };
  }
}

async function bulkSetLockedAll__(
  filter: ProductFilter,
  locked: boolean,
  excluir: string[] = [],
): Promise<{ ok?: true; error?: string; count?: number }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  try {
    const r = await prisma.product.updateMany({
      where: buildProductWhere(filter, excluir),
      data: { locked },
    });
    // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
    return { ok: true, count: r.count };
  } catch (e) {
    return { error: `Error: ${(e as Error).message}` };
  }
}

// --- Eliminar productos ---
// OJO: un producto que ya fue vendido NO se puede borrar. OrderItem apunta a
// Product sin onDelete:Cascade (es Restrict), asi que borrarlo romperia el
// historial de pedidos. En esos casos avisamos y sugerimos pausar / sin stock.
// Las imagenes y el historial de precios SI se borran solos (tienen Cascade).

async function deleteProduct__(
  itemId: string,
): Promise<{ ok?: true; error?: string }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };

  try {
    const product = await prisma.product.findUnique({
      where: { itemId },
      select: {
        title: true,
        locked: true,
        _count: { select: { orderItems: true } },
      },
    });
    if (!product) return { error: "El producto ya no existe" };

    if (product.locked)
      return {
        error: `"${product.title}" está bloqueado con candado 🔒. Quitá el candado para poder eliminarlo.`,
      };

    const vendido = product._count.orderItems;
    if (vendido > 0) {
      return {
        error: `No se puede eliminar "${product.title}": está en ${vendido} pedido${vendido === 1 ? "" : "s"} y se perdería el historial de ventas. Pausalo o ponelo en stock 0 para sacarlo de la tienda.`,
      };
    }

    await prisma.product.delete({ where: { itemId } });
    // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
    revalidatePath("/tienda");
    revalidatePath("/");
    return { ok: true };
  } catch (e) {
    return { error: `Error al eliminar: ${(e as Error).message}` };
  }
}

// Borrado masivo. Solo borra los que NO esten en ningun pedido; el resto se
// informa como "omitidos" para que el admin sepa que quedaron sin tocar.
async function deleteWhere(
  where: Prisma.ProductWhereInput,
): Promise<{ ok?: true; error?: string; count?: number; skipped?: number }> {
  try {
    const total = await prisma.product.count({ where });
    // Nunca borramos bloqueados ni vendidos: se omiten y se reportan.
    const r = await prisma.product.deleteMany({
      where: { ...where, locked: false, orderItems: { none: {} } },
    });
    // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
    revalidatePath("/tienda");
    revalidatePath("/");
    return { ok: true, count: r.count, skipped: total - r.count };
  } catch (e) {
    return { error: `Error al eliminar: ${(e as Error).message}` };
  }
}

async function bulkDelete__(
  itemIds: string[],
): Promise<{ ok?: true; error?: string; count?: number; skipped?: number }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  if (!itemIds.length) return { error: "Ningún producto seleccionado" };
  return deleteWhere({ itemId: { in: itemIds } });
}

async function bulkDeleteAll__(
  filter: ProductFilter,
  excluir: string[] = [],
): Promise<{ ok?: true; error?: string; count?: number; skipped?: number }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  return deleteWhere(buildProductWhere(filter, excluir));
}

// Stock masivo: reemplaza o suma/resta a un conjunto de productos definido
// por un `where` de Prisma (sea por IDs de la pagina o por filtro => TODOS).
// mode "set" => value es el nuevo stock para todos.
// mode "delta" => se suma value a cada stock (puede ser negativo). Nunca baja de 0.
async function applyStockWhere(
  whereIn: Prisma.ProductWhereInput,
  mode: "set" | "delta",
  value: number,
): Promise<{ ok?: true; error?: string; count?: number }> {
  if (!Number.isFinite(value)) return { error: "Valor inválido" };
  const v = Math.floor(value);
  // Los bloqueados con candado nunca se tocan
  const where: Prisma.ProductWhereInput = { ...whereIn, locked: false };

  try {
    if (mode === "set") {
      const stock = Math.max(0, v);
      const r = await prisma.product.updateMany({ where, data: { stock } });
      // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
      revalidatePath("/tienda");
      revalidatePath("/");
      return { ok: true, count: r.count };
    }
    // delta: necesitamos leer cada stock actual
    const current = await prisma.product.findMany({
      where,
      select: { itemId: true, stock: true },
    });
    let count = 0;
    for (const p of current) {
      const next = Math.max(0, p.stock + v);
      if (next === p.stock) continue;
      await prisma.product.update({
        where: { itemId: p.itemId },
        data: { stock: next },
      });
      count++;
    }
    // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
    revalidatePath("/tienda");
    revalidatePath("/");
    return { ok: true, count };
  } catch (e) {
    return { error: `Error al actualizar: ${(e as Error).message}` };
  }
}

async function bulkSetStock__(
  itemIds: string[],
  mode: "set" | "delta",
  value: number,
): Promise<{ ok?: true; error?: string; count?: number }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  // Esta pantalla todavia escribe sobre el articulo y no sobre el local.
  // Ver src/lib/precios-sucursal.ts.
  const noPorAhora = await todaviaNoPorSucursal("Cambiar el stock en lote");
  if (noPorAhora) return { error: noPorAhora };
  if (!itemIds.length) return { error: "Ningún producto seleccionado" };
  return applyStockWhere({ itemId: { in: itemIds } }, mode, value);
}

// Igual que bulkSetStock pero aplica a TODOS los que coinciden con el filtro
// (no solo la pagina visible).
async function bulkSetStockAll__(
  filter: ProductFilter,
  mode: "set" | "delta",
  value: number,
  excluir: string[] = [],
): Promise<{ ok?: true; error?: string; count?: number }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  // Esta pantalla todavia escribe sobre el articulo y no sobre el local.
  // Ver src/lib/precios-sucursal.ts.
  const noPorAhora = await todaviaNoPorSucursal("Cambiar el stock en lote");
  if (noPorAhora) return { error: noPorAhora };
  return applyStockWhere(buildProductWhere(filter, excluir), mode, value);
}

// Precio masivo: reemplaza o ajusta por porcentaje sobre el conjunto que
// define `where` (IDs de la pagina o filtro => TODOS).
// mode "set" => value = precio nuevo para todos.
// mode "pct" => multiplica precio y oferta por (1 + value/100). value puede ser negativo.
// Loguea cada cambio en el historial de precios.
async function applyPriceWhere(
  whereIn: Prisma.ProductWhereInput,
  mode: "set" | "pct",
  value: number,
): Promise<{ ok?: true; error?: string; count?: number }> {
  if (!Number.isFinite(value)) return { error: "Valor inválido" };
  // Los bloqueados con candado nunca se tocan
  const where: Prisma.ProductWhereInput = { ...whereIn, locked: false };

  try {
    const current = await prisma.product.findMany({
      where,
      select: { itemId: true, price: true, salePrice: true },
    });
    let count = 0;
    for (const p of current) {
      let newPrice: number;
      let newSale: number | null;
      if (mode === "set") {
        if (value < 0) continue;
        newPrice = Math.round(value);
        // Si tenía oferta, la mantenemos SOLO si sigue siendo menor
        newSale =
          p.salePrice !== null && p.salePrice < newPrice ? p.salePrice : null;
      } else {
        const factor = 1 + value / 100;
        newPrice = Math.max(0, Math.round(p.price * factor));
        newSale =
          p.salePrice !== null
            ? Math.max(0, Math.round(p.salePrice * factor))
            : null;
        // Si la oferta quedó >= al precio nuevo, la limpiamos
        if (newSale !== null && newSale >= newPrice) newSale = null;
      }
      if (newPrice === p.price && newSale === p.salePrice) continue;
      await logPriceChange({
        itemId: p.itemId,
        newPrice,
        newSalePrice: newSale,
        source: "bulk",
      });
      await prisma.product.update({
        where: { itemId: p.itemId },
        data: { price: newPrice, salePrice: newSale },
      });
      count++;
    }
    // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
    revalidatePath("/tienda");
    revalidatePath("/");
    return { ok: true, count };
  } catch (e) {
    return { error: `Error al actualizar: ${(e as Error).message}` };
  }
}

async function bulkAdjustPrice__(
  itemIds: string[],
  mode: "set" | "pct",
  value: number,
): Promise<{ ok?: true; error?: string; count?: number }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  // Esta pantalla todavia escribe sobre el articulo y no sobre el local.
  // Ver src/lib/precios-sucursal.ts.
  const noPorAhora = await todaviaNoPorSucursal("Cambiar precios en lote");
  if (noPorAhora) return { error: noPorAhora };
  if (!itemIds.length) return { error: "Ningún producto seleccionado" };
  return applyPriceWhere({ itemId: { in: itemIds } }, mode, value);
}

// Igual que bulkAdjustPrice pero aplica a TODOS los que coinciden con el filtro.
async function bulkAdjustPriceAll__(
  filter: ProductFilter,
  mode: "set" | "pct",
  value: number,
  excluir: string[] = [],
): Promise<{ ok?: true; error?: string; count?: number }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  // Esta pantalla todavia escribe sobre el articulo y no sobre el local.
  // Ver src/lib/precios-sucursal.ts.
  const noPorAhora = await todaviaNoPorSucursal("Cambiar precios en lote");
  if (noPorAhora) return { error: noPorAhora };
  return applyPriceWhere(buildProductWhere(filter, excluir), mode, value);
}

// --- Galeria de imagenes del producto (hasta MAX por producto) ---
// Sincroniza Product.imageUrl con la imagen principal (position mas baja).
// El ?v invalida la cache del navegador en cada cambio.
async function syncMainImageUrl(itemId: string, productId: string) {
  const main = await prisma.productImage.findFirst({
    where: { productId },
    orderBy: { position: "asc" },
    select: { id: true },
  });
  await prisma.product.update({
    where: { itemId },
    data: {
      imageUrl: main
        ? rutaFoto(itemId, Date.now())
        : null,
    },
  });
}

async function revalidateProduct(itemId: string) {
  // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
  revalidatePath(rutaAdminProducto(itemId));
  revalidatePath("/tienda");
  revalidatePath(rutaProducto(itemId));
  revalidatePath("/");
}

// Sube una o varias imagenes a un producto. Acepta archivos bajo la clave
// "image" (una) o "images" (varias). Las agrega al final de la galeria.
async function uploadProductImage__(
  itemId: string,
  formData: FormData,
): Promise<UpdateResult & { imageUrl?: string; count?: number }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };

  const raw = [...formData.getAll("images"), ...formData.getAll("image")];
  const files = raw.filter(
    (f): f is File => f instanceof File && f.size > 0,
  );
  if (files.length === 0) return { error: "No se recibió ninguna imagen" };

  for (const f of files) {
    if (f.size > 10 * 1024 * 1024)
      return { error: `"${f.name}" supera los 10 MB` };
    if (!f.type.startsWith("image/"))
      return { error: `"${f.name}" no es una imagen` };
  }

  try {
    const product = await prisma.product.findUnique({
      where: { itemId },
      select: { id: true },
    });
    if (!product) return { error: "Producto no encontrado" };

    const existing = await prisma.productImage.count({
      where: { productId: product.id },
    });
    const room = MAX_PRODUCT_IMAGES - existing;
    if (room <= 0)
      return {
        error: `El producto ya tiene el máximo de ${MAX_PRODUCT_IMAGES} fotos. Borrá alguna para agregar más.`,
      };

    const toAdd = files.slice(0, room);
    let pos = existing;
    for (const f of toAdd) {
      const raw = Buffer.from(await f.arrayBuffer());
      const { data, contentType } = await processProductImage(raw);
      await prisma.productImage.create({
        data: {
          productId: product.id,
          data,
          contentType,
          position: pos++,
        },
      });
    }

    await syncMainImageUrl(itemId, product.id);
    await revalidateProduct(itemId);

    const imageUrl = rutaFoto(itemId, Date.now());
    return { ok: true, imageUrl, count: toAdd.length };
  } catch (e) {
    return { error: `No se pudo guardar: ${(e as Error).message}` };
  }
}

/** Cambia UNA foto por otra version de si misma (la misma sin fondo), en el
 *  mismo lugar de la galeria. Damian, 17/11/2026: "hay alguna forma de volver
 *  a editar la foto una vez cargada?". Va con id nuevo y no pisando la
 *  vieja: la direccion de cada foto queda guardada un año en los
 *  navegadores, y con el mismo id se seguiria viendo la de antes. */
async function reemplazarImagen__(
  imageId: string,
  itemId: string,
  formData: FormData,
): Promise<UpdateResult & { id?: string }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  const f = formData.get("image");
  if (!(f instanceof File) || f.size === 0) return { error: "No se recibió la imagen" };
  if (f.size > 10 * 1024 * 1024) return { error: "La imagen supera los 10 MB" };
  if (!f.type.startsWith("image/")) return { error: "No es una imagen" };
  try {
    const product = await prisma.product.findUnique({ where: { itemId }, select: { id: true } });
    if (!product) return { error: "Producto no encontrado" };
    const vieja = await prisma.productImage.findFirst({
      where: { id: imageId, productId: product.id },
      select: { position: true },
    });
    if (!vieja) return { error: "Esa foto ya no está" };
    const { data, contentType } = await processProductImage(Buffer.from(await f.arrayBuffer()));
    const nueva = await prisma.$transaction(async (tx) => {
      await tx.productImage.delete({ where: { id: imageId } });
      return tx.productImage.create({
        data: { productId: product.id, data, contentType, position: vieja.position },
        select: { id: true },
      });
    });
    await syncMainImageUrl(itemId, product.id);
    await revalidateProduct(itemId);
    return { ok: true, id: nueva.id };
  } catch (e) {
    return { error: `No se pudo guardar: ${(e as Error).message}` };
  }
}

// Lista las imagenes (solo ids + posicion) para armar la galeria en el admin.
async function listProductImages__(
  itemId: string,
): Promise<{ ok: boolean; images?: ProductImageInfo[]; error?: string }> {
  const session = await sesionDe("productos");
  if (!session) return { ok: false, error: "No autorizado" };
  const product = await prisma.product.findUnique({
    where: { itemId },
    select: { id: true },
  });
  if (!product) return { ok: false, error: "Producto no encontrado" };
  const images = await prisma.productImage.findMany({
    where: { productId: product.id },
    orderBy: { position: "asc" },
    select: { id: true, position: true },
  });
  return { ok: true, images };
}

// Borra UNA imagen de la galeria.
async function deleteProductImageById__(
  imageId: string,
  itemId: string,
): Promise<UpdateResult> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  try {
    const product = await prisma.product.findUnique({
      where: { itemId },
      select: { id: true },
    });
    if (!product) return { error: "Producto no encontrado" };

    await prisma.productImage
      .delete({ where: { id: imageId } })
      .catch(() => {});

    // Renumerar las restantes 0..n
    const rest = await prisma.productImage.findMany({
      where: { productId: product.id },
      orderBy: { position: "asc" },
      select: { id: true },
    });
    for (let i = 0; i < rest.length; i++) {
      await prisma.productImage.update({
        where: { id: rest[i].id },
        data: { position: i },
      });
    }

    await syncMainImageUrl(itemId, product.id);
    await revalidateProduct(itemId);
    return { ok: true };
  } catch (e) {
    return { error: `No se pudo eliminar: ${(e as Error).message}` };
  }
}

// Reordena toda la galeria segun el orden de ids recibido.
async function reorderProductImages__(
  itemId: string,
  orderedIds: string[],
): Promise<UpdateResult> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  try {
    const product = await prisma.product.findUnique({
      where: { itemId },
      select: { id: true },
    });
    if (!product) return { error: "Producto no encontrado" };

    // Solo reordenamos ids que realmente pertenecen al producto
    const owned = await prisma.productImage.findMany({
      where: { productId: product.id },
      select: { id: true },
    });
    const ownedSet = new Set(owned.map((o) => o.id));
    const finalOrder = orderedIds.filter((id) => ownedSet.has(id));
    // por si quedó alguno afuera, lo agregamos al final
    for (const o of owned) if (!finalOrder.includes(o.id)) finalOrder.push(o.id);

    for (let i = 0; i < finalOrder.length; i++) {
      await prisma.productImage.update({
        where: { id: finalOrder[i] },
        data: { position: i },
      });
    }

    await syncMainImageUrl(itemId, product.id);
    await revalidateProduct(itemId);
    return { ok: true };
  } catch (e) {
    return { error: `No se pudo reordenar: ${(e as Error).message}` };
  }
}

// Marca una imagen como principal (la mueve al frente de la galeria).
async function setMainProductImage__(
  imageId: string,
  itemId: string,
): Promise<UpdateResult> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  try {
    const product = await prisma.product.findUnique({
      where: { itemId },
      select: { id: true },
    });
    if (!product) return { error: "Producto no encontrado" };

    const all = await prisma.productImage.findMany({
      where: { productId: product.id },
      orderBy: { position: "asc" },
      select: { id: true },
    });
    const reordered = [
      imageId,
      ...all.map((a) => a.id).filter((id) => id !== imageId),
    ];
    for (let i = 0; i < reordered.length; i++) {
      await prisma.productImage.update({
        where: { id: reordered[i] },
        data: { position: i },
      });
    }

    await syncMainImageUrl(itemId, product.id);
    await revalidateProduct(itemId);
    return { ok: true };
  } catch (e) {
    return { error: `No se pudo actualizar: ${(e as Error).message}` };
  }
}

// Quita TODAS las fotos del producto.
async function removeProductImage__(itemId: string): Promise<UpdateResult> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  try {
    const product = await prisma.product.findUnique({
      where: { itemId },
      select: { id: true },
    });
    if (!product) return { error: "Producto no encontrado" };

    await prisma.productImage.deleteMany({
      where: { productId: product.id },
    });
    await prisma.product.update({
      where: { itemId },
      data: { imageUrl: null },
    });
    await revalidateProduct(itemId);
    return { ok: true };
  } catch (e) {
    return { error: `No se pudo eliminar: ${(e as Error).message}` };
  }
}

// Etiqueta la marca leyendola del titulo. Es para ponerse al dia con lo que
// ya esta cargado: por defecto solo toca lo que no tiene marca, asi lo que el
// admin corrigio a mano no se pisa. Con sobrescribir=true vuelve a pasar por
// todos (sirve si se agrega una marca nueva al catalogo).
async function asignarMarcasAuto__(
  sobrescribir = false,
): Promise<{ ok?: true; error?: string; etiquetados?: number; sinMarca?: number }> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  try {
    const productos = await prisma.product.findMany({
      where: {
        itemId: { not: "__RESET_PRICES_MARKER__" },
        ...(sobrescribir ? {} : { brand: null }),
      },
      select: { id: true, title: true },
    });

    // Agrupamos por marca y hacemos un updateMany por cada una: 20 consultas
    // en vez de una por producto.
    const marcas = await getMarcas();
    const porMarca = new Map<string, string[]>();
    let sinMarca = 0;
    for (const p of productos) {
      const marca = detectarMarca(p.title, marcas);
      if (!marca) {
        sinMarca++;
        continue;
      }
      const lista = porMarca.get(marca);
      if (lista) lista.push(p.id);
      else porMarca.set(marca, [p.id]);
    }

    let etiquetados = 0;
    for (const [marca, ids] of porMarca) {
      const r = await prisma.product.updateMany({
        where: { id: { in: ids } },
        data: { brand: marca },
      });
      etiquetados += r.count;
    }

    // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
    revalidatePath("/tienda");
    return { ok: true, etiquetados, sinMarca };
  } catch (e) {
    return { error: `Error: ${(e as Error).message}` };
  }
}

// Marca de a uno, desde la tabla o la ficha. Cadena vacia la saca.
async function setProductBrand__(
  itemId: string,
  brand: string,
): Promise<UpdateResult> {
  const session = await sesionDe("productos");
  if (!session) return { error: "No autorizado" };
  const limpio = brand.trim();
  if (limpio && !(await marcaValidaDB(limpio)))
    return { error: "Marca desconocida" };
  const bloqueado = await assertUnlocked(itemId);
  if (bloqueado) return { error: bloqueado };
  try {
    await prisma.product.update({
      where: { itemId },
      data: { brand: limpio || null },
    });
    // El panel lee los precios de la tabla de la sucursal, asi que despues
  // de tocar el articulo hay que dejar esa fila igual o el panel mostraria
  // el precio viejo. Ver src/lib/espejo-sucursal.ts.
  await sincronizarSucursalPrincipal();
  revalidatePath("/admin/productos");
    revalidatePath(rutaProducto(itemId));
    return { ok: true };
  } catch (e) {
    return { error: `Error: ${(e as Error).message}` };
  }
}

// ---- Registro de actividad (src/lib/actividad.ts): cada accion, si sale
// bien, queda anotada con el usuario que la hizo. Damian, 19/11/2026:
// "quiero que cada modificacion ... quede asentado con el usuario que toco".
export async function createProduct(...a: Parameters<typeof createProduct__>): ReturnType<typeof createProduct__> {
  return conRegistro("createProduct", a, () => createProduct__(...a));
}
export async function updateProduct(...a: Parameters<typeof updateProduct__>): ReturnType<typeof updateProduct__> {
  return conRegistro("updateProduct", a, () => updateProduct__(...a));
}
export async function quickUpdate(...a: Parameters<typeof quickUpdate__>): ReturnType<typeof quickUpdate__> {
  return conRegistro("quickUpdate", a, () => quickUpdate__(...a));
}
export async function addHistoricalPrice(...a: Parameters<typeof addHistoricalPrice__>): ReturnType<typeof addHistoricalPrice__> {
  return conRegistro("addHistoricalPrice", a, () => addHistoricalPrice__(...a));
}
export async function deleteHistoryEntry(...a: Parameters<typeof deleteHistoryEntry__>): ReturnType<typeof deleteHistoryEntry__> {
  return conRegistro("deleteHistoryEntry", a, () => deleteHistoryEntry__(...a));
}
export async function bulkUpdate(...a: Parameters<typeof bulkUpdate__>): ReturnType<typeof bulkUpdate__> {
  return conRegistro("bulkUpdate", a, () => bulkUpdate__(...a));
}
export async function bulkUpdateAll(...a: Parameters<typeof bulkUpdateAll__>): ReturnType<typeof bulkUpdateAll__> {
  return conRegistro("bulkUpdateAll", a, () => bulkUpdateAll__(...a));
}
export async function redactarDescripcionIA(...a: Parameters<typeof redactarDescripcionIA__>): ReturnType<typeof redactarDescripcionIA__> {
  return conRegistro("redactarDescripcionIA", a, () => redactarDescripcionIA__(...a));
}
export async function previewRestore(...a: Parameters<typeof previewRestore__>): ReturnType<typeof previewRestore__> {
  return conRegistro("previewRestore", a, () => previewRestore__(...a));
}
export async function restoreMissingProducts(...a: Parameters<typeof restoreMissingProducts__>): ReturnType<typeof restoreMissingProducts__> {
  return conRegistro("restoreMissingProducts", a, () => restoreMissingProducts__(...a));
}
export async function restoreFromBackup(...a: Parameters<typeof restoreFromBackup__>): ReturnType<typeof restoreFromBackup__> {
  return conRegistro("restoreFromBackup", a, () => restoreFromBackup__(...a));
}
export async function duplicateProduct(...a: Parameters<typeof duplicateProduct__>): ReturnType<typeof duplicateProduct__> {
  return conRegistro("duplicateProduct", a, () => duplicateProduct__(...a));
}
export async function setProductLocked(...a: Parameters<typeof setProductLocked__>): ReturnType<typeof setProductLocked__> {
  return conRegistro("setProductLocked", a, () => setProductLocked__(...a));
}
export async function bulkSetLocked(...a: Parameters<typeof bulkSetLocked__>): ReturnType<typeof bulkSetLocked__> {
  return conRegistro("bulkSetLocked", a, () => bulkSetLocked__(...a));
}
export async function bulkSetLockedAll(...a: Parameters<typeof bulkSetLockedAll__>): ReturnType<typeof bulkSetLockedAll__> {
  return conRegistro("bulkSetLockedAll", a, () => bulkSetLockedAll__(...a));
}
export async function deleteProduct(...a: Parameters<typeof deleteProduct__>): ReturnType<typeof deleteProduct__> {
  return conRegistro("deleteProduct", a, () => deleteProduct__(...a));
}
export async function bulkDelete(...a: Parameters<typeof bulkDelete__>): ReturnType<typeof bulkDelete__> {
  return conRegistro("bulkDelete", a, () => bulkDelete__(...a));
}
export async function bulkDeleteAll(...a: Parameters<typeof bulkDeleteAll__>): ReturnType<typeof bulkDeleteAll__> {
  return conRegistro("bulkDeleteAll", a, () => bulkDeleteAll__(...a));
}
export async function bulkSetStock(...a: Parameters<typeof bulkSetStock__>): ReturnType<typeof bulkSetStock__> {
  return conRegistro("bulkSetStock", a, () => bulkSetStock__(...a));
}
export async function bulkSetStockAll(...a: Parameters<typeof bulkSetStockAll__>): ReturnType<typeof bulkSetStockAll__> {
  return conRegistro("bulkSetStockAll", a, () => bulkSetStockAll__(...a));
}
export async function bulkAdjustPrice(...a: Parameters<typeof bulkAdjustPrice__>): ReturnType<typeof bulkAdjustPrice__> {
  return conRegistro("bulkAdjustPrice", a, () => bulkAdjustPrice__(...a));
}
export async function bulkAdjustPriceAll(...a: Parameters<typeof bulkAdjustPriceAll__>): ReturnType<typeof bulkAdjustPriceAll__> {
  return conRegistro("bulkAdjustPriceAll", a, () => bulkAdjustPriceAll__(...a));
}
export async function uploadProductImage(...a: Parameters<typeof uploadProductImage__>): ReturnType<typeof uploadProductImage__> {
  return conRegistro("uploadProductImage", a, () => uploadProductImage__(...a));
}
export async function reemplazarImagen(...a: Parameters<typeof reemplazarImagen__>): ReturnType<typeof reemplazarImagen__> {
  return conRegistro("reemplazarImagen", a, () => reemplazarImagen__(...a));
}
export async function listProductImages(...a: Parameters<typeof listProductImages__>): ReturnType<typeof listProductImages__> {
  return conRegistro("listProductImages", a, () => listProductImages__(...a));
}
export async function deleteProductImageById(...a: Parameters<typeof deleteProductImageById__>): ReturnType<typeof deleteProductImageById__> {
  return conRegistro("deleteProductImageById", a, () => deleteProductImageById__(...a));
}
export async function reorderProductImages(...a: Parameters<typeof reorderProductImages__>): ReturnType<typeof reorderProductImages__> {
  return conRegistro("reorderProductImages", a, () => reorderProductImages__(...a));
}
export async function setMainProductImage(...a: Parameters<typeof setMainProductImage__>): ReturnType<typeof setMainProductImage__> {
  return conRegistro("setMainProductImage", a, () => setMainProductImage__(...a));
}
export async function removeProductImage(...a: Parameters<typeof removeProductImage__>): ReturnType<typeof removeProductImage__> {
  return conRegistro("removeProductImage", a, () => removeProductImage__(...a));
}
export async function asignarMarcasAuto(...a: Parameters<typeof asignarMarcasAuto__>): ReturnType<typeof asignarMarcasAuto__> {
  return conRegistro("asignarMarcasAuto", a, () => asignarMarcasAuto__(...a));
}
export async function setProductBrand(...a: Parameters<typeof setProductBrand__>): ReturnType<typeof setProductBrand__> {
  return conRegistro("setProductBrand", a, () => setProductBrand__(...a));
}

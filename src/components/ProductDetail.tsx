"use client";

import { rutaProducto } from "@/lib/rutas-producto";
import { nombreRubro } from "@/lib/rubros";
import Link from "next/link";
import { etiquetasDe, TONOS_ETIQUETA, opcionesDe } from "@/lib/etiquetas";
import Image from "next/image";
import { useState, useEffect, useCallback } from "react";
import { nombreMarca } from "@/lib/marcas";
import {
  ArrowLeft,
  ShoppingCart,
  Zap,
  Truck,
  Store,
  Shield,
  MessageCircle,
  Check,
  Minus,
  Plus,
  ZoomIn,
  ImageIcon,
  Tag,
  X,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { useCart, prepararCompraDirecta, CHECKOUT_DIRECTO } from "@/lib/cart";
import { gaVerProducto } from "@/lib/ga";
import { PrecioSinImpuestos } from "@/components/PrecioSinImpuestos";
import { formatPrice } from "@/lib/order";
import { WhatsAppLink } from "@/components/WhatsAppLink";
import { parseShipping } from "@/lib/shipping";
import { ShareButton } from "@/components/ShareButton";
import { CopiarCodigo } from "@/components/CopiarCodigo";
import { CompartirProducto } from "@/components/CompartirProducto";
import { UltimoEnStock } from "@/components/UltimoEnStock";
import { precioVitrina, precioCuotas, descuentoContadoPct } from "@/lib/precios";
import { useRouter } from "next/navigation";

type Product = {
  itemId: string;
  title: string;
  description?: string | null;
  price: number;
  salePrice: number | null;
  /** El % de IVA que lleva el precio adentro. */
  iva: number;
  stock: number;
  condition: string | null;
  status: string | null;
  category: string;
  brand?: string | null;
  /** Nombre ya resuelto en el server: puede ser una marca cargada desde el panel. */
  brandName?: string | null;
  imageUrl: string | null;
  imageIds?: string[];
  shippingType?: string | null;
};


const linkWa = (numero: string, mensaje: string) =>
  `https://api.whatsapp.com/send?phone=${numero}&text=${encodeURIComponent(mensaje)}`;

export function ProductDetail({
  product,
  related,
  bestSellers = [],
  comisionUnPago = 10,
  planes = [],
  whatsappSucursal,
  entrega,
}: {
  product: Product;
  related: Product[];
  bestSellers?: Product[];
  comisionUnPago?: number;
  /** WhatsApp de la sucursal por la que se esta comprando. Viaja como
   *  texto y no como funcion: una funcion no cruza del servidor al
   *  navegador. */
  whatsappSucursal: string;
  // Planes de cuotas con su recargo ya calculado
  planes?: Array<{ cuotas: number; recargoPct: number }>;
  /** Los botones de retiro y envio del local que vende (src/lib/entrega.ts).
   *  Antes estaban escritos los de Traslasierra. */
  entrega?: {
    retiroTitulo: string;
    retiroDesc: string;
    envioTitulo: string;
    envioDesc: string;
  };
}) {
  const { add } = useCart();
  const router = useRouter();
  const [qty, setQty] = useState(1);
  // Variante a elegir antes de comprar (hoy: el tipo de gas).
  const opciones = opcionesDe(product.title);
  const [opcion, setOpcion] = useState<string | null>(null);
  const [faltaOpcion, setFaltaOpcion] = useState(false);
  const chapitas = etiquetasDe(product.title).filter(
    (e) => !(opciones && e.tono === "gas"),
  );
  const [added, setAdded] = useState(false);
  const [activeImg, setActiveImg] = useState(0);
  const [zoom, setZoom] = useState(false);

  // En la base guardamos el precio de CONTADO. La vitrina muestra el de
  // 1 pago (incluye comisión), y el contado queda como descuento.
  const contado = product.salePrice ?? product.price;
  const effectivePrice = precioVitrina(contado, comisionUnPago);
  const listaVitrina = precioVitrina(product.price, comisionUnPago);
  const dctoPct = descuentoContadoPct(effectivePrice, contado);
  // El plan de mas cuotas es el que se promociona
  const planMax = planes.length ? planes[planes.length - 1] : null;
  const cuotasMax = planMax?.cuotas ?? 0;
  const totalPlanMax = planMax
    ? precioCuotas(contado, planMax.recargoPct)
    : contado;
  const valorCuotaMax = planMax
    ? Math.round(totalPlanMax / planMax.cuotas)
    : 0;
  const hasDiscount = product.salePrice && product.salePrice < product.price;
  const discount = hasDiscount
    ? Math.round(((product.price - product.salePrice!) / product.price) * 100)
    : 0;

  // Galeria: si hay imagenes cargadas usamos sus ids; sino la generica.
  const gallery =
    product.imageIds && product.imageIds.length > 0
      ? product.imageIds.map((id) => `/api/productos/img/${id}`)
      : [product.imageUrl || `/categories/${product.category}.jpg`];
  const mainImg = gallery[Math.min(activeImg, gallery.length - 1)];
  const shippingList = parseShipping(product.shippingType);
  // Algunas descripciones (las de los combos importados) ya terminan diciendo
  // "Fotos a modo ilustrativo". El aviso de abajo lo dice mejor, asi que no lo
  // repetimos dos veces en el mismo bloque.
  const descripcionLimpia = (product.description ?? "")
    .replace(/\n*\s*(las\s+)?fotos\s+(son\s+)?a\s+modo\s+ilustrativo\.?\s*$/i, "")
    .trim();

  const outOfStock = product.stock <= 0;

  const prevImg = useCallback(
    () => setActiveImg((i) => (i - 1 + gallery.length) % gallery.length),
    [gallery.length],
  );
  const nextImg = useCallback(
    () => setActiveImg((i) => (i + 1) % gallery.length),
    [gallery.length],
  );

  // view_item: la primera pata del embudo. Sin esto no se sabe cuantos
  // miran un producto contra cuantos lo agregan.
  useEffect(() => {
    gaVerProducto({
      itemId: product.itemId,
      title: product.title,
      price: effectivePrice,
      category: product.category,
      brand: product.brandName ?? product.brand ?? undefined,
    });
  }, [product.itemId, product.title, product.category, product.brandName, product.brand, effectivePrice]);

  // Visitas para el panel. Van aparte de Analytics porque el admin las
  // quiere ver en su propia tabla, al lado del stock y el precio.
  //
  // Una por sesion y por producto: si cuenta cada render, un refresh o
  // volver con el boton atras inflan el numero y deja de servir para
  // comparar productos entre si.
  useEffect(() => {
    const clave = `conesa:visto:${product.itemId}`;
    try {
      if (sessionStorage.getItem(clave)) return;
      sessionStorage.setItem(clave, "1");
    } catch {
      // Sin sessionStorage preferimos no contar antes que contar de mas
      return;
    }
    fetch(`/api/productos/${encodeURIComponent(product.itemId)}/visita`, {
      method: "POST",
      keepalive: true,
    }).catch(() => {
      /* un contador que falla no es motivo para molestar a nadie */
    });
  }, [product.itemId]);

  // Teclado en el zoom: Esc cierra, flechas pasan fotos.
  useEffect(() => {
    if (!zoom) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setZoom(false);
      else if (e.key === "ArrowLeft") prevImg();
      else if (e.key === "ArrowRight") nextImg();
    }
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [zoom, prevImg, nextImg]);

  /** Si el producto pide elegir algo, no se puede agregar sin elegirlo:
   *  un pedido sin el tipo de gas no se puede preparar. */
  const alCarrito = () => {
    if (opciones && !opcion) {
      setFaltaOpcion(true);
      return false;
    }
    add(
      {
        itemId: product.itemId,
        title: product.title,
        price: effectivePrice,
        category: product.category,
        opcion,
      },
      qty,
    );
    return true;
  };

  const handleAdd = () => {
    if (!alCarrito()) return;
    setAdded(true);
    setTimeout(() => setAdded(false), 2000);
  };

  // "Comprar ahora" paga SOLO este producto (con la cantidad y la opcion
  // elegidas) y no toca el carrito, como en Mercado Libre. Antes lo sumaba
  // al carrito y mandaba a pagar todo junto (src/lib/cart.ts).
  const handleBuyNow = () => {
    if (opciones && !opcion) {
      setFaltaOpcion(true);
      return;
    }
    prepararCompraDirecta(
      {
        itemId: product.itemId,
        title: product.title,
        price: effectivePrice,
        category: product.category,
        opcion,
      },
      qty,
    );
    router.push(CHECKOUT_DIRECTO);
  };

  return (
    <main className="min-h-screen bg-[var(--surface)] px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-6xl">
        <Link
          href="/tienda"
          className="inline-flex items-center gap-2 text-sm font-medium text-[var(--muted)] hover:text-[var(--brand-red)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Volver al catálogo
        </Link>

        <div className="mt-6 grid gap-6 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-[var(--border)] sm:p-8 lg:grid-cols-[1.1fr_1fr]">
          {/* FOTO + GALERIA */}
          <div>
            <div
              onClick={() => setZoom(true)}
              className="relative aspect-square cursor-zoom-in overflow-hidden rounded-xl bg-white"
            >
              <Image
                key={mainImg}
                src={mainImg}
                alt={product.title}
                fill
                sizes="(max-width: 1024px) 100vw, 50vw"
                className="object-contain p-3"
                unoptimized={mainImg.startsWith("/api/")}
                priority
              />
              <span className="pointer-events-none absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-sm">
                <ZoomIn className="h-3.5 w-3.5" />
                Ampliar
              </span>
              {hasDiscount && (
                <span className="absolute right-4 top-4 inline-flex items-center rounded-full bg-[var(--brand-red)] px-3 py-1.5 font-display text-xs font-black uppercase tracking-wider text-white shadow-lg">
                  -{discount}%
                </span>
              )}
            </div>

            {gallery.length > 1 && (
              <div className="mt-3 grid grid-cols-5 gap-2">
                {gallery.map((src, i) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setActiveImg(i)}
                    className={`relative aspect-square overflow-hidden rounded-lg border-2 transition-colors ${
                      i === activeImg
                        ? "border-[var(--brand-red)]"
                        : "border-[var(--border)] hover:border-[var(--brand-red)]/50"
                    }`}
                  >
                    <Image
                      src={src}
                      alt={`${product.title} foto ${i + 1}`}
                      fill
                      sizes="80px"
                      unoptimized={src.startsWith("/api/")}
                      className="bg-white object-contain p-0.5"
                    />
                  </button>
                ))}
              </div>
            )}

          </div>

          {/* INFO */}
          <div className="flex flex-col">
            <div className="flex items-start justify-between gap-3">
              {/* V.0.11.263: el boton copia solo el codigo, y con un clic el
                  codigo queda seleccionado entero. */}
              <span className="flex flex-wrap items-center text-xs text-[var(--muted)]">
                {product.condition || "Nuevo"} · ID&nbsp;<span className="select-all">{product.itemId}</span>
                <CopiarCodigo codigo={product.itemId} />
              </span>
              {/* Compartir tambien arriba: en mobile el de abajo queda lejos */}
              <ShareButton
                titulo={product.title}
                texto={`Mira esto en Sanitarios Conesa: ${product.title}`}
                className="shrink-0 !px-3 !py-1.5 !text-[10px]"
              />
            </div>
            {/* La categoria va arriba del titulo y no encima de la foto: ahi
                tapaba el producto (Damian, 16/11/2026). */}
            <span className="mt-3 block font-display text-[11px] font-bold uppercase tracking-[0.18em] text-[var(--muted)]">
              {nombreRubro(product.category)}
            </span>
            <h1 className="uppercase mt-1 font-display text-2xl font-black leading-tight tracking-tight text-foreground sm:text-3xl">
              {product.title}
            </h1>
            {/* Si hay selector mas abajo, las chapitas de gas sobran:
                diria dos veces lo mismo. Quedan las informativas. */}
            {chapitas.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {chapitas.map((e) => (
                  <span
                    key={e.texto}
                    className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-bold ${TONOS_ETIQUETA[e.tono]}`}
                  >
                    {e.texto}
                  </span>
                ))}
              </div>
            )}
            {product.brand && (
              <Link
                href={`/tienda?marca=${product.brand}`}
                className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-white px-3 py-1 font-display text-[11px] font-bold uppercase tracking-wider text-[var(--muted)] transition-colors hover:border-[var(--brand-red)] hover:text-[var(--brand-red)]"
              >
                <Tag className="h-3 w-3" />
                {product.brandName || nombreMarca(product.brand)}
              </Link>
            )}

            <div className="mt-6">
              {hasDiscount && (
                <div className="flex items-center gap-2">
                  <div className="text-sm text-[var(--muted)] line-through">
                    {formatPrice(listaVitrina)}
                  </div>
                  <span className="inline-flex items-center rounded-full bg-[var(--brand-red)] px-2 py-0.5 font-display text-[11px] font-black uppercase tracking-wider text-white animate-price-flash">
                    -{discount}%
                  </span>
                </div>
              )}
              <div
                className={`font-display text-4xl font-black sm:text-5xl ${
                  hasDiscount
                    ? "text-emerald-600 animate-price-flash"
                    : "text-foreground"
                }`}
              >
                {formatPrice(effectivePrice)}
              </div>
              {/* Aclarar a qué corresponde el precio grande, pegado a él */}
              <div className="mt-1 text-sm font-semibold text-[var(--muted)]">
                Débito o tarjeta en 1 pago
              </div>
              <PrecioSinImpuestos precio={effectivePrice} iva={product.iva} className="text-xs" />
              {hasDiscount && (
                <div className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-display text-xs font-black uppercase tracking-wider text-emerald-800">
                  Ahorrás {formatPrice(listaVitrina - effectivePrice)}
                </div>
              )}
              {/* El contado es exactamente dctoPct% menos que la vitrina, así
                  que el cartel es literalmente cierto. */}
              <div className="mt-3 rounded-xl border-2 border-sky-300 bg-sky-50 p-3">
                <div className="inline-flex items-center rounded-full bg-sky-600 px-2.5 py-1 font-display text-[11px] font-black uppercase tracking-wider text-white">
                  {dctoPct}% OFF por transferencia
                </div>
                <div className="mt-1.5 font-display text-3xl font-black text-sky-700">
                  {formatPrice(contado)}
                </div>
                <PrecioSinImpuestos precio={contado} iva={product.iva} className="text-xs" />
              </div>
              {planMax && (
                <div className="mt-2 text-xs text-[var(--muted)]">
                  <span className="font-bold text-[#009EE3]">
                    Hasta {cuotasMax} cuotas de {formatPrice(valorCuotaMax)}
                  </span>{" "}
                  en cuotas fijas ({formatPrice(totalPlanMax)} total).
                </div>
              )}
              {planes.length > 1 && (
                <details className="mt-1.5">
                  <summary className="cursor-pointer text-xs font-bold text-[#009EE3] hover:underline">
                    Ver todos los planes de cuotas
                  </summary>
                  <div className="mt-2 space-y-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-xs">
                    {planes.map((pl) => {
                      const tot = precioCuotas(contado, pl.recargoPct);
                      return (
                        <div
                          key={pl.cuotas}
                          className="flex justify-between gap-4"
                        >
                          <span>
                            {pl.cuotas} cuotas de{" "}
                            <strong>
                              {formatPrice(Math.round(tot / pl.cuotas))}
                            </strong>
                          </span>
                          <span className="text-[var(--muted)]">
                            {formatPrice(tot)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </details>
              )}
            </div>

            {/* Stock */}
            <div className="mt-6 flex items-center gap-2 text-sm">
              {outOfStock ? (
                <span className="inline-flex items-center gap-2 rounded-full bg-red-100 px-3 py-1 font-display text-xs font-black uppercase tracking-wider text-red-700">
                  <span className="inline-flex h-2 w-2 rounded-full bg-red-500" />
                  Sin stock
                </span>
              ) : product.stock === 1 ? (
                // Queda una sola: que se note (src/components/UltimoEnStock.tsx).
                <div className="flex flex-wrap items-center gap-2">
                  <UltimoEnStock tamano="grande" />
                  <span className="text-sm font-semibold text-orange-700">Queda 1 sola unidad: llevala antes de que se agote.</span>
                </div>
              ) : (
                <>
                  <span className="inline-flex h-2 w-2 rounded-full bg-green-500" />
                  <span className="font-medium text-green-700">
                    Stock disponible
                  </span>
                </>
              )}
            </div>

            {outOfStock ? (
              /* SIN STOCK: no se puede comprar, solo consultar */
              <div className="mt-8">
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 text-center">
                  <p className="font-display text-sm font-black uppercase tracking-wider text-[var(--muted)]">
                    Producto sin stock por el momento
                  </p>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    Consultanos disponibilidad y tiempo de reposición.
                  </p>
                  <WhatsAppLink
                    href={linkWa(
                      whatsappSucursal,
                      `Hola! Quería consultar disponibilidad de: ${product.title} (ID ${product.itemId})`,
                    )}
                    origen="ficha-sin-stock"
                    producto={product.itemId}
                    className="mt-4 inline-flex items-center justify-center gap-2 rounded-full bg-[#25D366] px-6 py-3 font-display text-sm font-bold uppercase tracking-wider text-white transition-transform hover:scale-[1.02]"
                  >
                    <MessageCircle className="h-4 w-4" />
                    Consultar por WhatsApp
                  </WhatsAppLink>
                </div>
              </div>
            ) : (
              <>
                {/* Eleccion obligatoria (tipo de gas) */}
                {opciones && (
                  <div className="mt-6 rounded-2xl border border-[var(--border)] bg-white p-4">
                    <span className="font-display text-sm font-bold text-foreground">
                      {opciones.label}
                    </span>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {opciones.valores.map((v) => {
                        const elegida = opcion === v;
                        return (
                          <button
                            key={v}
                            type="button"
                            onClick={() => {
                              setOpcion(v);
                              setFaltaOpcion(false);
                            }}
                            aria-pressed={elegida}
                            className={`flex items-center justify-center gap-2 rounded-full border-2 px-4 py-3 text-sm font-bold transition-colors ${
                              elegida
                                ? "border-[var(--brand-red)] bg-[var(--brand-red)] text-white"
                                : "border-[var(--border)] bg-white text-foreground hover:border-[var(--brand-red)]"
                            }`}
                          >
                            {elegida && <Check className="h-4 w-4" />}
                            {v}
                          </button>
                        );
                      })}
                    </div>
                    <p
                      className={`mt-3 text-xs ${
                        faltaOpcion
                          ? "font-bold text-[var(--brand-red)]"
                          : "text-[var(--muted)]"
                      }`}
                    >
                      {faltaOpcion
                        ? "Elegí con qué gas lo vas a usar para seguir."
                        : "Es el mismo termotanque: lo preparamos con el inyector que elijas, sin costo."}
                    </p>
                  </div>
                )}

                {/* Cantidad */}
                <div className="mt-6 flex items-center gap-4">
                  <span className="text-sm font-medium text-foreground">
                    Cantidad:
                  </span>
                  <div className="inline-flex items-center rounded-full border border-[var(--border)] bg-white">
                    <button
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                      className="flex h-10 w-10 items-center justify-center text-foreground hover:text-[var(--brand-red)]"
                      aria-label="Restar"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="min-w-[2.5rem] text-center font-display font-bold">
                      {qty}
                    </span>
                    <button
                      onClick={() => setQty((q) => q + 1)}
                      className="flex h-10 w-10 items-center justify-center text-foreground hover:text-[var(--brand-red)]"
                      aria-label="Sumar"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* CTAs */}
                <div className="mt-8 grid gap-3 sm:grid-cols-2">
                  <button
                    onClick={handleBuyNow}
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--brand-red)] px-6 py-4 font-display text-base font-bold uppercase tracking-wider text-white transition-all hover:bg-[var(--brand-red-hover)] hover:scale-[1.02]"
                  >
                    <Zap className="h-5 w-5" />
                    Comprar ahora
                  </button>
                  <button
                    onClick={handleAdd}
                    className={`inline-flex items-center justify-center gap-2 rounded-full border-2 px-6 py-4 font-display text-base font-bold uppercase tracking-wider transition-all hover:scale-[1.02] ${
                      added
                        ? "border-green-500 bg-green-500 text-white"
                        : "border-[var(--brand-red)] bg-white text-[var(--brand-red)] hover:bg-[var(--brand-red)] hover:text-white"
                    }`}
                  >
                    {added ? (
                      <>
                        <Check className="h-5 w-5" />
                        Agregado
                      </>
                    ) : (
                      <>
                        <ShoppingCart className="h-5 w-5" />
                        Agregar al carrito
                      </>
                    )}
                  </button>
                </div>
              </>
            )}

            {/* WhatsApp alternativo */}
            <WhatsAppLink
              href={linkWa(
                whatsappSucursal,
                `Hola! Quería consultar por: ${product.title} (ID ${product.itemId})`,
              )}
              origen="ficha"
              producto={product.itemId}
              className="mt-3 inline-flex items-center justify-center gap-2 text-sm font-medium text-[var(--muted)] hover:text-[#25D366]"
            >
              <MessageCircle className="h-4 w-4" />
              O consultá por WhatsApp
            </WhatsAppLink>

            {/* Compartir con un amigo: WhatsApp y copiar link a la vista. */}
            <div className="mt-5">
              <CompartirProducto itemId={product.itemId} titulo={product.title} />
            </div>

            {/* Beneficios / Entrega (según el tipo de envío del producto) */}
            <div className="mt-8 grid gap-3 border-t border-[var(--border)] pt-6">
              {shippingList.includes("retiro") && (
                <Benefit
                  icon={Store}
                  title={entrega?.retiroTitulo ?? "Retiro en tienda"}
                  desc={entrega?.retiroDesc ?? "Sin costo"}
                />
              )}
              {shippingList.includes("envio") && (
                <Benefit
                  icon={Truck}
                  title={entrega?.envioTitulo ?? "Envío a domicilio"}
                  desc={entrega?.envioDesc ?? "Costo a coordinar por WhatsApp"}
                />
              )}
              <Benefit
                icon={Shield}
                title="Compra segura"
                desc="Pagás solo cuando confirmás"
              />
            </div>
          </div>
        </div>

        {/* DESCRIPCION
            Se muestra siempre, aunque el producto no tenga texto cargado: el
            aviso de que las fotos son ilustrativas tiene que estar en todas
            las publicaciones, no solo en las que alguien se sento a describir. */}
        <section className="mt-6 rounded-3xl border border-[var(--border)] bg-white p-6 shadow-sm sm:p-8">
          <h2 className="font-display text-xl font-black uppercase tracking-tight sm:text-2xl">
            Descripción
          </h2>
          {descripcionLimpia && (
            /* whitespace-pre-line respeta los saltos de linea que carga el
               admin, sin necesidad de HTML. */
            <div className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-foreground/90">
              {descripcionLimpia}
            </div>
          )}
          <div className="mt-5 flex gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <ImageIcon className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <p className="text-[13px] leading-snug text-amber-900">
              <strong className="font-bold">
                Las imágenes son a modo ilustrativo.
              </strong>{" "}
              El producto puede presentar diferencias de color, terminación o
              accesorios según el lote del fabricante. Ante cualquier duda,
              consultanos antes de comprar.
            </p>
          </div>
        </section>

        {/* RELACIONADOS */}
        {related.length > 0 && (
          <section className="mt-12">
            <h2 className="font-display text-2xl font-black uppercase tracking-tight sm:text-3xl">
              También te puede interesar
            </h2>
            <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
              {related.map((p) => (
                <RelatedCard key={p.itemId} p={p} comisionUnPago={comisionUnPago} />
              ))}
            </div>
          </section>
        )}

        {/* MAS VENDIDOS */}
        {bestSellers.length > 0 && (
          <section className="mt-12">
            <h2 className="font-display text-2xl font-black uppercase tracking-tight sm:text-3xl">
              Los más vendidos
            </h2>
            <p className="mt-1 text-sm text-[var(--muted)]">
              Lo que más sale de nuestro local.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
              {bestSellers.map((p) => (
                <RelatedCard key={p.itemId} p={p} comisionUnPago={comisionUnPago} />
              ))}
            </div>
          </section>
        )}
      </div>

      {/* LIGHTBOX / ZOOM */}
      {zoom && (
        <div
          onClick={() => setZoom(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm sm:p-10"
        >
          {/* Cerrar */}
          <button
            type="button"
            onClick={() => setZoom(false)}
            aria-label="Cerrar"
            className="absolute right-4 top-4 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25"
          >
            <X className="h-5 w-5" />
          </button>

          {/* Contador */}
          {gallery.length > 1 && (
            <div className="absolute left-1/2 top-5 z-10 -translate-x-1/2 rounded-full bg-white/15 px-3 py-1 text-sm font-bold text-white">
              {activeImg + 1} / {gallery.length}
            </div>
          )}

          {/* Flecha anterior */}
          {gallery.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                prevImg();
              }}
              aria-label="Foto anterior"
              className="absolute left-3 top-1/2 z-10 inline-flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/30 sm:left-6"
            >
              <ChevronLeft className="h-7 w-7" />
            </button>
          )}

          {/* Imagen (no cierra al tocarla) */}
          <div
            className="relative h-full max-h-[82vh] w-full max-w-4xl"
            onClick={(e) => e.stopPropagation()}
          >
            <Image
              key={mainImg}
              src={mainImg}
              alt={product.title}
              fill
              sizes="90vw"
              className="object-contain"
              unoptimized={mainImg.startsWith("/api/")}
            />
          </div>

          {/* Flecha siguiente */}
          {gallery.length > 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                nextImg();
              }}
              aria-label="Foto siguiente"
              className="absolute right-3 top-1/2 z-10 inline-flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/30 sm:right-6"
            >
              <ChevronRight className="h-7 w-7" />
            </button>
          )}

          {/* Miniaturas abajo */}
          {gallery.length > 1 && (
            <div
              className="absolute bottom-4 left-1/2 flex max-w-[92vw] -translate-x-1/2 gap-2 overflow-x-auto px-2"
              onClick={(e) => e.stopPropagation()}
            >
              {gallery.map((src, i) => (
                <button
                  key={src}
                  type="button"
                  onClick={() => setActiveImg(i)}
                  className={`relative h-12 w-12 shrink-0 overflow-hidden rounded-md border-2 bg-white ${
                    i === activeImg ? "border-white" : "border-white/30"
                  }`}
                  aria-label={`Foto ${i + 1}`}
                >
                  <Image
                    src={src}
                    alt=""
                    fill
                    sizes="48px"
                    unoptimized={src.startsWith("/api/")}
                    className="object-contain"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </main>
  );
}

function Benefit({
  icon: Icon,
  title,
  desc,
}: {
  icon: typeof Truck;
  title: string;
  desc: string;
}) {
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--surface)] text-[var(--brand-red)]">
        <Icon className="h-5 w-5" strokeWidth={1.8} />
      </div>
      <div>
        <div className="font-display text-sm font-bold">{title}</div>
        <div className="text-xs text-[var(--muted)]">{desc}</div>
      </div>
    </div>
  );
}

function RelatedCard({
  p,
  comisionUnPago,
}: {
  p: Product;
  comisionUnPago: number;
}) {
  // El mismo precio que muestra el catalogo: el de vitrina. Antes esta card
  // mostraba el contado, asi que el producto se veia mas barato aca que en
  // la tienda.
  const contado = p.salePrice ?? p.price;
  const precio = precioVitrina(contado, comisionUnPago);
  const { add } = useCart();
  const [added, setAdded] = useState(false);
  const sinStock = p.stock <= 0;

  function agregar(e: React.MouseEvent) {
    // Si el producto pide elegir algo (el tipo de gas), no se agrega de
    // una: dejamos que el Link siga a la ficha, que es donde se elige.
    if (opcionesDe(p.title)) return;
    e.preventDefault();
    e.stopPropagation();
    add({ itemId: p.itemId, title: p.title, price: precio, category: p.category });
    setAdded(true);
    setTimeout(() => setAdded(false), 1500);
  }

  return (
    <Link
      href={rutaProducto(p.itemId)}
      className="group flex flex-col overflow-hidden rounded-xl bg-white ring-1 ring-[var(--border)] transition-all hover:-translate-y-0.5 hover:shadow-md"
    >
      <div className="relative aspect-square bg-white">
        <Image
          src={p.imageUrl || `/categories/${p.category}.jpg`}
          alt={p.title}
          fill
          sizes="(max-width: 640px) 50vw, 25vw"
          unoptimized={!!p.imageUrl && p.imageUrl.startsWith("/api/")}
          className="object-contain p-2 transition-transform duration-500 group-hover:scale-105"
        />
      </div>
      <div className="flex flex-1 flex-col p-3">
        {/* "Ultimo en stock" abajo de la foto, no encima: la tapaba (Damian,
            19/11/2026: "eso se puede corregir para que no pise"). */}
        {p.stock === 1 && <UltimoEnStock className="mb-1.5 self-start" />}
        <h3 className="uppercase text-xs font-semibold leading-snug">{p.title}</h3>
        {/* mt-auto pega el precio y el boton al piso: asi se alinean entre cards */}
        <div className="mt-auto">
          <div className="mt-2 font-display text-base font-black text-foreground">
            {formatPrice(precio)}
            <PrecioSinImpuestos precio={precio} iva={p.iva} />
          </div>
          {sinStock ? (
            <span className="mt-2 flex w-full items-center justify-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 font-display text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
              Sin stock
            </span>
          ) : (
            <button
              type="button"
              onClick={agregar}
              className={`mt-2 flex w-full items-center justify-center gap-1.5 rounded-full px-3 py-1.5 font-display text-[10px] font-bold uppercase tracking-wider transition-colors ${
                added
                  ? "bg-green-500 text-white"
                  : "bg-[var(--brand-red)] text-white hover:bg-[var(--brand-red-hover)]"
              }`}
            >
              {added ? (
                <>
                  <Check className="h-3 w-3" />
                  Agregado
                </>
              ) : (
                <>
                  <ShoppingCart className="h-3 w-3" />
                  Agregar
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </Link>
  );
}

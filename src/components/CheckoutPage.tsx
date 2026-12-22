"use client";

import { rutaProducto } from "@/lib/rutas-producto";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Store,
  Truck,
  Check,
  AlertCircle,
  MessageCircle,
  CreditCard,
} from "lucide-react";
import { useCart, useCompraDirecta, lineaDe } from "@/lib/cart";
import { gaArrancarCheckout } from "@/lib/ga";
import { useCustomer, emptyCustomer } from "@/lib/customer";
import { revisarHorario, revisarQuienRecibe } from "@/lib/quien-recibe";
import { localidadesPorZona } from "@/lib/traslasierra";
import {
  envioDe,
  faltaParaEnvioGratis,
  type PreciosEnvio,
} from "@/lib/zona-envio";
import { formatPrice, cartTotal, buildOrderMessage, whatsappOrderLink } from "@/lib/order";
import { WhatsAppIcon } from "@/components/WhatsAppIcon";
import { createOrder } from "@/app/tienda/checkout/actions";

type Recargos = { unPago: number; cuotas: number; cuotasMax: number };
type Plan = { cuotas: number; recargoPct: number };

export function CheckoutPage({
  recargos = { unPago: 10, cuotas: 26, cuotasMax: 6 },
  mpDisponible = false,
  planes = [],
  // El WhatsApp de la sucursal por la que esta comprando. Llega del
  // servidor porque este componente corre en el navegador. Si fuera fijo,
  // un pedido de Buenos Aires le entraria al local de Cordoba.
  whatsappSucursal,
  // Donde se retira y que envia ESTE local. Tambien venian fijos con los
  // datos de Traslasierra: el que compraba desde Capital leia que tenia que
  // retirar en Villa Cura Brochero.
  retiroTitulo = "Retiro en tienda",
  retiroDesc,
  envioTitulo,
  envioDesc,
  modoEnvio = "mapa",
  envioGratisDesde = null,
  preciosEnvio = null,
}: {
  recargos?: Recargos;
  mpDisponible?: boolean;
  // Planes de cuotas con su recargo ya calculado
  planes?: Plan[];
  whatsappSucursal: string;
  /** Donde se retira en este local: "Rincón 43 · sin costo". */
  /** "Retiro en sucursal Buenos Aires" (src/lib/entrega.ts). */
  retiroTitulo?: string;
  retiroDesc: string;
  /** El titulo y el detalle del envio de este local. */
  envioTitulo: string;
  envioDesc: string;
  /** Como se elige a donde va el envio.
   *  "mapa": Buenos Aires. La zona sale del codigo postal (mapa de Mercado
   *  Envios Flex) y el envio se cobra junto con la compra; fuera del mapa no
   *  se envia (src/lib/zona-envio.ts).
   *  "valle": Traslasierra, con sus pueblos y "otra localidad a coordinar". */
  modoEnvio?: "mapa" | "valle";
  /** Desde cuanto (precio de lista) el envio es gratis. null = no hay. */
  envioGratisDesde?: number | null;
  /** Lo que cobra el envio cada zona. */
  preciosEnvio?: PreciosEnvio | null;
}) {
  const router = useRouter();
  // "Comprar" en una tarjeta o en la ficha trae UN producto aparte, sin
  // tocar el carrito (src/lib/cart.ts, useCompraDirecta). Si no vino de ahi,
  // se paga el carrito como siempre.
  const carrito = useCart();
  const directa = useCompraDirecta();
  const items = directa.activa ? directa.items : carrito.items;
  const clear = directa.activa ? directa.terminar : carrito.clear;
  const { customer, setCustomer, hydrated } = useCustomer();
  const { total: subtotal, hasUnpriced } = cartTotal(items);
  const enMapa = modoEnvio === "mapa" && !!preciosEnvio;

  // El carrito guarda el precio de lista (vitrina), asi que `subtotal` es
  // justo lo que se compara con el tope: lo que el cliente ve en el carrito.
  const tope = enMapa ? envioGratisDesde : null;
  const llegaAlTope = !!tope && !hasUnpriced && subtotal >= tope;
  const faltanParaGratis = hasUnpriced ? 0 : faltaParaEnvioGratis(subtotal, tope);
  // El envio de esta compra, segun el codigo postal. null mientras no haya
  // un codigo postal del mapa (o si retira).
  const envio =
    enMapa && preciosEnvio && customer.shipping === "envio" && !hasUnpriced
      ? envioDe({
          cp: customer.postalCode,
          totalLista: subtotal,
          tope,
          precios: preciosEnvio,
        })
      : null;
  const envioGratis = !!envio?.gratis;
  const cpCompleto = esCP(customer.postalCode);
  const fueraDelMapa = enMapa && customer.shipping === "envio" && cpCompleto && !envio;
  const precioMinimo = preciosEnvio
    ? Math.min(...Object.values(preciosEnvio))
    : null;

  // begin_checkout: una vez por visita al checkout, cuando ya hidrato el
  // carrito. Sin el no se puede saber cuantos arrancan y no terminan.
  const avisadoCheckout = useRef(false);
  useEffect(() => {
    if (avisadoCheckout.current || items.length === 0) return;
    avisadoCheckout.current = true;
    gaArrancarCheckout(
      items.map((i) => ({
        itemId: i.itemId,
        title: i.title,
        price: i.price,
        category: i.category,
        qty: i.qty,
      })),
    );
  }, [items]);
  // El envio se cobra junto con la compra (Buenos Aires). Fuera de Buenos
  // Aires, o si no hay codigo postal todavia, queda en 0.
  const shippingCost = envio ? envio.costo : 0;
  const [sent, setSent] = useState(false);
  const [orderNumber, setOrderNumber] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [payMethod, setPayMethod] = useState<"whatsapp" | "mp_1pago" | "mp_cuotas">(
    "whatsapp",
  );
  const esMp = payMethod === "mp_1pago" || payMethod === "mp_cuotas";
  // Plan de cuotas elegido (por defecto el de mas cuotas)
  const [planSel, setPlanSel] = useState<number>(
    planes.length ? planes[planes.length - 1].cuotas : 0,
  );
  const plan = planes.find((pl) => pl.cuotas === planSel) ?? null;

  // El carrito guarda el precio de VITRINA (contado + recargo de 1 pago).
  // Para volver al contado hay que DIVIDIR por (1 + recargo), no restar el
  // porcentaje: sacarle 8% a un precio que tiene 8% agregado no devuelve el
  // original.
  const totalContado = Math.round(subtotal / (1 + recargos.unPago / 100));
  const totalCuotas = plan
    ? Math.round(totalContado * (1 + plan.recargoPct / 100))
    : Math.round(totalContado * (1 + recargos.cuotas / 100));

  const total =
    payMethod === "mp_cuotas"
      ? totalCuotas + shippingCost
      : payMethod === "mp_1pago"
        ? subtotal + shippingCost
        : totalContado + shippingCost;

  const ahorroContado = subtotal - totalContado;
  const extraCuotas = totalCuotas - subtotal;
  // Porcentaje REAL de descuento sobre el precio mostrado. No es el mismo
  // número que el recargo: sacarle 11,11% a un precio que tiene 11,11%
  // agregado da 10%. Se calcula para que el cartel nunca mienta.
  const dctoRealPct =
    subtotal > 0 ? Math.round((ahorroContado / subtotal) * 100) : 0;

  useEffect(() => {
    if (hydrated && directa.listo && items.length === 0 && !sent) {
      router.replace("/tienda/carrito");
    }
  }, [hydrated, directa.listo, items.length, sent, router]);

  if (hydrated && directa.listo && items.length === 0 && !sent) {
    return null;
  }

  const validate = (): boolean => {
    const e: Record<string, string> = {};
    if (!customer.firstName.trim()) e.firstName = "Requerido";
    if (!customer.lastName.trim()) e.lastName = "Requerido";
    // Todos los datos son obligatorios, retire o se lo enviemos (Damian,
    // 16/11/2026: "todos los campos obligatorios"). Antes el DNI era opcional
    // para retirar; ahora va siempre: va en la factura y en el recibo.
    if (!customer.dni.trim()) e.dni = "Requerido";
    else if (!/^\d{7,8}$/.test(customer.dni.replace(/\D/g, "")))
      e.dni = "DNI inválido (7 u 8 dígitos)";
    if (!customer.email.trim()) e.email = "Requerido";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email))
      e.email = "Email inválido";
    if (!customer.phone.trim()) e.phone = "Requerido";
    if (customer.shipping === "envio" && enMapa) {
      if (!customer.locality.trim()) e.locality = "Escribí tu localidad o barrio";
    } else if (customer.shipping === "envio") {
      if (!customer.locality.trim())
        e.locality = customer.otraZona
          ? "Escribí tu localidad"
          : "Elegí una localidad";
      if (customer.otraZona && !customer.province.trim())
        e.province = "Requerido";
    }
    if (customer.shipping === "envio") {
      // El codigo postal se pide siempre en los envios: es con lo que se
      // cotiza el flete y, mas adelante, con lo que se decide que local
      // atiende el pedido.
      if (!esCP(customer.postalCode)) e.postalCode = "4 números";
      // Buenos Aires: solo dentro del mapa. Fuera, el pedido no sale.
      else if (fueraDelMapa)
        e.postalCode = "Consultá el envío por WhatsApp";
      if (!customer.street.trim()) e.street = "Requerido";
      if (!customer.streetNumber.trim()) e.streetNumber = "Requerido";
      if (enMapa && !customer.piso.trim()) e.piso = "Si es casa, poné Casa";
      if (!customer.reference.trim()) e.reference = "Requerido";
    }
    if (customer.recibeOtro) {
      const r = revisarQuienRecibe({
        nombre: customer.recibeNombre,
        dni: customer.recibeDni,
        telefono: customer.recibeTelefono,
      });
      if (r.nombre) e.recibeNombre = r.nombre;
      if (r.dni) e.recibeDni = r.dni;
      if (r.telefono) e.recibeTelefono = r.telefono;
    }
    // En los envios, en que horario lo pueden recibir (Damian, 22/12/2026).
    if (customer.shipping === "envio") {
      const h = revisarHorario(customer.recibeHorario);
      if (h) e.recibeHorario = h;
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setServerError(null);
    if (!validate()) {
      const first = document.querySelector("[data-error='true']");
      first?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setSubmitting(true);
    const result = await createOrder(items, customer, payMethod, planSel);
    if (!result.ok) {
      setSubmitting(false);
      setServerError(result.error);
      return;
    }

    // Camino MercadoPago: pedimos el link de pago y mandamos al cliente a
    // Checkout Pro. NO limpiamos el carrito todavia: si el pago falla o lo
    // abandona, tiene que poder volver y reintentar.
    if (esMp) {
      try {
        const res = await fetch("/api/mercadopago/create-preference", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderNumber: result.orderNumber }),
        });
        const data = (await res.json()) as { ok?: boolean; initPoint?: string; error?: string };
        if (data.ok && data.initPoint) {
          window.location.href = data.initPoint;
          return;
        }
        setSubmitting(false);
        setServerError(
          `${data.error ?? "No se pudo iniciar el pago"}. Tu pedido quedó guardado con el número ${result.orderNumber}: podés coordinarlo por WhatsApp.`,
        );
      } catch (err) {
        setSubmitting(false);
        setServerError(
          `No pudimos conectar con MercadoPago (${(err as Error).message}). Tu pedido quedó guardado con el número ${result.orderNumber}.`,
        );
      }
      return;
    }

    // Camino WhatsApp (default): abrimos el chat con el pedido cargado.
    setSubmitting(false);
    const msg = buildOrderMessage(items, customer, result.orderNumber, {
      envioGratis,
      costoEnvio: shippingCost,
      zona: envio?.zona ?? null,
    });
    const url = whatsappOrderLink(msg, whatsappSucursal);
    setOrderNumber(result.orderNumber);
    setSent(true);
    clear();
    window.open(url, "_blank", "noopener,noreferrer");
  };

  if (sent) {
    return (
      <main className="min-h-screen bg-[var(--surface)] px-4 py-20">
        <div className="mx-auto max-w-lg text-center">
          <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-green-500 text-white shadow-lg">
            <Check className="h-10 w-10" strokeWidth={2.5} />
          </div>
          <h1 className="font-display text-3xl font-black uppercase tracking-tight">
            ¡Pedido #{orderNumber} enviado!
          </h1>
          <p className="mt-3 text-balance text-[var(--muted)]">
            Guardamos tu pedido y te abrimos WhatsApp para coordinar pago y
            entrega.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <Link
              href="/tienda"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--brand-red)] px-6 py-3 font-display text-sm font-bold uppercase tracking-wider text-white"
            >
              Seguir comprando
            </Link>
            <Link
              href="/"
              className="inline-flex items-center justify-center gap-2 rounded-full border border-[var(--border)] bg-white px-6 py-3 font-display text-sm font-bold uppercase tracking-wider text-foreground"
            >
              Volver al inicio
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--surface)] px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto max-w-6xl">
        <Link
          href={
            directa.activa && items[0]
              ? rutaProducto(items[0].itemId)
              : "/tienda/carrito"
          }
          className="inline-flex items-center gap-2 text-sm font-medium text-[var(--muted)] hover:text-[var(--brand-red)]"
        >
          <ArrowLeft className="h-4 w-4" />
          {directa.activa ? "Volver al producto" : "Volver al carrito"}
        </Link>

        <h1 className="mt-6 font-display text-3xl font-black uppercase tracking-tight sm:text-4xl">
          Finalizá tu compra
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          Dejanos tus datos y confirmamos tu pedido por WhatsApp.
        </p>
        {/* Que no se asuste si tenia cosas en el carrito: no se perdieron. */}
        {directa.activa && carrito.items.length > 0 && (
          <p className="mt-3 rounded-xl bg-white px-3 py-2 text-sm text-foreground ring-1 ring-[var(--border)]">
            Estás comprando solo este producto. Lo que tenés en el carrito
            queda guardado para después.
          </p>
        )}

        <form onSubmit={handleSubmit} className="mt-8 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
          <div className="space-y-6">
            {/* DATOS DEL COMPRADOR */}
            <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-[var(--border)]">
              <h2 className="font-display text-lg font-black uppercase tracking-tight">
                1. Tus datos
              </h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field
                  label="Nombre"
                  value={customer.firstName}
                  onChange={(v) => setCustomer({ ...customer, firstName: v })}
                  error={errors.firstName}
                  autoComplete="given-name"
                />
                <Field
                  label="Apellido"
                  value={customer.lastName}
                  onChange={(v) => setCustomer({ ...customer, lastName: v })}
                  error={errors.lastName}
                  autoComplete="family-name"
                />
                <Field
                  label="DNI"
                  value={customer.dni}
                  onChange={(v) => setCustomer({ ...customer, dni: v })}
                  error={errors.dni}
                  inputMode="numeric"
                  placeholder="Sin puntos. Ej: 30123456"
                />
                <Field
                  label="Teléfono"
                  value={customer.phone}
                  onChange={(v) => setCustomer({ ...customer, phone: v })}
                  error={errors.phone}
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="Ej: 3544 55 1234"
                />
                <div className="sm:col-span-2">
                  <Field
                    label="Email"
                    value={customer.email}
                    onChange={(v) => setCustomer({ ...customer, email: v })}
                    error={errors.email}
                    inputMode="email"
                    autoComplete="email"
                    type="email"
                  />
                </div>
              </div>
            </section>

            {/* ENVIO */}
            <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-[var(--border)]">
              <h2 className="font-display text-lg font-black uppercase tracking-tight">
                2. Entrega
              </h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <ShippingOption
                  active={customer.shipping === "retiro"}
                  onClick={() =>
                    setCustomer({ ...customer, shipping: "retiro" })
                  }
                  icon={Store}
                  title={retiroTitulo}
                  desc={retiroDesc}
                  badge="Sin cargo"
                />
                <ShippingOption
                  active={customer.shipping === "envio"}
                  onClick={() =>
                    setCustomer({ ...customer, shipping: "envio" })
                  }
                  icon={Truck}
                  title={envioTitulo}
                  desc={envioDesc}
                  badge={
                    !enMapa
                      ? "A coordinar"
                      : llegaAlTope
                        ? "Gratis"
                        : precioMinimo !== null
                          ? `Desde ${formatPrice(precioMinimo)}`
                          : "A coordinar"
                  }
                />
              </div>

              {/* Buenos Aires: la zona sale del codigo postal y el precio se
                  ve mientras se escribe. Fuera del mapa no se envia. Se piden
                  todos los datos que lleva la etiqueta. */}
              {customer.shipping === "envio" && enMapa && (
                <div className="mt-5 space-y-4 border-t border-[var(--border)] pt-5">
                  <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
                    <Field
                      label="Código postal"
                      value={customer.postalCode}
                      onChange={(v) => setCustomer({ ...customer, postalCode: v })}
                      error={errors.postalCode}
                      inputMode="numeric"
                      placeholder="Ej: 1414"
                    />
                    <Field
                      label="Localidad o barrio"
                      value={customer.locality}
                      onChange={(v) => setCustomer({ ...customer, locality: v })}
                      error={errors.locality}
                      placeholder="Ej: Villa Crespo, Ramos Mejía"
                    />
                  </div>

                  {/* Lo que sale el envio a ese codigo postal, apenas se
                      escribe. Antes de pedir el resto de los datos: si no
                      llegamos, que lo sepa ahora y no al final. */}
                  {/* Fuera del mapa no hay precio automatico: se consulta.
                      Damian, 16/11/2026: "si pone algun otro codigo postal
                      que no sea de los que te pase, que diga consultar por
                      WhatsApp el envio". El boton abre WhatsApp con lo que
                      tiene en el carrito y su codigo postal. */}
                  {cpCompleto && !envio && (
                    <div className="rounded-xl bg-amber-50 px-3 py-3 text-sm text-amber-900">
                      <p className="font-semibold">
                        Consultá el envío por WhatsApp
                      </p>
                      <p className="mt-0.5">
                        Al código postal {customer.postalCode.replace(/\D/g, "")} el
                        envío se cotiza aparte. Escribinos y te pasamos el costo, o
                        elegí retirar en el local.
                      </p>
                      <a
                        href={whatsappOrderLink(
                          [
                            `¡Hola! Quiero consultar el envío al código postal ${customer.postalCode.replace(/\D/g, "")}${customer.locality.trim() ? ` (${customer.locality.trim()})` : ""} para:`,
                            ...items.map((i) => `• ${i.qty}× ${i.title}`),
                          ].join("\n"),
                          whatsappSucursal,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-flex items-center gap-2 rounded-full bg-[#25D366] px-4 py-2 text-xs font-bold uppercase tracking-wider text-white hover:bg-[#1DA851]"
                      >
                        <WhatsAppIcon className="h-4 w-4" />
                        Consultar envío por WhatsApp
                      </a>
                    </div>
                  )}
                  {cpCompleto && envio && (
                    <p
                      className={`rounded-xl px-3 py-2 text-sm ${
                        envio.gratis
                          ? "bg-emerald-50 font-semibold text-emerald-800"
                          : "bg-[var(--surface)] text-foreground"
                      }`}
                    >
                      {envio.gratis
                        ? `${envio.zona === "CABA" ? "Capital" : envio.zona} · Tu envío es gratis.`
                        : `${envio.zona === "CABA" ? "Capital" : envio.zona} · Envío ${formatPrice(envio.costo)}${
                            tope ? `. Gratis comprando desde ${formatPrice(tope)}: te faltan ${formatPrice(faltanParaGratis)}.` : "."
                          }`}
                    </p>
                  )}
                  <div className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
                    <Field
                      label="Calle"
                      value={customer.street}
                      onChange={(v) => setCustomer({ ...customer, street: v })}
                      error={errors.street}
                      autoComplete="address-line1"
                    />
                    <Field
                      label="Número"
                      value={customer.streetNumber}
                      onChange={(v) => setCustomer({ ...customer, streetNumber: v })}
                      error={errors.streetNumber}
                      inputMode="numeric"
                    />
                    <Field
                      label="Piso / depto"
                      value={customer.piso}
                      onChange={(v) => setCustomer({ ...customer, piso: v })}
                      error={errors.piso}
                      placeholder="Ej: 3° B o Casa"
                    />
                  </div>
                  <Field
                    label="Entre calles / referencia"
                    value={customer.reference}
                    onChange={(v) => setCustomer({ ...customer, reference: v })}
                    error={errors.reference}
                    placeholder="Entre tal y tal, portón negro, etc."
                  />
                </div>
              )}

              {customer.shipping === "envio" && !enMapa && (
                <div className="mt-5 space-y-4 border-t border-[var(--border)] pt-5">
                  <div>
                    <label className="font-display text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                      Localidad
                    </label>
                    <select
                      value={customer.otraZona ? "__otra" : customer.locality}
                      onChange={(e) => {
                        const v = e.target.value;
                        // "Otra localidad" no es una localidad: es decir que la
                        // suya no esta en la lista. Ahi se escribe a mano.
                        if (v === "__otra")
                          setCustomer({ ...customer, otraZona: true, locality: "" });
                        else
                          setCustomer({
                            ...customer,
                            otraZona: false,
                            locality: v,
                            province: "",
                          });
                      }}
                      data-error={!!errors.locality}
                      className={`mt-1.5 h-11 w-full rounded-xl border bg-white px-3 text-sm text-foreground outline-none ring-[var(--brand-red)]/20 focus:border-[var(--brand-red)] focus:ring-2 ${
                        errors.locality
                          ? "border-red-400"
                          : "border-[var(--border)]"
                      }`}
                    >
                      <option value="">— Elegí una localidad —</option>
                      {/* Separadas por zona: el noroeste esta bastante mas
                          lejos y conviene que se note al elegir. */}
                      <optgroup label="Valle de Traslasierra">
                        {localidadesPorZona().valle.map((l) => (
                          <option key={l.name} value={l.name}>
                            {l.name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Área Noroeste">
                        {localidadesPorZona().noroeste.map((l) => (
                          <option key={l.name} value={l.name}>
                            {l.name}
                          </option>
                        ))}
                      </optgroup>
                      {/* Sin esto, el que entraba desde cualquier otro lado no
                          tenia su localidad en la lista y no podia comprar.
                          Entraba gente y no compraba nadie. */}
                      <option value="__otra">
                        Otra localidad · envío a coordinar
                      </option>
                    </select>
                    {errors.locality && (
                      <p className="mt-1 text-xs text-red-500">
                        {errors.locality}
                      </p>
                    )}
                  </div>

                  {/* Si la localidad no esta en la lista se escribe a mano.
                      Antes no habia como: el que vivia en cualquier otro lado
                      no podia terminar la compra. */}
                  {customer.otraZona && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field
                        label="Tu localidad"
                        value={customer.locality}
                        onChange={(v) =>
                          setCustomer({ ...customer, locality: v })
                        }
                        error={errors.locality}
                        placeholder="Ej: Villa Carlos Paz"
                      />
                      <Field
                        label="Provincia"
                        value={customer.province}
                        onChange={(v) =>
                          setCustomer({ ...customer, province: v })
                        }
                        error={errors.province}
                        placeholder="Ej: Córdoba"
                      />
                    </div>
                  )}

                  <div className="sm:w-40">
                    <Field
                      label="Código postal"
                      value={customer.postalCode}
                      onChange={(v) =>
                        setCustomer({ ...customer, postalCode: v })
                      }
                      error={errors.postalCode}
                      inputMode="numeric"
                      placeholder="Ej: 5891"
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
                    <Field
                      label="Calle"
                      value={customer.street}
                      onChange={(v) =>
                        setCustomer({ ...customer, street: v })
                      }
                      error={errors.street}
                      autoComplete="address-line1"
                    />
                    <Field
                      label="Número"
                      value={customer.streetNumber}
                      onChange={(v) =>
                        setCustomer({ ...customer, streetNumber: v })
                      }
                      error={errors.streetNumber}
                      inputMode="numeric"
                    />
                  </div>
                  <Field
                    label="Entre calles / referencia"
                    value={customer.reference}
                    onChange={(v) =>
                      setCustomer({ ...customer, reference: v })
                    }
                    error={errors.reference}
                    placeholder="Entre tal y tal, casa amarilla, etc."
                  />
                </div>
              )}

              {/* Quien lo recibe. Casi siempre es quien compra; si no, hacen
                  falta sus datos para entregarlo (Damian, 21/12/2026). */}
              <fieldset className="mt-6">
                <legend className="font-display text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  {customer.shipping === "retiro" ? "¿Quién lo retira?" : "¿Quién lo recibe?"}
                </legend>
                <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
                  {[
                    { otro: false, texto: "Yo" },
                    { otro: true, texto: "Otra persona" },
                  ].map((o) => (
                    <label key={o.texto} className="flex cursor-pointer items-center gap-2 py-1 text-sm">
                      <input
                        type="radio"
                        name="quien-recibe"
                        checked={customer.recibeOtro === o.otro}
                        onChange={() => setCustomer({ ...customer, recibeOtro: o.otro })}
                        className="h-4 w-4 accent-[var(--brand-red)]"
                      />
                      {o.texto}
                    </label>
                  ))}
                </div>
                {customer.recibeOtro && (
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Field
                        label="Nombre y apellido"
                        value={customer.recibeNombre}
                        onChange={(v) => setCustomer({ ...customer, recibeNombre: v })}
                        error={errors.recibeNombre}
                        autoComplete="off"
                      />
                    </div>
                    <Field
                      label="DNI"
                      value={customer.recibeDni}
                      onChange={(v) => setCustomer({ ...customer, recibeDni: v })}
                      error={errors.recibeDni}
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="Sin puntos. Ej: 30123456"
                    />
                    <Field
                      label="Teléfono"
                      value={customer.recibeTelefono}
                      onChange={(v) => setCustomer({ ...customer, recibeTelefono: v })}
                      error={errors.recibeTelefono}
                      inputMode="tel"
                      autoComplete="off"
                      placeholder="Ej: 3544 55 1234"
                    />
                  </div>
                )}
                {/* Damian, 22/12/2026: "necesito que diga quien recibe, nombre
                    completo DNI y horario". Si lo recibe quien compra, se
                    muestra con que datos; y en los envios, el horario. */}
                {!customer.recibeOtro && (
                  <p className="mt-2 text-sm text-[var(--muted)]">
                    {customer.shipping === "retiro" ? "Lo retirás vos" : "Lo recibís vos"}
                    {`${customer.firstName} ${customer.lastName}`.trim()
                      ? `: ${`${customer.firstName} ${customer.lastName}`.trim()}`
                      : ""}
                    {customer.dni.trim() ? ` · DNI ${customer.dni.trim()}` : ""}.
                  </p>
                )}
                {customer.shipping === "envio" && (
                  <div className="mt-4">
                    <Field
                      label="Horario para recibirlo"
                      value={customer.recibeHorario}
                      onChange={(v) => setCustomer({ ...customer, recibeHorario: v })}
                      error={errors.recibeHorario}
                      autoComplete="off"
                      placeholder="Ej: de lunes a viernes de 9 a 18 h"
                    />
                  </div>
                )}
              </fieldset>
            </section>

            {/* NOTAS */}
            <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-[var(--border)]">
              <h2 className="font-display text-lg font-black uppercase tracking-tight">
                3. Notas (opcional)
              </h2>
              <textarea
                value={customer.notes}
                onChange={(e) =>
                  setCustomer({ ...customer, notes: e.target.value })
                }
                rows={3}
                placeholder="Horario preferido, aclaraciones del pedido, etc."
                className="mt-3 w-full resize-none rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm text-foreground outline-none focus:border-[var(--brand-red)] focus:ring-2 focus:ring-[var(--brand-red)]/20"
              />
            </section>

            {/* METODO DE PAGO */}
            <section className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-[var(--border)]">
              <h2 className="font-display text-lg font-black uppercase tracking-tight">
                4. Método de pago
              </h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <PayOption
                  active={payMethod === "whatsapp"}
                  onClick={() => setPayMethod("whatsapp")}
                  icon={MessageCircle}
                  title="Transferencia"
                  desc="Coordinás con nosotros por WhatsApp."
                  badge={`${dctoRealPct}% OFF`}
                />
                {mpDisponible && (
                  <>
                    <PayOption
                      active={payMethod === "mp_1pago"}
                      onClick={() => setPayMethod("mp_1pago")}
                      icon={CreditCard}
                      title="Débito o 1 pago"
                      // El precio mostrado YA es el de 1 pago: no se suma nada.
                      desc="Con MercadoPago, al instante. Es el precio de lista."
                      badge="Online"
                    />
                    <PayOption
                      active={payMethod === "mp_cuotas"}
                      onClick={() => setPayMethod("mp_cuotas")}
                      icon={CreditCard}
                      title={`Hasta ${planes.length ? planes[planes.length - 1].cuotas : recargos.cuotasMax} cuotas`}
                      desc="Crédito en cuotas fijas. Elegís el plan abajo."
                      badge="Online"
                    />
                  </>
                )}
              </div>

              {/* Selector de plan: solo cuando eligió cuotas */}
              {payMethod === "mp_cuotas" && planes.length > 0 && (
                <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                  <div className="font-display text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                    Elegí en cuántas cuotas
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {planes.map((pl) => {
                      const tot = Math.round(
                        totalContado * (1 + pl.recargoPct / 100),
                      );
                      const act = planSel === pl.cuotas;
                      return (
                        <button
                          key={pl.cuotas}
                          type="button"
                          onClick={() => setPlanSel(pl.cuotas)}
                          className={`rounded-xl border-2 px-3 py-2 text-left transition-colors ${
                            act
                              ? "border-[#009EE3] bg-[#009EE3]/5"
                              : "border-[var(--border)] bg-white hover:border-[#009EE3]/50"
                          }`}
                        >
                          <div className="font-display text-sm font-black">
                            {pl.cuotas} cuotas de{" "}
                            {formatPrice(Math.round(tot / pl.cuotas))}
                          </div>
                          <div className="text-[11px] text-[var(--muted)]">
                            Total {formatPrice(tot)}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* RESUMEN */}
          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="rounded-2xl bg-white p-6 shadow-sm ring-1 ring-[var(--border)]">
              <h2 className="font-display text-lg font-black uppercase tracking-tight">
                Tu pedido
              </h2>
              <div className="mt-4 max-h-60 space-y-3 overflow-y-auto">
                {items.map((it) => (
                  <div key={lineaDe(it)} className="flex gap-3 text-sm">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] font-display text-xs font-bold">
                      {it.qty}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="uppercase text-xs font-medium leading-snug">
                        {it.title}
                      </div>
                      {it.opcion && (
                        <div className="text-[11px] font-bold text-sky-700">
                          {it.opcion}
                        </div>
                      )}
                    </div>
                    <div className="shrink-0 font-display text-xs font-bold">
                      {it.price === null
                        ? "—"
                        : formatPrice(it.price * it.qty)}
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-4 space-y-2 border-t border-[var(--border)] pt-4 text-sm">
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">Subtotal</span>
                  <span className="font-semibold">
                    {hasUnpriced ? "a consultar" : formatPrice(subtotal)}
                  </span>
                </div>
                {/* Si retira, NO hay envío: decir "Gratis" haría creer que se
                    lo llevan sin cargo. */}
                <div className="flex justify-between">
                  <span className="text-[var(--muted)]">
                    {envio && !envio.gratis
                      ? `Envío ${envio.zona === "CABA" ? "Capital" : envio.zona}`
                      : "Entrega"}
                  </span>
                  <span
                    className={`font-semibold ${envioGratis ? "text-emerald-700" : ""}`}
                  >
                    {customer.shipping === "retiro"
                      ? "Retiro en tienda"
                      : envio
                        ? envio.gratis
                          ? "Envío gratis"
                          : formatPrice(envio.costo)
                        : enMapa
                          ? "Poné tu código postal"
                          : "Envío a coordinar"}
                  </span>
                </div>
                {/* La diferencia según la forma de pago se muestra SIEMPRE
                    antes de pagar: el cliente tiene que ver exactamente
                    cuánto se le va a cobrar y por qué. */}
                {!hasUnpriced && payMethod === "whatsapp" && ahorroContado > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span className="font-semibold">
                      Descuento por transferencia ({dctoRealPct}%)
                    </span>
                    <span className="font-bold">
                      −{formatPrice(ahorroContado)}
                    </span>
                  </div>
                )}
                {!hasUnpriced && payMethod === "mp_cuotas" && extraCuotas > 0 && (
                  <div className="flex justify-between">
                    <span className="text-[var(--muted)]">
                      Financiación en {planSel} cuotas
                    </span>
                    <span className="font-semibold">
                      {formatPrice(extraCuotas)}
                    </span>
                  </div>
                )}
              </div>
              <div className="mt-4 flex items-end justify-between border-t border-[var(--border)] pt-4">
                <span className="font-display text-sm font-bold uppercase">
                  Total
                </span>
                <span className="font-display text-2xl font-black">
                  {hasUnpriced ? "A consultar" : formatPrice(total)}
                </span>
              </div>

              {Object.keys(errors).length > 0 && (
                <div className="mt-4 flex items-start gap-2 rounded-lg bg-red-50 p-3 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  Revisá los campos marcados.
                </div>
              )}
              {serverError && (
                <div className="mt-4 flex items-start gap-2 rounded-lg bg-red-50 p-3 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {serverError}
                </div>
              )}

              {esMp ? (
                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-[#009EE3] px-6 py-4 font-display text-sm font-bold uppercase tracking-wider text-white transition-transform hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <CreditCard className="h-5 w-5" />
                  {submitting ? "Preparando pago…" : "Pagar con MercadoPago"}
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-6 flex w-full items-center justify-center gap-2 rounded-full bg-[#25D366] px-6 py-4 font-display text-sm font-bold uppercase tracking-wider text-white transition-transform hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <WhatsAppIcon className="h-5 w-5" />
                  {submitting ? "Enviando pedido…" : "Confirmar por WhatsApp"}
                </button>
              )}
              <p className="mt-3 text-balance text-center text-xs text-[var(--muted)]">
                {payMethod === "mp_cuotas"
                  ? `${planSel} cuotas fijas. Te llevamos al sitio seguro de MercadoPago: tus datos de tarjeta no pasan por nuestra tienda.`
                  : payMethod === "mp_1pago"
                    ? "Te llevamos al sitio seguro de MercadoPago: tus datos de tarjeta no pasan por nuestra tienda."
                    : `Pagando por transferencia tenés ${dctoRealPct}% de descuento. Te abrimos WhatsApp con el pedido cargado para coordinar pago y entrega.`}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setCustomer(emptyCustomer)}
              className="mt-3 flex w-full items-center justify-center gap-1 text-xs text-[var(--muted)] hover:text-[var(--brand-red)]"
            >
              <MessageCircle className="h-3 w-3" />
              Limpiar datos
            </button>
          </aside>
        </form>
      </div>
    </main>
  );
}

/** Codigo postal argentino: los cuatro numeros de siempre. Alcanza para
 *  cotizar el flete y para saber mas adelante que local atiende. */
function esCP(v: string) {
  return /^[0-9]{4}$/.test(v.replace(/\D/g, ""));
}

function Field({
  label,
  value,
  onChange,
  error,
  type = "text",
  placeholder,
  autoComplete,
  inputMode,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  type?: string;
  placeholder?: string;
  autoComplete?: string;
  inputMode?: "text" | "email" | "tel" | "numeric" | "search" | "url";
}) {
  return (
    <div>
      <label className="font-display text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
        {label}
      </label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        inputMode={inputMode}
        data-error={!!error}
        className={`mt-1.5 h-11 w-full rounded-xl border bg-white px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-[var(--brand-red)]/20 ${
          error
            ? "border-red-400 focus:border-red-500"
            : "border-[var(--border)] focus:border-[var(--brand-red)]"
        }`}
      />
      {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
    </div>
  );
}

function ShippingOption({
  active,
  onClick,
  icon: Icon,
  title,
  desc,
  badge,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof Store;
  title: string;
  desc: string;
  badge: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-start gap-3 rounded-xl border-2 p-4 text-left transition-all ${
        active
          ? "border-[var(--brand-red)] bg-[var(--brand-red)]/5"
          : "border-[var(--border)] bg-white hover:border-[var(--brand-red)]/40"
      }`}
    >
      <div
        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
          active
            ? "bg-[var(--brand-red)] text-white"
            : "bg-[var(--surface)] text-[var(--brand-red)]"
        }`}
      >
        <Icon className="h-5 w-5" strokeWidth={1.8} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-display text-sm font-bold">{title}</span>
          <span className="rounded-full bg-[var(--surface)] px-2 py-0.5 text-[10px] font-bold uppercase text-[var(--muted)]">
            {badge}
          </span>
        </div>
        <p className="mt-0.5 text-xs text-[var(--muted)]">{desc}</p>
      </div>
    </button>
  );
}

// Mismo diseño que ShippingOption, usado para el selector de método de pago.
const PayOption = ShippingOption;

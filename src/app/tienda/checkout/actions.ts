"use server";

import { prisma } from "@/lib/db";
import type { CartItem } from "@/lib/cart";
import type { Customer } from "@/lib/customer";
import {
  getRecargosMp,
  getPlanesCuotas,
  getEnvioGratisDesde,
  getPreciosEnvio,
} from "@/lib/settings";
import { precioVitrina, precioCuotas } from "@/lib/precios";
import {
  zonaDelCP,
  provinciaDeLaZona,
  envioDe,
  modoDeEnvio,
} from "@/lib/zona-envio";
import { codigoDeAhora } from "@/lib/codigo-viejo";
import { opcionValida } from "@/lib/etiquetas";
import { sucursalQueVende, hayTiendaAbierta } from "@/lib/sucursal";
import { articulosParaVender } from "@/lib/catalogo";
import {
  datosDeQuienRecibe,
  limpiarHorario,
  quienRecibe,
  revisarHorario,
  revisarQuienRecibe,
} from "@/lib/quien-recibe";

type Result =
  | { ok: true; orderId: string; orderNumber: number }
  | { ok: false; error: string };

type PaymentMethod = "whatsapp" | "mp_1pago" | "mp_cuotas";

export async function createOrder(
  items: CartItem[],
  customer: Customer,
  paymentMethod: PaymentMethod = "whatsapp",
  // Cuántas cuotas eligió el cliente (solo aplica a mp_cuotas)
  cuotasElegidas = 0,
): Promise<Result> {
  // Con la tienda cerrada no se toma ningun pedido. El sitio ya no lleva
  // aca, pero esto corre en el servidor y es lo unico que no se puede
  // saltear: un carrito guardado de antes todavia puede llegar al checkout,
  // y sin esta guardia armaria un pedido a nombre de la sucursal que no
  // vende y lo cobraria en la cuenta de la otra.
  if (!(await hayTiendaAbierta()))
    return {
      ok: false,
      error:
        "La tienda online está cerrada por el momento. Escribinos por WhatsApp y lo resolvemos.",
    };

  if (items.length === 0) return { ok: false, error: "El carrito está vacío" };
  if (!customer.firstName || !customer.lastName || !customer.email || !customer.phone)
    return { ok: false, error: "Faltan datos del comprador" };
  if (customer.shipping === "envio" && (!customer.locality || !customer.street))
    return { ok: false, error: "Faltan datos de envío" };

  // Lo mismo que pide la pantalla, otra vez aca: el navegador no es de fiar.
  // Para un envio van todos los datos que lleva la etiqueta, y en Buenos
  // Aires solo a una zona del mapa.
  const vende = await sucursalQueVende();
  const enMapa = modoDeEnvio(vende?.slug) === "mapa";
  const zona =
    enMapa && customer.shipping === "envio" ? zonaDelCP(customer.postalCode) : null;
  // El DNI va siempre, retire o se lo enviemos (Damian, 16/11/2026: "todos
  // los campos obligatorios"). Con el DNI la factura B sale a su nombre: es
  // el mismo camino que ya usaba el que lo escribia, no cambia nada en ARCA.
  if (!/^\d{7,8}$/.test(String(customer.dni ?? "").replace(/\D/g, "")))
    return { ok: false, error: "Falta el DNI (7 u 8 números)." };
  // Si lo recibe otra persona, van sus tres datos.
  const otraPersona = customer.recibeOtro
    ? {
        nombre: String(customer.recibeNombre ?? ""),
        dni: String(customer.recibeDni ?? ""),
        telefono: String(customer.recibeTelefono ?? ""),
      }
    : null;
  if (otraPersona && Object.keys(revisarQuienRecibe(otraPersona)).length > 0)
    return {
      ok: false,
      error: `Faltan datos de quien ${customer.shipping === "retiro" ? "retira" : "recibe"} el pedido: nombre y apellido, DNI y teléfono.`,
    };
  const recibe = datosDeQuienRecibe(otraPersona);
  // En los envios, en que horario lo pueden recibir (Damian, 22/12/2026:
  // "necesito que diga quien recibe, nombre completo DNI y horario").
  const recibeHorario =
    customer.shipping === "envio" ? limpiarHorario(customer.recibeHorario) : null;
  if (customer.shipping === "envio" && revisarHorario(recibeHorario ?? ""))
    return { ok: false, error: "Falta el horario en que pueden recibir el envío." };
  if (customer.shipping === "envio") {
    if (enMapa && !String(customer.piso ?? "").trim())
      return { ok: false, error: "Falta el piso / depto (si es casa, poné Casa)." };
    if (!String(customer.reference ?? "").trim())
      return { ok: false, error: "Faltan las entre calles o una referencia." };
    if (!/^\d{4}$/.test(String(customer.postalCode ?? "").replace(/\D/g, "")))
      return { ok: false, error: "Para el envío hace falta el código postal." };
    if (!String(customer.streetNumber ?? "").trim())
      return { ok: false, error: "Para el envío hace falta el número de la calle." };
    if (enMapa && !zona)
      return {
        ok: false,
        error: `Para ese código postal el envío se consulta por WhatsApp: escribinos y te pasamos el costo, o elegí retirar en el local.`,
      };
  }

  try {
    // Validar productos y precios contra la DB (no confiar en client)
    //
    // El carrito vive en el navegador del cliente y guarda el codigo del
    // articulo. La migracion 25 renombro todos los codigos, asi que el que
    // tenia algo en el carrito de antes lo tiene guardado con el codigo
    // viejo: si se busca solo por ese, no se encuentra, el item se descarta
    // y la compra se pierde sin que nadie se entere. Por eso se busca
    // tambien por el codigo nuevo.
    const itemIds = items.map((i) => i.itemId);
    const equivalente = new Map<string, string>();
    for (const id of itemIds) {
      const nuevo = codigoDeAhora(id);
      if (nuevo) equivalente.set(id, nuevo);
    }
    // El precio sale de la fila del local que vende, no del articulo: es el
    // local que cobra y que factura. Los articulos que este local no lleva no
    // vuelven, y mas abajo se descartan igual que un codigo que no existe:
    // ponerles el precio del otro local seria cobrar el precio de otro
    // negocio.
    const dbProducts = await articulosParaVender([
      ...new Set([...itemIds, ...equivalente.values()]),
    ]);
    const porCodigo = new Map(dbProducts.map((p) => [p.itemId, p]));
    const byItemId = {
      get: (id: string) =>
        porCodigo.get(id) ?? porCodigo.get(equivalente.get(id) ?? ""),
    };

    // El precio guardado es el de CONTADO. Según cómo pague, se le aplica la
    // comisión correspondiente. Se calcula acá (server) y no se confía en lo
    // que manda el navegador.
    const [recargos, planes] = await Promise.all([
      getRecargosMp(),
      getPlanesCuotas(),
    ]);
    // El plan tiene que existir en la config: si el navegador manda uno
    // inventado, no se aplica un recargo cualquiera.
    const plan = planes.find((p) => p.cuotas === cuotasElegidas) ?? null;
    const precioSegunPago = (contado: number) => {
      if (paymentMethod === "mp_1pago")
        return precioVitrina(contado, recargos.unPago);
      if (paymentMethod === "mp_cuotas")
        return precioCuotas(contado, plan ? plan.recargoPct : recargos.cuotas);
      return contado; // transferencia (WhatsApp)
    };

    const validItems = items
      .map((it) => {
        const p = byItemId.get(it.itemId);
        if (!p) return null;
        const contado = p.salePrice ?? p.price;
        const price = precioSegunPago(contado);
        // La variante se valida contra el titulo que esta en la base, no
        // contra el que mando el navegador: lo elegido termina impreso en
        // la factura y en la etiqueta de envio.
        const opcion = opcionValida(p.title, it.opcion);
        return {
          product: p,
          price,
          qty: Math.max(1, Math.floor(it.qty)),
          opcion,
        };
      })
      .filter(
        (
          x,
        ): x is {
          product: (typeof dbProducts)[number];
          price: number;
          qty: number;
          opcion: string | null;
        } => x !== null,
      );

    if (validItems.length === 0)
      return { ok: false, error: "No se encontraron productos válidos" };

    // Los precios de los items YA incluyen la comisión según la forma de pago,
    // así que el subtotal es el total a cobrar. `surcharge` queda solo como
    // registro de cuánto de ese total fue comisión (para poder auditarlo).
    const subtotal = validItems.reduce((s, i) => s + i.price * i.qty, 0);
    const contadoTotal = validItems.reduce((s, i) => {
      const p = byItemId.get(i.product.itemId);
      const contado = p ? (p.salePrice ?? p.price) : i.price;
      return s + contado * i.qty;
    }, 0);
    // El envio de Buenos Aires se cobra JUNTO con la compra, segun la zona
    // del codigo postal, y desde el tope es gratis (Damian, 16/11/2026). El
    // tope se mide a precio de LISTA, lo que el cliente vio en el carrito,
    // aunque despues pague por transferencia y le quede menos. Todo se
    // calcula aca con los precios de la base, no con los del navegador.
    const totalLista = validItems.reduce((s, i) => {
      const p = byItemId.get(i.product.itemId);
      const contado = p ? (p.salePrice ?? p.price) : i.price;
      return s + precioVitrina(contado, recargos.unPago) * i.qty;
    }, 0);
    const envio =
      zona && customer.shipping === "envio"
        ? envioDe({
            cp: customer.postalCode,
            totalLista,
            tope: await getEnvioGratisDesde(),
            precios: await getPreciosEnvio(),
          })
        : null;
    const envioGratis = !!envio?.gratis;
    // Va aparte del subtotal y SIN recargo de tarjeta: el envio cuesta lo
    // mismo pague como pague.
    const shippingCost = envio ? envio.costo : 0;
    const recargo = Math.max(0, subtotal - contadoTotal);
    const total = subtotal + shippingCost;

    const nextNumber = ((await prisma.order.findFirst({ orderBy: { number: "desc" } }))?.number || 0) + 1;

    // El local que VENDE, no el que se muestra. Es el unico momento en que
    // sabemos de que sucursal es el pedido: aca todavia estamos adentro de
    // la visita del cliente y se sabe por que dominio entro. Despues no.
    const sucursal = await sucursalQueVende();

    const order = await prisma.order.create({
      data: {
        number: nextNumber,
        status: "pendiente",
        // Va asi y no como branchId pelado: Prisma no deja mezclar las dos
        // formas en el mismo create, y aca abajo ya se crean el cliente y
        // los renglones de esa manera.
        ...(sucursal ? { branch: { connect: { id: sucursal.id } } } : {}),
        shipping: customer.shipping,
        locality: customer.shipping === "envio" ? customer.locality : null,
        // La provincia solo viene cuando la localidad se escribio a mano. El
        // codigo postal va siempre que haya envio: con eso se cotiza el flete
        // y, mas adelante, se decide que sucursal atiende.
        // En Buenos Aires la provincia sale de la zona elegida: no se le pide
        // al cliente algo que ya se sabe.
        province:
          customer.shipping !== "envio"
            ? null
            : zona
              ? provinciaDeLaZona(zona)
              : customer.province || null,
        postalCode:
          customer.shipping === "envio" ? customer.postalCode || null : null,
        street: customer.shipping === "envio" ? customer.street : null,
        streetNumber: customer.shipping === "envio" ? customer.streetNumber : null,
        floor:
          customer.shipping === "envio" ? String(customer.piso ?? "").trim() || null : null,
        zonaEnvio: customer.shipping === "envio" ? zona : null,
        envioGratis,
        reference: customer.reference || null,
        notes: customer.notes || null,
        ...recibe,
        recibeHorario,
        // Guardar el metodo REAL. Antes caia todo lo que no fuera "tarjeta"
        // en "whatsapp", asi que un pedido de MercadoPago quedaba registrado
        // como coordinado por WhatsApp.
        paymentMethod:
          paymentMethod === "mp_cuotas" && plan
            ? `mp_cuotas_${plan.cuotas}`
            : paymentMethod,
        subtotal,
        shippingCost,
        surcharge: recargo,
        total,
        customer: {
          create: {
            firstName: customer.firstName.trim(),
            lastName: customer.lastName.trim(),
            dni: customer.dni.replace(/\D/g, ""),
            email: customer.email.trim().toLowerCase(),
            phone: customer.phone.trim(),
          },
        },
        items: {
          create: validItems.map((it) => ({
            productId: it.product.id,
            title: tituloVendido(it),
            price: it.price,
            qty: it.qty,
          })),
        },
      },
    });

    // Mails. Van en try/catch y NO bloquean la respuesta: si Resend está
    // caído o sin configurar, el pedido igual se tomó.
    //
    // Son dos: la confirmación al cliente y el aviso de venta al negocio.
    // Cada uno con su try propio, así si falla el del cliente igual sale el
    // del negocio, que es el que hace falta para preparar el pedido.
    const itemsMail: { title: string; qty: number; price: number; codigo?: string }[] =
      validItems.map((it) => ({
        title: tituloVendido(it),
        qty: it.qty,
        price: it.price,
        codigo: it.product.sku || it.product.itemId,
      }));
    // El envio cobrado va como un renglon mas: si no, la suma de la tabla del
    // mail no da el total que dice abajo.
    if (shippingCost > 0 && envio)
      itemsMail.push({
        title: `Envío ${envio.zona === "CABA" ? "Capital" : envio.zona}`,
        qty: 1,
        price: shippingCost,
      });

    try {
      const { mailPedidoRecibido, emailConfigurado } = await import(
        "@/lib/email"
      );
      if (emailConfigurado()) {
        const r = await mailPedidoRecibido({
          to: customer.email.trim().toLowerCase(),
          nombre: customer.firstName.trim(),
          orderNumber: order.number,
          items: itemsMail,
          total,
          retira: customer.shipping === "retiro",
          envioGratis,
          costoEnvio: shippingCost,
          dondeRetira: vende?.city || undefined,
          local: vende
            ? {
                nombre: vende.name,
                direccion: vende.address,
                ciudad: vende.city,
                horario: vende.hours,
                whatsapp: vende.whatsapp,
                telefono: vende.phone,
              }
            : undefined,
        });
        if (!r.ok) console.error("mail pedido:", r.error);
      }
    } catch (e) {
      console.error("mail pedido (excepción):", (e as Error).message);
    }

    try {
      const { mailVentaInterna, emailConfigurado } = await import(
        "@/lib/email"
      );
      if (emailConfigurado()) {
        const comoPaga =
          paymentMethod === "mp_1pago"
            ? "MercadoPago · débito o 1 pago"
            : paymentMethod === "mp_cuotas"
              ? `MercadoPago · ${plan ? plan.cuotas : cuotasElegidas} cuotas`
              : "A coordinar por WhatsApp (transferencia)";

        const r = await mailVentaInterna({
          orderNumber: order.number,
          comprador: {
            nombre: customer.firstName.trim(),
            apellido: customer.lastName.trim(),
            dni: customer.dni.replace(/\D/g, ""),
            email: customer.email.trim().toLowerCase(),
            telefono: customer.phone.trim(),
          },
          recibe: quienRecibe({ ...recibe, recibeHorario, customer }),
          envio: {
            retira: customer.shipping === "retiro",
            gratis: envioGratis,
            dondeRetira: vende?.city || undefined,
            localidad: [
              customer.locality,
              zona ?? null,
              zona ? provinciaDeLaZona(zona) : customer.province,
            ]
              .filter(Boolean)
              .join(", ") +
              (customer.postalCode ? ` (CP ${customer.postalCode})` : ""),
            calle: customer.street,
            numero:
              customer.streetNumber +
              (String(customer.piso ?? "").trim() ? `, ${String(customer.piso).trim()}` : ""),
            referencia: customer.reference,
            notas: customer.notes,
          },
          items: itemsMail,
          subtotal,
          costoEnvio: shippingCost,
          recargo,
          total,
          formaDePago: comoPaga,
          // El pedido se guarda al ir a pagar: el de Mercado Pago todavia no
          // esta pago cuando sale este mail (V.0.12.127).
          esperaPago: paymentMethod === "mp_1pago" || paymentMethod === "mp_cuotas",
        });
        if (!r.ok) console.error("mail venta interna:", r.error);
      }
    } catch (e) {
      console.error("mail venta interna (excepción):", (e as Error).message);
    }

    return { ok: true, orderId: order.id, orderNumber: order.number };
  } catch (e) {
    console.error("createOrder error", e);
    return { ok: false, error: `Error al crear el pedido: ${(e as Error).message}` };
  }
}

/** Titulo que queda guardado en el pedido.
 *
 *  Le pega la variante elegida al titulo del producto. Es un snapshot: el
 *  panel, el mail, la factura y la etiqueta de envio leen todos de aca, asi
 *  que escribiendolo una vez aparece en los cuatro lados y no hay forma de
 *  preparar un termotanque con el gas equivocado. */
function tituloVendido(it: {
  product: { title: string };
  opcion: string | null;
}) {
  return it.opcion ? `${it.product.title} · ${it.opcion}` : it.product.title;
}

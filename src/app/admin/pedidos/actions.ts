"use server";

import { revalidatePath } from "next/cache";
import { porQueNoPasa, sesionDe } from "@/lib/admin-auth";
import { prisma } from "@/lib/db";
import { leerAvisos, linkDeSeguimiento, transporteDe, type Aviso, type TipoAviso } from "@/lib/transportes";
import { conRegistro } from "@/lib/actividad";
import { datosDeQuienRecibe, limpiarHorario, revisarQuienRecibe } from "@/lib/quien-recibe";
import {
  limpiarArticuloAMano,
  publicadoEnElLocal,
  publicadosPrimero,
  revisarCambio,
  soloGerencia,
  sumarCambio,
  totalesConCambio,
} from "@/lib/cambiar-articulo";
import { yoDeUsuario } from "@/lib/punto-yo";
import { skuDelRenglon, skuParaMostrar } from "@/lib/sku";
import { fechaDePagoAlCambiarEstado } from "@/lib/order";
import { puedeAdjuntarFacturaGbp, revisarFacturaGbp, YA_FACTURADO_EN_GBP } from "@/lib/factura-gbp";

const VALID_STATUSES = [
  "pendiente",
  "confirmado",
  "en_preparacion",
  "en_entrega",
  "entregado",
  "cancelado",
] as const;

/** Lo que se carga al pasar a "En entrega" y si se le avisa al cliente.
 *  Sin esto (la lista, "Marcar entregado") se cambia el estado y nada mas. */
export type OpcionesEstado = {
  avisar?: boolean;
  transporte?: string;
  seguimiento?: string;
  link?: string;
};

async function updateOrderStatus__(
  orderId: string,
  status: string,
  opciones?: OpcionesEstado,
): Promise<{ ok?: true; error?: string; aviso?: { ok: boolean; a: string; error?: string } }> {
  const session = await sesionDe("pedidos");
  if (!session) return { error: await porQueNoPasa() };

  if (!VALID_STATUSES.includes(status as (typeof VALID_STATUSES)[number])) {
    return { error: "Estado inválido" };
  }

  const limpio = (x?: string, max = 300) => (x ?? "").trim().slice(0, max) || null;
  const conEnvio = status === "en_entrega" && opciones;
  try {
    const antes = await prisma.order.findUnique({ where: { id: orderId }, select: { paidAt: true } });
    if (!antes) return { error: "No se encontró el pedido" };
    await prisma.order.update({
      where: { id: orderId },
      data: {
        status,
        paidAt: fechaDePagoAlCambiarEstado(status, antes.paidAt, new Date()),
        ...(conEnvio
          ? {
              transporte: transporteDe(opciones.transporte)?.id ?? null,
              seguimiento: limpio(opciones.seguimiento, 80),
              linkSeguimiento: /^https?:\/\//i.test(opciones.link ?? "") ? limpio(opciones.link, 500) : null,
            }
          : {}),
      },
    });
  } catch (e) {
    return { error: `Error al guardar: ${(e as Error).message}` };
  }

  // El mail al cliente, si se pidio. Si no sale, el estado igual quedo
  // guardado: se dice que no salio y queda anotado en el pedido.
  let aviso: { ok: boolean; a: string; error?: string } | undefined;
  if (opciones?.avisar && (status === "en_entrega" || status === "entregado"))
    aviso = await avisarAlCliente(orderId, status).catch((e) => ({ ok: false, a: "", error: (e as Error).message }));

  revalidatePath("/admin");
  revalidatePath("/admin/pedidos");
  revalidatePath(`/admin/pedidos/${orderId}`);
  return { ok: true, ...(aviso ? { aviso } : {}) };
}

/** Manda el mail que corresponde al estado y lo anota en el pedido. */
async function avisarAlCliente(orderId: string, status: "en_entrega" | "entregado") {
  const o = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      customer: true,
      branch: { select: { name: true, address: true, city: true, hours: true, whatsapp: true, phone: true } },
    },
  });
  if (!o) return { ok: false, a: "", error: "No está el pedido" };
  const a = o.customer.email?.trim().toLowerCase() ?? "";
  if (!a.includes("@")) return { ok: false, a, error: "El cliente no tiene mail" };

  const email = await import("@/lib/email");
  if (!email.emailConfigurado()) return { ok: false, a, error: "Los mails no están configurados" };

  const local = o.branch
    ? {
        nombre: o.branch.name,
        direccion: o.branch.address,
        ciudad: o.branch.city,
        horario: o.branch.hours,
        whatsapp: o.branch.whatsapp,
        telefono: o.branch.phone,
      }
    : undefined;
  const nombre = o.customer.firstName?.trim() || "";
  const retira = o.shipping === "retiro";
  const tipo: TipoAviso = status === "entregado" ? "entregado" : retira ? "listo_retirar" : "en_camino";

  let r: { ok?: true; error?: string };
  if (tipo === "entregado") r = await email.mailEntregado({ to: a, nombre, orderNumber: o.number, local });
  else if (tipo === "listo_retirar") r = await email.mailListoParaRetirar({ to: a, nombre, orderNumber: o.number, local });
  else {
    const direccion = [
      [o.street, o.streetNumber].filter(Boolean).join(" "),
      o.floor,
      o.locality,
      o.province,
    ]
      .filter(Boolean)
      .join(", ");
    r = await email.mailEnCamino({
      to: a,
      nombre,
      orderNumber: o.number,
      transporte: transporteDe(o.transporte)?.nombre ?? null,
      seguimiento: o.seguimiento,
      link: linkDeSeguimiento(o.transporte, o.seguimiento, o.linkSeguimiento),
      direccion: direccion || null,
      local,
    });
  }

  const nuevo: Aviso = { tipo, fecha: new Date().toISOString(), a, ok: !!r.ok, ...(r.ok ? {} : { error: r.error ?? "no salió" }) };
  await prisma.order.update({
    where: { id: orderId },
    data: { avisos: JSON.stringify([...leerAvisos(o.avisos), nuevo].slice(-20)) },
  });
  return { ok: !!r.ok, a, ...(r.ok ? {} : { error: r.error ?? "no salió" }) };
}

// Elimina un pedido (y sus items en cascada). Para limpiar pedidos de prueba.
async function deleteOrder__(
  orderId: string,
): Promise<{ ok?: true; error?: string }> {
  const session = await sesionDe("pedidos");
  if (!session) return { error: await porQueNoPasa() };

  try {
    // Los OrderItem se borran en cascada (onDelete: Cascade en el schema).
    await prisma.order.delete({ where: { id: orderId } });
  } catch (e) {
    return { error: `No se pudo eliminar: ${(e as Error).message}` };
  }

  revalidatePath("/admin");
  revalidatePath("/admin/pedidos");
  return { ok: true };
}

// Emite la factura electronica del pedido contra ARCA.
//
// El trabajo pesado esta en src/lib/afip/emitir.ts; aca solo se chequea la
// sesion y se refrescan las pantallas del panel.
async function facturarPedido__(
  orderId: string,
): Promise<{ ok?: true; cbteNro?: number; cae?: string; aviso?: string; mailEnviado?: boolean; error?: string }> {
  const session = await sesionDe("pedidos");
  if (!session) return { error: await porQueNoPasa() };

  // Con la factura de GBP adjunta ya esta facturado: no se emite otra en
  // ARCA por la misma venta (src/lib/factura-gbp.ts).
  const gbp = await prisma.facturaAdjunta.findUnique({ where: { orderId }, select: { id: true } });
  if (gbp) return { error: YA_FACTURADO_EN_GBP };

  const { emitirFactura } = await import("@/lib/afip/emitir");
  const r = await emitirFactura(orderId);
  if (!r.ok) return { error: r.error };

  // El mail con el PDF va despues de emitir y no bloquea: si falla, la
  // factura ya existe y se puede reenviar a mano.
  const { mandarComprobantePorMail } = await import("@/lib/afip/emitir");
  const mail = await mandarComprobantePorMail(orderId, "factura");

  revalidatePath("/admin/pedidos");
  revalidatePath(`/admin/pedidos/${orderId}`);
  return {
    ok: true,
    mailEnviado: !!mail.ok,
    cbteNro: r.cbteNro,
    cae: r.cae,
    aviso: r.observaciones.length ? r.observaciones.join(" · ") : undefined,
  };
}

// Corrige los datos del comprador y del envio.
//
// Hace falta porque la gente se equivoca al cargar el DNI o el domicilio, y
// esos datos van a la factura. OJO: si el pedido YA se facturo, la factura
// emitida no cambia (en ARCA quedo como se emitio); corregir aca sirve para
// la etiqueta, el contacto y para una nota de credito posterior.
async function actualizarDatosPedido__(
  orderId: string,
  datos: {
    firstName: string;
    lastName: string;
    dni: string;
    email: string;
    phone: string;
    locality?: string;
    street?: string;
    streetNumber?: string;
    reference?: string;
    /** Si recibe otra persona. Los tres vacios: recibe quien compra. */
    recibeNombre?: string;
    recibeDni?: string;
    recibeTelefono?: string;
    /** En que horario pueden recibir el envio. */
    recibeHorario?: string;
  },
): Promise<{ ok?: true; error?: string }> {
  const session = await sesionDe("pedidos");
  if (!session) return { error: await porQueNoPasa() };

  const nombre = datos.firstName.trim();
  const apellido = datos.lastName.trim();
  if (!nombre || !apellido) return { error: "El nombre y el apellido no pueden quedar vacíos" };

  const dni = datos.dni.replace(/\D/g, "");
  if (dni && (dni.length < 7 || dni.length > 8))
    return { error: "El DNI tiene que tener 7 u 8 dígitos" };

  const email = datos.email.trim().toLowerCase();
  if (email && !email.includes("@")) return { error: "El mail no es válido" };

  const otra = {
    nombre: datos.recibeNombre ?? "",
    dni: datos.recibeDni ?? "",
    telefono: datos.recibeTelefono ?? "",
  };
  const hayOtra = Object.values(otra).some((v) => v.trim());
  const falta = hayOtra ? Object.values(revisarQuienRecibe(otra)) : [];
  if (falta.length) return { error: `De quien recibe falta o está mal: ${falta.join(", ")}.` };

  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      select: { customerId: true },
    });
    if (!order) return { error: "El pedido no existe" };

    await prisma.$transaction([
      prisma.customer.update({
        where: { id: order.customerId },
        data: {
          firstName: nombre,
          lastName: apellido,
          dni,
          email,
          phone: datos.phone.trim(),
        },
      }),
      prisma.order.update({
        where: { id: orderId },
        data: {
          locality: datos.locality?.trim() || null,
          street: datos.street?.trim() || null,
          streetNumber: datos.streetNumber?.trim() || null,
          reference: datos.reference?.trim() || null,
          ...datosDeQuienRecibe(hayOtra ? otra : null),
          ...(datos.recibeHorario !== undefined ? { recibeHorario: limpiarHorario(datos.recibeHorario) } : {}),
        },
      }),
    ]);
  } catch (e) {
    return { error: `Error al guardar: ${(e as Error).message}` };
  }

  revalidatePath("/admin/pedidos");
  revalidatePath(`/admin/pedidos/${orderId}`);
  revalidatePath("/admin/clientes");
  return { ok: true };
}

// Cambiar el articulo de un renglon (Damian, 22/12/2026: "hay un producto que
// no hay en stock y se cambio por otro ... para que quede bien todo
// asentado"). El precio viene con el que pago el cliente y se puede cambiar
// "por las dudas": si cambia, cambian el subtotal y el total por la
// diferencia. Queda guardado que habia antes, quien y cuando. Un pedido
// facturado no se toca (src/lib/cambiar-articulo.ts).
async function buscarArticulosParaCambio__(
  orderId: string,
  q: string,
): Promise<{ arts?: { id: string; titulo: string; sku: string; publicado: boolean }[]; error?: string }> {
  const session = await sesionDe("pedidos");
  if (!session) return { error: await porQueNoPasa() };
  const noGerencia = soloGerencia(await yoDeUsuario(session.username).catch(() => null));
  if (noGerencia) return { error: noGerencia };
  const palabras = String(q ?? "").trim().split(/\s+/).filter((p) => p.length >= 2).slice(0, 5);
  if (!palabras.length) return { arts: [] };
  // Publicado es lo que la tienda muestra en el local del pedido.
  const order = await prisma.order.findUnique({ where: { id: orderId }, select: { branchId: true } });
  const branchId = order?.branchId ?? null;
  const ps = await prisma.product.findMany({
    where: {
      AND: palabras.map((p) => ({
        OR: [
          { title: { contains: p, mode: "insensitive" as const } },
          { sku: { contains: p, mode: "insensitive" as const } },
          { itemId: { contains: p, mode: "insensitive" as const } },
          { codigoSistema: { contains: p, mode: "insensitive" as const } },
          { codigoFabricante: { contains: p, mode: "insensitive" as const } },
        ],
      })),
    },
    take: 80,
    select: {
      id: true,
      title: true,
      sku: true,
      itemId: true,
      active: true,
      stock: true,
      sucursales: { where: { branchId: branchId ?? "" }, select: { active: true, stock: true } },
    },
  });
  const arts = ps.map((p) => ({
    id: p.id,
    titulo: p.title,
    sku: skuParaMostrar(p),
    publicado: publicadoEnElLocal(p, branchId ? p.sucursales[0] : null),
  }));
  return { arts: publicadosPrimero(arts).slice(0, 15) };
}

async function cambiarArticuloPedido__(
  orderId: string,
  itemId: string,
  nuevo: { productId: string } | { titulo: string; sku: string },
  precio: number,
): Promise<{ ok?: true; error?: string }> {
  const session = await sesionDe("pedidos");
  if (!session) return { error: await porQueNoPasa() };
  const noGerencia = soloGerencia(await yoDeUsuario(session.username).catch(() => null));
  if (noGerencia) return { error: noGerencia };

  try {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { items: { include: { product: true } }, facturaAdjunta: { select: { id: true } } },
    });
    if (!order) return { error: "El pedido no existe" };
    const no = revisarCambio({ facturado: !!order.cae, gbp: !!order.facturaAdjunta, status: order.status }, precio);
    if (no) return { error: no };
    const it = order.items.find((i) => i.id === itemId);
    if (!it) return { error: "Ese renglón no es de este pedido" };
    // De la tienda: el renglon pasa a la ficha nueva. A mano: sigue en la
    // ficha de antes (no hay otra) y se ve el nombre y el codigo escritos.
    let ahora: { productId: string; title: string; skuManual: string | null; sku: string };
    if ("productId" in nuevo) {
      const p = await prisma.product.findUnique({ where: { id: nuevo.productId } });
      if (!p) return { error: "El artículo nuevo no existe" };
      ahora = { productId: p.id, title: p.title, skuManual: null, sku: skuParaMostrar(p) };
    } else {
      const m = limpiarArticuloAMano(nuevo);
      if ("error" in m) return { error: m.error };
      ahora = { productId: it.productId, title: m.titulo, skuManual: m.sku, sku: m.sku || "sin código" };
    }
    if (
      ahora.productId === it.productId &&
      ahora.title === it.title &&
      ahora.skuManual === it.skuManual &&
      precio === it.price
    )
      return { error: "Es el mismo artículo con el mismo precio: no cambia nada." };

    const cambios = sumarCambio(it.cambios, {
      antes: { titulo: it.title, sku: skuDelRenglon(it), precio: it.price },
      ahora: { titulo: ahora.title, sku: ahora.sku, precio },
      por: session.username,
      el: new Date().toISOString(),
    });
    const t = totalesConCambio(order, itemId, precio);
    await prisma.$transaction([
      prisma.orderItem.update({
        where: { id: itemId },
        data: { productId: ahora.productId, title: ahora.title, skuManual: ahora.skuManual, price: precio, cambios },
      }),
      ...(t.subtotal !== order.subtotal || t.total !== order.total
        ? [prisma.order.update({ where: { id: orderId }, data: { subtotal: t.subtotal, total: t.total } })]
        : []),
    ]);
  } catch (e) {
    return { error: `Error al guardar: ${(e as Error).message}` };
  }

  revalidatePath("/admin/pedidos");
  revalidatePath(`/admin/pedidos/${orderId}`);
  revalidatePath("/admin");
  return { ok: true };
}

// Emite la nota de credito que anula la factura del pedido.
async function anularFactura__(
  orderId: string,
  motivo: string,
): Promise<{ ok?: true; cbteNro?: number; cae?: string; error?: string }> {
  const session = await sesionDe("pedidos");
  if (!session) return { error: await porQueNoPasa() };

  const { emitirNotaCredito } = await import("@/lib/afip/emitir");
  const r = await emitirNotaCredito(orderId, motivo);
  if (!r.ok) return { error: r.error };

  revalidatePath("/admin/pedidos");
  revalidatePath(`/admin/pedidos/${orderId}`);
  return { ok: true, cbteNro: r.cbteNro, cae: r.cae };
}

// Devuelve el link publico al comprobante, para mandarlo por WhatsApp.
//
// WhatsApp no deja adjuntar un archivo desde un link: lo que se manda es
// esta direccion, que abre el PDF. Lleva un token, asi que no sirve para
// espiar los comprobantes de otros pedidos.
async function linkDelComprobante__(
  orderId: string,
  tipo: "factura" | "nc" = "factura",
): Promise<{ link?: string; error?: string }> {
  const session = await sesionDe("pedidos");
  if (!session) return { error: await porQueNoPasa() };
  const { linkComprobante } = await import("@/lib/afip/link-publico");
  const { SITE_URL } = await import("@/lib/email");
  return { link: linkComprobante(SITE_URL, orderId, tipo) };
}

// La factura hecha en GBP (src/lib/factura-gbp.ts). Llega como FormData: el
// archivo y el numero, si lo cargaron. "Reemplazar" vuelve a pasar por aca y
// pisa la anterior.
async function adjuntarFacturaGbp__(orderId: string, form: FormData): Promise<{ ok?: true; error?: string }> {
  const session = await sesionDe("pedidos");
  if (!session) return { error: await porQueNoPasa() };

  const archivo = form.get("archivo");
  if (!(archivo instanceof File)) return { error: "No llegó el archivo." };
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  const r = revisarFacturaGbp({ nombre: archivo.name, bytes }, String(form.get("numero") ?? ""));
  if ("error" in r) return { error: r.error };

  try {
    const order = await prisma.order.findUnique({ where: { id: orderId }, select: { cae: true, status: true } });
    if (!order) return { error: "El pedido no existe" };
    const no = puedeAdjuntarFacturaGbp(order);
    if (no) return { error: no };
    const datos = {
      numero: r.numero,
      nombre: r.nombre,
      tipo: r.tipo,
      datos: Buffer.from(bytes),
      por: session.username,
      creadoEn: new Date(),
    };
    await prisma.facturaAdjunta.upsert({ where: { orderId }, create: { orderId, ...datos }, update: datos });
  } catch (e) {
    return { error: `Error al guardar: ${(e as Error).message}` };
  }

  revalidatePath("/admin/pedidos");
  revalidatePath(`/admin/pedidos/${orderId}`);
  return { ok: true };
}

// ---- Registro de actividad (src/lib/actividad.ts): cada accion, si sale
// bien, queda anotada con el usuario que la hizo. Damian, 19/11/2026:
// "quiero que cada modificacion ... quede asentado con el usuario que toco".
export async function updateOrderStatus(...a: Parameters<typeof updateOrderStatus__>): ReturnType<typeof updateOrderStatus__> {
  return conRegistro("updateOrderStatus", a, () => updateOrderStatus__(...a));
}
export async function deleteOrder(...a: Parameters<typeof deleteOrder__>): ReturnType<typeof deleteOrder__> {
  return conRegistro("deleteOrder", a, () => deleteOrder__(...a));
}
export async function facturarPedido(...a: Parameters<typeof facturarPedido__>): ReturnType<typeof facturarPedido__> {
  return conRegistro("facturarPedido", a, () => facturarPedido__(...a));
}
export async function actualizarDatosPedido(...a: Parameters<typeof actualizarDatosPedido__>): ReturnType<typeof actualizarDatosPedido__> {
  return conRegistro("actualizarDatosPedido", a, () => actualizarDatosPedido__(...a));
}
export async function anularFactura(...a: Parameters<typeof anularFactura__>): ReturnType<typeof anularFactura__> {
  return conRegistro("anularFactura", a, () => anularFactura__(...a));
}
export async function linkDelComprobante(...a: Parameters<typeof linkDelComprobante__>): ReturnType<typeof linkDelComprobante__> {
  return conRegistro("linkDelComprobante", a, () => linkDelComprobante__(...a));
}
export async function buscarArticulosParaCambio(...a: Parameters<typeof buscarArticulosParaCambio__>): ReturnType<typeof buscarArticulosParaCambio__> {
  return conRegistro("buscarArticulosParaCambio", a, () => buscarArticulosParaCambio__(...a));
}
export async function cambiarArticuloPedido(...a: Parameters<typeof cambiarArticuloPedido__>): ReturnType<typeof cambiarArticuloPedido__> {
  return conRegistro("cambiarArticuloPedido", a, () => cambiarArticuloPedido__(...a));
}
export async function adjuntarFacturaGbp(orderId: string, form: FormData): ReturnType<typeof adjuntarFacturaGbp__> {
  // Al registro va el pedido y el numero de la factura, no el archivo.
  return conRegistro("adjuntarFacturaGbp", [orderId, String(form.get("numero") ?? "")], () =>
    adjuntarFacturaGbp__(orderId, form),
  );
}

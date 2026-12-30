// Las ventas de la tienda web entran solas en CONESA SRL (V.0.12.192; el
// porqué y las reglas, en punto-venta-web-reglas.ts).
//
// Una vuelta cada 2 minutos (src/instrumentation.ts) mira los pedidos y deja a
// Punto como corresponde: la venta, el stock de Buenos Aires y la comisión de
// Mercado Pago. Es siempre la misma cuenta, así que repetirla (o cortarse por
// la mitad) no anota nada dos veces: cada cosa tiene su marca única.
//
// Solo LEE el pedido. El cobro (mp-control.ts), la factura y la tienda no se
// tocan, y nada de acá va a ARCA.
import { prisma } from "@/lib/db";
import { anotarError } from "@/lib/errores";
import { leerDetallePago } from "@/lib/mp-detalle";
import { leerArticulos } from "@/lib/punto-articulos";
import { paraLosArticulos } from "@/lib/punto-asociar";
import { aplicarAsociaciones } from "@/lib/punto-asociar-reglas";
import { anotarMovimiento, cuentaPorId } from "@/lib/punto-cuentas";
import { ajustarStockDe, crearDocumento, type DocumentoNuevo, editarPresupuesto, eliminarDocumento, STOCK_APARTE } from "@/lib/punto-documentos";
import { type ArticuloPrecio, costoDeCodigo } from "@/lib/punto-precio-reglas";
import {
  codigoWeb,
  comisionWeb,
  deAntes,
  firmaWeb,
  FORMA_WEB,
  queHacer,
  QUIEN_WEB,
  renglonesWeb,
  sumaWeb,
  VENTAS_WEB_DE_ANTES,
  VENTAS_WEB_DESDE,
} from "@/lib/punto-venta-web-reglas";
import { piezasParaBuscar } from "@/lib/sku";
import { contextoPrecioPunto } from "@/lib/tienda-desde-punto";

const SUCURSAL = "srl";
const DIA = 24 * 60 * 60_000;
/** Un pedido que nadie tocó en este tiempo ya está como tiene que estar. */
const MIRA = 45 * DIA;
const marcaDe = (orden: string) => `web-${orden}`;
const comisionDe = (orden: string) => `web-${orden}-comision`;

const PEDIDO = {
  include: { items: { include: { product: true }, orderBy: { id: "asc" } }, customer: true, branch: { select: { slug: true } } },
} as const;
const leerPedidos = (desde: Date) =>
  prisma.order.findMany({
    ...PEDIDO,
    where: { OR: [{ paidAt: { gte: VENTAS_WEB_DESDE }, updatedAt: { gte: desde } }, { number: { in: [...VENTAS_WEB_DE_ANTES] } }] },
    orderBy: { number: "asc" },
  });
type Pedido = Awaited<ReturnType<typeof leerPedidos>>[number];
/** Cuándo se pagó. Null = recién: la venta es de ahora. En las de antes, el día
 *  que dice Mercado Pago (paidAt es cuando se confirmó en el panel). */
const pagadaEl = (o: Pedido): Date | null => (deAntes(o.number) ? (leerDetallePago(o.mpRawResponse)?.aprobadoEl ?? o.paidAt) : null);

const objeto = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

/** Los costos y códigos de Punto: se leen una vez por vuelta y solo si entra
 *  o cambia una venta. */
async function preciosDePunto() {
  const [g, asoc, { ctx }] = await Promise.all([leerArticulos(), paraLosArticulos(), contextoPrecioPunto()]);
  const porCod = new Map<string, ArticuloPrecio & { iva?: number }>();
  for (const a of aplicarAsociaciones(g.articulos, asoc) as unknown as ArticuloPrecio[]) if (a && typeof a.cod === "string") porCod.set(a.cod.trim(), a);
  return { porCod, ctx };
}
type Precios = Awaited<ReturnType<typeof preciosDePunto>>;

function armar(o: Pedido, firma: string, cuentaId: string, { porCod, ctx }: Precios, idLocal: string, antes: { cod: string; costo: number }[] = []): DocumentoNuevo {
  const items = o.items.map((i) => {
    const aMano = i.skuManual != null;
    const cod = codigoWeb({ skuManual: i.skuManual, piezas: aMano ? null : piezasParaBuscar(i.product), product: i.product }, (c) => porCod.has(c)).slice(0, 60);
    const iva = Number(porCod.get(cod)?.iva ?? (aMano ? 21 : i.product.iva));
    return { cod, tit: i.title.replace(/[<>]/g, "").slice(0, 200), price: i.price, qty: i.qty, iva: iva === 10.5 ? 10.5 : 21, costo: costoDeCodigo(cod, porCod, ctx) };
  });
  const renglones = renglonesWeb(o, items, antes);
  const nombre = `${o.customer.firstName} ${o.customer.lastName}`.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
  return {
    idLocal,
    comp: `Venta web #${o.number}`,
    letra: null,
    tipo: "sin-comprobante",
    sucursal: SUCURSAL,
    pv: "0006",
    desdeNumero: 1,
    desdePedido: 1,
    vendedor: QUIEN_WEB,
    puesto: "Web",
    cliente: { id: "", n: nombre || "Consumidor final", t: "Consumidor Final", doc: o.customer.dni.replace(/[<>]/g, "").slice(0, 20) },
    forma: FORMA_WEB,
    desc: 0,
    deposito: "BA",
    traida: false,
    renglones,
    ...sumaWeb(renglones, o.total),
    total: o.total,
    origenId: null,
    actualizaDe: null,
    ventaId: null,
    cuentaId,
    dolares: null,
    pagos: null,
    redondeo: 0,
    notaPie: "",
    web: { orden: o.id, numero: o.number, firma },
    ...(deAntes(o.number) ? { fecha: pagadaEl(o), sinStock: true } : {}),
  };
}

/** La comisión del pago, como gasto de la misma cuenta. */
async function anotarComision(o: Pedido, cuentaId: string): Promise<void> {
  const monto = comisionWeb(leerDetallePago(o.mpRawResponse));
  const cuenta = monto > 0 ? await cuentaPorId(cuentaId) : null;
  if (!cuenta) return;
  const r = await anotarMovimiento(
    {
      idLocal: comisionDe(o.id), tipo: "gasto", cuentaId, cuentaDestinoId: null, monto, sentido: null,
      rubro: "Gastos bancarios", detalle: `Comisión de Mercado Pago · venta web #${o.number}`, iva: 0, reparto: null, fecha: pagadaEl(o)?.toISOString() ?? null,
    },
    cuenta, null, QUIEN_WEB,
  );
  if (typeof r === "string") throw new Error(r);
}

const deshacerComision = (orden: string) =>
  prisma.puntoMovimiento.updateMany({
    where: { idLocal: comisionDe(orden), anuladoEn: null },
    data: { anuladoEn: new Date(), anuladoPor: QUIEN_WEB, motivo: "La venta web se canceló, se devolvió o se eliminó" },
  });
const rehacerComision = (orden: string) =>
  prisma.puntoMovimiento.updateMany({
    where: { idLocal: comisionDe(orden), anuladoPor: QUIEN_WEB },
    data: { anuladoEn: null, anuladoPor: null, motivo: null, eliminadoEn: null, eliminadoPor: null },
  });

const seguro = <T extends object>(r: T | { error: string }): T => {
  if ("error" in r) throw new Error(String((r as { error: string }).error));
  return r as T;
};

let enCurso = false;

/** Una vuelta. Devuelve cuántas ventas entraron, cambiaron o se deshicieron. */
export async function ventasWebAPunto(): Promise<{ hechas: number }> {
  if (enCurso) return { hechas: 0 };
  enCurso = true;
  let hechas = 0;
  try {
    const desde = new Date(Date.now() - MIRA);
    const pedidos = await leerPedidos(desde);
    const marcas = pedidos.map((o) => marcaDe(o.id));
    const cargadas = await prisma.puntoDocumento.findMany({
      where: { OR: [{ idLocal: { in: marcas } }, { idLocal: { startsWith: "web-" }, createdAt: { gte: desde } }] },
      select: { id: true, idLocal: true, datos: true, eliminadoEn: true, eliminadoPor: true },
    });
    // Las cargadas cuyo pedido no vino: o nadie lo tocó en este tiempo, o lo borraron.
    const vino = new Set(marcas);
    const sueltas = cargadas.filter((d) => !d.eliminadoEn && !vino.has(d.idLocal));
    const estan = new Set(
      sueltas.length
        ? (await prisma.order.findMany({ where: { id: { in: sueltas.map((d) => d.idLocal.slice(4)) } }, select: { id: true } })).map((x) => marcaDe(x.id))
        : [],
    );
    const trabajo: { orden: string; numero: number | null; o: Pedido | null }[] = [
      ...pedidos.map((o) => ({ orden: o.id, numero: o.number, o })),
      ...sueltas.filter((d) => !estan.has(d.idLocal)).map((d) => ({ orden: d.idLocal.slice(4), numero: null, o: null })),
    ];
    if (!trabajo.length) return { hechas };
    const porMarca = new Map(cargadas.map((d) => [d.idLocal, d]));
    let precios: Promise<Precios> | null = null;
    const leerPrecios = () => (precios ??= preciosDePunto());
    const comisiones = new Map(
      (
        await prisma.puntoMovimiento.findMany({
          where: { idLocal: { in: trabajo.map((t) => comisionDe(t.orden)) } },
          select: { idLocal: true, anuladoEn: true, anuladoPor: true },
        })
      ).map((m) => [m.idLocal, m]),
    );
    const cuenta = await prisma.puntoCuenta.findFirst({ where: { sucursal: SUCURSAL, tipo: "mercadopago", activa: true }, orderBy: { creadoEn: "asc" } });

    for (const { orden, numero, o } of trabajo) {
      try {
        const v = porMarca.get(marcaDe(orden)) ?? null;
        const datos = objeto(v?.datos);
        const firma = o ? firmaWeb(o, o.items) : "";
        const que = queHacer(
          o && { status: o.status, paidAt: o.paidAt, paymentMethod: o.paymentMethod, mpStatus: o.mpStatus, sucursal: o.branch?.slug ?? null, deAntes: deAntes(o.number) },
          v && { eliminado: !!v.eliminadoEn, eliminadoPor: v.eliminadoPor, firma: String(objeto(datos.web).firma ?? "") },
          firma,
          VENTAS_WEB_DESDE,
        );
        let id = v?.id ?? null;
        let viva = !!v && !v.eliminadoEn;
        if (que === "deshacer" && v) {
          seguro(await eliminarDocumento(v.id, QUIEN_WEB, false));
          viva = false;
        } else if (que === "rehacer" && v) {
          // Si mientras tanto cambió un artículo, lo acomoda la próxima vuelta.
          seguro(await eliminarDocumento(v.id, QUIEN_WEB, true));
          viva = true;
        } else if (que === "crear" && o) {
          if (!cuenta) throw new Error("falta la cuenta de Mercado Pago de CONESA SRL en Cuentas y gastos");
          id = seguro(await crearDocumento(armar(o, firma, cuenta.id, await leerPrecios(), marcaDe(orden)), QUIEN_WEB)).doc.id;
          viva = true;
        } else if (que === "cambiar" && v && o) {
          const veces = Number(datos.ed) || 0;
          const antes = Array.isArray(datos.renglones) ? (datos.renglones as { cod: string; costo: number }[]) : [];
          const nuevo = armar(o, firma, cuenta?.id ?? "", await leerPrecios(), `${marcaDe(orden)}-e${veces + 1}`, antes);
          seguro(await editarPresupuesto({ id: v.id, base: veces }, nuevo, QUIEN_WEB));
        }
        if (que) hechas++;
        if (!id) continue;
        // El stock y la comisión van con la venta, también si la vuelta anterior
        // se cortó por la mitad o si una persona la eliminó o la recuperó. La
        // comisión que anuló una persona queda anulada.
        if (datos.stock !== STOCK_APARTE && datos.stock !== (viva ? "salio" : "devuelto")) await ajustarStockDe(id, true);
        const c = comisiones.get(comisionDe(orden));
        if (!viva) {
          if (c && !c.anuladoEn) await deshacerComision(orden);
        } else if (c?.anuladoEn) {
          if (c.anuladoPor === QUIEN_WEB) await rehacerComision(orden);
        } else if (!c && o) {
          const caja = String(objeto(datos.caja).id ?? "") || cuenta?.id;
          if (caja) await anotarComision(o, caja);
        }
      } catch (e) {
        await anotarError({
          donde: `venta web${numero ? ` #${numero}` : ""} en Punto`,
          que: `No pude pasarla a CONESA SRL; se prueba de nuevo en 2 minutos. ${String((e as Error)?.message || e).slice(0, 300)}`,
          tipo: "en el servidor, al pasar las ventas de la web a Punto",
          usuario: "sistema",
        });
      }
    }
    return { hechas };
  } finally {
    enCurso = false;
  }
}

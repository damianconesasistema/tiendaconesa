import { Prisma } from "@prisma/client";
import { conceptoPago } from "@/lib/punto-cuentas-reglas";
import { prisma } from "@/lib/db";
import { CLAVE_INGRESOS } from "@/lib/punto-articulos";
import {
  type EstadoFactura,
  type FacturaPrv,
  MAX_FACTURAS_PRV,
  type PedidoFactura,
  agendaDeFactura,
  clavePrv,
  facturaParaCompletar,
  facturasDelPago,
  nroFactura,
  repartirPagos,
} from "@/lib/punto-facturas-prv-reglas";

// Las facturas de cada proveedor (V.0.11.285; reglas en
// src/lib/punto-facturas-prv-reglas.ts). En un renglón de Setting, como el
// historial de los cambios: son pocas por proveedor y no hace falta tabla.

export const CLAVE_FACTURAS_PRV = "punto.proveedores.facturas";

type Guardado = { facturas: FacturaPrv[] };

async function leer(db: Pick<Prisma.TransactionClient, "setting">): Promise<Guardado> {
  const fila = await db.setting.findUnique({ where: { key: CLAVE_FACTURAS_PRV } });
  try {
    const d = fila ? (JSON.parse(fila.value) as Partial<Guardado>) : {};
    return { facturas: Array.isArray(d.facturas) ? d.facturas : [] };
  } catch {
    return { facturas: [] };
  }
}

/** Una factura con lo que ya se agendó o pagó de ella. */
export type FacturaVista = FacturaPrv & {
  /** "compra" = la cargada en Artículos → Adjuntar (sin el total). */
  origen?: "compra";
  /** Los pagos unidos a ella: ninguno, alguno pendiente, o todos pagados. */
  agenda: "" | "pendiente" | "pagado";
  /** V.0.12.74: ya se ingresó la mercadería (Adjuntar) con ese número. */
  mercaderia: boolean;
  /** V.0.12.74: cuánto está pagada (ver repartirPagos). */
  reparto: EstadoFactura;
};

/** V.0.12.74: un pago a ese proveedor ya pagado que no tiene ninguna factura. */
export type PagoSinFactura = { id: string; version: number; dia: string; forma: string; monto: number; moneda?: "USD"; sucursal: string; concepto: string };

export type FacturasDelProveedor = {
  facturas: FacturaVista[];
  sinFactura: PagoSinFactura[];
  aFavor: { id: string; monto: number; moneda?: "USD"; dia: string; forma: string }[];
};

const enUsd = (moneda: string): { moneda?: "USD" } => (moneda === "USD" ? { moneda: "USD" } : {});

/** Las facturas de un proveedor, la más nueva primero. Suma las facturas de
 *  compra subidas en Adjuntar que todavía no están, y reparte entre ellas los
 *  pagos de la agenda (los elegidos en el pago y los que tienen el número en
 *  el concepto). Sin la Agenda de pagos (ver.pagos) no van los pagos, solo
 *  cuánto falta; con sucursales fijas, solo los pagos de esas. */
export async function listarFacturasPrv(
  proveedor: string,
  ver: { pagos: boolean; sucursales: readonly string[] | null } = { pagos: true, sucursales: null },
): Promise<FacturasDelProveedor> {
  const k = clavePrv(proveedor);
  if (!k) return { facturas: [], sinFactura: [], aFavor: [] };
  const [g, ing, todos] = await Promise.all([
    leer(prisma),
    prisma.setting.findUnique({ where: { key: CLAVE_INGRESOS } }),
    prisma.puntoPago.findMany({
      where: { tipo: "pago-proveedor", estado: { in: ["pendiente", "pagado"] } },
      select: {
        id: true, version: true, estado: true, monto: true, moneda: true, pesos: true, montoPagado: true, pagadoDia: true, vence: true,
        forma: true, concepto: true, facturas: true, sucursal: true, proveedor: true,
      },
    }),
  ]);
  const propias = g.facturas.filter((f) => clavePrv(f.proveedor) === k).map((f) => ({ ...f }) as FacturaPrv & { origen?: "compra" });
  let compras: { factura?: string; proveedor?: string; fecha?: string; por?: string }[] = [];
  try {
    const d: unknown = ing ? JSON.parse(ing.value) : [];
    if (Array.isArray(d)) compras = d as typeof compras;
  } catch {
    compras = [];
  }
  const ingresadas = new Set<string>();
  for (const c of compras) {
    if (!c || clavePrv(c.proveedor) !== k) continue;
    const nro = nroFactura(c.factura);
    if (!nro) continue;
    ingresadas.add(nro);
    if (propias.some((f) => f.nro === nro)) continue;
    propias.push({
      id: "compra:" + nro,
      proveedorId: null,
      proveedor: String(c.proveedor),
      tipo: "",
      nro,
      fecha: typeof c.fecha === "string" ? c.fecha.slice(0, 10) : "",
      vence: "",
      monto: 0,
      dtoPago: 0,
      nota: "subida en Adjuntar",
      por: String(c.por || ""),
      creado: String(c.fecha || ""),
      origen: "compra",
    });
  }
  // Como antes de V.0.12.74: un concepto que menciona el número también une.
  const pagos = todos
    .filter((p) => clavePrv(p.proveedor) === k)
    .map((p) => ({ ...p, facturas: [...(p.facturas || []), ...propias.filter((f) => p.concepto.includes(f.nro)).map((f) => f.nro)] }));
  const r = repartirPagos(propias, pagos);
  const suyo = (suc: string) => ver.pagos && (!ver.sucursales || ver.sucursales.includes(suc));
  const sucDe = new Map(pagos.map((p) => [p.id, p]));
  const facturas: FacturaVista[] = propias.map((f) => {
    const unidos = pagos.filter((p) => facturasDelPago(p).includes(f.nro));
    const rep = r.porNro[f.nro] || { aPagar: 0, pagado: 0, agendado: 0, falta: null, pagos: [] };
    return {
      ...f,
      agenda: agendaDeFactura(rep, unidos),
      mercaderia: f.origen === "compra" || ingresadas.has(f.nro),
      reparto: { ...rep, pagos: rep.pagos.filter((x) => suyo(sucDe.get(x.id)?.sucursal || "")) },
    };
  });
  const sinFactura: PagoSinFactura[] = r.sinFactura
    .map((id) => sucDe.get(id))
    .filter((p): p is (typeof pagos)[number] => !!p && suyo(p.sucursal))
    .map((p) => ({ id: p.id, version: p.version, dia: p.pagadoDia || "", forma: p.forma, monto: p.montoPagado ?? p.monto, ...enUsd(p.moneda), sucursal: p.sucursal, concepto: conceptoPago(p.concepto) }));
  const aFavor = Object.entries(r.aFavor)
    .map(([id, monto]) => ({ p: sucDe.get(id), monto }))
    .filter((x) => !!x.p && suyo(x.p.sucursal))
    .map((x) => ({ id: x.p!.id, monto: x.monto, ...enUsd(x.p!.moneda), dia: x.p!.pagadoDia || "", forma: x.p!.forma }));
  facturas.sort((a, b) => (b.fecha || b.creado).localeCompare(a.fecha || a.creado));
  return { facturas, sinFactura, aFavor };
}

/** V.0.12.74: el archivo de la factura (lo que se subió). */
export type ArchivoFactura = { tipo: string; nombre: string; datos: Buffer; lectura: unknown };

/** Carga una factura. La misma otra vez (proveedor, tipo y número) no se
 *  repite: completa lo que le faltaba (total, vencimiento, descuento). Con
 *  extra.pisar (la subida con el archivo, ya revisada) lo que viene con dato
 *  reemplaza; con extra.archivo guarda el archivo (y lo que leyó la IA). */
export async function cargarFacturaPrv(
  p: PedidoFactura,
  por: string,
  extra: { pisar: boolean; archivo?: ArchivoFactura } = { pisar: false },
): Promise<{ factura: FacturaPrv; yaEstaba: boolean }> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext(${CLAVE_FACTURAS_PRV}))`;
    const g = await leer(tx);
    const ya = facturaParaCompletar(g.facturas, p, extra.pisar);
    let factura: FacturaPrv;
    if (ya) {
      const poner = <K extends keyof PedidoFactura>(c: K) => {
        const v = p[c];
        if (v && (extra.pisar || !(ya as PedidoFactura)[c])) (ya as PedidoFactura)[c] = v;
      };
      // V.0.12.157: la moneda va con el total: no cambia la de un total ya cargado.
      if (p.monto && (extra.pisar || !ya.monto)) ya.moneda = p.moneda;
      (["tipo", "monto", "vence", "fecha", "dtoPago", "proveedorId", "neto", "iva", "cuitEmisor", "cuitCliente"] as const).forEach(poner);
      if (extra.pisar && p.nota) ya.nota = p.nota;
      factura = ya;
    } else {
      factura = { ...p, id: "fp" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), por, creado: new Date().toISOString() };
      g.facturas.push(factura);
      if (g.facturas.length > MAX_FACTURAS_PRV) g.facturas = g.facturas.slice(-MAX_FACTURAS_PRV);
    }
    if (extra.archivo) {
      const a = extra.archivo;
      const lectura = a.lectura == null ? Prisma.DbNull : (a.lectura as Prisma.InputJsonValue);
      await tx.puntoFacturaPrvArchivo.upsert({
        where: { facturaId: factura.id },
        create: { facturaId: factura.id, tipo: a.tipo, nombre: a.nombre, datos: a.datos, lectura, usuario: por },
        update: { tipo: a.tipo, nombre: a.nombre, datos: a.datos, lectura, usuario: por, creadoEn: new Date() },
      });
      factura.archivo = a.nombre;
    }
    const value = JSON.stringify(g);
    await tx.setting.upsert({ where: { key: CLAVE_FACTURAS_PRV }, update: { value }, create: { key: CLAVE_FACTURAS_PRV, value } });
    return { factura, yaEstaba: !!ya };
  }, { maxWait: 15_000, timeout: 60_000 }); // con el archivo (hasta 6 MB), como los adjuntos de cobranzas
}

/** Saca una factura cargada (las de Adjuntar no se sacan de acá). */
export async function borrarFacturaPrv(id: string): Promise<FacturaPrv | null> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext(${CLAVE_FACTURAS_PRV}))`;
    const g = await leer(tx);
    const i = g.facturas.findIndex((f) => f.id === id);
    if (i < 0) return null;
    const [f] = g.facturas.splice(i, 1);
    await tx.puntoFacturaPrvArchivo.deleteMany({ where: { facturaId: id } });
    const value = JSON.stringify(g);
    await tx.setting.upsert({ where: { key: CLAVE_FACTURAS_PRV }, update: { value }, create: { key: CLAVE_FACTURAS_PRV, value } });
    return f;
  });
}

/** V.0.12.74: el archivo de una factura (para verlo o ingresar la mercadería). */
export async function archivoDeFactura(id: string): Promise<{ tipo: string; nombre: string; datos: Uint8Array } | null> {
  return prisma.puntoFacturaPrvArchivo.findUnique({ where: { facturaId: id }, select: { tipo: true, nombre: true, datos: true } });
}

/** V.0.12.74: lo que leyó la IA al subirla (los renglones para Adjuntar). */
export async function lecturaDeFactura(id: string): Promise<unknown> {
  const a = await prisma.puntoFacturaPrvArchivo.findUnique({ where: { facturaId: id }, select: { lectura: true } });
  return a ? a.lectura : null;
}

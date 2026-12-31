import { Prisma } from "@prisma/client";
import { conceptoPago } from "@/lib/punto-cuentas-reglas";
import { prisma } from "@/lib/db";
import { CLAVE_INGRESOS } from "@/lib/punto-articulos";
import {
  type EstadoFactura,
  type FacturaPrv,
  MAX_FACTURAS_PRV,
  type NotaDePago,
  type NotaElegida,
  type NotaParaPago,
  type PedidoFactura,
  agendaDeFactura,
  clavePrv,
  conceptoDeFactura,
  facturaParaCompletar,
  facturasDelPago,
  notasGuardadas,
  nroFactura,
  repartirPagos,
  saldoDeNota,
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

// ---------------------------------------- V.0.12.203: las notas y sus usos
const notaTxt = (n: Pick<FacturaPrv, "tipo" | "nro" | "clase">) => conceptoDeFactura(n).replace("Nota", "nota");
type Tx = Prisma.TransactionClient;
type UsoDeNotas = { id: string; estado: string; notas: NotaDePago[] };

/** De a uno: cargar, sacar o usar una nota. Así dos pagos a la vez no restan
 *  la misma. Se suelta solo al terminar la transacción. */
async function trabarFacturas(tx: Tx): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext(${CLAVE_FACTURAS_PRV}))`;
}
async function guardar(tx: Tx, g: Guardado): Promise<void> {
  const value = JSON.stringify(g);
  await tx.setting.upsert({ where: { key: CLAVE_FACTURAS_PRV }, update: { value }, create: { key: CLAVE_FACTURAS_PRV, value } });
}
/** Los pagos que tienen alguna nota puesta. */
async function usosDeNotas(db: Pick<Tx, "puntoPago">): Promise<UsoDeNotas[]> {
  const l = await db.puntoPago.findMany({
    where: { tipo: "pago-proveedor", estado: { in: ["pendiente", "pagado"] } },
    select: { id: true, estado: true, notas: true },
  });
  return l.map((p) => ({ ...p, notas: notasGuardadas(p.notas) })).filter((p) => p.notas.length);
}

/** Las notas elegidas para un pago, con lo que queda de cada una. Traba las
 *  facturas hasta que termine la transacción. String = por qué no. */
export async function notasParaPago(
  tx: Tx,
  pago: { id?: string; proveedor: string; moneda: string; sucursal: string; notas?: NotaDePago[] },
  elegidas: readonly NotaElegida[],
): Promise<NotaParaPago[] | string> {
  await trabarFacturas(tx);
  if (!elegidas.length) return [];
  const [g, usos] = await Promise.all([leer(tx), usosDeNotas(tx)]);
  const l: NotaParaPago[] = [];
  for (const e of elegidas) {
    const n = g.facturas.find((f) => f.id === e.id && f.clase);
    if (!n || !n.clase || clavePrv(n.proveedor) !== clavePrv(pago.proveedor)) return "Una de esas notas ya no está en el proveedor: cerrá la ventana y abrila de nuevo.";
    if ((n.moneda ?? "ARS") !== (pago.moneda === "USD" ? "USD" : "ARS"))
      return `La ${notaTxt(n)} está en ${n.moneda === "USD" ? "dólares" : "pesos"} y el pago en ${n.moneda === "USD" ? "pesos" : "dólares"}.`;
    if (n.sucursal && n.sucursal !== pago.sucursal) return `La ${notaTxt(n)} está a nombre de otra razón social: no se puede usar en este pago.`;
    // La de débito que ya tenía (una parte, si iba en cuotas) sigue igual.
    const era = pago.notas?.find((x) => x.id === n.id);
    const saldo = saldoDeNota(n, usos, pago.id) || (n.clase === "ND" ? era?.usa || 0 : 0);
    if (!(saldo > 0)) return `La ${notaTxt(n)} ya se usó en otro pago: cerrá la ventana y abrila de nuevo.`;
    l.push({ id: n.id, clase: n.clase, tipo: n.tipo, nro: n.nro, dto: e.dto, saldo });
  }
  return l;
}

/** Lo que tienen a favor sin restar, por proveedor (clavePrv): para avisarlo
 *  en la agenda. */
export type NotasLibres = Record<string, { sucursal: string; moneda: "ARS" | "USD"; monto: number }[]>;
export async function notasLibres(): Promise<NotasLibres> {
  const g = await leer(prisma), nc = g.facturas.filter((f) => f.clase === "NC");
  if (!nc.length) return {};
  const usos = await usosDeNotas(prisma), r: NotasLibres = {};
  for (const n of nc) {
    const monto = saldoDeNota(n, usos);
    if (monto > 0) (r[clavePrv(n.proveedor)] ??= []).push({ sucursal: n.sucursal ?? "", moneda: n.moneda ?? "ARS", monto });
  }
  return r;
}

/** Una factura que en realidad es una nota de crédito pasa a serlo (la que
 *  tenga ese número en el proveedor, o una nueva). */
export async function pasarFacturaANota(
  tx: Tx, p: { proveedor: string; proveedorId: string | null; nro: string; tipo: string; monto: number; moneda: "ARS" | "USD"; sucursal: string }, por: string,
): Promise<{ nota: FacturaPrv; dto: number }> {
  await trabarFacturas(tx);
  const g = await leer(tx), k = clavePrv(p.proveedor);
  const suyas = g.facturas.filter((f) => clavePrv(f.proveedor) === k && f.nro === p.nro);
  let nota = suyas.find((f) => f.clase === "NC"), dto = 0;
  const f = suyas.find((x) => !x.clase);
  if (f && !nota) {
    dto = f.dtoPago;
    Object.assign(f, { clase: "NC", sucursal: p.sucursal, dtoPago: 0, vence: "", monto: f.monto || p.monto, moneda: f.monto ? (f.moneda ?? "ARS") : p.moneda });
    nota = f;
  } else if (!nota) {
    nota = {
      id: "fp" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), clase: "NC", sucursal: p.sucursal, proveedorId: p.proveedorId, proveedor: p.proveedor,
      tipo: p.tipo, nro: p.nro, fecha: "", vence: "", monto: p.monto, moneda: p.moneda, dtoPago: 0, nota: "", por, creado: new Date().toISOString(),
    };
    g.facturas.push(nota);
  }
  await guardar(tx, g);
  return { nota, dto };
}

/** V.0.12.203: una nota del proveedor, con lo que queda y dónde se usó. */
export type NotaVista = FacturaPrv & {
  clase: "NC" | "ND";
  /** Sin usar todavía (con lo de todos los pagos). */
  saldo: number;
  usos: { id: string; estado: string; dia: string; forma: string; monto: number }[];
};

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
  notas: NotaVista[];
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
  if (!k) return { facturas: [], notas: [], sinFactura: [], aFavor: [] };
  const [g, ing, todos] = await Promise.all([
    leer(prisma),
    prisma.setting.findUnique({ where: { key: CLAVE_INGRESOS } }),
    prisma.puntoPago.findMany({
      where: { tipo: "pago-proveedor", estado: { in: ["pendiente", "pagado"] } },
      select: {
        id: true, version: true, estado: true, monto: true, moneda: true, pesos: true, montoPagado: true, pagadoDia: true, vence: true,
        forma: true, concepto: true, facturas: true, sucursal: true, proveedor: true, notas: true,
      },
    }),
  ]);
  const suyas = g.facturas.filter((f) => clavePrv(f.proveedor) === k), notas = suyas.filter((f) => f.clase);
  const propias = suyas.filter((f) => !f.clase).map((f) => ({ ...f }) as FacturaPrv & { origen?: "compra" });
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
  const conNotas = todos.map((p) => ({ ...p, notas: notasGuardadas(p.notas) }));
  const pagos = conNotas
    .filter((p) => clavePrv(p.proveedor) === k)
    .map((p) => ({ ...p, facturas: [...(p.facturas || []), ...propias.filter((f) => p.concepto.includes(f.nro)).map((f) => f.nro)] }));
  const r = repartirPagos([...propias, ...notas], pagos);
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
  const vistas = notas
    .filter((n) => !n.sucursal || !ver.sucursales || ver.sucursales.includes(n.sucursal))
    .map((n): NotaVista => ({
      ...n,
      clase: n.clase as "NC" | "ND",
      saldo: saldoDeNota(n, conNotas),
      usos: pagos
        .filter((p) => suyo(p.sucursal))
        .flatMap((p) => p.notas.filter((x) => x.id === n.id && x.monto > 0).map((x) => ({ id: p.id, estado: p.estado, dia: (p.estado === "pagado" ? p.pagadoDia : p.vence) || "", forma: p.forma, monto: x.monto }))),
    }))
    .sort((a, b) => (b.fecha || b.creado).localeCompare(a.fecha || a.creado));
  return { facturas, notas: vistas, sinFactura, aFavor };
}

/** V.0.12.74: el archivo de la factura (lo que se subió). */
export type ArchivoFactura = { tipo: string; nombre: string; datos: Buffer; lectura: unknown };

/** Carga una factura. La misma otra vez (proveedor, tipo y número) no se
 *  repite: completa lo que le faltaba (total, vencimiento, descuento). Con
 *  extra.pisar (la subida con el archivo, ya revisada) lo que viene con dato
 *  reemplaza; con extra.archivo guarda el archivo (y lo que leyó la IA).
 *  String = por qué no se pudo (V.0.12.203: el importe de una nota ya usada). */
export async function cargarFacturaPrv(
  p: PedidoFactura,
  por: string,
  extra: { pisar: boolean; archivo?: ArchivoFactura } = { pisar: false },
): Promise<{ factura: FacturaPrv; yaEstaba: boolean } | string> {
  return prisma.$transaction(async (tx) => {
    await trabarFacturas(tx);
    const g = await leer(tx);
    const ya = facturaParaCompletar(g.facturas, p, extra.pisar);
    let factura: FacturaPrv;
    if (ya?.clase && (Math.round(ya.monto * 100) !== Math.round(p.monto * 100) || (ya.moneda ?? "ARS") !== p.moneda)) {
      // El importe de una nota no se completa callado: o se corrige acá o no.
      if ((await usosDeNotas(tx)).some((x) => x.notas.some((n) => n.id === ya.id)))
        return `La ${notaTxt(ya)} ya está cargada con otro importe y se usó en un pago: sacala primero de ese pago.`;
      Object.assign(ya, { monto: p.monto, moneda: p.moneda });
    }
    if (ya) {
      const poner = <K extends keyof PedidoFactura>(c: K) => {
        const v = p[c];
        if (v && (extra.pisar || !(ya as PedidoFactura)[c])) (ya as PedidoFactura)[c] = v;
      };
      // V.0.12.157: la moneda va con el total: no cambia la de un total ya cargado.
      if (p.monto && (extra.pisar || !ya.monto)) ya.moneda = p.moneda;
      (["tipo", "monto", "vence", "fecha", "dtoPago", "proveedorId", "neto", "iva", "cuitEmisor", "cuitCliente"] as const).forEach(poner);
      if (extra.pisar && p.nota) ya.nota = p.nota;
      if (ya.clase && p.sucursal && !ya.sucursal) ya.sucursal = p.sucursal;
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
    await guardar(tx, g);
    return { factura, yaEstaba: !!ya };
  }, { maxWait: 15_000, timeout: 60_000 }); // con el archivo (hasta 6 MB), como los adjuntos de cobranzas
}

/** Saca una factura cargada (las de Adjuntar no se sacan de acá). String =
 *  por qué no (V.0.12.203: una nota que está puesta en un pago). */
export async function borrarFacturaPrv(id: string): Promise<FacturaPrv | string> {
  return prisma.$transaction(async (tx) => {
    await trabarFacturas(tx);
    const g = await leer(tx);
    const i = g.facturas.findIndex((f) => f.id === id);
    if (i < 0) return "Esa factura ya no estaba.";
    if (g.facturas[i].clase && (await usosDeNotas(tx)).some((x) => x.notas.some((n) => n.id === id)))
      return `La ${notaTxt(g.facturas[i])} está puesta en un pago: sacala primero de ese pago, con «NC / ND» en la agenda.`;
    const [f] = g.facturas.splice(i, 1);
    await tx.puntoFacturaPrvArchivo.deleteMany({ where: { facturaId: id } });
    await guardar(tx, g);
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

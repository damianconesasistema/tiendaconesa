import { Prisma, type PuntoDevolucion, type PuntoScrap } from "@prisma/client";
import { prisma } from "@/lib/db";
import { type StockArticulo, articuloEnTx, codigosEnTx, moverStockEnTx } from "@/lib/punto-articulos";
import { siguienteDevolucion } from "@/lib/punto-documentos";
import {
  type Dep,
  type PedidoNC,
  type PedidoScrap,
  type RenglonScrap,
  armarRemito,
  cambioDeArticulo,
  enScrapPorArticulo,
  esDep,
  faltaParaScrap,
  revisarPase,
  esComboPorCodigo,
} from "@/lib/punto-scrap-reglas";

// Scrap y remito de devolucion al proveedor, en la base (migracion 70,
// V.0.12.39). Las reglas estan en src/lib/punto-scrap-reglas.ts.
// - El stock del articulo sigue siendo el total: pasar a scrap no lo toca;
//   armar el remito lo baja (moverStockEnTx) en la misma transaccion que
//   marca los renglones devueltos; anularlo lo vuelve a subir.
// - Todo lo que escribe pasa por un candado (pg_advisory_xact_lock): dos
//   puestos a la vez no pasan a scrap mas de lo que hay para vender, ni
//   meten el mismo renglon en dos remitos.
// - Repetido (doble clic, corte): el idLocal es unico y se devuelve lo que
//   ya estaba.
// - Nada se borra.

const CANDADO = "punto.scrap";
const TIEMPO = { maxWait: 15_000, timeout: 60_000 };

class NoSePudo extends Error {}

async function candado(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext(${CANDADO}))`;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

const renglonDe = (r: PuntoScrap): RenglonScrap => ({
  id: r.id,
  cod: r.cod,
  tit: r.tit,
  fab: r.fab,
  dep: esDep(r.dep) ? r.dep : "BA",
  cant: r.cant,
  proveedorId: r.proveedorId,
  proveedor: r.proveedor,
  motivo: r.motivo,
  estado: r.estado === "devuelto" || r.estado === "sacado" ? r.estado : "pendiente",
  usuario: r.usuario,
  creadoEn: r.creadoEn.toISOString(),
  devolucionId: r.devolucionId,
  resueltoEn: iso(r.resueltoEn),
  resueltoPor: r.resueltoPor,
  antes: r.antes,
  cambioPor: r.cambioPor,
  cambioEn: iso(r.cambioEn),
  sumado: r.sumado,
});

export type RenglonDevuelto = { scrapId: string; cod: string; fab: string; tit: string; cant: number; motivo: string };

export type Devolucion = {
  id: string;
  numero: number;
  sucursal: string;
  dep: Dep;
  proveedorId: string | null;
  proveedor: string;
  proveedorCuit: string;
  proveedorDomicilio: string;
  renglones: RenglonDevuelto[];
  unidades: number;
  nota: string;
  usuario: string;
  creadoEn: string;
  resolucion: "" | "nc" | "sin-nc";
  ncNumero: string;
  ncFecha: string;
  ncImporte: number | null;
  ncNota: string;
  ncPor: string | null;
  ncEn: string | null;
  anuladoEn: string | null;
  anuladoPor: string | null;
  motivoAnula: string | null;
};

function renglonesDe(x: unknown): RenglonDevuelto[] {
  if (!Array.isArray(x)) return [];
  return x
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => ({
      scrapId: String(r.scrapId ?? ""),
      cod: String(r.cod ?? ""),
      fab: String(r.fab ?? ""),
      tit: String(r.tit ?? ""),
      cant: Number(r.cant) || 0,
      motivo: String(r.motivo ?? ""),
    }));
}

const devolucionDe = (d: PuntoDevolucion): Devolucion => ({
  id: d.id,
  numero: d.numero,
  sucursal: d.sucursal,
  dep: esDep(d.dep) ? d.dep : "BA",
  proveedorId: d.proveedorId,
  proveedor: d.proveedor,
  proveedorCuit: d.proveedorCuit,
  proveedorDomicilio: d.proveedorDomicilio,
  renglones: renglonesDe(d.renglones),
  unidades: d.unidades,
  nota: d.nota,
  usuario: d.usuario,
  creadoEn: d.creadoEn.toISOString(),
  resolucion: d.resolucion === "nc" || d.resolucion === "sin-nc" ? d.resolucion : "",
  ncNumero: d.ncNumero,
  ncFecha: d.ncFecha,
  ncImporte: d.ncImporte,
  ncNota: d.ncNota,
  ncPor: d.ncPor,
  ncEn: iso(d.ncEn),
  anuladoEn: iso(d.anuladoEn),
  anuladoPor: d.anuladoPor,
  motivoAnula: d.motivoAnula,
});

const esRepetido = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/** Lo que esta en scrap de cada articulo, por deposito (para la pagina). */
export async function enScrap(): Promise<Record<string, { BA: number; TS: number }>> {
  const filas = await prisma.puntoScrap.findMany({ where: { estado: "pendiente" }, select: { cod: true, dep: true, cant: true, estado: true } });
  return enScrapPorArticulo(filas.map((f) => ({ cod: f.cod, dep: esDep(f.dep) ? f.dep : "BA", cant: f.cant, estado: "pendiente" as const })));
}

async function pendientesDe(tx: Prisma.TransactionClient, cod: string, dep: Dep): Promise<number> {
  const r = await tx.puntoScrap.aggregate({ where: { cod, dep, estado: "pendiente" }, _sum: { cant: true } });
  return Number(r._sum.cant) || 0;
}

/** sumar: la unidad esta pero no figura en el stock (Gerencia): se le suma lo
 *  que falta en la misma transaccion, asi para vender queda igual. */
export async function pasarAScrap(
  p: PedidoScrap,
  quien: string,
  sumar = false,
): Promise<{ renglon: RenglonScrap; yaEstaba: boolean; stock: StockArticulo[] } | string> {
  const antes = await prisma.puntoScrap.findUnique({ where: { idLocal: p.idLocal } });
  if (antes) return { renglon: renglonDe(antes), yaEstaba: true, stock: [] };
  try {
    const { fila, stock } = await prisma.$transaction(async (tx) => {
      await candado(tx);
      const art = await articuloEnTx(tx, p.cod);
      const piezas = p.cod.includes("+") ? await codigosEnTx(tx, p.cod.split("+").map((x) => x.trim())) : new Set<string>();
      const hay = art ? { stockBA: Number(art.stockBA) || 0, stockTS: Number(art.stockTS) || 0, combo: art.combo, fracciona: art.fracciona } : null;
      const enScrapDep = await pendientesDe(tx, p.cod, p.dep);
      const no = revisarPase(p, hay, enScrapDep, esComboPorCodigo(p.cod, (c) => piezas.has(c)), sumar);
      if (no) throw new NoSePudo(no);
      const sumado = sumar && hay ? faltaParaScrap(p, hay, enScrapDep) : 0;
      const stock = sumado ? await moverStockEnTx(tx, p.dep, [{ cod: p.cod, cant: sumado }], true) : [];
      const fila = await tx.puntoScrap.create({
        data: {
          idLocal: p.idLocal,
          cod: p.cod,
          tit: String(art?.tit ?? "").slice(0, 200),
          fab: String(art?.fab ?? "").slice(0, 60),
          dep: p.dep,
          cant: p.cant,
          proveedorId: p.proveedorId,
          proveedor: p.proveedor,
          motivo: p.motivo,
          usuario: quien,
          sumado,
        },
      });
      return { fila, stock };
    }, TIEMPO);
    return { renglon: renglonDe(fila), yaEstaba: false, stock };
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    if (esRepetido(e)) {
      const ya = await prisma.puntoScrap.findUnique({ where: { idLocal: p.idLocal } });
      if (ya) return { renglon: renglonDe(ya), yaEstaba: true, stock: [] };
    }
    throw e;
  }
}

export async function renglonPorId(id: string): Promise<RenglonScrap | null> {
  const r = await prisma.puntoScrap.findUnique({ where: { id } });
  return r ? renglonDe(r) : null;
}

/** Fue un error: vuelve a estar para vender. Queda anotado quien y cuando. */
export async function sacarDeScrap(id: string, quien: string): Promise<RenglonScrap | string> {
  return prisma.$transaction(async (tx) => {
    await candado(tx);
    const n = await tx.puntoScrap.updateMany({
      where: { id, estado: "pendiente" },
      data: { estado: "sacado", resueltoEn: new Date(), resueltoPor: quien },
    });
    if (!n.count) return "Ese renglón ya no está en scrap: recargá la lista.";
    return renglonDe(await tx.puntoScrap.findUniqueOrThrow({ where: { id } }));
  }, TIEMPO);
}

/** El proveedor o el motivo de un renglon que sigue en scrap y, con `cod`, el
 *  articulo (V.0.12.143): el de antes vuelve a estar para vender y el correcto
 *  deja de estarlo, sin mover el stock. Con `sumar` (V.0.12.144), si la unidad
 *  del correcto no figuraba, se le suma. Lo que se le habia sumado al de antes
 *  se le saca: esa unidad no era de el. */
export async function cambiarRenglon(
  id: string,
  c: { proveedorId: string | null; proveedor: string; motivo: string; cod?: string; sumar?: boolean },
  quien: string,
): Promise<{ renglon: RenglonScrap; stock: StockArticulo[] } | string> {
  return prisma.$transaction(async (tx) => {
    await candado(tx);
    const fila = await tx.puntoScrap.findUnique({ where: { id } });
    if (!fila || fila.estado !== "pendiente") return "Ese renglón ya no está en scrap: recargá la lista.";
    const r = renglonDe(fila);
    let otro = {};
    let stock: StockArticulo[] = [];
    if (c.cod && c.cod !== r.cod) {
      const art = await articuloEnTx(tx, c.cod);
      const piezas = c.cod.includes("+") ? await codigosEnTx(tx, c.cod.split("+").map((x) => x.trim())) : new Set<string>();
      const hay = art
        ? { cod: c.cod, tit: String(art.tit ?? ""), fab: String(art.fab ?? ""), stockBA: Number(art.stockBA) || 0, stockTS: Number(art.stockTS) || 0, combo: art.combo, fracciona: art.fracciona }
        : null;
      const enScrapDep = await pendientesDe(tx, c.cod, r.dep);
      const x = cambioDeArticulo(r, hay, enScrapDep, esComboPorCodigo(c.cod, (k) => piezas.has(k)), quien, new Date(), c.sumar === true);
      if (typeof x === "string") return x;
      const sumado = c.sumar && hay ? faltaParaScrap(r, hay, enScrapDep) : 0;
      const movs = [{ cod: r.cod, cant: -fila.sumado }, { cod: c.cod, cant: sumado }].filter((m) => m.cant);
      if (movs.length) stock = await moverStockEnTx(tx, r.dep, movs, true);
      otro = { ...x, sumado };
    }
    const nueva = await tx.puntoScrap.update({
      where: { id },
      data: { proveedorId: c.proveedorId, proveedor: c.proveedor, motivo: c.motivo, ...otro },
    });
    return { renglon: renglonDe(nueva), stock };
  }, TIEMPO);
}

export const DIAS_REMITOS = 180;

/** Lo pendiente de esos depositos, y los remitos: todos los que esperan la
 *  nota de credito y el resto de los ultimos 180 dias. */
export async function listarScrap(deps: readonly Dep[]): Promise<{ pendientes: RenglonScrap[]; devoluciones: Devolucion[] }> {
  const desde = new Date(Date.now() - DIAS_REMITOS * 86_400_000);
  const [pend, devs] = await Promise.all([
    prisma.puntoScrap.findMany({ where: { estado: "pendiente", dep: { in: [...deps] } }, orderBy: { creadoEn: "desc" }, take: 3000 }),
    prisma.puntoDevolucion.findMany({
      where: { dep: { in: [...deps] }, OR: [{ creadoEn: { gte: desde } }, { resolucion: "", anuladoEn: null }] },
      orderBy: { numero: "desc" },
      take: 1000,
    }),
  ]);
  return { pendientes: pend.map(renglonDe), devoluciones: devs.map(devolucionDe) };
}

export async function devolucionPorId(id: string): Promise<Devolucion | null> {
  const d = await prisma.puntoDevolucion.findUnique({ where: { id } });
  return d ? devolucionDe(d) : null;
}

/** Arma el remito de devolucion: numero nuevo, los renglones pasan a
 *  "devuelto" y las unidades salen del stock del deposito, todo junto. */
export async function armarDevolucion(
  p: { idLocal: string; ids: string[]; sucursal: string; nota: string },
  datosProveedor: (proveedorId: string | null, nombre: string) => Promise<{ proveedor: string; cuit: string; domicilio: string }>,
  quien: string,
): Promise<{ devolucion: Devolucion; yaEstaba: boolean; stock: StockArticulo[] } | string> {
  const antes = await prisma.puntoDevolucion.findUnique({ where: { idLocal: p.idLocal } });
  if (antes) return { devolucion: devolucionDe(antes), yaEstaba: true, stock: [] };
  try {
    const r = await prisma.$transaction(async (tx) => {
      await candado(tx);
      const filas = await tx.puntoScrap.findMany({ where: { id: { in: [...new Set(p.ids)] } } });
      const a = armarRemito(filas.map(renglonDe), p.ids, p.sucursal);
      if (typeof a === "string") throw new NoSePudo(a);
      const prov = await datosProveedor(a.proveedorId, a.proveedor);
      const numero = await siguienteDevolucion(tx);
      const renglones: RenglonDevuelto[] = a.renglones.map((x) => ({ scrapId: x.id, cod: x.cod, fab: x.fab, tit: x.tit, cant: x.cant, motivo: x.motivo }));
      const unidades = Math.round(a.renglones.reduce((s, x) => s + x.cant, 0) * 1000) / 1000;
      const d = await tx.puntoDevolucion.create({
        data: {
          idLocal: p.idLocal,
          numero,
          sucursal: p.sucursal,
          dep: a.dep,
          proveedorId: a.proveedorId,
          proveedor: prov.proveedor || a.proveedor,
          proveedorCuit: prov.cuit,
          proveedorDomicilio: prov.domicilio,
          renglones: renglones as unknown as Prisma.InputJsonValue,
          unidades,
          nota: p.nota,
          usuario: quien,
        },
      });
      const n = await tx.puntoScrap.updateMany({
        where: { id: { in: a.renglones.map((x) => x.id) }, estado: "pendiente" },
        data: { estado: "devuelto", devolucionId: d.id, resueltoEn: new Date(), resueltoPor: quien },
      });
      if (n.count !== a.renglones.length) throw new NoSePudo("Algo de lo tildado ya no está en scrap: recargá la lista.");
      const stock = await moverStockEnTx(tx, a.dep, a.renglones.map((x) => ({ cod: x.cod, cant: -x.cant })));
      return { d, stock };
    }, TIEMPO);
    return { devolucion: devolucionDe(r.d), yaEstaba: false, stock: r.stock };
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    if (esRepetido(e)) {
      const ya = await prisma.puntoDevolucion.findUnique({ where: { idLocal: p.idLocal } });
      if (ya) return { devolucion: devolucionDe(ya), yaEstaba: true, stock: [] };
    }
    throw e;
  }
}

/** El remito se anula (no se borra): sus renglones vuelven a scrap y las
 *  unidades vuelven al stock del deposito. */
export async function anularDevolucion(
  id: string,
  quien: string,
  motivo: string,
): Promise<{ devolucion: Devolucion; stock: StockArticulo[] } | string> {
  try {
    const r = await prisma.$transaction(async (tx) => {
      await candado(tx);
      const n = await tx.puntoDevolucion.updateMany({
        where: { id, anuladoEn: null },
        data: { anuladoEn: new Date(), anuladoPor: quien, motivoAnula: motivo },
      });
      if (!n.count) throw new NoSePudo("Ese remito ya estaba anulado (o no está): recargá la lista.");
      const d = await tx.puntoDevolucion.findUniqueOrThrow({ where: { id } });
      const filas = await tx.puntoScrap.findMany({ where: { devolucionId: id, estado: "devuelto" } });
      await tx.puntoScrap.updateMany({
        where: { devolucionId: id, estado: "devuelto" },
        data: { estado: "pendiente", devolucionId: null, resueltoEn: null, resueltoPor: null },
      });
      const dep: Dep = esDep(d.dep) ? d.dep : "BA";
      const stock = filas.length ? await moverStockEnTx(tx, dep, filas.map((x) => ({ cod: x.cod, cant: x.cant }))) : [];
      return { d, stock };
    }, TIEMPO);
    return { devolucion: devolucionDe(r.d), stock: r.stock };
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
}

/** La nota de credito del proveedor (o que se resolvio sin ella). Se puede
 *  corregir; en un remito anulado, no. */
export async function anotarNC(p: PedidoNC, quien: string): Promise<Devolucion | string> {
  const n = await prisma.puntoDevolucion.updateMany({
    where: { id: p.id, anuladoEn: null },
    data: {
      resolucion: p.resolucion,
      ncNumero: p.numero,
      ncFecha: p.fecha,
      ncImporte: p.importe,
      ncNota: p.nota,
      ncPor: quien,
      ncEn: new Date(),
    },
  });
  if (!n.count) return "Ese remito está anulado (o ya no está): recargá la lista.";
  const d = await devolucionPorId(p.id);
  return d ?? "Ese remito ya no está.";
}

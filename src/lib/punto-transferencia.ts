import { Prisma, type PuntoTransferencia } from "@prisma/client";
import { prisma } from "@/lib/db";
import { type StockArticulo, articulosEnTx, moverStockEnTx, piezasEnTx } from "@/lib/punto-articulos";
import { siguienteTransferencia } from "@/lib/punto-documentos";
import {
  type EnCamino,
  type EstadoEnvio,
  type Movido,
  type PedidoEnvio,
  type PedidoLlegada,
  type PedidoResolucion,
  type RenglonEnvio,
  type Resolucion,
  alAnular,
  armarRenglones,
  elegirEmisora,
  enCaminoPorArticulo,
  estadoDe,
  faltaTotal,
  mismoPedido,
  movimientos,
  recibir,
  resolver,
  totalDe,
  unidadesDe,
} from "@/lib/punto-transferencia-reglas";

// Los retiros de Buenos Aires a Córdoba en la base (migración 78). Las reglas
// están en src/lib/punto-transferencia-reglas.ts; el diseño, en
// docs/superpowers/specs/2026-12-12-transferencia-design.md.
// - El stock se mueve en la misma transacción que guarda el retiro: o las dos
//   cosas, o ninguna.
// - Todo lo que escribe pasa por un candado (pg_advisory_xact_lock) y lee el
//   retiro después de tomarlo: si Buenos Aires anula mientras Córdoba recibe,
//   gana el primero y el otro ve lo que quedó.
// - Repetido (doble toque, corte): se devuelve lo que ya estaba y no se mueve
//   nada otra vez.
// - Nada se borra.

const CANDADO = "punto.transferencia";
const TIEMPO = { maxWait: 15_000, timeout: 60_000 };
const DIAS = 180;
const ID_VALIDO = /^[A-Za-z0-9_-]{1,40}$/;

class NoSePudo extends Error {}

async function candado(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext(${CANDADO}))`;
}

export type Quien = { usuario: string; nombre: string };

export type Envio = {
  id: string;
  numero: number;
  creadoEn: string;
  sucursal: string;
  usuario: string;
  nombre: string;
  lleva: string;
  patente: string;
  nota: string;
  renglones: RenglonEnvio[];
  unidades: number;
  total: number;
  estado: EstadoEnvio;
  recibido: number[] | null;
  recibidoEn: string | null;
  recibidoPor: string | null;
  recibidoNombre: string | null;
  resoluciones: Resolucion[];
  /** Unidades que faltan y todavía nadie dijo qué pasó. */
  falta: number;
  anuladoEn: string | null;
  anuladoPor: string | null;
  motivoAnula: string | null;
};
export type Hecho = { envio: Envio; yaEstaba: boolean; stock: StockArticulo[] };

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const lista = <T>(x: unknown): T[] => (Array.isArray(x) ? (x as T[]) : []);

const movidoDe = (f: Pick<PuntoTransferencia, "renglones" | "recibido" | "resoluciones" | "anuladoEn">): Movido => ({
  renglones: lista<RenglonEnvio>(f.renglones),
  recibido: Array.isArray(f.recibido) ? (f.recibido as number[]) : null,
  resoluciones: lista<Resolucion>(f.resoluciones),
  anulado: !!f.anuladoEn,
});

function envioDe(f: PuntoTransferencia): Envio {
  const m = movidoDe(f);
  return {
    id: f.id,
    numero: f.numero,
    creadoEn: f.creadoEn.toISOString(),
    sucursal: f.sucursal,
    usuario: f.usuario,
    nombre: f.nombre,
    lleva: f.lleva,
    patente: f.patente,
    nota: f.nota,
    renglones: m.renglones,
    unidades: f.unidades,
    total: f.total,
    estado: estadoDe(m),
    recibido: m.recibido,
    recibidoEn: iso(f.recibidoEn),
    recibidoPor: f.recibidoPor,
    recibidoNombre: f.recibidoNombre,
    resoluciones: m.resoluciones,
    falta: faltaTotal(m),
    anuladoEn: iso(f.anuladoEn),
    anuladoPor: f.anuladoPor,
    motivoAnula: f.motivoAnula,
  };
}

/** Una transacción con el candado tomado. Lo que no se puede vuelve como
 *  texto, y no queda nada a medias. */
export async function conCandado<T>(hacer: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T | string> {
  try {
    return await prisma.$transaction(async (tx) => {
      await candado(tx);
      return hacer(tx);
    }, TIEMPO);
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
}

async function elEnvio(tx: Prisma.TransactionClient, id: string): Promise<PuntoTransferencia> {
  const f = ID_VALIDO.test(id) ? await tx.puntoTransferencia.findUnique({ where: { id } }) : null;
  if (!f) throw new NoSePudo("Ese retiro no está: recargá la lista.");
  return f;
}

/** El stock de ahora de lo que movió ese retiro. Es la respuesta a un pedido
 *  repetido: la página del que lo reintentó (un corte) quedó con el de antes. */
async function stockDe(tx: Prisma.TransactionClient, renglones: RenglonEnvio[]): Promise<StockArticulo[]> {
  const cods = movimientos(renglones, renglones.map((r) => r.cant)).map((m) => m.cod);
  const arts = await articulosEnTx(tx, [...new Set(cods)]);
  return [...arts.values()].map((a) => ({ cod: a.cod, BA: Number(a.stockBA) || 0, TS: Number(a.stockTS) || 0 }));
}

/* -------------------------------------------------------------- escribir */

/** Guarda el retiro y baja el stock de Buenos Aires. `distinto`: ya estaba
 *  guardado (se había cortado la respuesta) con otra cosa que la de ahora. */
export async function enviar(
  p: PedidoEnvio,
  quien: Quien,
  sucursales: readonly string[] | null,
): Promise<(Hecho & { distinto: boolean }) | string> {
  const emisora = elegirEmisora(p.de, sucursales);
  if ("error" in emisora) return emisora.error;
  return conCandado(async (tx) => {
    const ya = await tx.puntoTransferencia.findUnique({ where: { idLocal: p.idLocal } });
    if (ya) {
      const envio = envioDe(ya);
      const distinto = !mismoPedido(envio.renglones, p.renglones) || envio.sucursal !== emisora.de || envio.lleva !== p.lleva || envio.patente !== p.patente || envio.nota !== p.nota;
      return { envio, yaEstaba: true, distinto, stock: await stockDe(tx, envio.renglones) };
    }
    const cods = p.renglones.map((r) => r.cod);
    const arts = await articulosEnTx(tx, cods);
    const piezas = await piezasEnTx(tx, cods);
    const renglones = armarRenglones(
      p.renglones,
      (cod) => {
        const a = arts.get(cod);
        return a ? { tit: a.tit, fab: a.fab ?? "", fracciona: a.fracciona === true } : null;
      },
      piezas,
    );
    if (typeof renglones === "string") throw new NoSePudo(renglones);
    const stock = await moverStockEnTx(tx, "BA", movimientos(renglones, renglones.map((r) => r.cant), -1), true);
    const f = await tx.puntoTransferencia.create({
      data: {
        idLocal: p.idLocal,
        numero: await siguienteTransferencia(tx),
        sucursal: emisora.de,
        usuario: quien.usuario,
        nombre: quien.nombre,
        lleva: p.lleva,
        patente: p.patente,
        nota: p.nota,
        renglones: renglones as unknown as Prisma.InputJsonValue,
        unidades: unidadesDe(renglones),
        total: totalDe(renglones),
      },
    });
    return { envio: envioDe(f), yaEstaba: false, distinto: false, stock };
  });
}

/** Córdoba dice qué llegó: sube su stock. Una sola vez. */
export async function recibirEnvio(p: PedidoLlegada, quien: Quien): Promise<Hecho | string> {
  return conCandado(async (tx) => {
    const f = await elEnvio(tx, p.id);
    const m = movidoDe(f);
    if (m.anulado) throw new NoSePudo("Ese retiro está anulado: no se puede recibir.");
    if (m.recibido) return { envio: envioDe(f), yaEstaba: true, stock: await stockDe(tx, m.renglones) };
    const recibido = recibir(m.renglones, p);
    if (typeof recibido === "string") throw new NoSePudo(recibido);
    const stock = await moverStockEnTx(tx, "TS", movimientos(m.renglones, recibido), true);
    const listo = await tx.puntoTransferencia.update({
      where: { id: f.id },
      data: {
        recibido: recibido as unknown as Prisma.InputJsonValue,
        recibidoEn: new Date(),
        recibidoPor: quien.usuario,
        recibidoNombre: quien.nombre,
        estado: estadoDe({ ...m, recibido }),
      },
    });
    return { envio: envioDe(listo), yaEstaba: false, stock };
  });
}

/** Qué pasó con (parte de) lo que faltó de un artículo. */
export async function resolverFaltante(p: PedidoResolucion, quien: Quien): Promise<(Hecho & { resolucion: Resolucion }) | string> {
  return conCandado(async (tx) => {
    const f = await elEnvio(tx, p.id);
    const m = movidoDe(f);
    const r = resolver(m, p, quien, new Date().toISOString());
    if (typeof r === "string") throw new NoSePudo(r);
    if (r.repetido) return { envio: envioDe(f), yaEstaba: true, resolucion: r.resolucion, stock: await stockDe(tx, m.renglones) };
    const stock = r.dep ? await moverStockEnTx(tx, r.dep, r.movs, true) : [];
    const resoluciones = [...m.resoluciones, r.resolucion];
    const listo = await tx.puntoTransferencia.update({
      where: { id: f.id },
      data: { resoluciones: resoluciones as unknown as Prisma.InputJsonValue, estado: estadoDe({ ...m, resoluciones }) },
    });
    return { envio: envioDe(listo), yaEstaba: false, resolucion: r.resolucion, stock };
  });
}

/** Anula y deja los dos depósitos como antes del retiro. `estaba`: el estado
 *  que veía el que lo anula; si cambió en el medio, no se anula a ciegas. */
export async function anularEnvio(
  p: { id: string; motivo: string; estaba: string },
  quien: Quien,
  anulaRecibido: boolean,
): Promise<Hecho | string> {
  return conCandado(async (tx) => {
    const f = await elEnvio(tx, p.id);
    const m = movidoDe(f);
    if (m.anulado) return { envio: envioDe(f), yaEstaba: true, stock: await stockDe(tx, m.renglones) };
    const estado = estadoDe(m);
    if (p.estaba !== estado)
      throw new NoSePudo(
        p.estaba === "camino" && m.recibido
          ? "Córdoba lo recibió recién: no se anuló. Volvé a abrirlo para ver qué llegó."
          : "Cambió mientras lo mirabas: no se anuló. Volvé a abrirlo.",
      );
    if (m.recibido && !anulaRecibido) throw new NoSePudo("Ya lo recibió Córdoba: anularlo lo hace quien administra los usuarios de Punto.");
    const v = alAnular(m);
    const enBA = await moverStockEnTx(tx, "BA", v.BA, true);
    const enTS = await moverStockEnTx(tx, "TS", v.TS, true);
    // Cada uno trae los dos depósitos: del que cambió en los dos vale el último.
    const stock = [...new Map([...enBA, ...enTS].map((x) => [x.cod, x])).values()];
    const listo = await tx.puntoTransferencia.update({
      where: { id: f.id },
      data: { estado: "anulado", anuladoEn: new Date(), anuladoPor: quien.usuario, motivoAnula: p.motivo },
    });
    return { envio: envioDe(listo), yaEstaba: false, stock };
  });
}

/* ------------------------------------------------------------------ leer */

/** Los de los últimos 180 días, más todo lo que sigue en camino o con
 *  faltante; el más nuevo primero. */
export async function listarEnvios(): Promise<Envio[]> {
  const filas = await prisma.puntoTransferencia.findMany({
    where: { OR: [{ estado: { in: ["camino", "faltante"] } }, { creadoEn: { gte: new Date(Date.now() - DIAS * 86_400_000) } }] },
    orderBy: { numero: "desc" },
    take: 1000,
  });
  return filas.map(envioDe);
}

export async function envioPorId(id: string): Promise<Envio | null> {
  if (!ID_VALIDO.test(id)) return null;
  const f = await prisma.puntoTransferencia.findUnique({ where: { id } });
  return f ? envioDe(f) : null;
}

export type Abierto = { id: string; numero: number; creadoEn: string; estado: EstadoEnvio; lleva: string; unidades: number; falta: number };

/** Para el aviso de arriba y la marca de Artículos: lo que sigue en camino o
 *  con faltante. Sin costos. */
export async function resumenEnvios(): Promise<{ enCamino: EnCamino; abiertos: Abierto[] }> {
  const filas = await prisma.puntoTransferencia.findMany({ where: { estado: { in: ["camino", "faltante"] } }, orderBy: { numero: "asc" }, take: 1000 });
  const envios = filas.map(envioDe);
  return {
    enCamino: enCaminoPorArticulo(envios.map((e) => ({ ...e, anulado: e.estado === "anulado" }))),
    abiertos: envios.map(({ id, numero, creadoEn, estado, lleva, unidades, falta }) => ({ id, numero, creadoEn, estado, lleva, unidades, falta })),
  };
}

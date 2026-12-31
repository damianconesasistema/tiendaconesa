import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  type Adelanto,
  type AdelantoUsado,
  COMO_SUELDO,
  DIAS_CON_NOMBRE,
  type MovAdelanto,
  adelantosGuardados,
  adelantosPendientes,
  descontar,
  esAdelanto,
} from "@/lib/punto-adelantos-reglas";
import { GRUPO_SUELDOS } from "@/lib/punto-sueldos-reglas";

// Los adelantos de sueldo en la base (V.0.12.205). Las reglas estan en
// src/lib/punto-adelantos-reglas.ts. El adelanto es un movimiento de la caja;
// lo que ya se desconto, en el sueldo pagado (PuntoPago.notas).

type Db = Prisma.TransactionClient | typeof prisma;
const diaDe = (f: Date) => new Date(f.getTime() - 3 * 3600e3).toISOString().slice(0, 10);

/** Lo descontado en los sueldos de esa razon social pagados desde ese momento. */
async function usadosDesde(db: Db, sucursal: string, desde: Date): Promise<AdelantoUsado[]> {
  const l = await db.puntoPago.findMany({
    where: { grupo: { startsWith: GRUPO_SUELDOS }, sucursal, estado: "pagado", pagadoEn: { gte: desde } },
    select: { notas: true },
  });
  return l.flatMap((p) => adelantosGuardados(p.notas));
}

const mov = (m: { id: string; grupo: string; fecha: Date; tipo: string; rubro: string; detalle: string; monto: number }): MovAdelanto => ({
  id: m.id, grupo: m.grupo, dia: diaDe(m.fecha), tipo: m.tipo, rubro: m.rubro, detalle: m.detalle, monto: m.monto,
});

/** Los adelantos de esa razon social que todavia no se descontaron. */
export async function leerAdelantos(sucursal: string, personas: readonly { id: string; nombre: string }[], hoy: string): Promise<Adelanto[]> {
  const desde = new Date(Date.parse(hoy + "T03:00:00Z") - DIAS_CON_NOMBRE * 864e5);
  const filas = await prisma.puntoMovimiento.findMany({
    where: { sucursal, fecha: { gte: desde }, monto: { lt: 0 }, tipo: { in: ["retiro", "gasto"] }, anuladoEn: null, eliminadoEn: null,
      // V.0.12.209: lo lee también el aviso de arriba, seguido: solo los que lo dicen (esAdelanto decide).
      OR: ["adelant", "anticip"].flatMap((contains) => [{ detalle: { contains, mode: "insensitive" as const } }, { rubro: { contains, mode: "insensitive" as const } }]),
    },
    select: { id: true, grupo: true, fecha: true, tipo: true, rubro: true, detalle: true, monto: true },
  });
  const movs = filas.map(mov).filter(esAdelanto);
  if (!movs.length) return [];
  // Un pago de la agenda (un sueldo, un gasto personal) no es un adelanto,
  // aunque lo diga en la nota.
  const deAgenda = new Set(
    (await prisma.puntoPago.findMany({ where: { marcaPago: { in: movs.map((m) => m.grupo) } }, select: { marcaPago: true } })).map((p) => p.marcaPago),
  );
  return adelantosPendientes(movs.filter((m) => !deAgenda.has(m.grupo)), await usadosDesde(prisma, sucursal, desde), personas, hoy);
}

/** Los elegidos al pagar, contra lo que queda de cada uno. String = el error. */
export async function elegirAdelantos(
  ids: readonly string[],
  sueldo: number,
  sucursal: string,
  personas: readonly { id: string; nombre: string }[],
  hoy: string,
): Promise<{ usados: AdelantoUsado[]; neto: number } | string> {
  const hay = await leerAdelantos(sucursal, personas, hoy);
  const van = ids.map((id) => hay.find((a) => a.id === id));
  if (van.some((a) => !a)) return "Ese adelanto ya se descontó o se anuló: volvé a abrir la pantalla. No se pagó nada.";
  const r = descontar(sueldo, van as Adelanto[]);
  const como = new Map(
    (await prisma.puntoMovimiento.findMany({ where: { id: { in: r.usados.map((u) => u.id) } }, select: { id: true, tipo: true, rubro: true } })).map((m) => [m.id, m]),
  );
  return { neto: r.neto, usados: r.usados.map((u) => ({ ...u, tipo: como.get(u.id)?.tipo ?? "retiro", rubro: como.get(u.id)?.rubro ?? "" })) };
}

/** Dentro del pago del sueldo (que ya los lleva guardados): quedan como gasto
 *  de Sueldos. El cambio traba el movimiento, asi dos pagos a la vez no
 *  descuentan el mismo: el segundo ve lo que uso el primero. String = el error. */
export async function usarAdelantos(tx: Prisma.TransactionClient, sucursal: string, usados: readonly AdelantoUsado[]): Promise<string | null> {
  for (const u of usados) {
    const r = await tx.puntoMovimiento.updateMany({ where: { id: u.id, sucursal, anuladoEn: null }, data: { ...COMO_SUELDO } });
    const m = r.count === 1 ? await tx.puntoMovimiento.findUnique({ where: { id: u.id } }) : null;
    if (!m) return "Ese adelanto se anuló mientras pagabas: volvé a abrir la pantalla. No se pagó nada.";
    const ya = (await usadosDesde(tx, sucursal, m.creadoEn)).filter((x) => x.id === u.id).reduce((t, x) => t + Math.round(x.monto * 100), 0);
    if (ya > Math.round(-m.monto * 100)) return "Ese adelanto lo descontó otro mientras pagabas: volvé a abrir la pantalla. No se pagó nada.";
  }
  return null;
}

/** Al deshacer el pago: vuelven a quedar como estaban anotados, salvo el que
 *  tambien se desconto en otro sueldo. */
export async function soltarAdelantos(tx: Prisma.TransactionClient, sucursal: string, usados: readonly AdelantoUsado[]): Promise<void> {
  for (const u of usados) {
    const m = await tx.puntoMovimiento.findUnique({ where: { id: u.id } });
    if (!m || (await usadosDesde(tx, sucursal, m.creadoEn)).some((x) => x.id === u.id)) continue;
    await tx.puntoMovimiento.updateMany({ where: { id: u.id }, data: { tipo: u.tipo, rubro: u.rubro } });
  }
}

/** Por que no se puede anular ese movimiento, si ya se desconto de un sueldo. */
export async function adelantoYaDescontado(
  tx: Prisma.TransactionClient,
  m: { id: string; grupo: string; tipo: string; rubro: string; detalle: string; monto: number; sucursal: string; creadoEn: Date },
): Promise<string | null> {
  if (!esAdelanto(m) || !(await usadosDesde(tx, m.sucursal, m.creadoEn)).some((x) => x.id === m.id)) return null;
  return "Ese adelanto ya se descontó de un sueldo: primero deshacé el pago de ese sueldo, en Sueldos.";
}

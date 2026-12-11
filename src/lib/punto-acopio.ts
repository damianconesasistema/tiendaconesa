import { Prisma, type PuntoAcopio } from "@prisma/client";
import { prisma } from "@/lib/db";
import { type StockArticulo, moverStockEnTx, piezasEnTx } from "@/lib/punto-articulos";
import { siguienteAcopio } from "@/lib/punto-documentos";
import {
  type Ajuste,
  type CambioNota,
  type CargaAcopio,
  type Dep,
  type EstadoAcopio,
  type PedidoRetiro,
  type RenglonAcopio,
  type Retiro,
  MOTIVO_ELIMINADO,
  aCompensar,
  aplicarNota,
  aplicarNotasPrevias,
  aplicarRetiro,
  depDeRetiro,
  deshacerNota,
  deshacerUltimoRetiro,
  enAcopioPorArticulo,
  esDep,
  estadoSegun,
  pendienteDe,
  pendienteTotal,
  porQueNoAcopio,
  rehacerTrasEditar,
  renglonesDeDocumento,
  restanteDevuelto,
  revisarCambioDeposito,
} from "@/lib/punto-acopio-reglas";

// El acopio en la base (migracion 77, V.0.12.95). Las reglas estan en
// src/lib/punto-acopio-reglas.ts; el diseño, en
// docs/superpowers/specs/2026-12-11-acopio-design.md.
// - Todo corre DESPUES de que el comprobante (o la nota) quedo guardado, en
//   su propia transaccion: el pedido del CAE y su transaccion no se tocan.
//   Lo que se engancha con los comprobantes (acopioTras...) nunca corta
//   nada: si falla, queda en el log y el comprobante vale igual.
// - Cada cambio bloquea el renglon del acopio (FOR UPDATE): dos retiros a la
//   vez esperan uno al otro y el segundo ve lo que quedo. Despues, si hace
//   falta, el del comprobante (siempre en ese orden).
// - El stock no se mueve aca, salvo la carga a mano con "descontar", anular
//   con "vuelve a para vender" y, despues de eso, la compensacion: si se
//   elimina el comprobante o se le hace una nota de credito, lo que ya volvio
//   al anular sale otra vez (si no, volveria dos veces).
// - Nada se borra.

const TIEMPO = { maxWait: 15_000, timeout: 60_000 };
const ID_VALIDO = /^[A-Za-z0-9_-]{8,40}$/;

class NoSePudo extends Error {}

export type Acopio = {
  id: string;
  numero: number;
  creadoEn: string;
  actualizadoEn: string;
  version: number;
  sucursal: string;
  dep: Dep;
  clienteId: string | null;
  cliente: string;
  documentoId: string | null;
  origen: string;
  renglones: RenglonAcopio[];
  pendiente: number;
  estado: EstadoAcopio;
  retiros: Retiro[];
  ajustes: Ajuste[];
  descontoStock: boolean;
  nota: string;
  usuario: string;
  anuladoEn: string | null;
  anuladoPor: string | null;
  motivoAnula: string | null;
};

/** Lo que va en cada comprobante de la lista de Comprobantes. */
export type ResumenAcopio = { id: string; numero: number; estado: EstadoAcopio; pendiente: number; renglones: RenglonAcopio[] };

const iso = (d: Date | null) => (d ? d.toISOString() : null);
const r3 = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000;
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const lista = (x: unknown): Record<string, unknown>[] =>
  Array.isArray(x) ? x.filter((r): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r)) : [];
const json = (x: unknown) => x as Prisma.InputJsonValue;
/** Las cantidades de una nota (por posicion de la factura). */
const cantsDe = (x: unknown): number[] => (Array.isArray(x) ? x.map((c) => Number(c) || 0) : []);

function renglonesDe(x: unknown): RenglonAcopio[] {
  return lista(x).map((r) => {
    const piezas = lista(r.piezas)
      .map((p) => ({ cod: String(p.cod ?? ""), cant: Number(p.cant) || 1 }))
      .filter((p) => p.cod);
    return {
      cod: String(r.cod ?? ""),
      tit: String(r.tit ?? ""),
      cant: r3(Number(r.cant)),
      retirado: r3(Number(r.retirado)),
      ...(piezas.length ? { piezas } : {}),
    };
  });
}

function retirosDe(x: unknown): Retiro[] {
  return lista(x).map((r) => {
    const des = obj(r.deshecho);
    return {
      n: Number(r.n) || 0,
      idLocal: String(r.idLocal ?? ""),
      en: String(r.en ?? ""),
      por: String(r.por ?? "?"),
      nombre: String(r.nombre ?? ""),
      renglones: lista(r.renglones).map((x) => ({ i: Number(x.i) || 0, cod: String(x.cod ?? ""), cant: r3(Number(x.cant)) })),
      nota: String(r.nota ?? ""),
      ...(r.deshecho ? { deshecho: { en: String(des.en ?? ""), por: String(des.por ?? "?") } } : {}),
    };
  });
}

const TIPOS_AJUSTE: readonly Ajuste["tipo"][] = ["nota", "nota-eliminada", "nota-recuperada", "edicion", "anulado", "eliminado", "recuperado"];

function ajustesDe(x: unknown): Ajuste[] {
  return lista(x).map((a) => ({
    en: String(a.en ?? ""),
    por: String(a.por ?? "?"),
    tipo: TIPOS_AJUSTE.includes(a.tipo as Ajuste["tipo"]) ? (a.tipo as Ajuste["tipo"]) : "edicion",
    ...(typeof a.ref === "string" ? { ref: a.ref } : {}),
    ...(Array.isArray(a.cambios)
      ? { cambios: lista(a.cambios).map((c) => ({ i: Number(c.i) || 0, cod: String(c.cod ?? ""), baja: r3(Number(c.baja)) })) }
      : {}),
    texto: String(a.texto ?? ""),
  }));
}

const estadoDe = (x: string): EstadoAcopio => (x === "completo" || x === "anulado" ? x : "abierto");

const acopioDe = (a: PuntoAcopio): Acopio => ({
  id: a.id,
  numero: a.numero,
  creadoEn: a.creadoEn.toISOString(),
  actualizadoEn: a.actualizadoEn.toISOString(),
  version: a.version,
  sucursal: a.sucursal,
  dep: esDep(a.dep) ? a.dep : "BA",
  clienteId: a.clienteId,
  cliente: a.cliente,
  documentoId: a.documentoId,
  origen: a.origen,
  renglones: renglonesDe(a.renglones),
  pendiente: a.pendiente,
  estado: estadoDe(a.estado),
  retiros: retirosDe(a.retiros),
  ajustes: ajustesDe(a.ajustes),
  descontoStock: a.descontoStock,
  nota: a.nota,
  usuario: a.usuario,
  anuladoEn: iso(a.anuladoEn),
  anuladoPor: a.anuladoPor,
  motivoAnula: a.motivoAnula,
});

const esRepetido = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
const pad8 = (n: number) => String(n).padStart(8, "0");

/** "Factura B 0006-00000123" o "Recibo X 0006-00000045" (como Comprobantes). */
function origenDe(d: { tipo: string; letra: string | null; pv: string; numero: number | null; pedido: number }): string {
  const nro = d.letra && d.numero != null ? `${d.letra} ${d.pv}-${pad8(d.numero)}` : `P-${d.pedido}`;
  return `${d.tipo === "factura" ? "Factura" : "Recibo"} ${nro}`;
}

/** El acopio bloqueado para cambiarlo (null si no esta). */
async function bloquear(tx: Prisma.TransactionClient, id: string): Promise<PuntoAcopio | null> {
  const b = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "PuntoAcopio" WHERE "id" = ${id} FOR UPDATE`;
  return b.length ? tx.puntoAcopio.findUnique({ where: { id } }) : null;
}

/** Guarda lo que cambio, con lo pendiente al dia y la version + 1. */
async function guardar(
  tx: Prisma.TransactionClient,
  a: PuntoAcopio,
  c: {
    renglones?: RenglonAcopio[];
    retiros?: Retiro[];
    ajustes?: Ajuste[];
    estado?: EstadoAcopio;
    dep?: Dep;
    anulado?: { en: Date; por: string; motivo: string } | null;
  },
): Promise<PuntoAcopio> {
  const renglones = c.renglones ?? renglonesDe(a.renglones);
  return tx.puntoAcopio.update({
    where: { id: a.id },
    data: {
      renglones: json(renglones),
      pendiente: pendienteTotal(renglones),
      ...(c.retiros ? { retiros: json(c.retiros) } : {}),
      ...(c.ajustes ? { ajustes: json(c.ajustes) } : {}),
      ...(c.estado ? { estado: c.estado } : {}),
      ...(c.dep ? { dep: c.dep } : {}),
      ...(c.anulado !== undefined
        ? c.anulado
          ? { anuladoEn: c.anulado.en, anuladoPor: c.anulado.por, motivoAnula: c.anulado.motivo }
          : { anuladoEn: null, anuladoPor: null, motivoAnula: null }
        : {}),
      version: { increment: 1 },
    },
  });
}

/** El Despachado del comprobante sigue al acopio: completo, queda despachado
 *  por el ultimo que entrego; abierto otra vez (deshacer, nota eliminada,
 *  edicion), se saca, pero solo si lo habia puesto el acopio. */
async function sincronizarDespacho(
  tx: Prisma.TransactionClient,
  a: PuntoAcopio,
  quien: { usuario: string; nombre: string } | null,
): Promise<void> {
  if (!a.documentoId) return;
  const id = a.documentoId;
  const b = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "PuntoDocumento" WHERE "id" = ${id} FOR UPDATE`;
  const doc = b.length ? await tx.puntoDocumento.findUnique({ where: { id } }) : null;
  if (!doc) return;
  const datos = obj(doc.datos);
  const desp = datos.despacho ? obj(datos.despacho) : null;
  if (a.estado === "completo" && !desp && quien) {
    const despacho = {
      por: quien.usuario,
      nombre: quien.nombre.replace(/[<>]/g, "").trim() || quien.usuario,
      en: new Date().toISOString(),
      nota: `Retiró todo (Acopio ${a.numero})`,
      acopio: true,
    };
    await tx.puntoDocumento.update({ where: { id }, data: { datos: json({ ...datos, despacho }) } });
    return;
  }
  if (a.estado === "abierto" && desp && desp.acopio === true) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { despacho, ...resto } = datos;
    await tx.puntoDocumento.update({ where: { id }, data: { datos: json(resto) } });
  }
}

/** El ultimo que entrego algo (para el despacho al completarse por una nota). */
function ultimoQueEntrego(retiros: readonly Retiro[]): { usuario: string; nombre: string } | null {
  for (let j = retiros.length - 1; j >= 0; j--) if (!retiros[j].deshecho) return { usuario: retiros[j].por, nombre: retiros[j].nombre };
  return null;
}

// ------------------------------------------------------------------ LEER

export const DIAS_ACOPIOS = 180;

/** Los abiertos de esas razones sociales y, con `todos`, tambien los
 *  completos y anulados que cambiaron en los ultimos `dias`. Del mas viejo
 *  al mas nuevo. */
export async function listarAcopios(f: { sucursales: string[]; todos: boolean; dias: number }): Promise<Acopio[]> {
  const desde = new Date(Date.now() - Math.max(1, Math.min(3660, f.dias || DIAS_ACOPIOS)) * 86_400_000);
  const filas = await prisma.puntoAcopio.findMany({
    where: {
      sucursal: { in: f.sucursales },
      OR: [{ estado: "abierto" }, ...(f.todos ? [{ actualizadoEn: { gte: desde } }] : [])],
    },
    orderBy: { creadoEn: "asc" },
    take: 2000,
  });
  return filas.map(acopioDe);
}

export async function acopioPorId(id: string): Promise<Acopio | null> {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return null;
  const a = await prisma.puntoAcopio.findUnique({ where: { id } });
  return a ? acopioDe(a) : null;
}

/** Lo que hay en acopio de cada articulo, por deposito (todas las razones
 *  sociales: es mercaderia fisica). */
export async function enAcopio(): Promise<Record<string, { BA: number; TS: number }>> {
  const filas = await prisma.puntoAcopio.findMany({ where: { estado: "abierto" }, select: { dep: true, estado: true, renglones: true } });
  return enAcopioPorArticulo(filas.map((f) => ({ dep: esDep(f.dep) ? f.dep : "BA", estado: f.estado, renglones: renglonesDe(f.renglones) })));
}

export async function resumenesDe(documentoIds: string[]): Promise<Record<string, ResumenAcopio>> {
  const ids = [...new Set(documentoIds.filter((x) => ID_VALIDO.test(x)))];
  if (!ids.length) return {};
  const filas = await prisma.puntoAcopio.findMany({
    where: { documentoId: { in: ids } },
    select: { id: true, numero: true, estado: true, pendiente: true, renglones: true, documentoId: true },
  });
  const r: Record<string, ResumenAcopio> = {};
  for (const f of filas)
    if (f.documentoId)
      r[f.documentoId] = { id: f.id, numero: f.numero, estado: estadoDe(f.estado), pendiente: f.pendiente, renglones: renglonesDe(f.renglones) };
  return r;
}

export async function abiertoDe(documentoId: string): Promise<boolean> {
  if (!ID_VALIDO.test(documentoId)) return false;
  const a = await prisma.puntoAcopio.findFirst({ where: { documentoId, estado: "abierto" }, select: { id: true } });
  return !!a;
}

// ----------------------------------------------------------------- CREAR

/** Pasa a acopio un comprobante ya guardado (al cobrar con la casilla, o
 *  despues desde Comprobantes). Todo queda pendiente. */
export async function crearDesdeDocumento(documentoId: string, quien: string): Promise<{ acopio: Acopio; yaEstaba: boolean } | string> {
  if (!ID_VALIDO.test(documentoId)) return "No sé cuál es ese comprobante.";
  const antes = await prisma.puntoAcopio.findUnique({ where: { documentoId } });
  if (antes) return { acopio: acopioDe(antes), yaEstaba: true };
  try {
    const r = await prisma.$transaction(async (tx) => {
      const b = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "PuntoDocumento" WHERE "id" = ${documentoId} FOR UPDATE`;
      const doc = b.length ? await tx.puntoDocumento.findUnique({ where: { id: documentoId } }) : null;
      if (!doc) throw new NoSePudo("Ese comprobante no está.");
      const ya = await tx.puntoAcopio.findUnique({ where: { documentoId } });
      if (ya) return { fila: ya, yaEstaba: true };
      const datos = obj(doc.datos);
      const no = porQueNoAcopio({ tipo: doc.tipo, eliminado: !!doc.eliminadoEn, datos });
      if (no) throw new NoSePudo(no);
      const base = lista(datos.renglones).map((x) => ({ cod: String(x.cod ?? "").trim(), tit: String(x.tit ?? ""), cant: Number(x.cant) || 0 }));
      if (!base.some((x) => x.cant > 0)) throw new NoSePudo("Ese comprobante no tiene artículos para retirar.");
      const enteros = renglonesDeDocumento(base, await piezasEnTx(tx, base.map((x) => x.cod)));
      // Una factura que ya tenia notas de credito: cada una baja lo que
      // devolvio (si no, le quedaria para retirar lo que ya devolvio).
      const notas =
        doc.tipo === "factura"
          ? await tx.puntoDocumento.findMany({
              where: { tipo: "nota-credito", eliminadoEn: null, datos: { path: ["facturaId"], equals: documentoId } },
              orderBy: { createdAt: "asc" },
              select: { id: true, letra: true, pv: true, numero: true, pedido: true, datos: true },
            })
          : [];
      const previas = aplicarNotasPrevias(
        enteros,
        notas.map((n) => ({ ref: n.id, cants: cantsDe(obj(n.datos).cants) })),
      );
      const renglones = previas.renglones;
      if (!(pendienteTotal(renglones) > 0)) throw new NoSePudo("Esa factura ya se devolvió entera con nota de crédito: no queda nada por retirar.");
      const en = new Date().toISOString();
      const ajustes: Ajuste[] = previas.notas.map((x) => {
        const n = notas.find((y) => y.id === x.ref);
        return { en, por: quien, tipo: "nota", ref: x.ref, cambios: x.cambios, texto: `Nota de crédito ${n ? nroDoc(n) : ""} (de antes del acopio): no queda para retirar lo que devolvió` };
      });
      const cli = obj(datos.cliente);
      const clienteId = typeof cli.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(cli.id.trim()) ? cli.id.trim() : null;
      const cliente = (doc.cliente || String(cli.n ?? "") || "Consumidor final").replace(/[<>]/g, "").slice(0, 160);
      const fila = await tx.puntoAcopio.create({
        data: {
          numero: await siguienteAcopio(tx),
          sucursal: doc.sucursal,
          dep: depDeRetiro(datos),
          clienteId,
          cliente,
          documentoId,
          origen: origenDe(doc),
          renglones: json(renglones),
          pendiente: pendienteTotal(renglones),
          estado: estadoSegun(renglones, false),
          ajustes: json(ajustes),
          usuario: quien,
        },
      });
      return { fila, yaEstaba: false };
    }, TIEMPO);
    return { acopio: acopioDe(r.fila), yaEstaba: r.yaEstaba };
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    if (esRepetido(e)) {
      const ya = await prisma.puntoAcopio.findUnique({ where: { documentoId } });
      if (ya) return { acopio: acopioDe(ya), yaEstaba: true };
    }
    throw e;
  }
}

/** Un acopio de antes (GBP o papel), cargado a mano. Con `descontar`, baja
 *  el stock el mismo: esa venta no paso por GBP ni por Punto. */
export async function cargarAMano(
  c: CargaAcopio,
  quien: string,
): Promise<{ acopio: Acopio; yaEstaba: boolean; stock: StockArticulo[] } | string> {
  const antes = await prisma.puntoAcopio.findUnique({ where: { idLocal: c.idLocal } });
  if (antes) return { acopio: acopioDe(antes), yaEstaba: true, stock: [] };
  try {
    const r = await prisma.$transaction(async (tx) => {
      const renglones = renglonesDeDocumento(c.renglones, await piezasEnTx(tx, c.renglones.map((x) => x.cod)));
      const fila = await tx.puntoAcopio.create({
        data: {
          idLocal: c.idLocal,
          numero: await siguienteAcopio(tx),
          sucursal: c.sucursal,
          dep: c.dep,
          clienteId: c.clienteId,
          cliente: c.cliente,
          documentoId: null,
          origen: c.origen,
          renglones: json(renglones),
          pendiente: pendienteTotal(renglones),
          estado: "abierto",
          descontoStock: c.descontar,
          nota: c.nota,
          usuario: quien,
        },
      });
      const stock = c.descontar ? await moverStockEnTx(tx, c.dep, c.renglones.map((x) => ({ cod: x.cod, cant: -x.cant }))) : [];
      return { fila, stock };
    }, TIEMPO);
    return { acopio: acopioDe(r.fila), yaEstaba: false, stock: r.stock };
  } catch (e) {
    if (esRepetido(e)) {
      const ya = await prisma.puntoAcopio.findUnique({ where: { idLocal: c.idLocal } });
      if (ya) return { acopio: acopioDe(ya), yaEstaba: true, stock: [] };
    }
    throw e;
  }
}

// --------------------------------------------------------------- RETIRAR

export async function retirar(
  p: PedidoRetiro,
  quien: { usuario: string; nombre: string },
): Promise<{ acopio: Acopio; retiro: Retiro; repetido: boolean } | string> {
  try {
    const r = await prisma.$transaction(async (tx) => {
      const a = await bloquear(tx, p.id);
      if (!a) throw new NoSePudo("Ese acopio ya no está: recargá.");
      const retiros = retirosDe(a.retiros);
      const ya = retiros.find((x) => x.idLocal === p.idLocal);
      if (ya) return { fila: a, retiro: ya, repetido: true };
      if (a.estado !== "abierto") throw new NoSePudo(`Ese acopio ya está ${a.estado}: recargá.`);
      const res = aplicarRetiro({ renglones: renglonesDe(a.renglones), retiros }, p, quien, new Date().toISOString());
      if (typeof res === "string") throw new NoSePudo(res);
      const fila = await guardar(tx, a, { renglones: res.renglones, retiros: [...retiros, res.retiro], estado: estadoSegun(res.renglones, false) });
      await sincronizarDespacho(tx, fila, quien);
      return { fila, retiro: res.retiro, repetido: false };
    }, TIEMPO);
    return { acopio: acopioDe(r.fila), retiro: r.retiro, repetido: r.repetido };
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
}

/** Deshace el ultimo retiro (un clic equivocado). */
export async function deshacerRetiro(id: string, yo: { usuario: string; nombre: string; admin: boolean }): Promise<Acopio | string> {
  try {
    const fila = await prisma.$transaction(async (tx) => {
      const a = await bloquear(tx, id);
      if (!a) throw new NoSePudo("Ese acopio ya no está: recargá.");
      if (a.estado === "anulado") throw new NoSePudo("Ese acopio está anulado: no se le deshace nada.");
      const res = deshacerUltimoRetiro({ renglones: renglonesDe(a.renglones), retiros: retirosDe(a.retiros) }, yo, new Date().toISOString());
      if (typeof res === "string") throw new NoSePudo(res);
      const nueva = await guardar(tx, a, { renglones: res.renglones, retiros: res.retiros, estado: estadoSegun(res.renglones, false) });
      await sincronizarDespacho(tx, nueva, null);
      return nueva;
    }, TIEMPO);
    return acopioDe(fila);
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
}

/** Anula un acopio abierto (el cliente lo abandono, o un error de carga).
 *  Con `devolver`, lo que faltaba retirar vuelve al stock del deposito. */
export async function anularAcopio(
  id: string,
  quien: string,
  motivo: string,
  devolver: boolean,
): Promise<{ acopio: Acopio; stock: StockArticulo[] } | string> {
  try {
    const r = await prisma.$transaction(async (tx) => {
      const a = await bloquear(tx, id);
      if (!a) throw new NoSePudo("Ese acopio ya no está: recargá.");
      if (a.estado !== "abierto") throw new NoSePudo(`Ese acopio ya está ${a.estado}: no se anula.`);
      const renglones = renglonesDe(a.renglones);
      const dep: Dep = esDep(a.dep) ? a.dep : "BA";
      const devuelto: CambioNota[] = renglones.map((x, i) => ({ i, cod: x.cod, baja: pendienteDe(x) })).filter((x) => x.baja > 0);
      const stock = devolver && devuelto.length ? await moverCompensado(tx, dep, devuelto, 1) : [];
      const en = new Date();
      const ajustes = [
        ...ajustesDe(a.ajustes),
        {
          en: en.toISOString(),
          por: quien,
          tipo: "anulado" as const,
          // Lo que volvió, para no devolverlo otra vez (restanteDevuelto).
          ...(devolver && devuelto.length ? { cambios: devuelto } : {}),
          texto: `${motivo} · ${devolver ? "lo que faltaba retirar volvió a para vender" : "no se movió el stock"}`,
        },
      ];
      const fila = await guardar(tx, a, { renglones, ajustes, estado: "anulado", anulado: { en, por: quien, motivo } });
      return { fila, stock };
    }, TIEMPO);
    return { acopio: acopioDe(r.fila), stock: r.stock };
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
}

/** Mueve del stock del deposito lo anotado por posicion: +1 suma (vuelve a
 *  para vender), -1 resta. */
async function moverCompensado(tx: Prisma.TransactionClient, dep: Dep, cambios: readonly CambioNota[], signo: 1 | -1): Promise<StockArticulo[]> {
  const movs = cambios.filter((c) => c.baja > 0).map((c) => ({ cod: c.cod, cant: signo * c.baja }));
  return movs.length ? moverStockEnTx(tx, dep, movs) : [];
}

// --------------------------------------------- ENGANCHES CON COMPROBANTES

const nroDoc = (d: { letra: string | null; pv: string; numero: number | null; pedido: number }) =>
  d.letra && d.numero != null ? `${d.letra} ${d.pv}-${pad8(d.numero)}` : `P-${d.pedido}`;
const cantTxt = (n: number) => String(r3(n)).replace(".", ",");

/** La nota de credito ya emitida: si su factura tiene acopio abierto y lo
 *  devuelto sale de lo que tenia sin retirar, baja lo pendiente. Con el
 *  acopio anulado con "vuelve a para vender", lo devuelto ya estaba en el
 *  stock: sale de nuevo (compensa). Un reintento no hace nada dos veces.
 *  Devuelve como quedo el stock que movio. */
export async function acopioTrasNota(notaId: string, desdePendiente: boolean, quien: string): Promise<StockArticulo[]> {
  if (!ID_VALIDO.test(notaId)) return [];
  try {
    return await prisma.$transaction(async (tx): Promise<StockArticulo[]> => {
      const nota = await tx.puntoDocumento.findUnique({ where: { id: notaId } });
      if (!nota || nota.tipo !== "nota-credito" || nota.eliminadoEn) return [];
      const nd = obj(nota.datos);
      const facturaId = typeof nd.facturaId === "string" ? nd.facturaId : "";
      if (!ID_VALIDO.test(facturaId)) return [];
      const a0 = await tx.puntoAcopio.findUnique({ where: { documentoId: facturaId }, select: { id: true } });
      if (!a0) return [];
      const a = await bloquear(tx, a0.id);
      if (!a) return [];
      const ajustes = ajustesDe(a.ajustes);
      if (ajustes.some((x) => x.ref === notaId)) return [];
      const cants = cantsDe(nd.cants);
      const nro = `Nota de crédito ${nroDoc(nota)}`;
      if (a.estado === "anulado") {
        const saca = aCompensar(restanteDevuelto(ajustes), cants);
        if (!saca.length) return [];
        const stock = await moverCompensado(tx, esDep(a.dep) ? a.dep : "BA", saca, -1);
        ajustes.push({ en: new Date().toISOString(), por: quien, tipo: "compensado", ref: notaId, cambios: saca, texto: `${nro}: lo devuelto ya había vuelto a para vender al anular el acopio; no se suma otra vez` });
        await guardar(tx, a, { ajustes });
        return stock;
      }
      if (a.estado !== "abierto") return [];
      const res = aplicarNota(renglonesDe(a.renglones), cants, desdePendiente);
      const texto = !desdePendiente
        ? `${nro}: lo devuelto era de lo que ya se había llevado`
        : res.cambios.length
          ? `${nro}: bajó lo que faltaba retirar${res.falto > 0 ? ` (${cantTxt(res.falto)} ya se lo había llevado)` : ""}`
          : `${nro}: no quedaba nada por retirar de eso`;
      ajustes.push({ en: new Date().toISOString(), por: quien, tipo: "nota", ref: notaId, cambios: res.cambios, texto });
      const fila = await guardar(tx, a, { renglones: res.renglones, ajustes, estado: estadoSegun(res.renglones, false) });
      await sincronizarDespacho(tx, fila, ultimoQueEntrego(retirosDe(a.retiros)));
      return [];
    }, TIEMPO);
  } catch (e) {
    console.error("Punto: no se pudo ajustar el acopio por la nota", notaId, e);
    return [];
  }
}

/** Se elimino (o se recupero) un comprobante. Una venta con acopio: al
 *  eliminar, el acopio se anula (el stock lo devuelve ajustarStockDe); al
 *  recuperar, vuelve como estaba. Una nota de credito que habia bajado lo
 *  pendiente: al eliminarla vuelve; al recuperarla, baja otra vez. Con el
 *  acopio anulado con "vuelve a para vender", la compensacion: eliminar saca
 *  otra vez del stock lo que ya habia vuelto; recuperar (o eliminar la nota
 *  que compenso) lo devuelve. Devuelve como quedo el stock que movio. */
export async function acopioTrasEliminar(documentoId: string, recuperar: boolean, quien: string): Promise<StockArticulo[]> {
  if (!ID_VALIDO.test(documentoId)) return [];
  try {
    return await prisma.$transaction(async (tx): Promise<StockArticulo[]> => {
      const doc = await tx.puntoDocumento.findUnique({ where: { id: documentoId } });
      if (!doc) return [];
      const ahora = new Date();
      // La ultima compensacion hecha por este comprobante (o nota).
      const ultComp = (ajustes: Ajuste[]) =>
        [...ajustes].reverse().find((x) => x.ref === documentoId && (x.tipo === "compensado" || x.tipo === "compensado-vuelto"));
      if (doc.tipo === "nota-credito") {
        const facturaId = String(obj(doc.datos).facturaId ?? "");
        if (!ID_VALIDO.test(facturaId)) return [];
        const a0 = await tx.puntoAcopio.findUnique({ where: { documentoId: facturaId }, select: { id: true } });
        if (!a0) return [];
        const a = await bloquear(tx, a0.id);
        if (!a) return [];
        const ajustes = ajustesDe(a.ajustes);
        const nro = `Nota de crédito ${nroDoc(doc)}`;
        if (a.estado === "anulado") {
          const uc = ultComp(ajustes);
          const dep: Dep = esDep(a.dep) ? a.dep : "BA";
          let stock: StockArticulo[];
          if (!recuperar && uc?.tipo === "compensado") {
            const cambios = uc.cambios ?? [];
            stock = await moverCompensado(tx, dep, cambios, 1);
            ajustes.push({ en: ahora.toISOString(), por: quien, tipo: "compensado-vuelto", ref: documentoId, cambios, texto: `${nro} eliminada: lo que había compensado vuelve a para vender` });
          } else if (recuperar && uc?.tipo === "compensado-vuelto") {
            const cants = cantsDe(obj(doc.datos).cants);
            const saca = aCompensar(restanteDevuelto(ajustes), cants);
            if (!saca.length) return [];
            stock = await moverCompensado(tx, dep, saca, -1);
            ajustes.push({ en: ahora.toISOString(), por: quien, tipo: "compensado", ref: documentoId, cambios: saca, texto: `${nro} recuperada: lo devuelto ya estaba en para vender; no se suma otra vez` });
          } else return [];
          await guardar(tx, a, { ajustes });
          return stock;
        }
        const ult = [...ajustes].reverse().find((x) => x.ref === documentoId);
        if (!ult) return [];
        let renglones = renglonesDe(a.renglones);
        if (!recuperar && (ult.tipo === "nota" || ult.tipo === "nota-recuperada")) {
          renglones = deshacerNota(renglones, ult.cambios ?? []);
          ajustes.push({ en: ahora.toISOString(), por: quien, tipo: "nota-eliminada", ref: documentoId, cambios: ult.cambios ?? [], texto: `${nro} eliminada: vuelve a estar pendiente lo que había bajado` });
        } else if (recuperar && ult.tipo === "nota-eliminada") {
          const cants: number[] = [];
          for (const c of ult.cambios ?? []) cants[c.i] = (cants[c.i] ?? 0) + c.baja;
          const res = aplicarNota(renglones, cants, true);
          renglones = res.renglones;
          ajustes.push({ en: ahora.toISOString(), por: quien, tipo: "nota-recuperada", ref: documentoId, cambios: res.cambios, texto: `${nro} recuperada: baja otra vez lo que faltaba retirar` });
        } else return [];
        const fila = await guardar(tx, a, { renglones, ajustes, estado: estadoSegun(renglones, false) });
        await sincronizarDespacho(tx, fila, ultimoQueEntrego(retirosDe(a.retiros)));
        return [];
      }
      const a0 = await tx.puntoAcopio.findUnique({ where: { documentoId }, select: { id: true } });
      if (!a0) return [];
      const a = await bloquear(tx, a0.id);
      if (!a) return [];
      const ajustes = ajustesDe(a.ajustes);
      const dep: Dep = esDep(a.dep) ? a.dep : "BA";
      if (!recuperar && a.estado !== "anulado") {
        ajustes.push({ en: ahora.toISOString(), por: quien, tipo: "eliminado", texto: "Se eliminó el comprobante: el stock volvió con él" });
        await guardar(tx, a, { ajustes, estado: "anulado", anulado: { en: ahora, por: quien, motivo: MOTIVO_ELIMINADO } });
      } else if (recuperar && a.estado === "anulado" && a.motivoAnula === MOTIVO_ELIMINADO) {
        const renglones = renglonesDe(a.renglones);
        ajustes.push({ en: ahora.toISOString(), por: quien, tipo: "recuperado", texto: "Se recuperó el comprobante: el acopio vuelve como estaba" });
        await guardar(tx, a, { renglones, ajustes, estado: estadoSegun(renglones, false), anulado: null });
      } else if (!recuperar && a.estado === "anulado" && ultComp(ajustes)?.tipo !== "compensado") {
        // Anulado antes con "vuelve a para vender": eso ya está en el stock y
        // ajustarStockDe acaba de devolver todo el comprobante otra vez.
        const saca = aCompensar(restanteDevuelto(ajustes), null);
        if (!saca.length) return [];
        const stock = await moverCompensado(tx, dep, saca, -1);
        ajustes.push({ en: ahora.toISOString(), por: quien, tipo: "compensado", ref: documentoId, cambios: saca, texto: "Se eliminó el comprobante: lo que había vuelto a para vender al anular el acopio no se suma otra vez" });
        await guardar(tx, a, { ajustes });
        return stock;
      } else if (recuperar && a.estado === "anulado") {
        const uc = ultComp(ajustes);
        if (uc?.tipo !== "compensado") return [];
        const cambios = uc.cambios ?? [];
        const stock = await moverCompensado(tx, dep, cambios, 1);
        ajustes.push({ en: ahora.toISOString(), por: quien, tipo: "compensado-vuelto", ref: documentoId, cambios, texto: "Se recuperó el comprobante: lo que había compensado vuelve a para vender" });
        await guardar(tx, a, { ajustes });
        return stock;
      }
      return [];
    }, TIEMPO);
  } catch (e) {
    console.error("Punto: no se pudo ajustar el acopio del comprobante", documentoId, e);
    return [];
  }
}

/** Antes de guardar la edicion de un comprobante con acopio: null si se
 *  puede; si no, por que (no puede quedar menos de lo que ya retiro, ni
 *  cambiar de deposito con retiros). */
export async function revisarEdicion(
  documentoId: string,
  renglones: readonly { cod: string; tit: string; cant: number }[],
  datos: { deposito: string; traida: boolean },
): Promise<string | null> {
  if (!ID_VALIDO.test(documentoId)) return null;
  const a = await prisma.puntoAcopio.findUnique({ where: { documentoId } });
  if (!a || a.estado === "anulado") return null;
  const r = rehacerTrasEditar(renglonesDe(a.renglones), renglones, () => undefined);
  if (typeof r === "string") return `Tiene acopio: ${r}`;
  const no = revisarCambioDeposito({ dep: esDep(a.dep) ? a.dep : "BA", retiros: retirosDe(a.retiros) }, depDeRetiro(datos));
  return no ? `Tiene acopio: ${no}` : null;
}

/** Despues de guardar la edicion: el acopio toma los renglones nuevos. */
export async function acopioTrasEditar(documentoId: string, quien: string): Promise<void> {
  if (!ID_VALIDO.test(documentoId)) return;
  try {
    await prisma.$transaction(async (tx) => {
      const a0 = await tx.puntoAcopio.findUnique({ where: { documentoId }, select: { id: true } });
      if (!a0) return;
      const a = await bloquear(tx, a0.id);
      if (!a || a.estado === "anulado") return;
      const doc = await tx.puntoDocumento.findUnique({ where: { id: documentoId } });
      if (!doc) return;
      const datos = obj(doc.datos);
      const nuevos = lista(datos.renglones).map((x) => ({ cod: String(x.cod ?? "").trim(), tit: String(x.tit ?? ""), cant: Number(x.cant) || 0 }));
      const ajustes = ajustesDe(a.ajustes);
      const retiros = retirosDe(a.retiros);
      const res = rehacerTrasEditar(renglonesDe(a.renglones), nuevos, await piezasEnTx(tx, nuevos.map((x) => x.cod)));
      const en = new Date().toISOString();
      if (typeof res === "string") {
        ajustes.push({ en, por: quien, tipo: "edicion", texto: `Se editó el comprobante pero el acopio quedó como estaba: ${res}` });
        await guardar(tx, a, { ajustes });
        return;
      }
      const dep = depDeRetiro(datos);
      const cambiaDep = !revisarCambioDeposito({ dep: esDep(a.dep) ? a.dep : "BA", retiros }, dep);
      ajustes.push({ en, por: quien, tipo: "edicion", texto: "Se editó el comprobante: el acopio tomó lo nuevo" });
      const fila = await guardar(tx, a, { renglones: res, ajustes, estado: estadoSegun(res, false), ...(cambiaDep ? { dep } : {}) });
      await sincronizarDespacho(tx, fila, ultimoQueEntrego(retiros));
    }, TIEMPO);
  } catch (e) {
    console.error("Punto: no se pudo ajustar el acopio tras editar", documentoId, e);
  }
}

import { Prisma, type PuntoCierre } from "@prisma/client";
import { prisma } from "@/lib/db";
import { cuentaCierre, limpiarBilletes, pesos, type Billetes } from "@/lib/punto-cierres-reglas";
import { nroVenta } from "@/lib/punto-cobranzas-reglas";
import { cuentaCierreUsd } from "@/lib/punto-dolares";
import { esRubroDeGerencia, GASTO_DE_GERENCIA } from "@/lib/punto-cuentas-reglas";

// El cierre de la caja de efectivo (V.0.11.255). Las reglas estan en
// src/lib/punto-cierres-reglas.ts; aca se lee y se guarda.
//
// - Lo cobrado en efectivo sale de los comprobantes (PuntoDocumento): los de
//   esa sucursal con forma de pago "01-Efectivo" (datos.forma), factura,
//   Recibo X ("sin-comprobante") y nota de debito suman; la nota de credito
//   resta. Lo eliminado no cuenta; si se elimina en este tiempo algo cobrado
//   antes (se devolvio la plata), resta.
// - Los movimientos salen de las cuentas de efectivo de esa sucursal
//   (PuntoMovimiento, Gerencia parte 1): gastos, retiros, depositos.
// - Un cierre a la vez por sucursal (lock de Postgres hasta el COMMIT).

export type CierreGuardado = {
  id: string;
  sucursal: string;
  tipo: "apertura" | "cierre";
  desde: string | null;
  hasta: string;
  apertura: number;
  ventas: number;
  movimientos: number;
  esperado: number;
  contado: number;
  diferencia: number;
  retiro: number;
  destino: string;
  queda: number;
  billetes: Billetes;
  nota: string;
  usuario: string;
  /** V.0.12.25: los dólares de la caja, aparte. */
  usd: { apertura: number; ventas: number; esperado: number; contado: number; diferencia: number; retiro: number; queda: number };
  /** V.0.11.297: si se dio de baja (reset o eliminado), cuando y quien. Solo
   *  viene en el historial: la caja no la cuenta. */
  baja: { en: string; por: string } | null;
};

export type EstadoCaja = {
  sucursal: string;
  /** El ultimo cierre (o la apertura). null = nunca se abrio. */
  ultimo: CierreGuardado | null;
  /** Desde cuando corre la caja (el ultimo cierre). */
  desde: string | null;
  apertura: number;
  ventas: number;
  movimientos: number;
  /** Lo que tendria que haber ahora. */
  esperado: number;
  /** V.0.12.25: los dólares: con cuántos abrió, cuántos entraron y cuántos tendría que haber. */
  usd: { apertura: number; ventas: number; esperado: number };
  ahora: string;
  /** V.0.11.256: abierta (se puede cobrar) o cerrada (se abre a la mañana). */
  abierta: boolean;
  /** Abierta desde un dia anterior: hay que cerrarla y volver a abrirla. */
  vieja: boolean;
};

const MAX_HISTORIAL = 60;
/** El dia en Argentina (UTC-3, sin horario de verano). */
const diaAR = (d: Date) => new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 10);
const texto = (v: unknown, max: number) =>
  (typeof v === "string" ? v : "").replace(/[<>]/g, "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);

function aGuardado(c: PuntoCierre): CierreGuardado {
  return {
    id: c.id,
    sucursal: c.sucursal,
    tipo: c.tipo === "apertura" ? "apertura" : "cierre",
    desde: c.desde ? c.desde.toISOString() : null,
    hasta: c.hasta.toISOString(),
    apertura: c.apertura,
    ventas: c.ventas,
    movimientos: c.movimientos,
    esperado: c.esperado,
    contado: c.contado,
    diferencia: c.diferencia,
    retiro: c.retiro,
    destino: c.destino,
    queda: c.queda,
    billetes: (c.billetes && typeof c.billetes === "object" ? c.billetes : {}) as Billetes,
    nota: c.nota,
    usuario: c.usuario,
    usd: {
      apertura: c.usdApertura ?? 0, ventas: c.usdVentas ?? 0, esperado: c.usdEsperado ?? 0, contado: c.usdContado ?? 0,
      diferencia: c.usdDiferencia ?? 0, retiro: c.usdRetiro ?? 0, queda: c.usdQueda ?? 0,
    },
    baja: c.reseteadoEn ? { en: c.reseteadoEn.toISOString(), por: c.reseteadoPor ?? "?" } : null,
  };
}

type Db = Prisma.TransactionClient | typeof prisma;

const TIPOS_PLATA = Prisma.sql`('factura', 'sin-comprobante', 'nota-debito', 'nota-credito')`;
const SIGNO = Prisma.sql`CASE WHEN "tipo" = 'nota-credito' THEN -"total" ELSE "total" END`;
/** V.0.12.25: lo que movió en PESOS: pagada en dólares, solo lo que dio en
 *  pesos menos el vuelto (los dólares van aparte, USD). */
const PESOS_DE = Prisma.sql`CASE WHEN "datos"->'dolares' IS NOT NULL
  THEN COALESCE(("datos"->'dolares'->>'pesos')::float8, 0) - COALESCE(("datos"->'dolares'->>'vuelto')::float8, 0)
  ELSE ${SIGNO} END`;
const USD_DE = Prisma.sql`COALESCE(("datos"->'dolares'->>'usd')::float8, 0)`;

/** Lo cobrado en efectivo y los movimientos del efectivo entre (desde, hasta]. */
async function efectivoEntre(db: Db, sucursal: string, desde: Date, hasta: Date): Promise<{ ventas: number; movimientos: number; usd: number }> {
  const [cobrado] = await db.$queryRaw<{ v: number; u: number }[]>`
    SELECT COALESCE(SUM(${PESOS_DE}), 0)::float8 AS "v", COALESCE(SUM(${USD_DE}), 0)::float8 AS "u" FROM "PuntoDocumento"
     WHERE "sucursal" = ${sucursal} AND "tipo" IN ${TIPOS_PLATA}
       AND COALESCE("datos"->>'forma', '') LIKE '01-Efectivo%'
       AND "eliminadoEn" IS NULL AND "createdAt" > ${desde} AND "createdAt" <= ${hasta}`;
  // Cobrado antes y eliminado en este tiempo: la plata se devolvio.
  const [devuelto] = await db.$queryRaw<{ v: number; u: number }[]>`
    SELECT COALESCE(SUM(${PESOS_DE}), 0)::float8 AS "v", COALESCE(SUM(${USD_DE}), 0)::float8 AS "u" FROM "PuntoDocumento"
     WHERE "sucursal" = ${sucursal} AND "tipo" IN ${TIPOS_PLATA}
       AND COALESCE("datos"->>'forma', '') LIKE '01-Efectivo%'
       AND "createdAt" <= ${desde} AND "eliminadoEn" > ${desde} AND "eliminadoEn" <= ${hasta}`;
  const [movs] = await db.$queryRaw<{ v: number }[]>`
    SELECT COALESCE(SUM(m."monto"), 0)::float8 AS "v"
      FROM "PuntoMovimiento" m JOIN "PuntoCuenta" c ON c."id" = m."cuentaId"
     WHERE c."sucursal" = ${sucursal} AND c."tipo" = 'efectivo' AND m."anuladoEn" IS NULL
       AND m."fecha" > ${desde} AND m."fecha" <= ${hasta}`;
  return {
    ventas: pesos(Number(cobrado?.v ?? 0) - Number(devuelto?.v ?? 0)),
    movimientos: pesos(Number(movs?.v ?? 0)),
    usd: pesos(Number(cobrado?.u ?? 0) - Number(devuelto?.u ?? 0)),
  };
}

async function ultimoDe(db: Db, sucursal: string): Promise<PuntoCierre | null> {
  // Los reseteados desde Gerencia (V.0.11.256) no cuentan.
  return db.puntoCierre.findFirst({ where: { sucursal, reseteadoEn: null }, orderBy: [{ hasta: "desc" }, { creadoEn: "desc" }] });
}

/** Como esta la caja ahora: con cuanto abrio y cuanto tendria que haber. */
export async function estadoCaja(sucursal: string): Promise<EstadoCaja> {
  const ahora = new Date();
  const ult = await ultimoDe(prisma, sucursal);
  if (!ult)
    return {
      sucursal, ultimo: null, desde: null, apertura: 0, ventas: 0, movimientos: 0, esperado: 0,
      usd: { apertura: 0, ventas: 0, esperado: 0 },
      ahora: ahora.toISOString(), abierta: false, vieja: false,
    };
  const { ventas, movimientos, usd } = await efectivoEntre(prisma, sucursal, ult.hasta, ahora);
  const usdApertura = ult.usdQueda ?? 0;
  const c = cuentaCierre({ apertura: ult.queda, ventas, movimientos, contado: 0, retiro: 0 });
  const abierta = ult.tipo === "apertura";
  return {
    sucursal,
    ultimo: aGuardado(ult),
    desde: ult.hasta.toISOString(),
    apertura: ult.queda,
    ventas,
    movimientos,
    esperado: "error" in c ? 0 : c.esperado,
    usd: { apertura: usdApertura, ventas: usd, esperado: pesos(usdApertura + usd) },
    ahora: ahora.toISOString(),
    abierta,
    vieja: abierta && diaAR(ult.hasta) !== diaAR(ahora),
  };
}

/** V.0.11.256 (Damián: "a la mañana que primero abra caja para poder
 *  cobrar" / "a la hora de cierre que tiene que cerrar caja"): por que no se
 *  puede cobrar en esa caja, o null si se puede. */
export async function porQueNoCobra(sucursal: string, nombre: string): Promise<string | null> {
  const ult = await ultimoDe(prisma, sucursal);
  if (!ult || ult.tipo !== "apertura")
    return `La caja de ${nombre} está cerrada: abrila en Caja (contando los billetes) antes de cobrar. No se emitió nada.`;
  if (diaAR(ult.hasta) !== diaAR(new Date()))
    return `La caja de ${nombre} quedó abierta desde el ${ult.hasta.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}: cerrala y volvé a abrirla en Caja antes de cobrar. No se emitió nada.`;
  return null;
}

/** Los ultimos cierres, de una sucursal o de todas (null). Con `historial`
 *  (V.0.11.297), tambien los dados de baja por un reset o al eliminarlos.
 *  Damian, 27/11/2026: "hicimos la apertura y reseteo de la caja pero no
 *  queda un historial de cuando quedo cuanto se cerro, y se abrio". */
export async function listarCierres(sucursales: string[] | null, historial = false): Promise<CierreGuardado[]> {
  const filas = await prisma.puntoCierre.findMany({
    where: { ...(historial ? {} : { reseteadoEn: null }), ...(sucursales ? { sucursal: { in: sucursales } } : {}) },
    orderBy: [{ hasta: "desc" }, { creadoEn: "desc" }],
    take: historial ? 300 : MAX_HISTORIAL,
  });
  return filas.map(aGuardado);
}

/** V.0.11.264. Damian, 25/11/2026: "lo de la caja de ayer fue de prueba ...
 *  poneme que solo gerencia pueda eliminarla". Elimina la ULTIMA apertura o
 *  cierre de esa caja: sacar una del medio dejaria a la siguiente sin la base
 *  con la que se conto. No se borra: queda marcada como en el reset (cuando y
 *  quien) y deja de contar; la caja vuelve a como estaba antes de esa. */
export async function eliminarCierre(id: string, usuario: string): Promise<CierreGuardado | string> {
  const c = await prisma.puntoCierre.findUnique({ where: { id } });
  if (!c || c.reseteadoEn) return "Esa apertura o cierre ya no está: recargá la página.";
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext(${"punto-cierre:" + c.sucursal}))`;
    const ult = await tx.puntoCierre.findFirst({
      where: { sucursal: c.sucursal, reseteadoEn: null },
      orderBy: [{ hasta: "desc" }, { creadoEn: "desc" }],
    });
    if (!ult || ult.id !== c.id)
      return "Solo se puede eliminar la última de esa caja (la de más arriba): eliminá primero las más nuevas.";
    await tx.puntoCierre.update({ where: { id }, data: { reseteadoEn: new Date(), reseteadoPor: usuario } });
    return aGuardado(c);
  });
}

/** Reset desde Gerencia (V.0.11.256): los cierres de esa caja dejan de
 *  contar (no se borran: quedan marcados con cuando y quien) y la caja
 *  vuelve a "todavia no se abrio". Devuelve cuantos se resetearon. */
export async function resetearCaja(sucursal: string, usuario: string): Promise<number> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext(${"punto-cierre:" + sucursal}))`;
    const r = await tx.puntoCierre.updateMany({
      where: { sucursal, reseteadoEn: null },
      data: { reseteadoEn: new Date(), reseteadoPor: usuario },
    });
    return r.count;
  });
}

/** Abre la caja la primera vez, o la cierra. Lo contado y lo esperado los
 *  calcula el servidor en ese momento (no lo que mando la pantalla). */
export async function cerrarCaja(p: {
  accion: "abrir" | "cerrar";
  sucursal: string;
  idLocal: unknown;
  billetes: unknown;
  retiro: unknown;
  destino: unknown;
  nota: unknown;
  usuario: string;
  /** V.0.12.25: los dólares contados y los que se retiran al cerrar. */
  usdContado?: unknown;
  usdRetiro?: unknown;
}): Promise<{ cierre: CierreGuardado; repetido: boolean } | { error: string }> {
  const idLocal = typeof p.idLocal === "string" ? p.idLocal.trim() : "";
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(idLocal)) return { error: "Falta la marca del cierre: recargá la página y probá de nuevo." };
  const b = limpiarBilletes(p.billetes);
  if ("error" in b) return b;
  const retiro = p.accion === "cerrar" ? Number(p.retiro) || 0 : 0;
  return prisma.$transaction(
    async (tx) => {
      // Un cierre a la vez por sucursal: dos compus que cierran juntas no
      // cuentan la misma plata dos veces.
      await tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext(${"punto-cierre:" + p.sucursal}))`;
      const ya = await tx.puntoCierre.findUnique({ where: { idLocal } });
      if (ya) return { cierre: aGuardado(ya), repetido: true };
      const ult = await ultimoDe(tx, p.sucursal);
      // V.0.11.256: abrir y cerrar se turnan. A la mañana se abre (contando:
      // se compara con lo que quedó al cerrar) y a la noche se cierra.
      const abierta = !!ult && ult.tipo === "apertura";
      if (p.accion === "abrir" && abierta) return { error: "Esa caja ya está abierta: lo que corresponde es cerrarla." };
      if (p.accion === "cerrar" && !ult) return { error: "Esa caja todavía no se abrió: primero contá con cuánto arranca." };
      if (p.accion === "cerrar" && !abierta) return { error: "Esa caja ya está cerrada: se abre a la mañana, contando los billetes." };
      const hasta = new Date();
      const plata = ult ? await efectivoEntre(tx, p.sucursal, ult.hasta, hasta) : { ventas: 0, movimientos: 0, usd: 0 };
      // La primera vez no hay con qué comparar: lo contado es lo que hay.
      const apertura = ult ? ult.queda : b.contado;
      const c = cuentaCierre({ apertura, ventas: plata.ventas, movimientos: plata.movimientos, contado: b.contado, retiro });
      if ("error" in c) return c;
      // V.0.12.25: los dólares, aparte (como los pesos: la primera vez lo contado es lo que hay).
      const usdContado = p.usdContado == null || p.usdContado === "" ? 0 : Number(p.usdContado);
      const usdRetiro = p.accion === "cerrar" ? Number(p.usdRetiro) || 0 : 0;
      const usdApertura = ult ? ult.usdQueda ?? 0 : usdContado;
      const u = cuentaCierreUsd({ apertura: usdApertura, ventas: plata.usd, contado: usdContado, retiro: usdRetiro });
      if ("error" in u) return u;
      const nuevo = await tx.puntoCierre.create({
        data: {
          idLocal,
          sucursal: p.sucursal,
          tipo: p.accion === "abrir" ? "apertura" : "cierre",
          desde: ult ? ult.hasta : null,
          hasta,
          apertura: ult ? apertura : 0,
          ventas: plata.ventas,
          movimientos: plata.movimientos,
          esperado: ult ? c.esperado : b.contado,
          contado: b.contado,
          diferencia: ult ? c.diferencia : 0,
          retiro,
          destino: retiro > 0 ? texto(p.destino, 120) : "",
          queda: c.queda,
          billetes: b.billetes as Prisma.InputJsonValue,
          nota: texto(p.nota, 300),
          usuario: p.usuario,
          usdApertura: ult ? usdApertura : 0,
          usdVentas: plata.usd,
          usdEsperado: ult ? u.esperado : usdContado,
          usdContado,
          usdDiferencia: ult ? u.diferencia : 0,
          usdRetiro,
          usdQueda: u.queda,
        },
      });
      return { cierre: aGuardado(nuevo), repetido: false };
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
}

// ------------------------------------------ V.0.12.15: EL DETALLE IMPRESO
// Damian, 2/12/2026: "cuando se cierra la caja permita imprimir el detalle de
// la misma para entregar a gerencia". Las mismas cuentas que efectivoEntre,
// renglon por renglon.

const NOMBRE_MOV: Record<string, string> = {
  gasto: "Gasto",
  "pago-proveedor": "Pago a proveedor",
  retiro: "Retiro de dinero",
  cobranza: "Cobranza",
  sena: "Seña",
  transferencia: "Pase entre cuentas",
  ajuste: "Ajuste",
  devolucion: "Devolución a cliente",
};

export type DetalleCierre = {
  cierre: CierreGuardado;
  ventas: { hora: string; comprobante: string; cliente: string; monto: number; usd?: number }[];
  movimientos: { hora: string; que: string; detalle: string; usuario: string; monto: number }[];
};

/** El cierre con lo cobrado en efectivo y los movimientos del efectivo de su
 *  tiempo (desde el cierre anterior hasta ese). La apertura, sin listas. */
export async function detalleCierre(
  id: string,
  // V.0.12.15: el que no es Gerencia ve sueldos, alquiler... como "Gasto de Gerencia".
  { ocultarGerencia }: { ocultarGerencia: boolean },
): Promise<DetalleCierre | null> {
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) return null;
  const c = await prisma.puntoCierre.findUnique({ where: { id } });
  if (!c) return null;
  const cierre = aGuardado(c);
  if (cierre.tipo === "apertura" || !c.desde) return { cierre, ventas: [], movimientos: [] };
  const desde = c.desde, hasta = c.hasta;
  type Doc = { tipo: string; letra: string | null; pv: string; numero: number | null; pedido: number; createdAt: Date; eliminadoEn: Date | null; total: number; cliente: string; dolares: { usd?: number; cotizacion?: number; pesos?: number; vuelto?: number } | null };
  const cobrados = await prisma.$queryRaw<Doc[]>`
    SELECT "tipo", "letra", "pv", "numero", "pedido", "createdAt", "eliminadoEn", "total", "cliente", "datos"->'dolares' AS "dolares" FROM "PuntoDocumento"
     WHERE "sucursal" = ${c.sucursal} AND "tipo" IN ${TIPOS_PLATA}
       AND COALESCE("datos"->>'forma', '') LIKE '01-Efectivo%'
       AND "eliminadoEn" IS NULL AND "createdAt" > ${desde} AND "createdAt" <= ${hasta}
     ORDER BY "createdAt"`;
  const devueltos = await prisma.$queryRaw<Doc[]>`
    SELECT "tipo", "letra", "pv", "numero", "pedido", "createdAt", "eliminadoEn", "total", "cliente", "datos"->'dolares' AS "dolares" FROM "PuntoDocumento"
     WHERE "sucursal" = ${c.sucursal} AND "tipo" IN ${TIPOS_PLATA}
       AND COALESCE("datos"->>'forma', '') LIKE '01-Efectivo%'
       AND "createdAt" <= ${desde} AND "eliminadoEn" > ${desde} AND "eliminadoEn" <= ${hasta}
     ORDER BY "eliminadoEn"`;
  const nro = (d: Doc) => nroVenta({ tipo: d.tipo, letra: d.letra, pv: d.pv, numero: d.numero == null ? null : Number(d.numero), pedido: Number(d.pedido) });
  // V.0.12.25: pagada en dólares, en pesos cuenta lo que dio en pesos menos el vuelto.
  const signo = (d: Doc) =>
    d.dolares ? (Number(d.dolares.pesos) || 0) - (Number(d.dolares.vuelto) || 0) : (d.tipo === "nota-credito" ? -1 : 1) * Number(d.total);
  const usdTxt = (d: Doc) =>
    d.dolares
      ? " · pagó US$ " + (Number(d.dolares.usd) || 0).toLocaleString("es-AR", { maximumFractionDigits: 2 }) +
        " a $ " + (Number(d.dolares.cotizacion) || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : "";
  const usdDe = (d: Doc) => (d.dolares ? Number(d.dolares.usd) || 0 : 0);
  const ventas = [
    ...cobrados.map((d) => ({ hora: d.createdAt.toISOString(), comprobante: nro(d) + usdTxt(d), cliente: d.cliente || "", monto: pesos(signo(d)), usd: usdDe(d) })),
    ...devueltos.map((d) => ({
      hora: (d.eliminadoEn ?? d.createdAt).toISOString(),
      comprobante: nro(d) + usdTxt(d) + " (eliminado: se devolvió)",
      cliente: d.cliente || "",
      monto: pesos(-signo(d)),
      usd: -usdDe(d),
    })),
  ];
  const movs = await prisma.$queryRaw<{ fecha: Date; tipo: string; rubro: string; detalle: string; usuario: string; monto: number }[]>`
    SELECT m."fecha", m."tipo", m."rubro", m."detalle", m."usuario", m."monto"
      FROM "PuntoMovimiento" m JOIN "PuntoCuenta" k ON k."id" = m."cuentaId"
     WHERE k."sucursal" = ${c.sucursal} AND k."tipo" = 'efectivo' AND m."anuladoEn" IS NULL
       AND m."fecha" > ${desde} AND m."fecha" <= ${hasta}
     ORDER BY m."fecha"`;
  return {
    cierre,
    ventas,
    movimientos: movs.map((m) => {
      const gasto = m.tipo === "gasto";
      const oculto = gasto && ocultarGerencia && esRubroDeGerencia(m.rubro || "");
      return {
        hora: m.fecha.toISOString(),
        que: oculto ? GASTO_DE_GERENCIA : NOMBRE_MOV[m.tipo] ?? m.tipo,
        detalle: oculto ? "" : [gasto ? m.rubro : "", m.detalle].filter(Boolean).join(" · "),
        usuario: m.usuario || "",
        monto: pesos(Number(m.monto)),
      };
    }),
  };
}

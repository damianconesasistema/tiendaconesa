import { Prisma, type PuntoCierre } from "@prisma/client";
import { prisma } from "@/lib/db";
import { cuentaCierre, destinoDelRetiro, limpiarBilletes, pesos, type Billetes } from "@/lib/punto-cierres-reglas";
import { nroVenta } from "@/lib/punto-cobranzas-reglas";
import { cuentaCierreUsd } from "@/lib/punto-dolares";
import { conParteEfectivo } from "@/lib/punto-pago-mixto";
import { marcasDelCierre } from "@/lib/punto-cierre-saldo-reglas";
import { type DocDia, type MovDia, type ResumenDia, inicioDelDia, resumenDelDia } from "@/lib/punto-resumen-dia-reglas";
import { esRubroDeGerencia, GASTO_DE_GERENCIA } from "@/lib/punto-cuentas-reglas";
import {
  type CajaDeCierre,
  type CajaEfe,
  type ClaseCaja,
  type CobroCC,
  type Desglose,
  type DocPlata,
  type Partidas,
  cajaDelDoc,
  cajasDeCierre,
  cajasPartidas,
  claseDeDoc,
  desglosesPorCierre,
  partidasDeCaja,
  plataDeCaja,
  tramosDeDesglose,
} from "@/lib/punto-cajas-reglas";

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
// - V.0.12.76: con dos cajas de efectivo en la razón social (una "arca" para
//   facturas y sus notas, otra "x" para el Recibo X; punto-cajas-reglas.ts),
//   cada una se abre y se cierra con su conteo: cuenta lo que entró en ella y
//   los movimientos de esa cuenta. Sin partir, todo como antes.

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
  /** V.0.12.76: la caja (cuenta de efectivo) y su nombre si estaba partida
   *  ("" si era la única de la sucursal). */
  cuentaId: string | null;
  caja: string;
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
  /** V.0.12.76: cuál de las cajas de la sucursal es. */
  caja: CajaDeCierre;
};

/** V.0.12.76: cada caja de la sucursal, abierta o cerrada (para elegirla). */
export type ResumenCaja = CajaDeCierre & { abierta: boolean; vieja: boolean };

const MAX_HISTORIAL = 60;
/** El dia en Argentina (UTC-3, sin horario de verano). */
const diaAR = (d: Date) => new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 10);
const texto = (v: unknown, max: number) =>
  (typeof v === "string" ? v : "").replace(/[<>]/g, "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);

function aGuardado(c: PuntoCierre, nombres?: Map<string, string>): CierreGuardado {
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
    cuentaId: c.cuentaId ?? null,
    caja: c.clase && c.cuentaId ? nombres?.get(c.cuentaId) ?? "" : "",
  };
}

/** Los nombres de las cajas de esos cierres (solo los de caja partida). */
async function nombresDe(cs: readonly PuntoCierre[]): Promise<Map<string, string>> {
  const ids = [...new Set(cs.filter((c) => c.clase && c.cuentaId).map((c) => c.cuentaId as string))];
  if (!ids.length) return new Map();
  const filas = await prisma.puntoCuenta.findMany({ where: { id: { in: ids } }, select: { id: true, nombre: true } });
  return new Map(filas.map((f) => [f.id, f.nombre]));
}

type Db = Prisma.TransactionClient | typeof prisma;

/** V.0.12.189: lo que el cierre anota solo en la cuenta (lo retirado y la
 *  diferencia) no cuenta en el arqueo: ya está en lo que quedó en la caja. */
const SIN_LOS_DEL_CIERRE = Prisma.sql`m."grupo" NOT LIKE 'cierrecaja-%'`;

const TIPOS_PLATA = Prisma.sql`('factura', 'sin-comprobante', 'nota-debito', 'nota-credito')`;
const SIGNO = Prisma.sql`CASE WHEN "tipo" = 'nota-credito' THEN -"total" ELSE "total" END`;
/** V.0.12.25: lo que movió en PESOS: pagada en dólares, solo lo que dio en
 *  pesos menos el vuelto (los dólares van aparte, USD). */
const PESOS_DE = Prisma.sql`CASE WHEN jsonb_typeof("datos"->'pagos') = 'array'
  THEN (SELECT COALESCE(SUM((p."v"->>'monto')::float8), 0) FROM jsonb_array_elements("datos"->'pagos') AS p("v") WHERE p."v"->>'forma' LIKE '01-Efectivo%')
  WHEN "datos"->'dolares' IS NOT NULL
  THEN COALESCE(("datos"->'dolares'->>'pesos')::float8, 0) - COALESCE(("datos"->'dolares'->>'vuelto')::float8, 0)
  ELSE ${SIGNO} END`;
const USD_DE = Prisma.sql`COALESCE(("datos"->'dolares'->>'usd')::float8, 0)`;
/** V.0.12.108: el comprobante entró, todo o en parte, en efectivo: su forma es
 *  efectivo o una de sus dos formas de pago lo es (src/lib/punto-pago-mixto.ts).
 *  Cobrado con dos, PESOS_DE y conParteEfectivo toman solo esa parte. */
const EFECTIVO_EN = (datos: Prisma.Sql) =>
  Prisma.sql`(COALESCE(${datos}->>'forma', '') LIKE '01-Efectivo%' OR jsonb_path_exists(CASE WHEN jsonb_typeof(${datos}->'pagos') = 'array' THEN ${datos}->'pagos' ELSE '[]'::jsonb END, '$[*] ? (@.forma starts with "01-Efectivo")'))`;

/** V.0.12.76: las cuentas de efectivo de esa razón social, de la primera que
 *  se cargó a la última (el orden que usan las reglas de las cajas). */
export async function cajasEfeDe(db: Db, sucursal: string): Promise<CajaEfe[]> {
  const filas = await db.puntoCuenta.findMany({
    where: { sucursal, tipo: "efectivo" },
    orderBy: { creadoEn: "asc" },
    select: { id: true, sucursal: true, tipo: true, activa: true, nombre: true, comprobantes: true },
  });
  return filas.map((f) => ({ ...f, comprobantes: f.comprobantes === "arca" || f.comprobantes === "x" ? f.comprobantes : "" }));
}

/** Una caja de la sucursal con las dos de la razón social si está partida. */
type CajaYPartidas = { caja: CajaDeCierre; partidas: Partidas | null; todas: CajaDeCierre[] };

/** La caja pedida (o la primera). Con `estricta`, si piden una que ya no es
 *  una caja de esa sucursal, null (una pantalla vieja no cierra otra caja). */
async function cajaDe(db: Db, sucursal: string, cuentaId: unknown, estricta: boolean): Promise<CajaYPartidas | null> {
  const cuentas = await cajasEfeDe(db, sucursal);
  const todas = cajasDeCierre(cuentas, sucursal);
  const pedida = typeof cuentaId === "string" && cuentaId ? todas.find((c) => c.cuentaId === cuentaId) : undefined;
  if (!pedida && estricta && typeof cuentaId === "string" && cuentaId && todas.length > 1) return null;
  const caja = pedida ?? todas[0];
  return { caja, partidas: caja.clase === "todo" ? null : cajasPartidas(cuentas, sucursal), todas };
}

/** Las aperturas y cierres de esa caja: partida, solo los de su cuenta (los
 *  de antes de partir siguen siendo de la caja vieja, que pasó a ser una). */
const filtroCaja = (sucursal: string, caja: CajaDeCierre) =>
  caja.clase === "todo" ? { sucursal } : { sucursal, cuentaId: caja.cuentaId };

type FilaPlata = {
  tipo: string; total: number; cajaId: string | null; dolares: DocPlata["dolares"]; facturaTipo: string | null; facturaCajaId: string | null;
  createdAt: Date; eliminadoEn: Date | null;
  /** V.0.12.108: las dos formas de pago, si se cobró con dos. */
  pagos?: unknown;
};

/** Los comprobantes en efectivo de esa sucursal que cumplen `cuando`, con la
 *  caja donde entró la plata (y la de su factura, para las notas). V.0.12.108:
 *  cobrado con dos formas de pago, solo la parte en efectivo, en su caja. */
async function docsEfectivo(db: Db, sucursal: string, cuando: Prisma.Sql): Promise<FilaPlata[]> {
  const filas = await db.$queryRaw<FilaPlata[]>`
    SELECT d."tipo", d."total"::float8 AS "total", d."datos"->'caja'->>'id' AS "cajaId", d."datos"->'dolares' AS "dolares",
           f."tipo" AS "facturaTipo", f."datos"->'caja'->>'id' AS "facturaCajaId", d."createdAt", d."eliminadoEn",
           d."datos"->'pagos' AS "pagos"
      FROM "PuntoDocumento" d
      LEFT JOIN "PuntoDocumento" f ON d."tipo" IN ('nota-credito', 'nota-debito') AND f."id" = d."datos"->>'facturaId'
     WHERE d."sucursal" = ${sucursal} AND d."tipo" IN ${TIPOS_PLATA}
       AND ${EFECTIVO_EN(Prisma.sql`d."datos"`)} AND ${cuando}`;
  return filas.map(conParteEfectivo);
}

/** Lo cobrado en efectivo y los movimientos del efectivo entre (desde, hasta]. */
/** V.0.12.80: los cobros de cuenta corriente en efectivo (y las devoluciones y
 *  las señas) de esa sucursal en ese tiempo, con lo que canceló cada uno: la
 *  cobranza es la del grupo del movimiento; sus imputaciones, en orden. Una
 *  seña o una devolución no cancela nada: va a "a cuenta". */
async function cobrosCCEntre(db: Db, sucursal: string, desde: Date, hasta: Date): Promise<(CobroCC & { fecha: Date })[]> {
  const filas = await db.$queryRaw<{ id: string; fecha: Date; monto: number; impMonto: number | null; docTipo: string | null; facturaTipo: string | null; hayImp: boolean }[]>`
    SELECT m."id", m."fecha", m."monto"::float8 AS "monto",
           CASE WHEN jsonb_typeof(i."v"->'monto') = 'number' THEN (i."v"->>'monto')::float8 END AS "impMonto",
           d."tipo" AS "docTipo", f."tipo" AS "facturaTipo", (i."v" IS NOT NULL) AS "hayImp"
      FROM "PuntoMovimiento" m
      JOIN "PuntoCuenta" c ON c."id" = m."cuentaId"
      LEFT JOIN "PuntoCobranza" k ON k."idLocal" = m."grupo"
      LEFT JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(k."imputaciones") = 'array' THEN k."imputaciones" ELSE '[]'::jsonb END)
           WITH ORDINALITY AS i("v", "n") ON TRUE
      LEFT JOIN "PuntoDocumento" d ON d."id" = i."v"->>'docId'
      LEFT JOIN "PuntoDocumento" f ON d."tipo" IN ('nota-credito', 'nota-debito') AND f."id" = d."datos"->>'facturaId'
     WHERE c."sucursal" = ${sucursal} AND c."tipo" = 'efectivo' AND m."anuladoEn" IS NULL
       AND m."tipo" IN ('cobranza', 'devolucion', 'sena') AND m."fecha" > ${desde} AND m."fecha" <= ${hasta}
     ORDER BY m."id", i."n"`;
  const por = new Map<string, CobroCC & { fecha: Date; imputaciones: { monto: number; tipo: string | null; facturaTipo: string | null }[] }>();
  for (const f of filas) {
    let c = por.get(f.id);
    if (!c) por.set(f.id, (c = { fecha: f.fecha, monto: Number(f.monto), imputaciones: [] }));
    if (f.hayImp) c.imputaciones.push({ monto: Number(f.impMonto) || 0, tipo: f.docTipo, facturaTipo: f.facturaTipo });
  }
  return [...por.values()];
}

/** V.0.12.80 (Damián: "Una caja, Gerencia desglosa"): de dónde vino el
 *  efectivo de cada cierre de la caja única (facturas / Recibo X / a cuenta).
 *  Una lectura por sucursal para todo el rango. Qué cierres llevan: ver
 *  tramosDeDesglose (también las aperturas; no los de una caja partida). */
export async function desglosesDe(cierres: readonly CierreGuardado[]): Promise<Record<string, Desglose>> {
  const r: Record<string, Desglose> = {};
  try {
    for (const [suc, tramos] of tramosDeDesglose(cierres)) {
      const lo = new Date(Math.min(...tramos.map((t) => t.desde.getTime())));
      const hi = new Date(Math.max(...tramos.map((t) => t.hasta.getTime())));
      const [docs, cobros] = await Promise.all([
        docsEfectivo(prisma, suc, Prisma.sql`((d."createdAt" > ${lo} AND d."createdAt" <= ${hi}) OR (d."eliminadoEn" > ${lo} AND d."eliminadoEn" <= ${hi}))`),
        cobrosCCEntre(prisma, suc, lo, hi),
      ]);
      Object.assign(r, desglosesPorCierre(tramos, docs, cobros));
    }
  } catch (e) {
    // El desglose es un agregado: si falla, la lista y el PDF salen igual, sin él.
    console.error("[cierres] no pude armar el desglose del efectivo:", e);
    return {};
  }
  return r;
}

async function efectivoEntre(db: Db, sucursal: string, cp: CajaYPartidas, desde: Date, hasta: Date): Promise<{ ventas: number; movimientos: number; usd: number }> {
  const { caja, partidas } = cp;
  // V.0.12.76: partida, lo de esta caja (ver punto-cajas-reglas.ts).
  if (partidas && caja.cuentaId) {
    const cobrados = await docsEfectivo(db, sucursal, Prisma.sql`d."eliminadoEn" IS NULL AND d."createdAt" > ${desde} AND d."createdAt" <= ${hasta}`);
    const devueltos = await docsEfectivo(db, sucursal, Prisma.sql`d."createdAt" <= ${desde} AND d."eliminadoEn" > ${desde} AND d."eliminadoEn" <= ${hasta}`);
    const a = plataDeCaja(cobrados, caja.cuentaId, partidas), b = plataDeCaja(devueltos, caja.cuentaId, partidas);
    const [m] = await db.$queryRaw<{ v: number }[]>`
      SELECT COALESCE(SUM(m."monto"), 0)::float8 AS "v" FROM "PuntoMovimiento" m
       WHERE m."cuentaId" = ${caja.cuentaId} AND m."anuladoEn" IS NULL AND ${SIN_LOS_DEL_CIERRE} AND m."fecha" > ${desde} AND m."fecha" <= ${hasta}`;
    return { ventas: pesos(a.pesos - b.pesos), movimientos: pesos(Number(m?.v ?? 0)), usd: pesos(a.usd - b.usd) };
  }
  const [cobrado] = await db.$queryRaw<{ v: number; u: number }[]>`
    SELECT COALESCE(SUM(${PESOS_DE}), 0)::float8 AS "v", COALESCE(SUM(${USD_DE}), 0)::float8 AS "u" FROM "PuntoDocumento"
     WHERE "sucursal" = ${sucursal} AND "tipo" IN ${TIPOS_PLATA}
       AND ${EFECTIVO_EN(Prisma.sql`"datos"`)}
       AND "eliminadoEn" IS NULL AND "createdAt" > ${desde} AND "createdAt" <= ${hasta}`;
  // Cobrado antes y eliminado en este tiempo: la plata se devolvio.
  const [devuelto] = await db.$queryRaw<{ v: number; u: number }[]>`
    SELECT COALESCE(SUM(${PESOS_DE}), 0)::float8 AS "v", COALESCE(SUM(${USD_DE}), 0)::float8 AS "u" FROM "PuntoDocumento"
     WHERE "sucursal" = ${sucursal} AND "tipo" IN ${TIPOS_PLATA}
       AND ${EFECTIVO_EN(Prisma.sql`"datos"`)}
       AND "createdAt" <= ${desde} AND "eliminadoEn" > ${desde} AND "eliminadoEn" <= ${hasta}`;
  const [movs] = await db.$queryRaw<{ v: number }[]>`
    SELECT COALESCE(SUM(m."monto"), 0)::float8 AS "v"
      FROM "PuntoMovimiento" m JOIN "PuntoCuenta" c ON c."id" = m."cuentaId"
     WHERE c."sucursal" = ${sucursal} AND c."tipo" = 'efectivo' AND m."anuladoEn" IS NULL AND ${SIN_LOS_DEL_CIERRE}
       AND m."fecha" > ${desde} AND m."fecha" <= ${hasta}`;
  return {
    ventas: pesos(Number(cobrado?.v ?? 0) - Number(devuelto?.v ?? 0)),
    movimientos: pesos(Number(movs?.v ?? 0)),
    usd: pesos(Number(cobrado?.u ?? 0) - Number(devuelto?.u ?? 0)),
  };
}

async function ultimoDe(db: Db, sucursal: string, caja: CajaDeCierre): Promise<PuntoCierre | null> {
  // Los reseteados desde Gerencia (V.0.11.256) no cuentan.
  return db.puntoCierre.findFirst({ where: { ...filtroCaja(sucursal, caja), reseteadoEn: null }, orderBy: [{ hasta: "desc" }, { creadoEn: "desc" }] });
}

/** Como esta la caja ahora: con cuanto abrio y cuanto tendria que haber. */
export async function estadoCaja(sucursal: string, cuentaId?: string | null): Promise<EstadoCaja> {
  const ahora = new Date();
  const cp = (await cajaDe(prisma, sucursal, cuentaId, false)) as CajaYPartidas;
  const caja = cp.caja;
  const ult = await ultimoDe(prisma, sucursal, caja);
  if (!ult)
    return {
      sucursal, ultimo: null, desde: null, apertura: 0, ventas: 0, movimientos: 0, esperado: 0,
      usd: { apertura: 0, ventas: 0, esperado: 0 },
      ahora: ahora.toISOString(), abierta: false, vieja: false, caja,
    };
  const { ventas, movimientos, usd } = await efectivoEntre(prisma, sucursal, cp, ult.hasta, ahora);
  const usdApertura = ult.usdQueda ?? 0;
  const c = cuentaCierre({ apertura: ult.queda, ventas, movimientos, contado: 0, retiro: 0 });
  const abierta = ult.tipo === "apertura";
  return {
    sucursal,
    ultimo: aGuardado(ult, await nombresDe([ult])),
    desde: ult.hasta.toISOString(),
    apertura: ult.queda,
    ventas,
    movimientos,
    esperado: "error" in c ? 0 : c.esperado,
    usd: { apertura: usdApertura, ventas: usd, esperado: pesos(usdApertura + usd) },
    ahora: ahora.toISOString(),
    abierta,
    vieja: abierta && diaAR(ult.hasta) !== diaAR(ahora),
    caja,
  };
}

/** V.0.12.76: las cajas de la sucursal (una, o dos si está partida), con si
 *  están abiertas. */
export async function estadosDeCajas(sucursal: string): Promise<ResumenCaja[]> {
  const cp = (await cajaDe(prisma, sucursal, null, false)) as CajaYPartidas;
  const hoy = diaAR(new Date());
  return Promise.all(
    cp.todas.map(async (caja) => {
      const ult = await ultimoDe(prisma, sucursal, caja);
      const abierta = !!ult && ult.tipo === "apertura";
      return { ...caja, abierta, vieja: abierta && !!ult && diaAR(ult.hasta) !== hoy };
    }),
  );
}

/** V.0.11.256 (Damián: "a la mañana que primero abra caja para poder
 *  cobrar" / "a la hora de cierre que tiene que cerrar caja"): por que no se
 *  puede cobrar en esa caja, o null si se puede. */
export async function porQueNoCobra(sucursal: string, nombre: string, tipoDoc: string): Promise<string | null> {
  // V.0.12.76: partida, la caja donde va a entrar ESTE comprobante.
  const cuentas = await cajasEfeDe(prisma, sucursal);
  const p = cajasPartidas(cuentas, sucursal);
  const clase: ClaseCaja = claseDeDoc(tipoDoc);
  const caja: CajaDeCierre = p
    ? { cuentaId: p[clase].id, clase, nombre: p[clase].nombre }
    : cajasDeCierre(cuentas, sucursal)[0];
  const cual = p ? `${caja.nombre} (${clase === "arca" ? "facturas" : "Recibo X"}) de ${nombre}` : `de ${nombre}`;
  const ult = await ultimoDe(prisma, sucursal, caja);
  if (!ult || ult.tipo !== "apertura")
    return `La caja ${cual} está cerrada: abrila en Caja (contando los billetes) antes de cobrar. No se emitió nada.`;
  if (diaAR(ult.hasta) !== diaAR(new Date()))
    return `La caja ${cual} quedó abierta desde el ${ult.hasta.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}: cerrala y volvé a abrirla en Caja antes de cobrar. No se emitió nada.`;
  return null;
}

/** Los ultimos cierres, de una sucursal o de todas (null). Con `historial`
 *  (V.0.11.297), tambien los dados de baja por un reset o al eliminarlos.
 *  Damian, 27/11/2026: "hicimos la apertura y reseteo de la caja pero no
 *  queda un historial de cuando quedo cuanto se cerro, y se abrio". */
export async function listarCierres(sucursales: string[] | null, historial = false, cuentaId: string | null = null): Promise<CierreGuardado[]> {
  const filas = await prisma.puntoCierre.findMany({
    where: {
      ...(historial ? {} : { reseteadoEn: null }),
      ...(sucursales ? { sucursal: { in: sucursales } } : {}),
      // V.0.12.76: partida, los de esa caja.
      ...(cuentaId ? { cuentaId } : {}),
    },
    orderBy: [{ hasta: "desc" }, { creadoEn: "desc" }],
    take: historial ? 300 : MAX_HISTORIAL,
  });
  const nombres = await nombresDe(filas);
  return filas.map((f) => aGuardado(f, nombres));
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
    // V.0.12.76: partida, la última de su caja (la otra lleva las suyas).
    const cp = (await cajaDe(tx, c.sucursal, c.cuentaId, false)) as CajaYPartidas;
    const suya = cp.todas.find((k) => k.cuentaId === c.cuentaId) ?? cp.caja;
    const ult = await tx.puntoCierre.findFirst({
      where: { ...filtroCaja(c.sucursal, suya), reseteadoEn: null },
      orderBy: [{ hasta: "desc" }, { creadoEn: "desc" }],
    });
    if (!ult || ult.id !== c.id)
      return "Solo se puede eliminar la última de esa caja (la de más arriba): eliminá primero las más nuevas.";
    const ahora = new Date();
    await tx.puntoCierre.update({ where: { id }, data: { reseteadoEn: ahora, reseteadoPor: usuario } });
    // V.0.12.189: lo que ese cierre anotó en la cuenta vuelve atrás con él.
    await tx.puntoMovimiento.updateMany({
      where: { grupo: { in: marcasDelCierre(id) }, anuladoEn: null },
      data: { anuladoEn: ahora, anuladoPor: usuario, motivo: `Se eliminó ${c.tipo === "apertura" ? "la apertura" : "el cierre"} de caja` },
    });
    return aGuardado(c, await nombresDe([c]));
  });
}

/** Reset desde Gerencia (V.0.11.256): los cierres de esa caja dejan de
 *  contar (no se borran: quedan marcados con cuando y quien) y la caja
 *  vuelve a "todavia no se abrio". Devuelve cuantos se resetearon. */
export async function resetearCaja(sucursal: string, usuario: string, cuentaId: string | null = null): Promise<number> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext(${"punto-cierre:" + sucursal}))`;
    // V.0.12.76: partida y con una caja pedida, solo esa; si no, la sucursal entera.
    const cp = cuentaId ? await cajaDe(tx, sucursal, cuentaId, true) : null;
    const where = cp && cp.caja.clase !== "todo" ? filtroCaja(sucursal, cp.caja) : { sucursal };
    const r = await tx.puntoCierre.updateMany({
      where: { ...where, reseteadoEn: null },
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
  /** V.0.12.76: cuál caja (la cuenta de efectivo). Sin ella, la primera. */
  cuentaId?: unknown;
}): Promise<{ cierre: CierreGuardado; repetido: boolean } | { error: string }> {
  const idLocal = typeof p.idLocal === "string" ? p.idLocal.trim() : "";
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(idLocal)) return { error: "Falta la marca del cierre: recargá la página y probá de nuevo." };
  const b = limpiarBilletes(p.billetes);
  if ("error" in b) return b;
  const retiro = p.accion === "cerrar" ? Number(p.retiro) || 0 : 0;
  return prisma.$transaction(
    async (tx) => {
      // Un cierre a la vez por sucursal: dos compus que cierran juntas no
      // cuentan la misma plata dos veces (con dos cajas, también de a una).
      await tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext(${"punto-cierre:" + p.sucursal}))`;
      const ya = await tx.puntoCierre.findUnique({ where: { idLocal } });
      if (ya) return { cierre: aGuardado(ya, await nombresDe([ya])), repetido: true };
      const cp = await cajaDe(tx, p.sucursal, p.cuentaId, true);
      if (!cp) return { error: "Esa caja ya no está en esta sucursal: recargá la página y elegila de nuevo." };
      const ult = await ultimoDe(tx, p.sucursal, cp.caja);
      // V.0.11.256: abrir y cerrar se turnan. A la mañana se abre (contando:
      // se compara con lo que quedó al cerrar) y a la noche se cierra.
      const abierta = !!ult && ult.tipo === "apertura";
      if (p.accion === "abrir" && abierta) return { error: "Esa caja ya está abierta: lo que corresponde es cerrarla." };
      if (p.accion === "cerrar" && !ult) return { error: "Esa caja todavía no se abrió: primero contá con cuánto arranca." };
      if (p.accion === "cerrar" && !abierta) return { error: "Esa caja ya está cerrada: se abre a la mañana, contando los billetes." };
      const hasta = new Date();
      const plata = ult ? await efectivoEntre(tx, p.sucursal, cp, ult.hasta, hasta) : { ventas: 0, movimientos: 0, usd: 0 };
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
          destino: destinoDelRetiro(texto(p.destino, 120), retiro, usdRetiro),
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
          cuentaId: cp.caja.cuentaId,
          clase: cp.caja.clase === "todo" ? "" : cp.caja.clase,
        },
      });
      return { cierre: aGuardado(nuevo, await nombresDe([nuevo])), repetido: false };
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
  /** V.0.12.80: clase = de qué es el comprobante (facturas y sus notas / Recibo X). */
  ventas: { hora: string; comprobante: string; cliente: string; monto: number; usd?: number; clase?: ClaseCaja }[];
  movimientos: { hora: string; que: string; detalle: string; usuario: string; monto: number }[];
  /** V.0.12.80: de dónde vino el efectivo. Solo para Gerencia y la caja única. */
  desglose?: Desglose | null;
  /** V.0.12.188: todo lo del día de la sucursal, no solo el efectivo. */
  dia?: DiaDeCierre | null;
};

/** V.0.12.188: el resumen del día, con desde cuándo cuenta. */
export type DiaDeCierre = ResumenDia & { desde: string };

/** V.0.12.188 (Damián: "cuando el encargado haga el cierre del día, hagas un
 *  resumen de todo", "de cada una de las sucursales"): lo cobrado con cada
 *  forma de pago, los comprobantes y lo anotado en las cajas de esa sucursal,
 *  de la medianoche a `hasta` (si la caja quedó abierta de otro día, desde que
 *  se abrió). El que no es Gerencia ve del banco solo lo que cobra. */
export async function resumenDeDia(sucursal: string, abrio: Date | null, hasta: Date, soloCaja: boolean): Promise<DiaDeCierre> {
  const medianoche = inicioDelDia(hasta);
  const desde = abrio && abrio < medianoche ? abrio : medianoche;
  const [docs, movs] = await Promise.all([
    prisma.$queryRaw<(Omit<DocDia, "caja"> & { caja: string | null })[]>`
      SELECT d."tipo", d."total"::float8 AS "total", COALESCE(d."datos"->>'forma', '') AS "forma",
             COALESCE(d."datos"->'caja'->>'nombre', f."datos"->'caja'->>'nombre') AS "caja",
             d."datos"->'pagos' AS "pagos", d."datos"->'dolares' AS "dolares", (d."createdAt" <= ${desde}) AS "devuelto",
             COALESCE(jsonb_typeof(d."datos"->'web') = 'object', false) AS "web"
        FROM "PuntoDocumento" d
        LEFT JOIN "PuntoDocumento" f ON d."tipo" IN ('nota-credito', 'nota-debito') AND f."id" = d."datos"->>'facturaId'
       WHERE d."sucursal" = ${sucursal} AND d."tipo" IN ${TIPOS_PLATA}
         AND ((d."createdAt" > ${desde} AND d."createdAt" <= ${hasta} AND (d."eliminadoEn" IS NULL OR d."eliminadoEn" > ${hasta}))
           OR (d."createdAt" <= ${desde} AND d."eliminadoEn" > ${desde} AND d."eliminadoEn" <= ${hasta}))`,
    prisma.$queryRaw<MovDia[]>`
      SELECT m."tipo", m."monto"::float8 AS "monto", k."nombre" AS "cuenta", (k."tipo" = 'efectivo') AS "efectivo"
        FROM "PuntoMovimiento" m JOIN "PuntoCuenta" k ON k."id" = m."cuentaId"
       WHERE k."sucursal" = ${sucursal} AND m."anuladoEn" IS NULL AND ${SIN_LOS_DEL_CIERRE} AND m."fecha" > ${desde} AND m."fecha" <= ${hasta}`,
  ]);
  return { desde: desde.toISOString(), ...resumenDelDia(docs.map((d) => ({ ...d, caja: d.caja ?? "" })), movs, soloCaja) };
}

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
  const cierre = aGuardado(c, await nombresDe([c]));
  if (cierre.tipo === "apertura" || !c.desde) return { cierre, ventas: [], movimientos: [] };
  const desde = c.desde, hasta = c.hasta;
  type Doc = {
    tipo: string; letra: string | null; pv: string; numero: number | null; pedido: number; createdAt: Date; eliminadoEn: Date | null;
    total: number; cliente: string; dolares: { usd?: number; cotizacion?: number; pesos?: number; vuelto?: number } | null;
    cajaId: string | null; facturaTipo: string | null; facturaCajaId: string | null;
    pagos?: unknown;
  };
  const docs = (cuando: Prisma.Sql, orden: Prisma.Sql) => prisma.$queryRaw<Doc[]>`
    SELECT d."tipo", d."letra", d."pv", d."numero", d."pedido", d."createdAt", d."eliminadoEn", d."total", d."cliente", d."datos"->'dolares' AS "dolares",
           d."datos"->'caja'->>'id' AS "cajaId", f."tipo" AS "facturaTipo", f."datos"->'caja'->>'id' AS "facturaCajaId",
           d."datos"->'pagos' AS "pagos"
      FROM "PuntoDocumento" d
      LEFT JOIN "PuntoDocumento" f ON d."tipo" IN ('nota-credito', 'nota-debito') AND f."id" = d."datos"->>'facturaId'
     WHERE d."sucursal" = ${c.sucursal} AND d."tipo" IN ${TIPOS_PLATA}
       AND ${EFECTIVO_EN(Prisma.sql`d."datos"`)} AND ${cuando}
     ORDER BY ${orden}`;
  // V.0.12.76: un cierre de caja partida lista lo que entró en ESA caja (la
  // otra, la de hoy si sigue; si no, igual queda afuera lo anotado en ella).
  const clase = c.clase === "arca" || c.clase === "x" ? c.clase : null;
  let deEsta: (d: Doc) => boolean = () => true;
  if (clase && c.cuentaId) {
    const p = cajasPartidas(await cajasEfeDe(prisma, c.sucursal), c.sucursal);
    const otra = p ? p[clase === "arca" ? "x" : "arca"].id : null;
    const pc = partidasDeCaja(c.cuentaId, clase, otra === c.cuentaId ? null : otra);
    deEsta = (d: Doc) => cajaDelDoc(d, pc) === c.cuentaId;
  }
  // V.0.12.80 (revisión): lo eliminado DESPUÉS de este cierre se cobró acá y
  // figura acá (y resta en el cierre en que se eliminó). Antes desaparecía de
  // acá y además restaba allá.
  // V.0.12.108: cobrado con dos formas de pago, solo la parte en efectivo.
  const cobrados = (await docs(Prisma.sql`d."createdAt" > ${desde} AND d."createdAt" <= ${hasta} AND (d."eliminadoEn" IS NULL OR d."eliminadoEn" > ${hasta})`, Prisma.sql`d."createdAt"`)).map(conParteEfectivo).filter(deEsta);
  const devueltos = (await docs(Prisma.sql`d."createdAt" <= ${desde} AND d."eliminadoEn" > ${desde} AND d."eliminadoEn" <= ${hasta}`, Prisma.sql`d."eliminadoEn"`)).map(conParteEfectivo).filter(deEsta);
  const nro = (d: Doc) =>
    nroVenta({ tipo: d.tipo, letra: d.letra, pv: d.pv, numero: d.numero == null ? null : Number(d.numero), pedido: Number(d.pedido) }) +
    (Array.isArray(d.pagos) ? " · la parte en efectivo" : "");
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
    ...cobrados.map((d) => ({
      hora: d.createdAt.toISOString(), comprobante: nro(d) + usdTxt(d), cliente: d.cliente || "", monto: pesos(signo(d)), usd: usdDe(d),
      clase: claseDeDoc(d.tipo, d.facturaTipo),
    })),
    ...devueltos.map((d) => ({
      hora: (d.eliminadoEn ?? d.createdAt).toISOString(),
      comprobante: nro(d) + usdTxt(d) + " (eliminado: se devolvió)",
      cliente: d.cliente || "",
      monto: pesos(-signo(d)),
      usd: -usdDe(d),
      clase: claseDeDoc(d.tipo, d.facturaTipo),
    })),
  ];
  const movs = await prisma.$queryRaw<{ fecha: Date; tipo: string; rubro: string; detalle: string; usuario: string; monto: number }[]>`
    SELECT m."fecha", m."tipo", m."rubro", m."detalle", m."usuario", m."monto"
      FROM "PuntoMovimiento" m JOIN "PuntoCuenta" k ON k."id" = m."cuentaId"
     WHERE k."sucursal" = ${c.sucursal} AND k."tipo" = 'efectivo' AND m."anuladoEn" IS NULL AND ${SIN_LOS_DEL_CIERRE}
       AND ${clase && c.cuentaId ? Prisma.sql`m."cuentaId" = ${c.cuentaId}` : Prisma.sql`TRUE`}
       AND m."fecha" > ${desde} AND m."fecha" <= ${hasta}
     ORDER BY m."fecha"`;
  // Un agregado: si falla, el detalle sale igual, sin él.
  const dia = await resumenDeDia(c.sucursal, desde, hasta, ocultarGerencia).catch((e) => {
    console.error("[cierres] no pude armar el resumen del día:", e);
    return null;
  });
  return {
    cierre,
    ventas,
    dia,
    desglose: ocultarGerencia ? null : (await desglosesDe([cierre]))[cierre.id] ?? null,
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

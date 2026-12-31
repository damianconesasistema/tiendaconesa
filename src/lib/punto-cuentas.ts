import { Prisma, type PuntoCuenta, type PuntoMovimiento } from "@prisma/client";
import { prisma } from "@/lib/db";
import { adelantoYaDescontado } from "@/lib/punto-adelantos";
import { bloquearCliente, leerCuentaCC } from "@/lib/punto-cc";
import { cambiaElArmado } from "@/lib/punto-cajas-reglas";
import { cajasEfeDe, estadosDeCajas } from "@/lib/punto-cierres";
import { type TipoCobranza, TIPOS_COBRANZA, avisoAnularACuenta, saldoCCDe } from "@/lib/punto-cobranzas-reglas";
import { nombreSucursalPunto } from "@/lib/punto-permisos";
import {
  type Cuenta,
  type ClaseBanco,
  type Movimiento,
  type PedidoMovimiento,
  type TipoCuenta,
  type TipoMovimiento,
  diaAR,
  mismoPedido,
  mismosDescuentos,
  nombreRubro,
  RUBROS_BASE,
  RUBROS_MAXIMO,
  RUBROS_PERSONALES_BASE,
  rubrosEnOrden,
  signoOrigen,
  type VentaCobrada,
} from "@/lib/punto-cuentas-reglas";

// Las cuentas y los movimientos de plata de Punto en la base (migracion 57).
// Las reglas (que se acepta, el saldo, quien puede) estan en
// src/lib/punto-cuentas-reglas.ts; aca solo se lee y se escribe.
//
// - El mismo pedido repetido (doble clic, corte de conexion) no se guarda dos
//   veces: el idLocal con la cuenta es unico, y si ya esta se devuelve lo
//   guardado (yaEstaba).
// - Un pase entre cuentas son dos filas con el mismo grupo, en una sola
//   transaccion: o se guardan las dos o ninguna.
// - Nada se borra: anular marca todo el grupo; anular de nuevo no cambia nada.

const CLAVE_RUBROS = "punto.gastos.rubros";

const cuentaDe = (c: PuntoCuenta): Cuenta => ({
  id: c.id,
  sucursal: c.sucursal,
  tipo: c.tipo as TipoCuenta,
  nombre: c.nombre,
  banco: c.banco,
  clase: (c.clase as ClaseBanco | null) ?? null,
  saldoInicial: c.saldoInicial,
  desde: c.desde,
  activa: c.activa,
  comprobantes: c.comprobantes === "arca" || c.comprobantes === "x" ? c.comprobantes : "",
});

const repartoDe = (x: Prisma.JsonValue | null): Record<string, number> | null => {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const r: Record<string, number> = {};
  for (const [k, v] of Object.entries(x)) if (typeof v === "number") r[k] = v;
  return Object.keys(r).length ? r : null;
};

const movimientoDe = (m: PuntoMovimiento): Movimiento => ({
  id: m.id,
  grupo: m.grupo,
  fecha: m.fecha.toISOString(),
  cuentaId: m.cuentaId,
  sucursal: m.sucursal,
  tipo: m.tipo as TipoMovimiento,
  monto: m.monto,
  rubro: m.rubro,
  detalle: m.detalle,
  iva: m.iva,
  reparto: repartoDe(m.reparto),
  usuario: m.usuario,
  anulado: m.anuladoEn != null,
  eliminado: m.eliminadoEn != null,
});

export async function listarCuentas(): Promise<Cuenta[]> {
  const filas = await prisma.puntoCuenta.findMany({ orderBy: [{ sucursal: "asc" }, { creadoEn: "asc" }] });
  return filas.map(cuentaDe);
}

/** Crea (id null) o cambia una cuenta. String = el error para la pantalla. */
export async function guardarCuenta(id: string | null, datos: Omit<Cuenta, "id">, quien: string): Promise<Cuenta | string> {
  try {
    // V.0.12.76: una sola caja activa de facturas y una de Recibo X por
    // razón social (con dos de la misma, no se sabría a cuál va la plata).
    if (datos.comprobantes && datos.activa) {
      const otra = await prisma.puntoCuenta.findFirst({
        where: { sucursal: datos.sucursal, tipo: "efectivo", activa: true, comprobantes: datos.comprobantes, ...(id ? { NOT: { id } } : {}) },
        select: { nombre: true },
      });
      if (otra)
        return "Ya hay una caja de efectivo para " + (datos.comprobantes === "arca" ? "facturas" : "Recibo X") +
          " en esa razón social (" + otra.nombre + "): dala de baja o cambiale la marca.";
    }
    // V.0.12.76: partir o juntar la razón social, solo con sus cajas cerradas:
    // lo ya cobrado sin caja anotada saltaría a la otra o quedaría afuera de
    // todo cierre (el plan lo pedía; ahora lo controla el servidor).
    const cuenta = { id: id ?? "(nueva)", sucursal: datos.sucursal, tipo: datos.tipo, activa: datos.activa, nombre: datos.nombre, comprobantes: datos.comprobantes };
    if (cambiaElArmado(await cajasEfeDe(prisma, datos.sucursal), cuenta, datos.sucursal) &&
        (await estadosDeCajas(datos.sucursal)).some((k) => k.abierta))
      return "La caja de efectivo de esa razón social está abierta: cerrala en Caja antes de partirla en dos o juntarla " +
        "(lo cobrado hoy quedaría en la caja equivocada). No se guardó nada.";
    if (id) {
      const ya = await prisma.puntoCuenta.findUnique({ where: { id } });
      if (!ya) return "Esa cuenta ya no está.";
      // La razon social de una cuenta no cambia: sus movimientos son de esa.
      if (ya.sucursal !== datos.sucursal) return "Una cuenta no cambia de razón social: dala de baja y creá otra.";
      const c = await prisma.puntoCuenta.update({
        where: { id },
        data: { tipo: datos.tipo, nombre: datos.nombre, banco: datos.banco, clase: datos.clase,
          saldoInicial: datos.saldoInicial, desde: datos.desde, activa: datos.activa, comprobantes: datos.comprobantes },
      });
      return cuentaDe(c);
    }
    const c = await prisma.puntoCuenta.create({ data: { ...datos, creadoPor: quien } });
    return cuentaDe(c);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      return "Ya hay una cuenta con ese nombre en esa razón social.";
    throw e;
  }
}

/** Instantes de comienzo y fin (exclusivo) de esos dias de Argentina. */
function rangoAR(desdeDia: string, hastaDia: string): { gte: Date; lt: Date } {
  const gte = new Date(Date.parse(desdeDia + "T03:00:00.000Z"));
  const lt = new Date(Date.parse(hastaDia + "T03:00:00.000Z") + 24 * 60 * 60 * 1000);
  return { gte, lt };
}

/** Los que se muestran como lista: los mas nuevos primero, hasta este tope. */
export const TOPE_LISTA = 5000;

/** Los movimientos entre esos dos dias de Argentina (inclusive), para la
 *  lista. truncado = habia mas que el tope (se avisa en la pantalla). */
export async function listarMovimientos(f: {
  desdeDia: string;
  hastaDia: string;
  cuentaIds?: string[] | null;
}): Promise<{ movimientos: Movimiento[]; truncado: boolean }> {
  const filas = await prisma.puntoMovimiento.findMany({
    where: { fecha: rangoAR(f.desdeDia, f.hastaDia), ...(f.cuentaIds ? { cuentaId: { in: f.cuentaIds } } : {}) },
    orderBy: { fecha: "desc" },
    take: TOPE_LISTA + 1,
  });
  return { movimientos: await conAdjuntos(filas.slice(0, TOPE_LISTA).map(movimientoDe)), truncado: filas.length > TOPE_LISTA };
}

/** V.0.12.62: cuáles tienen comprobante adjunto (solo el tipo y el nombre,
 *  no el archivo). Si esto fallara, la lista se ve igual, sin los adjuntos. */
async function conAdjuntos(lista: Movimiento[]): Promise<Movimiento[]> {
  const grupos = [...new Set(lista.map((m) => m.grupo))];
  if (!grupos.length) return lista;
  const adj = await prisma.puntoMovimientoAdjunto
    .findMany({ where: { grupo: { in: grupos } }, select: { grupo: true, tipo: true, nombre: true } })
    .catch((e: unknown) => {
      console.error("[cuentas] adjuntos:", e);
      return [];
    });
  if (!adj.length) return lista;
  const por = new Map(adj.map((a) => [a.grupo, { tipo: a.tipo, nombre: a.nombre }]));
  return lista.map((m) => (por.has(m.grupo) ? { ...m, adjunto: por.get(m.grupo) } : m));
}

/** V.0.12.62: el comprobante de un movimiento, para verlo, y sus movimientos
 *  (para saber si el que lo pide puede verlo). */
export async function adjuntoDeMovimiento(
  grupo: string,
): Promise<{ tipo: string; nombre: string; datos: Buffer; movimientos: Movimiento[] } | null> {
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(grupo)) return null;
  const a = await prisma.puntoMovimientoAdjunto.findUnique({ where: { grupo } });
  if (!a) return null;
  const movs = await prisma.puntoMovimiento.findMany({ where: { grupo } });
  return { tipo: a.tipo, nombre: a.nombre, datos: Buffer.from(a.datos), movimientos: movs.map(movimientoDe) };
}

/** Todos los gastos de esos dias, sin tope: de aca salen los totales (la
 *  lista puede venir cortada; los totales no). */
export async function listarGastos(desdeDia: string, hastaDia: string): Promise<Movimiento[]> {
  const filas = await prisma.puntoMovimiento.findMany({
    where: { fecha: rangoAR(desdeDia, hastaDia), tipo: "gasto", anuladoEn: null },
  });
  return filas.map(movimientoDe);
}

/** Todos los movimientos de esas cuentas (para los saldos). Solo monto,
 *  fecha y si esta anulado: es lo unico que pide saldoDe. */
export async function todosLosMovimientosDe(cuentaIds: string[]): Promise<Movimiento[]> {
  if (!cuentaIds.length) return [];
  const filas = await prisma.puntoMovimiento.findMany({ where: { cuentaId: { in: cuentaIds } } });
  return filas.map(movimientoDe);
}

/** V.0.12.60: lo cobrado en ventas en esas cuentas, por cuenta y por dia de
 *  Argentina, desde `desdeDia`. Las mismas reglas que el cierre de caja
 *  (punto-cierres.ts, efectivoEntre): factura, Recibo X ("sin-comprobante")
 *  y nota de debito suman; la nota de credito resta; lo eliminado no cuenta;
 *  pagada en dolares, solo lo que entro en pesos menos el vuelto. La cuenta es
 *  la caja que eligio el que cobro (datos.caja, V.0.12.18); la nota de
 *  credito o de debito va a la caja de su factura. V.0.12.108: cobrada con dos
 *  formas de pago (datos.pagos), cada parte suma en su caja. V.0.12.109: si
 *  las dos partes van a la misma cuenta, cuenta una venta (n), no dos. */
export async function ventasCobradasPorCuenta(
  cuentaIds: string[],
  desdeDia: string,
  /** V.0.12.189: solo lo cobrado hasta ese momento (el de un cierre de caja). */
  hasta: Date | null = null,
): Promise<VentaCobrada[]> {
  if (!cuentaIds.length) return [];
  // La medianoche de Argentina de ese dia (UTC-3, sin horario de verano).
  const desde = new Date(`${/^\d{4}-\d{2}-\d{2}$/.test(desdeDia) ? desdeDia : "2000-01-01"}T03:00:00.000Z`);
  const filas = await prisma.$queryRaw<{ cuenta: string; dia: string; v: number; n: number }[]>`
    SELECT x."cuenta", x."dia", COALESCE(SUM(x."v"), 0)::float8 AS "v", COUNT(DISTINCT x."doc")::int AS "n" FROM (
      SELECT d."id" AS "doc",
             CASE WHEN p."v" IS NOT NULL THEN p."v"->'caja'->>'id'
                  ELSE COALESCE(d."datos"->'caja'->>'id', f."datos"->'caja'->>'id') END AS "cuenta",
             to_char(d."createdAt" - interval '3 hours', 'YYYY-MM-DD') AS "dia",
             CASE WHEN p."v" IS NOT NULL THEN COALESCE((p."v"->>'monto')::float8, 0)
               WHEN d."datos"->'dolares' IS NOT NULL
               THEN COALESCE((d."datos"->'dolares'->>'pesos')::float8, 0) - COALESCE((d."datos"->'dolares'->>'vuelto')::float8, 0)
               ELSE CASE WHEN d."tipo" = 'nota-credito' THEN -d."total" ELSE d."total" END END AS "v"
        FROM "PuntoDocumento" d
        LEFT JOIN "PuntoDocumento" f
          ON d."tipo" IN ('nota-credito', 'nota-debito') AND f."id" = d."datos"->>'facturaId'
        LEFT JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(d."datos"->'pagos') = 'array' THEN d."datos"->'pagos' ELSE '[]'::jsonb END
        ) AS p("v") ON TRUE
       WHERE d."tipo" IN ('factura', 'sin-comprobante', 'nota-debito', 'nota-credito')
         AND d."eliminadoEn" IS NULL AND d."createdAt" >= ${desde}
         ${hasta ? Prisma.sql`AND d."createdAt" <= ${hasta}` : Prisma.empty}
    ) x
    WHERE x."cuenta" IN (${Prisma.join(cuentaIds)})
    GROUP BY x."cuenta", x."dia"`;
  return filas.map((f) => ({ cuentaId: f.cuenta, dia: f.dia, monto: Math.round(Number(f.v) * 100) / 100, n: Number(f.n) || 0 }));
}

export async function cuentaPorId(id: string): Promise<Cuenta | null> {
  const c = await prisma.puntoCuenta.findUnique({ where: { id } });
  return c ? cuentaDe(c) : null;
}

/** Guarda el movimiento (y la pata de destino de un pase). El mismo pedido
 *  otra vez devuelve lo que ya estaba. */
export async function anotarMovimiento(
  p: PedidoMovimiento,
  origen: Cuenta,
  destino: Cuenta | null,
  quien: string,
  /** V.0.12.62: el comprobante (foto o PDF). Se guarda junto con el movimiento:
   *  si no entra uno, no entra ninguno. */
  adjunto: { tipo: string; nombre: string; datos: Buffer } | null = null,
): Promise<{ movimientos: Movimiento[]; yaEstaba: boolean } | string> {
  const yaEstaban = async () =>
    (await prisma.puntoMovimiento.findMany({ where: { idLocal: p.idLocal }, orderBy: { monto: "asc" } })).map(movimientoDe);
  // El mismo pedido otra vez (doble clic, corte): lo guardado. Con otros
  // datos (cambiaron el monto y volvieron a tocar Guardar) no es el mismo.
  const otroPedido = "Ese movimiento ya se había guardado con otros datos: cerrá el formulario y anotalo de nuevo.";
  const antes = await yaEstaban();
  if (antes.length) return mismoPedido(antes, p) ? { movimientos: antes, yaEstaba: true } : otroPedido;
  const fecha = p.fecha ? new Date(p.fecha) : new Date();
  const base = {
    idLocal: p.idLocal,
    grupo: p.idLocal,
    fecha,
    usuario: quien,
    tipo: p.tipo,
    rubro: p.rubro,
    detalle: p.detalle,
    iva: p.iva,
    reparto: p.reparto ?? Prisma.DbNull,
  };
  try {
    const filas = await prisma.$transaction(async (tx) => {
      const out = [
        await tx.puntoMovimiento.create({
          data: { ...base, cuentaId: origen.id, sucursal: origen.sucursal, monto: signoOrigen(p) * p.monto },
        }),
      ];
      if (p.tipo === "transferencia" && destino)
        out.push(
          await tx.puntoMovimiento.create({
            data: { ...base, cuentaId: destino.id, sucursal: destino.sucursal, monto: p.monto, iva: 0 },
          }),
        );
      if (adjunto)
        await tx.puntoMovimientoAdjunto.create({
          data: { grupo: p.idLocal, tipo: adjunto.tipo, nombre: adjunto.nombre, datos: adjunto.datos, usuario: quien },
        });
      return out;
    });
    const adj = adjunto ? { tipo: adjunto.tipo, nombre: adjunto.nombre } : null;
    return { movimientos: filas.map((m) => ({ ...movimientoDe(m), adjunto: adj })), yaEstaba: false };
  } catch (e) {
    // Dos pedidos iguales a la vez: el segundo choca con el unico y devuelve
    // lo del primero.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const ya = await yaEstaban();
      if (ya.length) return mismoPedido(ya, p) ? { movimientos: ya, yaEstaba: true } : otroPedido;
    }
    throw e;
  }
}

/** V.0.12.181: los descuentos del banco de una vez (todos o ninguno). La marca
 *  es la del formulario: tocar Guardar de nuevo no los anota dos veces. */
export async function anotarDescuentos(
  pedidos: readonly PedidoMovimiento[],
  marca: string,
  cuenta: Cuenta,
  quien: string,
  /** V.0.12.197: cuánto corregir el saldo de arranque (correccionArranque),
   *  junto con los descuentos: o las dos cosas o ninguna. */
  corregir = 0,
): Promise<{ movimientos: Movimiento[]; yaEstaba: boolean } | string> {
  const guardados = async () =>
    (await prisma.puntoMovimiento.findMany({ where: { cuentaId: cuenta.id, idLocal: { startsWith: `${marca}-` } } })).map(movimientoDe);
  const conLoGuardado = (g: Movimiento[]) =>
    mismosDescuentos(g, pedidos)
      ? { movimientos: g, yaEstaba: true }
      : "Esos descuentos ya se habían guardado con otros montos: cerrá el formulario y fijate en los movimientos de la cuenta.";
  const antes = await guardados();
  if (antes.length) return conLoGuardado(antes);
  const ahora = new Date();
  try {
    // Si alguien cambió el saldo de arranque mientras tanto, no encuentra la
    // cuenta y no se guarda nada.
    const arranque = corregir
      ? [prisma.puntoCuenta.update({
          where: { id: cuenta.id, saldoInicial: cuenta.saldoInicial },
          data: { saldoInicial: Math.round((cuenta.saldoInicial + corregir) * 100) / 100 },
        })]
      : [];
    const altas = pedidos.map((p) =>
      prisma.puntoMovimiento.create({
        data: {
          idLocal: p.idLocal, grupo: p.idLocal, fecha: p.fecha ? new Date(p.fecha) : ahora, usuario: quien, tipo: p.tipo,
          rubro: p.rubro, detalle: p.detalle, iva: 0, reparto: Prisma.DbNull,
          cuentaId: cuenta.id, sucursal: cuenta.sucursal, monto: signoOrigen(p) * p.monto,
        },
      }),
    );
    // Primero las altas: el mismo pedido dos veces choca ahí, con su marca.
    const filas = (await prisma.$transaction([...altas, ...arranque])).slice(0, altas.length) as Awaited<(typeof altas)[number]>[];
    return { movimientos: filas.map(movimientoDe), yaEstaba: false };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const ya = await guardados();
      if (ya.length) return conLoGuardado(ya);
    }
    if (corregir && e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025")
      return "El saldo de esa cuenta cambió mientras tanto: cerrá esta ventana y abrila de nuevo.";
    throw e;
  }
}

/** V.0.11.289: el movimiento de una cobranza de cuenta corriente
 *  (src/lib/punto-cobranzas.ts, mismo idLocal como grupo). Si se anula o se
 *  elimina desde aca, la cobranza tambien se anula: la venta vuelve a deberse
 *  y el saldo de la cuenta y lo que debe el cliente dicen lo mismo. */
async function anularCobranzaDe(tx: Prisma.TransactionClient, m: PuntoMovimiento, quien: string, motivo: string, ahora: Date): Promise<void> {
  // V.0.12.10: tambien la devolucion del saldo a favor (y el pago a cuenta,
  // que es un movimiento "cobranza").
  if (m.tipo !== "cobranza" && m.tipo !== "devolucion") return;
  await tx.puntoCobranza.updateMany({
    where: { idLocal: m.grupo, anuladoEn: null },
    data: { anuladoEn: ahora, anuladoPor: quien, motivo: ("Se anuló su movimiento en Cuentas y gastos: " + motivo).slice(0, 200) },
  });
}

/** V.0.12.10: un pago a cuenta que el cliente ya uso no se anula desde aca:
 *  la cuenta del cliente avisa cuanto pasa a deber y pide confirmarlo. null =
 *  se puede seguir. V.0.12.104: deja bloqueado al cliente hasta que termina la
 *  transaccion, como vender y devolver: otra caja no usa esa plata mientras
 *  se anula. */
async function pagoACuentaUsado(tx: Prisma.TransactionClient, m: PuntoMovimiento): Promise<string | null> {
  if (m.tipo !== "cobranza" && m.tipo !== "devolucion") return null;
  const de = await tx.puntoCobranza.findUnique({ where: { idLocal: m.grupo }, select: { clienteId: true } });
  if (!de?.clienteId) return null;
  await bloquearCliente(tx, de.clienteId);
  const c = await tx.puntoCobranza.findUnique({
    where: { idLocal: m.grupo },
    select: { tipo: true, anuladoEn: true, clienteId: true, sucursal: true, monto: true },
  });
  if (!c || c.tipo !== "a-cuenta" || c.anuladoEn || !c.clienteId) return null;
  const aviso = avisoAnularACuenta(c.monto, saldoCCDe((await leerCuentaCC(tx)).saldos, c.clienteId, c.sucursal));
  return aviso
    ? `${aviso} Desde acá no se anula: en Clientes, con ${nombreSucursalPunto(c.sucursal)} elegida arriba, abrí ese cliente, tocá «Cobrar» o «Ver cobranzas» y anulalo ahí, que pide confirmarlo.`
    : null;
}

/** V.0.12.103: que es ese movimiento en la cuenta corriente de un cliente
 *  (todavia sin anular). null = nada: se anoto a mano en Cuentas y gastos.
 *  V.0.12.105: con lo que el cliente tiene a favor ahi, para decir que pasa. */
export async function cobranzaSinAnularDe(
  m: Movimiento,
): Promise<{ tipo: TipoCobranza; monto: number; aFavor: number; sucursal: string } | null> {
  if (m.tipo !== "cobranza" && m.tipo !== "devolucion") return null;
  const c = await prisma.puntoCobranza.findUnique({
    where: { idLocal: m.grupo },
    select: { tipo: true, anuladoEn: true, clienteId: true, sucursal: true, monto: true },
  });
  if (!c || c.anuladoEn) return null;
  const tipo = (TIPOS_COBRANZA as readonly string[]).includes(c.tipo) ? (c.tipo as TipoCobranza) : "cobranza";
  const aFavor = tipo === "cobranza" && c.clienteId ? saldoCCDe((await leerCuentaCC()).saldos, c.clienteId, c.sucursal).aFavor : 0;
  return { tipo, monto: c.monto, aFavor, sucursal: c.sucursal };
}

export async function movimientoPorId(id: string): Promise<Movimiento | null> {
  const m = await prisma.puntoMovimiento.findUnique({ where: { id } });
  return m ? movimientoDe(m) : null;
}

/** Anula todo el grupo (las dos patas de un pase). Si ya estaba anulado, lo
 *  devuelve igual. */
export async function anularMovimiento(id: string, quien: string, motivo: string): Promise<Movimiento[] | string> {
  return anularGrupo(id, quien, motivo, false);
}

/** Todo junto o nada, con el cliente bloqueado si es de su cuenta corriente. */
async function anularGrupo(id: string, quien: string, motivo: string, eliminar: boolean): Promise<Movimiento[] | string> {
  return prisma.$transaction(
    async (tx) => {
      const m = await tx.puntoMovimiento.findUnique({ where: { id } });
      if (!m) return "Ese movimiento ya no está.";
      // V.0.12.205: ni un adelanto que ya se descontó de un sueldo.
      const usado = m.anuladoEn ? null : ((await pagoACuentaUsado(tx, m)) ?? (await adelantoYaDescontado(tx, m)));
      if (usado) return usado;
      const ahora = new Date();
      await tx.puntoMovimiento.updateMany({
        where: { grupo: m.grupo, anuladoEn: null },
        data: { anuladoEn: ahora, anuladoPor: quien, motivo },
      });
      if (eliminar)
        await tx.puntoMovimiento.updateMany({
          where: { grupo: m.grupo, eliminadoEn: null },
          data: { eliminadoEn: ahora, eliminadoPor: quien },
        });
      await anularCobranzaDe(tx, m, quien, motivo, ahora);
      return (await tx.puntoMovimiento.findMany({ where: { grupo: m.grupo } })).map(movimientoDe);
    },
    { maxWait: 15_000, timeout: 60_000 },
  );
}

/** V.0.11.262. Damian: "ademas de anular dame la posibilidad de eliminar para
 *  que no aparezca pero tambien deja la posibilidad de ver los eliminados".
 *  Saca el movimiento (y su otra pata) de la lista. Si no estaba anulado, lo
 *  anula tambien: lo que no se ve no puede seguir contando en los saldos. */
export async function eliminarMovimiento(id: string, quien: string, motivo: string): Promise<Movimiento[] | string> {
  return anularGrupo(id, quien, motivo || "Eliminado", true);
}

/** Lo vuelve a mostrar en la lista (sigue anulado). */
export async function mostrarMovimiento(id: string): Promise<Movimiento[] | string> {
  const m = await prisma.puntoMovimiento.findUnique({ where: { id } });
  if (!m) return "Ese movimiento ya no está.";
  await prisma.puntoMovimiento.updateMany({ where: { grupo: m.grupo }, data: { eliminadoEn: null, eliminadoPor: null } });
  return (await prisma.puntoMovimiento.findMany({ where: { grupo: m.grupo } })).map(movimientoDe);
}

/** De qué son los rubros: del negocio o personales (V.0.12.152). */
export type RubrosDe = "gasto" | "personal";
const LISTA_RUBROS = {
  gasto: { key: CLAVE_RUBROS, base: RUBROS_BASE },
  personal: { key: "punto.rubros.personales", base: RUBROS_PERSONALES_BASE },
} as const;
/** Los rubros de gasto: los guardados, o los de arranque. */
export async function leerRubros(de: RubrosDe = "gasto"): Promise<string[]> {
  const { key, base } = LISTA_RUBROS[de];
  const f = await prisma.setting.findUnique({ where: { key } });
  if (!f) return rubrosEnOrden(base);
  try {
    const l = JSON.parse(f.value);
    return rubrosEnOrden(Array.isArray(l) && l.every((x) => typeof x === "string") && l.length ? l : base);
  } catch {
    return rubrosEnOrden(base);
  }
}

/** Guarda la lista de rubros (sin repetidos ni vacios, sin < >, hasta 60). */
export async function guardarRubros(lista: unknown[], de: RubrosDe = "gasto"): Promise<string[] | string> {
  const vistos = new Set<string>();
  const limpia: string[] = [];
  for (const x of lista) {
    const t = typeof x === "string" ? nombreRubro(x.replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 40)) : "";
    const k = t.toLowerCase();
    if (!t || vistos.has(k)) continue;
    vistos.add(k);
    limpia.push(t);
  }
  if (!limpia.length) return "Dejá al menos un rubro.";
  const rubros = rubrosEnOrden(limpia.slice(0, RUBROS_MAXIMO)), { key } = LISTA_RUBROS[de], value = JSON.stringify(rubros);
  await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
  return rubros;
}

/** El dia de hoy en Argentina. */
export const hoyAR = (): string => diaAR(new Date().toISOString());

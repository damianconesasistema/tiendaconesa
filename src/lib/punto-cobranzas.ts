import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { siguienteRecibo } from "@/lib/punto-documentos";
import { bloquearCliente, leerCuentaCC } from "@/lib/punto-cc";
import { type Cuenta, esBilletes } from "@/lib/punto-cuentas-reglas";
import { cajasPartidas, repartirCobranza } from "@/lib/punto-cajas-reglas";
import { cajasEfeDe } from "@/lib/punto-cierres";
import {
  type CobranzaArmada,
  type FormaCobro,
  type Imputacion,
  type PedidoACuenta,
  type PedidoCobranza,
  type PedidoDevolucion,
  type Pendiente,
  type TipoCobranza,
  TIPOS_COBRANZA,
  armarCobranza,
  avisoAnularACuenta,
  deudaSinVenta,
  detalleACuenta,
  detalleCobranza,
  detalleDevolucion,
  motivoPorAnular,
  revisarDevolucion,
  revisarPagoSinCC,
  saldoCCDe,
} from "@/lib/punto-cobranzas-reglas";

// La cuenta corriente de los clientes y sus cobranzas en la base (migracion
// 63, V.0.11.289). Las reglas (que se debe, que se acepta) estan en
// src/lib/punto-cobranzas-reglas.ts; aca solo se lee y se escribe.
//
// - Lo que se debe se calcula cada vez desde los comprobantes (forma de pago
//   cuenta corriente) y las cobranzas no anuladas: no hay un saldo guardado
//   que se pueda desfasar.
// - Cobrar es una sola transaccion: el recibo con su numero, la cobranza y
//   el movimiento en la cuenta. O se guarda todo o nada.
// - El mismo pedido repetido (doble clic, corte) devuelve lo ya guardado.
// - Nada se borra: anular marca la cobranza y su movimiento.

export type Cobranza = {
  id: string;
  idLocal: string;
  numero: number;
  sucursal: string;
  dia: string;
  creadoEn: string;
  usuario: string;
  clienteId: string;
  cliente: string;
  clienteDoc: string;
  forma: FormaCobro;
  cuentaId: string | null;
  cuentaNombre: string;
  operacion: string;
  nota: string;
  monto: number;
  imputaciones: Imputacion[];
  /** V.0.12.10: "cobranza", "a-cuenta" o "devolucion". */
  tipo: TipoCobranza;
  /** V.0.12.10: el saldo despues (positivo = debe, negativo = a favor). */
  saldoDespues: number | null;
  anulado: boolean;
  anuladoEn: string | null;
  anuladoPor: string | null;
  motivo: string | null;
  /** V.0.11.292: el comprobante de pago adjunto (el archivo va aparte). */
  adjuntoTipo: string | null;
  adjuntoNombre: string | null;
  adjuntoEn: string | null;
  adjuntoPor: string | null;
};

/** Todo menos el archivo adjunto: las listas no lo leen. */
const CAMPOS = {
  id: true, idLocal: true, numero: true, sucursal: true, dia: true, creadoEn: true, usuario: true, clienteId: true, cliente: true,
  clienteDoc: true, forma: true, cuentaId: true, cuentaNombre: true, operacion: true, nota: true, monto: true, imputaciones: true,
  anuladoEn: true, anuladoPor: true, motivo: true, adjuntoTipo: true, adjuntoNombre: true, adjuntoEn: true, adjuntoPor: true,
  tipo: true, saldoDespues: true,
} as const;
type FilaCobranza = Prisma.PuntoCobranzaGetPayload<{ select: typeof CAMPOS }>;

const imputacionesDe = (x: Prisma.JsonValue): Imputacion[] =>
  Array.isArray(x)
    ? x
        .filter((i): i is Prisma.JsonObject => !!i && typeof i === "object" && !Array.isArray(i))
        .map((i) => ({ docId: String(i.docId ?? ""), nro: String(i.nro ?? ""), monto: Number(i.monto) || 0 }))
    : [];

const cobranzaDe = (c: FilaCobranza): Cobranza => ({
  id: c.id,
  idLocal: c.idLocal,
  numero: c.numero,
  sucursal: c.sucursal,
  dia: c.dia,
  creadoEn: c.creadoEn.toISOString(),
  usuario: c.usuario,
  clienteId: c.clienteId,
  cliente: c.cliente,
  clienteDoc: c.clienteDoc,
  forma: c.forma as FormaCobro,
  cuentaId: c.cuentaId,
  cuentaNombre: c.cuentaNombre,
  operacion: c.operacion,
  nota: c.nota,
  monto: c.monto,
  imputaciones: imputacionesDe(c.imputaciones),
  tipo: (TIPOS_COBRANZA as readonly string[]).includes(c.tipo) ? (c.tipo as TipoCobranza) : "cobranza",
  saldoDespues: c.saldoDespues,
  anulado: c.anuladoEn != null,
  anuladoEn: c.anuladoEn ? c.anuladoEn.toISOString() : null,
  anuladoPor: c.anuladoPor,
  motivo: c.motivo,
  adjuntoTipo: c.adjuntoTipo,
  adjuntoNombre: c.adjuntoNombre,
  adjuntoEn: c.adjuntoEn ? c.adjuntoEn.toISOString() : null,
  adjuntoPor: c.adjuntoPor,
});

type Cliente = Prisma.TransactionClient | typeof prisma;

/** Todo lo que se vendio en cuenta corriente (sin eliminados) y lo que ya se
 *  cobro: cuanto debe cada venta. V.0.12.10: lo lee src/lib/punto-cc.ts, que
 *  tambien aplica lo que el cliente dejo a cuenta. */
export async function deudasCC(db: Cliente = prisma): Promise<Pendiente[]> {
  return (await leerCuentaCC(db)).pendientes;
}

export const TOPE_COBRANZAS = 300;

/** Las cobranzas de un cliente (por su id o su CUIT o DNI), o las de los
 *  ultimos dias. La mas nueva primero. */
export async function listarCobranzas(f: { clienteId?: string; clienteDoc?: string; dias?: number }): Promise<Cobranza[]> {
  const o: Prisma.PuntoCobranzaWhereInput[] = [];
  if (f.clienteId) o.push({ clienteId: f.clienteId });
  if (f.clienteDoc && f.clienteDoc.length >= 7) o.push({ clienteDoc: f.clienteDoc });
  const where: Prisma.PuntoCobranzaWhereInput = o.length
    ? { OR: o }
    : { creadoEn: { gte: new Date(Date.now() - Math.max(1, f.dias ?? 30) * 86_400_000) } };
  const filas = await prisma.puntoCobranza.findMany({ where, orderBy: { creadoEn: "desc" }, take: TOPE_COBRANZAS, select: CAMPOS });
  return filas.map(cobranzaDe);
}

export async function cobranzaPorId(id: string): Promise<Cobranza | null> {
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) return null;
  const c = await prisma.puntoCobranza.findUnique({ where: { id }, select: CAMPOS });
  return c ? cobranzaDe(c) : null;
}

/** V.0.11.292: guarda (o cambia) el comprobante de pago de una cobranza. */
export async function guardarAdjunto(
  id: string,
  a: { tipo: string; nombre: string; datos: Buffer },
  quien: string,
): Promise<Cobranza | string> {
  const r = await prisma.puntoCobranza.updateMany({
    where: { id },
    data: { adjunto: a.datos, adjuntoTipo: a.tipo, adjuntoNombre: a.nombre, adjuntoEn: new Date(), adjuntoPor: quien },
  });
  if (r.count !== 1) return "Esa cobranza ya no está.";
  return (await cobranzaPorId(id)) ?? "Esa cobranza ya no está.";
}

/** El archivo adjunto, para verlo. */
export async function adjuntoDe(id: string): Promise<{ tipo: string; nombre: string; datos: Buffer; sucursal: string } | null> {
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) return null;
  const c = await prisma.puntoCobranza.findUnique({
    where: { id },
    select: { adjunto: true, adjuntoTipo: true, adjuntoNombre: true, sucursal: true },
  });
  if (!c || !c.adjunto || !c.adjuntoTipo) return null;
  return { tipo: c.adjuntoTipo, nombre: c.adjuntoNombre || "comprobante", datos: Buffer.from(c.adjunto), sucursal: c.sucursal };
}

class NoSePudo extends Error {}

const mismoCobro = (c: Cobranza, p: PedidoCobranza): boolean =>
  c.imputaciones.length === p.imputaciones.length &&
  p.imputaciones.every((i) => c.imputaciones.some((x) => x.docId === i.docId && Math.round(x.monto * 100) === Math.round(i.monto * 100)));

/** Cobra: el recibo, la cobranza y la "cobranza" en la cuenta, todo junto.
 *  `ve` deja solo lo que ese usuario puede cobrar (sus razones sociales, el
 *  Recibo X). Lo vuelve a revisar adentro de la transaccion, con lo que se
 *  debe en ese momento. */
export async function cobrar(
  p: PedidoCobranza,
  cuenta: Cuenta | null,
  quien: string,
  hoy: string,
  ve: (x: readonly Pendiente[]) => Pendiente[],
): Promise<{ cobranza: Cobranza; yaEstaba: boolean } | string> {
  const otro = "Ese cobro ya se había guardado con otros datos: cerrá la ventana y cobralo de nuevo.";
  const antes = await prisma.puntoCobranza.findUnique({ where: { idLocal: p.idLocal }, select: CAMPOS });
  if (antes) return mismoCobro(cobranzaDe(antes), p) ? { cobranza: cobranzaDe(antes), yaEstaba: true } : otro;
  const previo = armarCobranza(p, ve(await deudasCC()));
  if (typeof previo === "string") return previo;
  const dia = p.dia ?? hoy;
  // Con otro dia, el movimiento va al mediodia de ese dia en Argentina.
  const fecha = p.dia ? new Date(p.dia + "T15:00:00Z") : new Date();
  try {
    const fila = await prisma.$transaction(
      async (tx) => {
        // El numero primero: deja en fila a otro cobro de la misma razon social.
        const numero = await siguienteRecibo(tx, previo.sucursal);
        const pend = ve(await deudasCC(tx));
        const a: CobranzaArmada | string = armarCobranza(p, pend);
        if (typeof a === "string") throw new NoSePudo(a);
        if (a.sucursal !== previo.sucursal) throw new NoSePudo("Cambió lo que se debe mientras cobrabas: recargá la ventana.");
        const c = await tx.puntoCobranza.create({
          select: CAMPOS,
          data: {
            idLocal: p.idLocal,
            sucursal: a.sucursal,
            numero,
            dia,
            usuario: quien,
            clienteId: a.clienteId,
            cliente: a.cliente,
            clienteDoc: a.clienteDoc,
            forma: p.forma,
            cuentaId: cuenta?.id ?? null,
            cuentaNombre: cuenta ? cuenta.nombre : "",
            operacion: p.operacion,
            nota: p.nota,
            monto: a.monto,
            imputaciones: a.imputaciones as unknown as Prisma.InputJsonValue,
          },
        });
        if (cuenta) {
          // V.0.12.76 (Damián: "el recibo que se emite, uno que cuente una y
          // otra lo otro"): en efectivo, con dos cajas, lo que cancela de
          // facturas entra en la de facturas y lo de Recibo X o pedidos en la
          // otra. Un movimiento por caja, del mismo grupo (se anulan juntos).
          const partidas = cuenta.tipo === "efectivo" ? cajasPartidas(await cajasEfeDe(tx, cuenta.sucursal), cuenta.sucursal) : null;
          const tipoDe = new Map(pend.map((x) => [x.docId, x.tipo]));
          const partes = partidas
            ? repartirCobranza(a.imputaciones.map((i) => ({ monto: i.monto, tipo: tipoDe.get(i.docId) ?? "factura" })), a.monto, partidas, cuenta.id)
            : [{ cuentaId: cuenta.id, monto: a.monto }];
          const detalle = detalleCobranza(a, numero, p.forma, p.operacion);
          for (const parte of partes)
            await tx.puntoMovimiento.create({
              data: {
                idLocal: p.idLocal,
                grupo: p.idLocal,
                fecha,
                usuario: quien,
                sucursal: cuenta.sucursal,
                tipo: "cobranza",
                cuentaId: parte.cuentaId,
                monto: parte.monto,
                detalle:
                  partes.length > 1 && partidas
                    ? detalle + (parte.cuentaId === partidas.arca.id ? " · lo de facturas" : parte.cuentaId === partidas.x.id ? " · lo de Recibo X" : " · a favor")
                    : detalle,
              },
            });
        }
        return c;
      },
      { maxWait: 15_000, timeout: 60_000 },
    );
    return { cobranza: cobranzaDe(fila), yaEstaba: false };
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    // El mismo pedido a la vez: el segundo choca con el unico y devuelve lo del primero.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const ya = await prisma.puntoCobranza.findUnique({ where: { idLocal: p.idLocal }, select: CAMPOS });
      if (ya) return mismoCobro(cobranzaDe(ya), p) ? { cobranza: cobranzaDe(ya), yaEstaba: true } : otro;
    }
    throw e;
  }
}

/** Anula la cobranza (vuelve a deberse) y su movimiento en la cuenta. Si ya
 *  estaba anulada, la devuelve igual. V.0.12.10: un pago a cuenta que ya se
 *  uso no se anula sin confirmar: devuelve {aviso} con cuanto pasa a deber.
 *  V.0.12.104: con el cliente bloqueado, como vender y devolver; si no, otra
 *  caja podia usar esa plata mientras se anulaba y nadie veia el aviso. */
export async function anularCobranza(
  id: string,
  quien: string,
  motivo: string,
  confirmado = false,
): Promise<Cobranza | string | { aviso: string }> {
  return prisma.$transaction(
    async (tx) => {
      const de = await tx.puntoCobranza.findUnique({ where: { id }, select: { clienteId: true } });
      if (!de) return "Esa cobranza ya no está.";
      if (de.clienteId) await bloquearCliente(tx, de.clienteId);
      const c = await tx.puntoCobranza.findUniqueOrThrow({ where: { id }, select: CAMPOS });
      if (c.anuladoEn) return cobranzaDe(c);
      if (c.tipo === "a-cuenta" && !confirmado && c.clienteId) {
        const s = saldoCCDe((await leerCuentaCC(tx)).saldos, c.clienteId, c.sucursal);
        const aviso = avisoAnularACuenta(c.monto, s);
        if (aviso) return { aviso };
      }
      const ahora = new Date();
      // Primero el movimiento, como al anular desde Cuentas y gastos: si las
      // dos se cruzan, una espera a la otra.
      await tx.puntoMovimiento.updateMany({
        where: { grupo: c.idLocal, anuladoEn: null },
        data: { anuladoEn: ahora, anuladoPor: quien, motivo: motivoPorAnular(cobranzaDe(c).tipo, motivo) },
      });
      await tx.puntoCobranza.updateMany({ where: { id, anuladoEn: null }, data: { anuladoEn: ahora, anuladoPor: quien, motivo } });
      return cobranzaDe(await tx.puntoCobranza.findUniqueOrThrow({ where: { id }, select: CAMPOS }));
    },
    { maxWait: 15_000, timeout: 60_000 },
  );
}

// ------------------------------------------ V.0.12.10: SALDO A FAVOR
// Damian, 2/12/2026: "un cliente viene y me deja 1.000.000 de pesos a
// cuenta, y se puede ir descontando de ahi". El pago a cuenta y la
// devolucion son filas de PuntoCobranza (mismo recibo, misma numeracion) y su
// movimiento en la cuenta, todo en una transaccion, de a un cliente por vez
// (bloquearCliente: la otra caja espera y ve lo que hizo esta).

type ClienteRecibo = { id: string; nombre: string; doc: string };
const cent = (n: number): number => Math.round((Number(n) || 0) * 100);

/** El cliente deja plata a cuenta. Mismo pedido repetido = lo ya guardado.
 *  `sinCC`: por que no tiene la cuenta corriente habilitada ahi (null = la
 *  tiene); sin ella solo cancela lo que debe y no es de una venta. */
export async function pagarACuenta(
  p: PedidoACuenta,
  cliente: ClienteRecibo,
  sucursal: string,
  cuenta: Cuenta | null,
  quien: string,
  hoy: string,
  sinCC: string | null = null,
): Promise<{ cobranza: Cobranza; yaEstaba: boolean } | string> {
  const otro = "Ese pago ya se había guardado con otros datos: cerrá la ventana y anotalo de nuevo.";
  const mismo = (c: Cobranza) => c.tipo === "a-cuenta" && c.clienteId === cliente.id && cent(c.monto) === cent(p.monto);
  const antes = await prisma.puntoCobranza.findUnique({ where: { idLocal: p.idLocal }, select: CAMPOS });
  if (antes) return mismo(cobranzaDe(antes)) ? { cobranza: cobranzaDe(antes), yaEstaba: true } : otro;
  const dia = p.dia ?? hoy;
  const fecha = p.dia ? new Date(p.dia + "T15:00:00Z") : new Date();
  try {
    const fila = await prisma.$transaction(
      async (tx) => {
        await bloquearCliente(tx, cliente.id);
        // El mismo pago mandado de nuevo mientras el primero se guardaba: ya
        // esta, y lo que debia tambien. Sin esto decia que no se podia.
        const ya = await tx.puntoCobranza.findUnique({ where: { idLocal: p.idLocal }, select: CAMPOS });
        if (ya) return { c: ya, ya: true };
        const numero = await siguienteRecibo(tx, sucursal);
        const cc = await leerCuentaCC(tx);
        const no = sinCC ? revisarPagoSinCC(p.monto, deudaSinVenta(cc, cliente.id, sucursal), sinCC) : null;
        if (no) throw new NoSePudo(no);
        const s = saldoCCDe(cc.saldos, cliente.id, sucursal);
        const c = await tx.puntoCobranza.create({
          select: CAMPOS,
          data: {
            idLocal: p.idLocal,
            sucursal,
            numero,
            dia,
            usuario: quien,
            clienteId: cliente.id,
            cliente: cliente.nombre,
            clienteDoc: cliente.doc,
            forma: p.forma,
            cuentaId: cuenta?.id ?? null,
            cuentaNombre: cuenta ? cuenta.nombre : "",
            operacion: p.operacion,
            nota: p.nota,
            monto: p.monto,
            imputaciones: [] as unknown as Prisma.InputJsonValue,
            tipo: "a-cuenta",
            saldoDespues: (cent(s.debe) - cent(s.aFavor) - cent(p.monto)) / 100,
          },
        });
        if (cuenta)
          await tx.puntoMovimiento.create({
            data: {
              idLocal: p.idLocal,
              grupo: p.idLocal,
              fecha,
              usuario: quien,
              sucursal: cuenta.sucursal,
              tipo: "cobranza",
              cuentaId: cuenta.id,
              monto: p.monto,
              detalle: detalleACuenta(cliente.nombre, numero, p.forma, p.operacion),
            },
          });
        return { c, ya: false };
      },
      { maxWait: 15_000, timeout: 60_000 },
    );
    if (fila.ya && !mismo(cobranzaDe(fila.c))) return otro;
    return { cobranza: cobranzaDe(fila.c), yaEstaba: fila.ya };
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const ya = await prisma.puntoCobranza.findUnique({ where: { idLocal: p.idLocal }, select: CAMPOS });
      if (ya) return mismo(cobranzaDe(ya)) ? { cobranza: cobranzaDe(ya), yaEstaba: true } : otro;
    }
    throw e;
  }
}

/** La forma con la que sale la plata de esa cuenta (para el recibo). */
const formaDeCuenta = (c: Cuenta): FormaCobro => (esBilletes(c.tipo) ? "efectivo" : c.tipo === "mercadopago" ? "mercadopago" : "transferencia");

/** Se le devuelve al cliente lo que tiene a favor (o una parte). No mas de lo
 *  que tiene a favor en esa razon social en ese momento. */
export async function devolverSaldo(
  p: PedidoDevolucion,
  cliente: ClienteRecibo,
  sucursal: string,
  cuenta: Cuenta,
  quien: string,
  hoy: string,
): Promise<{ cobranza: Cobranza; yaEstaba: boolean } | string> {
  const otro = "Esa devolución ya se había guardado con otros datos: cerrá la ventana y hacela de nuevo.";
  const mismo = (c: Cobranza) => c.tipo === "devolucion" && c.clienteId === cliente.id && cent(c.monto) === cent(p.monto);
  const antes = await prisma.puntoCobranza.findUnique({ where: { idLocal: p.idLocal }, select: CAMPOS });
  if (antes) return mismo(cobranzaDe(antes)) ? { cobranza: cobranzaDe(antes), yaEstaba: true } : otro;
  const dia = p.dia ?? hoy;
  const fecha = p.dia ? new Date(p.dia + "T15:00:00Z") : new Date();
  try {
    const fila = await prisma.$transaction(
      async (tx) => {
        await bloquearCliente(tx, cliente.id);
        // La misma devolucion mandada de nuevo mientras la primera se guardaba.
        const ya = await tx.puntoCobranza.findUnique({ where: { idLocal: p.idLocal }, select: CAMPOS });
        if (ya) return { c: ya, ya: true };
        const s = saldoCCDe((await leerCuentaCC(tx)).saldos, cliente.id, sucursal);
        const no = revisarDevolucion(p.monto, s);
        if (no) throw new NoSePudo(no);
        const numero = await siguienteRecibo(tx, sucursal);
        const c = await tx.puntoCobranza.create({
          select: CAMPOS,
          data: {
            idLocal: p.idLocal,
            sucursal,
            numero,
            dia,
            usuario: quien,
            clienteId: cliente.id,
            cliente: cliente.nombre,
            clienteDoc: cliente.doc,
            forma: formaDeCuenta(cuenta),
            cuentaId: cuenta.id,
            cuentaNombre: cuenta.nombre,
            operacion: "",
            nota: p.nota,
            monto: p.monto,
            imputaciones: [] as unknown as Prisma.InputJsonValue,
            tipo: "devolucion",
            saldoDespues: (cent(s.debe) - cent(s.aFavor) + cent(p.monto)) / 100,
          },
        });
        await tx.puntoMovimiento.create({
          data: {
            idLocal: p.idLocal,
            grupo: p.idLocal,
            fecha,
            usuario: quien,
            sucursal: cuenta.sucursal,
            tipo: "devolucion",
            cuentaId: cuenta.id,
            monto: -p.monto,
            detalle: detalleDevolucion(cliente.nombre, numero),
          },
        });
        return { c, ya: false };
      },
      { maxWait: 15_000, timeout: 60_000 },
    );
    if (fila.ya && !mismo(cobranzaDe(fila.c))) return otro;
    return { cobranza: cobranzaDe(fila.c), yaEstaba: fila.ya };
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const ya = await prisma.puntoCobranza.findUnique({ where: { idLocal: p.idLocal }, select: CAMPOS });
      if (ya) return mismo(cobranzaDe(ya)) ? { cobranza: cobranzaDe(ya), yaEstaba: true } : otro;
    }
    throw e;
  }
}

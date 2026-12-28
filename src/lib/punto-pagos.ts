import { Prisma, type PuntoMovimiento, type PuntoPago } from "@prisma/client";
import { prisma } from "@/lib/db";
import { type Cuenta, esRubroDeGerencia } from "@/lib/punto-cuentas-reglas";
import { puedePunto } from "@/lib/punto-permisos";
import {
  type CambioPago,
  type Correccion,
  type Destino,
  type DatosPago,
  type EstadoPago,
  type FormaPago,
  type MonedaPago,
  type TipoAgenda,
  type Pago,
  type PedidoPagar,
  type PedidoPago,
  AVISAR_DEFAULT,
  aCentavos,
  armarCuotas,
  destinosGuardados,
  detalleMovimiento,
  dolaresTxt,
  hoyAR,
  limpiarAvisarGeneral,
  mesSiguiente,
  PARTES_MAXIMO,
  pesosTxt,
  plataTxt,
  repartirIva,
  restoDe,
  sumarDestinos,
  tipoMovimientoDe,
} from "@/lib/punto-pagos-reglas";
import { GRUPO_SUELDOS } from "@/lib/punto-sueldos-reglas";

// La agenda de pagos a proveedores en la base (migracion 60, V.0.11.257).
// Las reglas (que se acepta, las cuotas, que vence) estan en
// src/lib/punto-pagos-reglas.ts; aca solo se lee y se escribe.
//
// - La misma carga repetida (doble clic, corte) no se guarda dos veces: el
//   grupo con la cuota es unico, y si ya esta se devuelve lo guardado.
// - Cambiar, pagar y anular piden la version que se vio: si otro lo toco en el
//   medio, no se pisa (se avisa que recargue).
// - Pagar es una sola transaccion: el pago queda pagado, el movimiento entra
//   en la cuenta y, si se pago menos, el resto queda pendiente. O todo o nada.
// - Nada se borra: anular marca; deshacer un pago anula su movimiento.

const pagoDe = (p: PuntoPago): Pago => ({
  id: p.id,
  grupo: p.grupo,
  cuota: p.cuota,
  cuotas: p.cuotas,
  proveedorId: p.proveedorId,
  proveedor: p.proveedor,
  sucursal: p.sucursal,
  concepto: p.concepto,
  monto: p.monto,
  moneda: p.moneda === "USD" ? "USD" : "ARS",
  vence: p.vence,
  forma: p.forma as FormaPago,
  nroCheque: p.nroCheque,
  tipo: p.tipo === "gasto" || p.tipo === "personal" ? p.tipo : "pago-proveedor",
  rubro: p.rubro,
  repetir: p.repetir,
  avisar: p.avisar,
  nota: p.nota,
  estado: p.estado as EstadoPago,
  version: p.version,
  creadoPor: p.creadoPor,
  creadoEn: p.creadoEn.toISOString(),
  pagadoDia: p.pagadoDia,
  pagadoPor: p.pagadoPor,
  montoPagado: p.montoPagado,
  pesos: p.pesos,
  cuentaId: p.cuentaId,
  marcaPago: p.marcaPago,
  anuladoPor: p.anuladoPor,
  motivo: p.motivo,
  facturas: p.facturas ?? [],
});

/** Si el usuario tiene sucursales fijas, solo las de esas razones sociales. */
const deSucursales = (sucursales: readonly string[] | null): Prisma.PuntoPagoWhereInput =>
  sucursales ? { sucursal: { in: [...sucursales] } } : {};

export const TOPE_PENDIENTES = 3000;
export const TOPE_CERRADOS = 1000;

/** Lo pendiente (todo) y lo pagado o anulado en los ultimos `dias`. */
export async function listarPagos(f: { sucursales: readonly string[] | null; dias: number }): Promise<{ pagos: Pago[]; truncado: boolean }> {
  const desde = new Date(Date.now() - f.dias * 24 * 60 * 60 * 1000);
  const [pend, cerr] = await Promise.all([
    prisma.puntoPago.findMany({
      where: { estado: "pendiente", ...deSucursales(f.sucursales) },
      orderBy: [{ vence: "asc" }, { creadoEn: "asc" }],
      take: TOPE_PENDIENTES + 1,
    }),
    prisma.puntoPago.findMany({
      where: { estado: { in: ["pagado", "anulado"] }, actualizadoEn: { gte: desde }, ...deSucursales(f.sucursales) },
      orderBy: { actualizadoEn: "desc" },
      take: TOPE_CERRADOS + 1,
    }),
  ]);
  const truncado = pend.length > TOPE_PENDIENTES || cerr.length > TOPE_CERRADOS;
  const pagos = [...pend.slice(0, TOPE_PENDIENTES), ...cerr.slice(0, TOPE_CERRADOS)].map(pagoDe);
  // V.0.12.65: cuáles se pagaron con el comprobante adjunto (solo el grupo,
  // no el archivo). Si esto fallara, la agenda se ve igual, sin el 📎.
  const marcas = pagos.filter((p) => p.estado === "pagado" && p.marcaPago).map((p) => p.marcaPago as string);
  if (marcas.length) {
    // V.0.12.71: pagado con varios eCheq, cada uno tiene su grupo (marca-e1, -e2...).
    const conPartes = marcas.flatMap((m) => [m, ...Array.from({ length: PARTES_MAXIMO }, (_, i) => `${m}-e${i + 1}`)]);
    const con = new Set(
      (
        await prisma.puntoMovimientoAdjunto
          .findMany({ where: { grupo: { in: conPartes } }, select: { grupo: true } })
          .catch((e) => {
            console.error("[pagos] comprobantes:", e);
            return [] as { grupo: string }[];
          })
      ).map((a) => a.grupo),
    );
    for (const p of pagos) {
      if (!p.marcaPago) continue;
      if (con.has(p.marcaPago)) p.comprobante = true;
      const partes = Array.from({ length: PARTES_MAXIMO }, (_, i) => `${p.marcaPago}-e${i + 1}`).filter((g) => con.has(g));
      if (partes.length) p.comprobantes = partes;
    }
  }
  return { pagos, truncado };
}

/** Lo pendiente, solo lo que hace falta para el aviso. */
/** V.0.12.66 / V.0.12.68: un gasto de un rubro de Gerencia (sueldos,
 *  alquiler...) o un gasto personal no lo ve el que no es Gerencia. La
 *  agenda y el aviso al celular (V.0.12.72) usan esta misma regla. */
export const ocultoPara = (permisos: readonly string[] | null, p: Pick<Pago, "tipo" | "rubro">): boolean =>
  !puedePunto(permisos, "cuentas") && (p.tipo === "personal" || (p.tipo === "gasto" && esRubroDeGerencia(p.rubro)));

export async function pendientesParaAviso(sucursales: readonly string[] | null) {
  return prisma.puntoPago.findMany({
    where: { estado: "pendiente", ...deSucursales(sucursales) },
    // V.0.11.284: con el proveedor, para nombrarlo en el aviso.
    // V.0.12.66: con el tipo y el rubro, para no avisarle a cualquiera de un gasto de Gerencia.
    // V.0.12.153: con el grupo y la sucursal, para juntar los sueldos de un mismo día.
    select: { estado: true, vence: true, avisar: true, monto: true, moneda: true, proveedor: true, tipo: true, rubro: true, grupo: true, sucursal: true },
  }) as Promise<{ estado: EstadoPago; vence: string; avisar: number; monto: number; moneda: MonedaPago; proveedor: string; tipo: TipoAgenda; rubro: string; grupo: string; sucursal: string }[]>;
}

export async function pagoPorId(id: string): Promise<Pago | null> {
  const p = await prisma.puntoPago.findUnique({ where: { id } });
  return p ? pagoDe(p) : null;
}

/** Guarda la carga (una fila por cuota). La misma carga otra vez devuelve lo
 *  que ya estaba. */
export async function cargarPagos(p: PedidoPago, quien: string): Promise<{ pagos: Pago[]; yaEstaba: boolean } | string> {
  const yaEstaban = async () =>
    (await prisma.puntoPago.findMany({ where: { grupo: p.idLocal }, orderBy: { cuota: "asc" } })).map(pagoDe);
  const mismo = (ya: Pago[]) =>
    ya.length === p.cuotas && ya[0].proveedor === p.proveedor && ya[0].moneda === p.moneda && ya.reduce((s, x) => s + aCentavos(x.monto), 0) === aCentavos(p.monto);
  const otro = "Ese pago ya se había guardado con otros datos: cerrá el formulario y cargalo de nuevo.";
  const antes = await yaEstaban();
  if (antes.length) return mismo(antes) ? { pagos: antes, yaEstaba: true } : otro;
  try {
    const filas = await prisma.$transaction(
      armarCuotas(p).map((c) =>
        prisma.puntoPago.create({
          data: {
            grupo: p.idLocal,
            cuota: c.cuota,
            cuotas: p.cuotas,
            proveedorId: p.proveedorId,
            proveedor: p.proveedor,
            sucursal: p.sucursal,
            concepto: p.concepto,
            monto: c.monto,
            moneda: p.moneda,
            vence: c.vence,
            forma: p.forma,
            nroCheque: p.nrosCheque[c.cuota - 1] ?? "",
            tipo: p.tipo,
            rubro: p.rubro,
            repetir: p.repetir,
            avisar: p.avisar,
            nota: p.nota,
            creadoPor: quien,
          },
        }),
      ),
    );
    return { pagos: filas.map(pagoDe), yaEstaba: false };
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const ya = await yaEstaban();
      if (ya.length) return mismo(ya) ? { pagos: ya, yaEstaba: true } : otro;
    }
    throw e;
  }
}

/** Por que no se pudo tocar (lo cambio otro, ya se pago...). */
async function porQueNo(id: string, quiere: "pendiente" | "pagado"): Promise<string> {
  const p = await prisma.puntoPago.findUnique({ where: { id }, select: { estado: true } });
  if (!p) return "Ese pago ya no está.";
  if (p.estado !== quiere)
    return p.estado === "pagado" ? "Ese pago ya figura pagado: recargá la agenda." :
      p.estado === "anulado" ? "Ese pago está anulado: recargá la agenda." : "Ese pago ya no figura pagado: recargá la agenda.";
  return "Ese pago lo cambió otro mientras lo mirabas: recargá la agenda y fijate.";
}

/** Las columnas que se cargan a mano (cargar, cambiar y el Excel). */
const datosDe = (c: DatosPago) => ({
  proveedorId: c.proveedorId,
  proveedor: c.proveedor,
  sucursal: c.sucursal,
  concepto: c.concepto,
  monto: c.monto,
  moneda: c.moneda,
  vence: c.vence,
  forma: c.forma,
  nroCheque: c.nroCheque,
  tipo: c.tipo,
  rubro: c.rubro,
  repetir: c.repetir,
  avisar: c.avisar,
  nota: c.nota,
});

/** V.0.12.85: los pagos por sus ids (para revisar lo que viene de un Excel). */
export async function pagosPorIds(ids: string[]): Promise<Map<string, Pago>> {
  const l = ids.length ? await prisma.puntoPago.findMany({ where: { id: { in: ids } } }) : [];
  return new Map(l.map((p) => [p.id, pagoDe(p)]));
}

/** V.0.12.85: lo tildado del Excel, todo junto o nada. Cada cambio pide la
 *  version que se vio, como cambiarPago: si otro toco uno en el medio, no se
 *  guarda ninguno y se dice cual. El mismo pedido otra vez no agenda de nuevo
 *  los nuevos (el grupo es unico). */
export async function aplicarExcelPagos(cambios: CambioPago[], nuevos: PedidoPago[], quien: string): Promise<{ cambiados: number; agendados: number } | string> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        for (const c of cambios) {
          const r = await tx.puntoPago.updateMany({
            where: { id: c.id, estado: "pendiente", version: c.version },
            data: { ...datosDe(c), version: { increment: 1 } },
          });
          if (r.count !== 1) throw new NoSePudo(`${c.proveedor}: ${await porQueNo(c.id, "pendiente")} No se cambió ninguno.`);
        }
        const r = nuevos.length
          ? await tx.puntoPago.createMany({
              data: nuevos.map((n) => ({ grupo: n.idLocal, cuota: 1, cuotas: 1, ...datosDe(n), creadoPor: quien })),
              skipDuplicates: true,
            })
          : { count: 0 };
        return { cambiados: cambios.length, agendados: r.count };
      },
      { timeout: 30_000 },
    );
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
}

/** Cambia uno pendiente (fecha, monto, a quien...). */
export async function cambiarPago(c: CambioPago): Promise<Pago | string> {
  const r = await prisma.puntoPago.updateMany({
    where: { id: c.id, estado: "pendiente", version: c.version },
    data: { ...datosDe(c), version: { increment: 1 } },
  });
  if (r.count !== 1) return porQueNo(c.id, "pendiente");
  return (await pagoPorId(c.id)) ?? "Ese pago ya no está.";
}

/** V.0.12.69: cuántos días antes avisa, en general (Gerencia lo elige). */
const CLAVE_AVISAR = "punto.pagos.avisar";
export async function leerAvisarGeneral(): Promise<number> {
  const f = await prisma.setting.findUnique({ where: { key: CLAVE_AVISAR } });
  const n = f ? limpiarAvisarGeneral(f.value) : AVISAR_DEFAULT;
  return typeof n === "number" ? n : AVISAR_DEFAULT;
}
/** Lo guarda y, si se pide, lo pone también en todos los pendientes. */
export async function guardarAvisarGeneral(n: number, aplicar: boolean): Promise<{ avisar: number; cambiados: number }> {
  await prisma.setting.upsert({ where: { key: CLAVE_AVISAR }, create: { key: CLAVE_AVISAR, value: String(n) }, update: { value: String(n) } });
  const r = aplicar
    ? await prisma.puntoPago.updateMany({
        // V.0.12.153: los sueldos avisan siempre igual (el viernes; del 1 al 10).
        where: { estado: "pendiente", avisar: { not: n }, NOT: { grupo: { startsWith: GRUPO_SUELDOS } } },
        data: { avisar: n, version: { increment: 1 } },
      })
    : { count: 0 };
  return { avisar: n, cambiados: r.count };
}

/**
 * V.0.12.148: a quién se le pagan los gastos. Hasta que se guarde por primera
 * vez, sale de los gastos que ya estaban en la agenda.
 */
const CLAVE_DESTINOS = "punto.pagos.destinos";
export async function leerDestinos(): Promise<Destino[]> {
  const f = await prisma.setting.findUnique({ where: { key: CLAVE_DESTINOS } });
  const l = f ? destinosGuardados(f.value) : null;
  if (l) return l;
  const viejos = await prisma.puntoPago.findMany({
    where: { tipo: { in: ["gasto", "personal"] }, estado: { not: "anulado" }, NOT: { grupo: { startsWith: GRUPO_SUELDOS } } },
    select: { proveedor: true, tipo: true, rubro: true, sucursal: true },
    orderBy: { creadoEn: "desc" },
    take: 1000,
  });
  return sumarDestinos([], viejos.map((v) => ({ ...v, tipo: v.tipo as TipoAgenda })));
}
export async function guardarDestinos(lista: readonly Destino[]): Promise<void> {
  const value = JSON.stringify(lista);
  await prisma.setting.upsert({ where: { key: CLAVE_DESTINOS }, create: { key: CLAVE_DESTINOS, value }, update: { value } });
}
/** Los de los gastos recién agendados quedan para la próxima. Si falla, el
 *  pago ya está agendado igual: no se avisa como error. */
export async function recordarDestinos(pagos: readonly Pick<DatosPago, "proveedor" | "tipo" | "rubro" | "sucursal">[]): Promise<void> {
  if (!pagos.some((p) => p.tipo !== "pago-proveedor")) return;
  try {
    const antes = await leerDestinos();
    const ahora = sumarDestinos(antes, pagos);
    if (ahora.length !== antes.length) await guardarDestinos(ahora);
  } catch (e) {
    console.error("[punto-pagos] no se guardó a quién se le paga", e);
  }
}

/** Anula uno pendiente (no se paga). */
export async function anularPago(id: string, version: number, quien: string, motivo: string): Promise<Pago | string> {
  const r = await prisma.puntoPago.updateMany({
    where: { id, estado: "pendiente", version },
    data: { estado: "anulado", anuladoEn: new Date(), anuladoPor: quien, motivo, version: { increment: 1 } },
  });
  if (r.count !== 1) return porQueNo(id, "pendiente");
  return (await pagoPorId(id)) ?? "Ese pago ya no está.";
}

/** V.0.12.74: las facturas del proveedor que paga uno pendiente o pagado
 *  (no mueve plata: solo los une). */
export async function asociarFacturas(id: string, version: number, facturas: string[]): Promise<Pago | string> {
  const r = await prisma.puntoPago.updateMany({
    where: { id, version, tipo: "pago-proveedor", estado: { in: ["pendiente", "pagado"] } },
    data: { facturas, version: { increment: 1 } },
  });
  if (r.count !== 1) {
    const p = await prisma.puntoPago.findUnique({ where: { id }, select: { estado: true, tipo: true } });
    if (!p) return "Ese pago ya no está.";
    if (p.tipo !== "pago-proveedor") return "Las facturas van solo en los pagos a proveedor.";
    if (p.estado === "anulado") return "Ese pago está anulado: recargá la agenda.";
    return "Ese pago lo cambió otro mientras lo mirabas: recargá la agenda y fijate.";
  }
  return (await pagoPorId(id)) ?? "Ese pago ya no está.";
}

class NoSePudo extends Error {}

/** Lo marca pagado: el movimiento en la cuenta (si se eligio una) y, si se
 *  pago menos, el resto pendiente con el mismo vencimiento. El mismo pedido
 *  otra vez devuelve lo que ya estaba. */
export async function pagarPago(
  pp: PedidoPagar,
  cuenta: Cuenta | null,
  quien: string,
  /** V.0.12.65: el comprobante, guardado con el movimiento (solo si va a una cuenta). */
  adjunto: { tipo: string; nombre: string; datos: Buffer } | null = null,
  /** V.0.12.71: el comprobante de cada eCheq (pp.partes), en el mismo orden. */
  adjuntosPartes: ({ tipo: string; nombre: string; datos: Buffer } | null)[] = [],
  /** V.0.12.153: un sueldo. Lo que se paga es lo que tocaba: el agendado queda
   *  en ese monto y no deja un resto. V.0.12.155: también la boleta que vino con
   *  otro valor (la luz); el del mes que viene se agenda con ese. */
  montoFinal = false,
): Promise<{ pago: Pago; resto: Pago | null; siguiente?: Pago | null; yaEstaba: boolean } | string> {
  const antes = await prisma.puntoPago.findUnique({ where: { id: pp.id } });
  if (!antes) return "Ese pago ya no está.";
  const grupoResto = "r-" + pp.idLocal;
  if (antes.estado === "pagado" && antes.marcaPago === pp.idLocal) {
    const resto = await prisma.puntoPago.findFirst({ where: { grupo: grupoResto } });
    return { pago: pagoDe(antes), resto: resto ? pagoDe(resto) : null, yaEstaba: true };
  }
  // V.0.12.157: la deuda en dólares; de la cuenta salen pesos.
  const moneda: MonedaPago = antes.moneda === "USD" ? "USD" : "ARS";
  if (moneda === "ARS" && pp.pesos != null) return "Ese pago es en pesos: recargá la agenda.";
  if (moneda === "USD" && cuenta && pp.pesos == null)
    return "Es un pago en dólares: poné a cuánto se tomó el dólar, así de la cuenta salen los pesos. Si no ves dónde, recargá la página.";
  // Sin pesos: se pagó con dólares (las cuentas de Punto son en pesos: no sale de ninguna).
  const pesos = moneda === "USD" ? (pp.pesos ?? null) : null;
  const enDolares = pesos == null ? "" : dolaresTxt(pp.monto, pesos);
  const hoy = hoyAR();
  const dia = pp.dia ?? hoy;
  // Con otro dia, el movimiento va al mediodia de ese dia en Argentina. V.0.12.67:
  // un eCheq va el dia que se debita (hasta entonces no baja el saldo).
  const fecha = pp.cobro ? new Date(pp.cobro + "T15:00:00Z") : pp.dia ? new Date(pp.dia + "T15:00:00Z") : new Date();
  const debita = pp.cobro ? `se debita el ${pp.cobro.split("-").reverse().join("/")}` : "";
  const resto = montoFinal ? 0 : restoDe(antes.monto, pp.monto);
  try {
    return await prisma.$transaction(async (tx) => {
      const r = await tx.puntoPago.updateMany({
        where: { id: pp.id, estado: "pendiente", version: pp.version },
        data: {
          estado: "pagado",
          pagadoDia: dia,
          pagadoEn: new Date(),
          pagadoPor: quien,
          montoPagado: pp.monto,
          pesos,
          ...(montoFinal ? { monto: pp.monto } : {}),
          cuentaId: cuenta?.id ?? null,
          marcaPago: pp.idLocal,
          version: { increment: 1 },
        },
      });
      if (r.count !== 1) throw new NoSePudo(await porQueNo(pp.id, "pendiente"));
      // V.0.12.71: con varios eCheq, un movimiento por cada uno (cada uno se
      // debita el día de su cobro), con su comprobante.
      if (cuenta && pp.partes.length) {
        const n = pp.partes.length;
        const ivas = antes.tipo === "gasto" ? repartirIva(pp.iva, pp.partes.map((x) => x.monto)) : pp.partes.map(() => 0);
        const delPago = pp.dia ? new Date(pp.dia + "T15:00:00Z") : new Date();
        for (const [i, x] of pp.partes.entries()) {
          const g = `${pp.idLocal}-e${i + 1}`;
          await tx.puntoMovimiento.create({
            data: {
              idLocal: g,
              grupo: g,
              fecha: x.cobro ? new Date(x.cobro + "T15:00:00Z") : delPago,
              usuario: quien,
              sucursal: cuenta.sucursal,
              tipo: tipoMovimientoDe(antes.tipo === "gasto" || antes.tipo === "personal" ? antes.tipo : "pago-proveedor"),
              rubro: antes.tipo === "gasto" ? antes.rubro : "",
              iva: ivas[i],
              cuentaId: cuenta.id,
              monto: -x.monto,
              detalle: detalleMovimiento(antes, [
                `eCheq ${i + 1}/${n}`,
                enDolares,
                x.cobro ? `se debita el ${x.cobro.split("-").reverse().join("/")}` : "",
                x.detalle || pp.detalle,
              ].filter(Boolean).join(" · ")),
            },
          });
          const a = adjuntosPartes[i];
          if (a) await tx.puntoMovimientoAdjunto.create({ data: { grupo: g, tipo: a.tipo, nombre: a.nombre, datos: a.datos, usuario: quien } });
        }
      } else if (cuenta)
        await tx.puntoMovimiento.create({
          data: {
            idLocal: pp.idLocal,
            grupo: pp.idLocal,
            fecha,
            usuario: quien,
            sucursal: cuenta.sucursal,
            // V.0.12.66: un gasto agendado entra como gasto, con su rubro y el IVA.
            // V.0.12.68: un gasto personal va como retiro (no es gasto del negocio).
            tipo: tipoMovimientoDe(antes.tipo === "gasto" || antes.tipo === "personal" ? antes.tipo : "pago-proveedor"),
            rubro: antes.tipo === "gasto" ? antes.rubro : "",
            iva: antes.tipo === "gasto" ? pp.iva : 0,
            cuentaId: cuenta.id,
            monto: -(pesos ?? pp.monto),
            detalle: detalleMovimiento(antes, [enDolares, debita, pp.detalle].filter(Boolean).join(" · ")),
          },
        });
      if (cuenta && adjunto && !pp.partes.length)
        await tx.puntoMovimientoAdjunto.create({
          data: { grupo: pp.idLocal, tipo: adjunto.tipo, nombre: adjunto.nombre, datos: adjunto.datos, usuario: quien },
        });
      let nuevo: PuntoPago | null = null;
      if (resto > 0)
        nuevo = await tx.puntoPago.create({
          data: {
            grupo: grupoResto,
            cuota: antes.cuota,
            cuotas: antes.cuotas,
            proveedorId: antes.proveedorId,
            proveedor: antes.proveedor,
            sucursal: antes.sucursal,
            concepto: antes.concepto,
            monto: resto,
            moneda,
            vence: antes.vence,
            forma: antes.forma,
            tipo: antes.tipo,
            rubro: antes.rubro,
            // El resto no se repite: el del mes siguiente sale del pago entero.
            // V.0.12.154: ninguno de los dos lleva el N° de cheque: es otro cheque.
            repetir: false,
            // V.0.12.74: el resto sigue siendo de las mismas facturas (el del
            // mes siguiente no: es otra factura).
            facturas: antes.facturas,
            avisar: antes.avisar,
            nota: (`Resto: de ${plataTxt(antes.monto, moneda)} se pagaron ${plataTxt(pp.monto, moneda)} el ${dia.split("-").reverse().join("/")}. ` + antes.nota).slice(0, 300),
            creadoPor: quien,
          },
        });
      // V.0.12.68: si se repite todos los meses, queda agendado el siguiente.
      let siguiente: PuntoPago | null = null;
      if (antes.repetir)
        siguiente = await tx.puntoPago.create({
          data: {
            grupo: "m-" + pp.idLocal,
            cuota: 1,
            cuotas: 1,
            proveedorId: antes.proveedorId,
            proveedor: antes.proveedor,
            sucursal: antes.sucursal,
            concepto: antes.concepto,
            monto: montoFinal ? pp.monto : antes.monto,
            moneda,
            vence: mesSiguiente(antes.vence),
            forma: antes.forma,
            tipo: antes.tipo,
            rubro: antes.rubro,
            repetir: true,
            avisar: antes.avisar,
            nota: antes.nota.startsWith("Resto:") ? "" : antes.nota,
            creadoPor: quien,
          },
        });
      const ahora = await tx.puntoPago.findUniqueOrThrow({ where: { id: pp.id } });
      return { pago: pagoDe(ahora), resto: nuevo ? pagoDe(nuevo) : null, siguiente: siguiente ? pagoDe(siguiente) : null, yaEstaba: false };
    });
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    // El mismo pedido a la vez: el segundo choca y devuelve lo del primero.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const ya = await prisma.puntoPago.findUnique({ where: { id: pp.id } });
      if (ya && ya.estado === "pagado" && ya.marcaPago === pp.idLocal) {
        const r2 = await prisma.puntoPago.findFirst({ where: { grupo: grupoResto } });
        return { pago: pagoDe(ya), resto: r2 ? pagoDe(r2) : null, yaEstaba: true };
      }
    }
    throw e;
  }
}

/** V.0.12.155 (Damián: "la luz varía todos los meses, ¿hay forma después de
 *  editar el valor que se pagó?"): el monto exacto de un gasto ya pagado. En la
 *  cuenta no se pisa nada: el movimiento de antes queda anulado y entra otro
 *  igual (mismo día, misma cuenta, el mismo comprobante) con el monto bueno. Si
 *  había quedado un resto, se anula; el del mes que viene pasa a ese valor,
 *  salvo que ya lo hayan cambiado. */
export async function corregirPago(c: Correccion, quien: string): Promise<{ pago: Pago; siguiente: Pago | null; era: number } | string> {
  const antes = await prisma.puntoPago.findUnique({ where: { id: c.id } });
  if (!antes) return "Ese pago ya no está.";
  if (antes.estado !== "pagado") return "Ese pago no figura pagado: recargá la agenda.";
  if (antes.grupo.startsWith(GRUPO_SUELDOS)) return "Un sueldo se corrige en Sueldos.";
  if (antes.tipo !== "gasto" && antes.tipo !== "personal") return "Un pago a proveedor se corrige con Deshacer y volviéndolo a pagar.";
  const era = antes.montoPagado ?? antes.monto;
  // V.0.12.157: de uno en dólares, también los pesos que salieron de la cuenta.
  const moneda: MonedaPago = antes.moneda === "USD" ? "USD" : "ARS";
  const pesos = c.pesos ?? null;
  if (moneda === "ARS" && c.pesos != null) return "Ese pago es en pesos: recargá la agenda.";
  if (moneda === "USD" && antes.pesos != null && pesos == null) return "Se pagó con pesos: poné también cuántos pesos fueron.";
  if (moneda === "USD" && antes.pesos == null && pesos != null) return "Ese pago se hizo en dólares: recargá la agenda.";
  const sale = pesos ?? c.monto;
  if (c.iva == null && aCentavos(pesos ?? 0) === aCentavos(antes.pesos ?? 0) && aCentavos(era) === aCentavos(c.monto) && aCentavos(antes.monto) === aCentavos(c.monto))
    return `Ese ya es el monto pagado: ${plataTxt(era, moneda)}.`;
  const marca = antes.marcaPago;
  try {
    return await prisma.$transaction(async (tx) => {
      // Primero se mira todo; recién después se cambia.
      let mov: PuntoMovimiento | null = null;
      let iva = 0;
      if (marca && antes.cuentaId) {
        if (await tx.puntoMovimiento.findFirst({ where: { grupo: { startsWith: `${marca}-e` }, anuladoEn: null } }))
          throw new NoSePudo("Se pagó con varios eCheq: tocá Deshacer y volvelo a pagar con el monto de cada uno.");
        mov = await tx.puntoMovimiento.findFirst({ where: { grupo: marca, anuladoEn: null } });
        if (!mov) throw new NoSePudo("El movimiento de ese pago se anuló en Cuentas y gastos: tocá Deshacer y volvelo a pagar.");
        iva = antes.tipo === "gasto" ? (c.iva ?? mov.iva) : 0;
        if (iva > 0 && iva >= sale) throw new NoSePudo(`El IVA anotado (${pesosTxt(iva)}) no puede ser más que lo pagado: corregilo también.`);
      }
      const resto = marca ? await tx.puntoPago.findFirst({ where: { grupo: "r-" + marca } }) : null;
      if (resto && resto.estado === "pagado") throw new NoSePudo("Lo que quedaba de este pago ya se pagó aparte: deshacé primero ese pago.");
      const sig = marca ? await tx.puntoPago.findFirst({ where: { grupo: "m-" + marca } }) : null;
      const r = await tx.puntoPago.updateMany({
        where: { id: c.id, estado: "pagado", version: c.version },
        data: { monto: c.monto, montoPagado: c.monto, pesos, version: { increment: 1 } },
      });
      if (r.count !== 1) throw new NoSePudo(await porQueNo(c.id, "pagado"));
      if (mov) {
        await tx.puntoMovimiento.updateMany({
          where: { id: mov.id, anuladoEn: null },
          data: { anuladoEn: new Date(), anuladoPor: quien, motivo: `Se corrigió el monto: de ${pesosTxt(-mov.monto)} a ${pesosTxt(sale)}.` },
        });
        await tx.puntoMovimiento.create({
          data: {
            idLocal: `${marca}-c${c.version}`,
            grupo: mov.grupo,
            fecha: mov.fecha,
            usuario: quien,
            sucursal: mov.sucursal,
            tipo: mov.tipo,
            rubro: mov.rubro,
            iva,
            cuentaId: mov.cuentaId,
            monto: -sale,
            detalle: pesos != null && antes.pesos != null ? mov.detalle.replace(dolaresTxt(era, antes.pesos), () => dolaresTxt(c.monto, pesos)) : mov.detalle,
          },
        });
      }
      if (resto && resto.estado === "pendiente")
        await tx.puntoPago.update({
          where: { id: resto.id },
          data: { estado: "anulado", anuladoEn: new Date(), anuladoPor: quien, motivo: "Se corrigió el monto del pago del que era el resto.", version: { increment: 1 } },
        });
      const cambiaSig = sig && sig.estado === "pendiente" && aCentavos(sig.monto) === aCentavos(antes.monto) && aCentavos(sig.monto) !== aCentavos(c.monto);
      const siguiente = cambiaSig
        ? await tx.puntoPago.update({ where: { id: sig.id }, data: { monto: c.monto, version: { increment: 1 } } })
        : null;
      return { pago: pagoDe(await tx.puntoPago.findUniqueOrThrow({ where: { id: c.id } })), siguiente: siguiente ? pagoDe(siguiente) : null, era };
    });
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
}

/** Vuelve a pendiente uno pagado: anula su movimiento en la cuenta y el resto
 *  que habia quedado (si no se pago todavia). */
export async function deshacerPago(id: string, version: number, quien: string, motivo: string): Promise<Pago | string> {
  const antes = await prisma.puntoPago.findUnique({ where: { id } });
  if (!antes) return "Ese pago ya no está.";
  if (antes.estado !== "pagado") return "Ese pago no figura pagado: recargá la agenda.";
  const marca = antes.marcaPago;
  try {
    return await prisma.$transaction(async (tx) => {
      if (marca) {
        const resto = await tx.puntoPago.findFirst({ where: { grupo: "r-" + marca } });
        if (resto && resto.estado === "pagado")
          throw new NoSePudo("Lo que quedaba de este pago ya se pagó: deshacé primero ese pago.");
        if (resto && resto.estado === "pendiente")
          await tx.puntoPago.update({
            where: { id: resto.id },
            data: { estado: "anulado", anuladoEn: new Date(), anuladoPor: quien, motivo: "Se deshizo el pago del que era el resto.", version: { increment: 1 } },
          });
        // V.0.12.68: el del mes siguiente que se había agendado solo.
        const sig = await tx.puntoPago.findFirst({ where: { grupo: "m-" + marca } });
        if (sig && sig.estado === "pagado")
          throw new NoSePudo("El del mes siguiente ya se pagó: deshacé primero ese pago.");
        if (sig && sig.estado === "pendiente")
          await tx.puntoPago.update({
            where: { id: sig.id },
            data: { estado: "anulado", anuladoEn: new Date(), anuladoPor: quien, motivo: "Se deshizo el pago del mes anterior.", version: { increment: 1 } },
          });
        await tx.puntoMovimiento.updateMany({
          // V.0.12.71: también los de cada eCheq (marca-e1, -e2...).
          where: { OR: [{ grupo: marca }, { grupo: { startsWith: `${marca}-e` } }], anuladoEn: null },
          data: { anuladoEn: new Date(), anuladoPor: quien, motivo: ("Se deshizo el pago a proveedor: " + motivo).slice(0, 200) },
        });
      }
      const r = await tx.puntoPago.updateMany({
        where: { id, estado: "pagado", version },
        data: {
          estado: "pendiente",
          pagadoDia: null,
          pagadoEn: null,
          pagadoPor: null,
          montoPagado: null,
          pesos: null,
          cuentaId: null,
          marcaPago: null,
          version: { increment: 1 },
        },
      });
      if (r.count !== 1) throw new NoSePudo(await porQueNo(id, "pagado"));
      return pagoDe(await tx.puntoPago.findUniqueOrThrow({ where: { id } }));
    });
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
}

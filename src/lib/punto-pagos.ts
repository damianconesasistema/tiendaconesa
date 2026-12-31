import { Prisma, type PuntoMovimiento, type PuntoPago } from "@prisma/client";
import { prisma } from "@/lib/db";
import { soltarAdelantos, usarAdelantos } from "@/lib/punto-adelantos";
import { type AdelantoUsado, adelantosGuardados, paraGuardar, sumaAdelantos, textoAdelantos } from "@/lib/punto-adelantos-reglas";
import { type Cuenta, conceptoPago } from "@/lib/punto-cuentas-reglas";
import { notasParaPago, pasarFacturaANota } from "@/lib/punto-facturas-prv";
import {
  type NotaDePago,
  type NotaElegida,
  aplicarNotas,
  montoSinNotas,
  notasGuardadas,
  notasTexto,
  nroDeNota,
  repartirNotas,
  soloNotaDeCredito,
} from "@/lib/punto-facturas-prv-reglas";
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
  cuotaQueSigue,
  destinosGuardados,
  detalleMovimiento,
  dolaresTxt,
  fechasQueSiguen,
  hoyAR,
  limpiarAvisarGeneral,
  mesSiguiente,
  planSemanas,
  semanasDelMes,
  segundoDelMesQueViene,
  semanasDesde,
  type SemanaPago,
  PARTES_MAXIMO,
  pesosTxt,
  plataTxt,
  repartirIva,
  restoDe,
  sumarDestinos,
  tipoMovimientoDe,
  trabaPorNotas,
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

const semanaDe = (p: Pick<PuntoPago, "semanaMes" | "semanaDia" | "semanaTotal">): SemanaPago | null =>
  p.semanaMes != null && p.semanaDia != null && p.semanaTotal != null ? { mes: p.semanaMes, dia: p.semanaDia, total: p.semanaTotal } : null;
const columnasSemana = (s: SemanaPago | null | undefined) => ({ semanaMes: s?.mes ?? null, semanaDia: s?.dia ?? null, semanaTotal: s?.total ?? null });

const pagoDe = (p: PuntoPago): Pago => ({
  id: p.id,
  grupo: p.grupo,
  cuota: p.cuota,
  cuotas: p.cuotas,
  proveedorId: p.proveedorId,
  proveedor: p.proveedor,
  sucursal: p.sucursal,
  concepto: conceptoPago(p.concepto),
  monto: p.monto,
  moneda: p.moneda === "USD" ? "USD" : "ARS",
  vence: p.vence,
  vence2: p.vence2,
  forma: p.forma as FormaPago,
  nroCheque: p.nroCheque,
  tipo: p.tipo === "gasto" || p.tipo === "personal" ? p.tipo : "pago-proveedor",
  rubro: p.rubro,
  repetir: p.repetir,
  semana: semanaDe(p),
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
  notas: notasGuardadas(p.notas),
  ...(adelantosGuardados(p.notas).length ? { adelantado: sumaAdelantos(adelantosGuardados(p.notas)) } : {}),
});
/** V.0.12.203: las notas de crédito lo cubrieron entero: no salió plata. */
const cubierto = (p: Pick<PuntoPago, "estado" | "montoPagado" | "notas">): boolean =>
  p.estado === "pagado" && p.montoPagado === 0 && notasGuardadas(p.notas).length > 0;
const enJson = (n: NotaDePago[]) => n as unknown as Prisma.InputJsonValue;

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

/** Qué no ve cada uno; la agenda y el aviso al celular (V.0.12.72) usan esta
 *  misma regla. V.0.12.174 (Damián: los gastos, "solo en gerencia"): el que no
 *  tiene Cuentas y gastos, o tiene el PIN de Gerencia sin poner, recibe solo
 *  los pagos a proveedores. */
export const ocultoPara = (permisos: readonly string[] | null, p: Pick<Pago, "tipo">): boolean =>
  (p.tipo === "gasto" || p.tipo === "personal") && !puedePunto(permisos, "cuentas");

/** Lo pendiente, solo lo que hace falta para el aviso. */
export async function pendientesParaAviso(sucursales: readonly string[] | null) {
  return prisma.puntoPago.findMany({
    where: { estado: "pendiente", ...deSucursales(sucursales) },
    // V.0.11.284: con el proveedor, para nombrarlo en el aviso.
    // V.0.12.66: con el tipo y el rubro, para no avisarle a cualquiera de un gasto de Gerencia.
    // V.0.12.153: con el grupo y la sucursal, para juntar los sueldos de un mismo día.
    // V.0.12.209: con el id, para restarle el adelanto al sueldo que corresponde.
    select: { estado: true, vence: true, vence2: true, avisar: true, monto: true, moneda: true, proveedor: true, tipo: true, rubro: true, grupo: true, sucursal: true, id: true },
  }) as Promise<{ id: string; estado: EstadoPago; vence: string; vence2: string; avisar: number; monto: number; moneda: MonedaPago; proveedor: string; tipo: TipoAgenda; rubro: string; grupo: string; sucursal: string }[]>;
}

export async function pagoPorId(id: string): Promise<Pago | null> {
  const p = await prisma.puntoPago.findUnique({ where: { id } });
  return p ? pagoDe(p) : null;
}

/** Guarda la carga (una fila por cuota). La misma carga otra vez devuelve lo
 *  que ya estaba. V.0.12.203: "elegidas" son las notas del proveedor que van
 *  con ese pago: p.monto es lo que vale sin ellas. */
export async function cargarPagos(p: PedidoPago, quien: string, elegidas: readonly NotaElegida[] = []): Promise<{ pagos: Pago[]; yaEstaba: boolean } | string> {
  const yaEstaban = async () =>
    (await prisma.puntoPago.findMany({ where: { grupo: p.idLocal }, orderBy: { cuota: "asc" } })).map(pagoDe);
  const mismo = (ya: Pago[]) =>
    ya.length === p.cuotas && ya[0].proveedor === p.proveedor && ya[0].moneda === p.moneda && ya.reduce((s, x) => s + aCentavos(montoSinNotas(x.monto, x.notas ?? [])), 0) === aCentavos(p.monto);
  const otro = "Ese pago ya se había guardado con otros datos: cerrá el formulario y cargalo de nuevo.";
  const antes = await yaEstaban();
  if (antes.length) return mismo(antes) ? { pagos: antes, yaEstaba: true } : otro;
  if (elegidas.length && p.tipo !== "pago-proveedor") return "Las notas de crédito y débito van solo en los pagos a proveedor.";
  if (elegidas.length && p.semana) return "Un pago que va por semana no lleva notas de crédito o débito.";
  try {
    const filas = await prisma.$transaction(async (tx) => {
      const van = elegidas.length ? await notasParaPago(tx, p, elegidas) : [];
      if (typeof van === "string") throw new NoSePudo(van);
      const con = aplicarNotas(p.monto, van);
      if (con.monto > 0 && aCentavos(con.monto) < p.cuotas) throw new NoSePudo("Con las notas, el monto no alcanza para tantas cuotas.");
      if (!con.monto && p.cuotas > 1) throw new NoSePudo("La nota de crédito cubre todo: va en una sola cuota.");
      if (!con.monto && p.repetir) throw new NoSePudo(REPITE_CUBIERTO);
      const partes = repartirNotas(con.notas, p.cuotas), l: PuntoPago[] = [];
      for (const c of armarCuotas({ ...p, monto: con.monto }))
        l.push(
          await tx.puntoPago.create({
            data: {
              grupo: p.idLocal,
              cuota: c.cuota,
              cuotas: p.cuotas,
              proveedorId: p.proveedorId,
              proveedor: p.proveedor,
              sucursal: p.sucursal,
              concepto: conceptoPago(p.concepto),
              monto: c.monto,
              moneda: p.moneda,
              vence: c.vence,
              vence2: p.vence2,
              forma: p.forma,
              nroCheque: p.nrosCheque[c.cuota - 1] ?? "",
              tipo: p.tipo,
              rubro: p.rubro,
              repetir: p.repetir,
              ...columnasSemana(p.semana),
              avisar: p.avisar,
              nota: p.nota,
              creadoPor: quien,
              ...(con.notas.length ? { notas: enJson(partes[c.cuota - 1]) } : {}),
              ...(con.monto ? {} : YA_CUBIERTO(quien)),
            },
          }),
        );
      return l;
    });
    return { pagos: filas.map(pagoDe), yaEstaba: false };
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const ya = await yaEstaban();
      if (ya.length) return mismo(ya) ? { pagos: ya, yaEstaba: true } : otro;
    }
    throw e;
  }
}

const REPITE_CUBIERTO = "La nota de crédito cubre todo y este pago se repite todos los meses: con Editar poné «No, es una vez» y probá de nuevo.";
/** Cubierto entero por notas de crédito: queda pagado sin mover plata. */
const YA_CUBIERTO = (quien: string) => ({ estado: "pagado", pagadoDia: hoyAR(), pagadoEn: new Date(), pagadoPor: quien, montoPagado: 0, pesos: null, cuentaId: null, marcaPago: null });

type ConNotas = { pago: Pago; era: number; sobra: number };
/** Deja en un pago estas notas y ninguna otra, con su monto rehecho. */
async function ponerEn(tx: Prisma.TransactionClient, id: string, version: number, elegidas: readonly NotaElegida[], quien: string): Promise<ConNotas> {
  const antes = await tx.puntoPago.findUnique({ where: { id } });
  if (!antes) throw new NoSePudo("Ese pago ya no está.");
  if (antes.tipo !== "pago-proveedor") throw new NoSePudo("Las notas de crédito y débito van solo en los pagos a proveedor.");
  if (semanaDe(antes)) throw new NoSePudo("Un pago que va por semana no lleva notas de crédito o débito.");
  if (antes.estado === "pagado" && !cubierto(antes)) throw new NoSePudo("Ese pago ya está hecho: la nota queda a favor y se resta del próximo.");
  const tenia = notasGuardadas(antes.notas);
  // El resto de un pago hecho en parte: la nota de débito ya está en su monto.
  const heredadas = tenia.filter((n) => n.clase === "ND" && !n.monto);
  const van = await notasParaPago(tx, { ...antes, notas: tenia }, elegidas.filter((e) => !heredadas.some((h) => h.id === e.id)));
  if (typeof van === "string") throw new NoSePudo(van);
  const con = aplicarNotas(montoSinNotas(antes.monto, tenia), van);
  if (!con.monto && antes.repetir) throw new NoSePudo(REPITE_CUBIERTO);
  const r = await tx.puntoPago.updateMany({
    where: { id, version, estado: antes.estado },
    data: {
      monto: con.monto,
      notas: enJson([...heredadas, ...con.notas]),
      ...(!con.monto ? YA_CUBIERTO(quien) : antes.estado === "pagado" ? { estado: "pendiente", pagadoDia: null, pagadoEn: null, pagadoPor: null, montoPagado: null } : {}),
      version: { increment: 1 },
    },
  });
  if (r.count !== 1) throw new NoSePudo(await porQueNo(id, antes.estado === "pagado" ? "pagado" : "pendiente"));
  return { pago: pagoDe(await tx.puntoPago.findUniqueOrThrow({ where: { id } })), era: antes.monto, sobra: con.sobra };
}

/** V.0.12.203 (Damián: "la de débito suma, la de crédito resta"): las notas
 *  del proveedor que van en un pago pendiente. No mueve plata de ninguna
 *  cuenta: cambia lo que hay que pagar. */
export async function ponerNotas(id: string, version: number, elegidas: readonly NotaElegida[], quien: string): Promise<ConNotas | string> {
  try {
    return await prisma.$transaction((tx) => ponerEn(tx, id, version, elegidas, quien));
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
}

/** V.0.12.203: una nota de crédito que se había agendado como algo a pagar.
 *  Sale de la agenda, queda como nota del proveedor y, si se elige un pago
 *  ("a"), se resta de ese. Todo o nada. */
export async function pasarANota(
  id: string, version: number, a: { id: string; version: number } | null, quien: string,
): Promise<{ sacado: Pago; nota: { tipo: string; nro: string; monto: number }; pago: Pago | null; era: number; sobra: number } | string> {
  try {
    return await prisma.$transaction(async (tx) => {
      const p = await tx.puntoPago.findUnique({ where: { id } });
      if (!p) throw new NoSePudo("Ese pago ya no está.");
      const nro = nroDeNota(p.concepto);
      if (p.tipo !== "pago-proveedor" || !nro || !soloNotaDeCredito(p.concepto) || notasGuardadas(p.notas).length || p.cuotas > 1)
        throw new NoSePudo("Ese pago no es una nota de crédito sola: cargala con «NC / ND» en el pago de la factura.");
      const moneda = p.moneda === "USD" ? "USD" : "ARS";
      const { nota, dto } = await pasarFacturaANota(tx, { proveedor: p.proveedor, proveedorId: p.proveedorId, nro, tipo: "", monto: p.monto, moneda, sucursal: p.sucursal }, quien);
      const r = await tx.puntoPago.updateMany({
        where: { id, estado: "pendiente", version },
        data: { estado: "anulado", anuladoEn: new Date(), anuladoPor: quien, motivo: "Era una nota de crédito: quedó cargada como nota, para restar.", version: { increment: 1 } },
      });
      if (r.count !== 1) throw new NoSePudo(await porQueNo(id, "pendiente"));
      const sacado = pagoDe(await tx.puntoPago.findUniqueOrThrow({ where: { id } }));
      const de = { tipo: nota.tipo, nro: nota.nro, monto: nota.monto };
      if (!a) return { sacado, nota: de, pago: null, era: 0, sobra: nota.monto };
      const otro = await tx.puntoPago.findUnique({ where: { id: a.id } });
      const tenia = notasGuardadas(otro?.notas).map((n) => ({ id: n.id, dto: n.dto }));
      return { sacado, nota: de, ...(await ponerEn(tx, a.id, a.version, [...tenia, { id: nota.id, dto }], quien)) };
    });
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
}

/** Por que no se pudo tocar (lo cambio otro, ya se pago...). */
async function porQueNo(id: string, quiere: "pendiente" | "pagado"): Promise<string> {
  const p = await prisma.puntoPago.findUnique({ where: { id }, select: { estado: true } });
  if (!p) return "Ese pago ya no está.";
  if (p.estado !== quiere)
    return p.estado === "pagado" ? "Ese pago ya figura pagado: recargá la agenda." :
      p.estado === "anulado" ? "Ese pago está eliminado: recargá la agenda." : "Ese pago ya no figura pagado: recargá la agenda.";
  return "Ese pago lo cambió otro mientras lo mirabas: recargá la agenda y fijate.";
}

/** Las columnas que se cargan a mano (cargar, cambiar y el Excel). */
const datosDe = (c: DatosPago) => ({
  proveedorId: c.proveedorId,
  proveedor: c.proveedor,
  sucursal: c.sucursal,
  concepto: conceptoPago(c.concepto),
  monto: c.monto,
  moneda: c.moneda,
  vence: c.vence,
  vence2: c.vence2,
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
          const era = await tx.puntoPago.findUnique({ where: { id: c.id } });
          const traba = era && trabaPorNotas(pagoDe(era), c);
          if (traba) throw new NoSePudo(`${c.proveedor}: ${traba} No se cambió ninguno.`);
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

/** Si el que cambia puede tocar también ese pago (su sucursal, y si es de Gerencia). */
type Puede = (p: Pago) => boolean;
const AJENAS = "Alguno de los que faltan lo maneja Gerencia: elegí solo este.";

/** Cambia uno pendiente (fecha, monto, a quien...). otros: cuántos más
 *  quedaron agendados o cambiados con él (V.0.12.162, por semana; V.0.12.174,
 *  las cuotas que faltan). */
export async function cambiarPago(c: CambioPago, quien: string, puede: Puede = () => true): Promise<{ pago: Pago; otros: number } | string> {
  const antes = await prisma.puntoPago.findUnique({ where: { id: c.id } });
  if (!antes) return "Ese pago ya no está.";
  const traba = trabaPorNotas(pagoDe(antes), c);
  if (traba) return traba;
  const eraSemanal = !!semanaDe(antes);
  if (eraSemanal ? c.siguen : c.porSemana) return cambiarSemanas(antes, c, quien);
  if (c.siguen) return cambiarCuotas(antes, c, puede);
  const r = await prisma.puntoPago.updateMany({
    where: { id: c.id, estado: "pendiente", version: c.version },
    // V.0.12.162: solo este de los del mes: el reparto y el mes que viene siguen igual.
    data: { ...datosDe(c), ...(eraSemanal ? { repetir: antes.repetir } : {}), version: { increment: 1 } },
  });
  if (r.count !== 1) return porQueNo(c.id, "pendiente");
  const pago = await pagoPorId(c.id);
  return pago ? { pago, otros: 0 } : "Ese pago ya no está.";
}

/** De a uno por grupo: si se cierran dos a la vez, el segundo ve al primero. */
async function trabarGrupo(tx: Prisma.TransactionClient, grupo: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext(${"pago:" + grupo}))`;
}

/** V.0.12.174 (Damián: "esta y las que faltan"): esta cuota y las que siguen
 *  sin pagar, todas o ninguna. Lo pagado, lo eliminado y las de antes no se tocan. */
async function cambiarCuotas(antes: PuntoPago, c: CambioPago, puede: Puede): Promise<{ pago: Pago; otros: number } | string> {
  try {
    return await prisma.$transaction(async (tx) => {
      await trabarGrupo(tx, antes.grupo);
      const siguen = await tx.puntoPago.findMany({ where: { grupo: antes.grupo, estado: "pendiente", cuota: { gt: antes.cuota } }, orderBy: { cuota: "asc" } });
      if (!siguen.every((f) => puede(pagoDe(f)))) throw new NoSePudo(AJENAS);
      const era = datosDe(pagoDe(antes)), ahora = datosDe(c);
      const r = await tx.puntoPago.updateMany({ where: { id: c.id, estado: "pendiente", version: c.version }, data: { ...ahora, version: { increment: 1 } } });
      if (r.count !== 1) throw new NoSePudo(await porQueNo(c.id, "pendiente"));
      const fechas = fechasQueSiguen(antes.vence, c.vence, siguen.map((f) => f.vence), c.fechas ?? "corre", c.cada ?? 30);
      for (const [i, f] of siguen.entries()) {
        const queda = cuotaQueSigue(era, ahora, pagoDe(f), fechas[i]);
        if (trabaPorNotas(pagoDe(f), queda))
          throw new NoSePudo(`La cuota ${f.cuota} tiene notas de crédito o débito: sacáselas primero con «NC / ND», o cambiá solo esta.`);
        const x = await tx.puntoPago.updateMany({
          where: { id: f.id, estado: "pendiente", version: f.version },
          data: { ...datosDe(queda), version: { increment: 1 } },
        });
        if (x.count !== 1) throw new NoSePudo(`La cuota ${f.cuota} la cambió otro recién: no se cambió ninguna. Recargá la agenda y fijate.`);
      }
      return { pago: pagoDe(await tx.puntoPago.findUniqueOrThrow({ where: { id: c.id } })), otros: siguen.length };
    });
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
}

/** V.0.12.162: pasa uno de todos los meses a pagarse por semana, o cambia (o
 *  deja de repartir) el que ya iba así, desde este en adelante. Lo pagado y lo
 *  que vence antes no se toca. */
async function cambiarSemanas(antes: PuntoPago, c: CambioPago, quien: string): Promise<{ pago: Pago; otros: number } | string> {
  const era = semanaDe(antes);
  if (!era && antes.cuotas > 1) return "Ese pago es una cuota de otra carga: para pagarlo por semana, agendá uno nuevo.";
  if (era && c.porSemana && c.vence.slice(0, 7) !== era.mes)
    return `Lo que se reparte es el mes ${era.mes.split("-").reverse().join("/")}: poné una fecha de ese mes.`;
  try {
    return await prisma.$transaction(async (tx) => {
      await trabarGrupo(tx, antes.grupo);
      const r = await tx.puntoPago.updateMany({ where: { id: c.id, estado: "pendiente", version: c.version }, data: { version: { increment: 1 } } });
      if (r.count !== 1) throw new NoSePudo(await porQueNo(c.id, "pendiente"));
      const otras = await tx.puntoPago.findMany({ where: { grupo: antes.grupo, id: { not: antes.id } } });
      const siguen = era ? otras.filter((f) => f.estado === "pendiente" && f.cuota > antes.cuota) : [];
      const quedan = otras.filter((f) => f.estado !== "anulado" && !siguen.includes(f));
      const sacar = (f: PuntoPago, motivo: string) =>
        tx.puntoPago.update({ where: { id: f.id }, data: { estado: "anulado", anuladoEn: new Date(), anuladoPor: quien, motivo, version: { increment: 1 } } });
      if (!c.porSemana) {
        for (const f of siguen) await sacar(f, "Se dejó de pagar por semana.");
        if (quedan.length) await tx.puntoPago.updateMany({ where: { id: { in: quedan.map((f) => f.id) } }, data: { repetir: false } });
        const fila = await tx.puntoPago.update({ where: { id: antes.id }, data: { ...datosDe(c), cuotas: antes.cuota, ...columnasSemana(null) } });
        return { pago: pagoDe(fila), otros: siguen.length };
      }
      const plan = planSemanas(c.monto, semanasDesde(c.vence), quedan, antes.cuota, c.moneda);
      if (typeof plan === "string") throw new NoSePudo(plan);
      const semana = columnasSemana({ mes: c.vence.slice(0, 7), dia: new Date(c.vence + "T12:00:00Z").getUTCDay(), total: c.monto });
      const cuotas = Math.max(...plan.map((x) => x.cuota), ...quedan.map((f) => f.cuota));
      const [primero, ...resto] = plan;
      const fila = await tx.puntoPago.update({
        where: { id: antes.id },
        data: { ...datosDe(c), cuotas, monto: primero.monto, vence: primero.vence, ...semana },
      });
      for (const x of resto) {
        // El número es único en el grupo: si ya hubo uno, se usa esa fila.
        const ya = otras.find((f) => f.cuota === x.cuota);
        const datos = { ...datosDe(c), cuotas, monto: x.monto, vence: x.vence, ...semana, nroCheque: ya && ya.estado === "pendiente" ? ya.nroCheque : "" };
        if (ya)
          await tx.puntoPago.update({
            where: { id: ya.id },
            data: { ...datos, estado: "pendiente", anuladoEn: null, anuladoPor: null, motivo: null, version: { increment: 1 } },
          });
        else await tx.puntoPago.create({ data: { ...datos, grupo: antes.grupo, cuota: x.cuota, creadoPor: quien } });
      }
      for (const f of siguen) if (!plan.some((x) => x.cuota === f.cuota)) await sacar(f, "Se cambió cómo se reparte el mes.");
      // Lo de antes queda como estaba, pero el mes que viene sale de lo nuevo.
      if (quedan.length) await tx.puntoPago.updateMany({ where: { id: { in: quedan.map((f) => f.id) } }, data: { cuotas, ...semana } });
      return { pago: pagoDe(fila), otros: resto.length };
    });
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
}

/** V.0.12.162: se cerró (pagado o anulado) uno de los del mes. Si era el
 *  último, agenda los del mes que viene, con el total entero. */
async function agendarMesQueViene(tx: Prisma.TransactionClient, p: PuntoPago, grupo: string, quien: string): Promise<PuntoPago[]> {
  await trabarGrupo(tx, p.grupo);
  // De nuevo, ya trabado: pudo cambiar el total o cortarse recién.
  const filas = await tx.puntoPago.findMany({ where: { grupo: p.grupo } });
  const este = filas.find((f) => f.id === p.id);
  const s = este ? semanaDe(este) : null;
  if (!este || !s || !este.repetir) return [];
  if (filas.some((f) => f.estado === "pendiente" && f.cuota > este.cuota)) return [];
  // ¿Ya los agendó otro? (se pagó el último antes que uno del medio).
  const de = filas.flatMap((f) => (f.id === este.id ? [] : [`x-${f.id}`, ...(f.marcaPago ? [`m-${f.marcaPago}`] : [])]));
  if (de.length && (await tx.puntoPago.findFirst({ where: { grupo: { in: de } }, select: { id: true } }))) return [];
  const mes = mesSiguiente(s.mes + "-01").slice(0, 7);
  const plan = planSemanas(s.total, semanasDelMes(mes, s.dia), [], 1, este.moneda === "USD" ? "USD" : "ARS");
  if (typeof plan === "string") throw new NoSePudo(plan);
  const l: PuntoPago[] = [];
  for (const x of plan)
    l.push(
      await tx.puntoPago.create({
        data: {
          grupo,
          cuota: x.cuota,
          cuotas: plan.length,
          proveedorId: este.proveedorId,
          proveedor: este.proveedor,
          sucursal: este.sucursal,
          concepto: conceptoPago(este.concepto),
          monto: x.monto,
          moneda: este.moneda,
          vence: x.vence,
          forma: este.forma,
          tipo: este.tipo,
          rubro: este.rubro,
          repetir: true,
          ...columnasSemana({ ...s, mes }),
          avisar: este.avisar,
          nota: este.nota.startsWith("Resto:") ? "" : este.nota,
          creadoPor: quien,
        },
      }),
    );
  return l;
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

/** V.0.12.162: anula uno de los que van por semana. siguen: este y los que
 *  faltan del mes, y no se agenda más (se corta). Si no, esa semana no se paga
 *  y lo demás sigue igual. V.0.12.174: también una cuota y las que faltan. */
export async function anularDelGrupo(
  id: string, version: number, quien: string, motivo: string, siguen: boolean, puede: Puede = () => true,
): Promise<{ pago: Pago; anulados: number; siguiente: Pago | null } | string> {
  try {
    return await prisma.$transaction(async (tx) => {
      const p = await tx.puntoPago.findUnique({ where: { id } });
      if (!p) throw new NoSePudo("Ese pago ya no está.");
      await trabarGrupo(tx, p.grupo);
      const faltan = { grupo: p.grupo, estado: "pendiente", cuota: { gt: p.cuota } };
      if (siguen && !(await tx.puntoPago.findMany({ where: faltan })).every((f) => puede(pagoDe(f)))) throw new NoSePudo(AJENAS);
      const anulado = { estado: "anulado", anuladoEn: new Date(), anuladoPor: quien, motivo, version: { increment: 1 } };
      const r = await tx.puntoPago.updateMany({ where: { id, estado: "pendiente", version }, data: anulado });
      if (r.count !== 1) throw new NoSePudo(await porQueNo(id, "pendiente"));
      let anulados = 1, siguiente: PuntoPago | null = null;
      if (siguen) {
        anulados += (await tx.puntoPago.updateMany({ where: faltan, data: anulado })).count;
        if (semanaDe(p)) await tx.puntoPago.updateMany({ where: { grupo: p.grupo }, data: { repetir: false } });
      } else siguiente = (await agendarMesQueViene(tx, p, `x-${p.id}`, quien))[0] ?? null;
      return { pago: pagoDe(await tx.puntoPago.findUniqueOrThrow({ where: { id } })), anulados, siguiente: siguiente ? pagoDe(siguiente) : null };
    });
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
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
    if (p.estado === "anulado") return "Ese pago está eliminado: recargá la agenda.";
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
  /** V.0.12.205: los adelantos que se descuentan de un sueldo. pp.monto es lo
   *  que se le da; el agendado queda en lo que le tocaba. */
  adelantos: AdelantoUsado[] = [],
): Promise<{ pago: Pago; resto: Pago | null; siguiente?: Pago | null; /** V.0.12.162: por semana, cuántos del mes que viene. */ siguientes?: number; yaEstaba: boolean } | string> {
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
  // V.0.12.203: el movimiento dice con qué notas se pagó; el resto ya las tiene.
  const notas = notasGuardadas(antes.notas), conNotas = notasTexto(notas.filter((n) => n.monto > 0));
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
          ...(montoFinal ? { monto: sumaAdelantos([...adelantos, pp]) } : {}),
          ...(adelantos.length ? { notas: paraGuardar(adelantos) } : {}),
          cuentaId: cuenta?.id ?? null,
          marcaPago: pp.idLocal,
          version: { increment: 1 },
        },
      });
      if (r.count !== 1) throw new NoSePudo(await porQueNo(pp.id, "pendiente"));
      const noVa = await usarAdelantos(tx, antes.sucursal, adelantos);
      if (noVa) throw new NoSePudo(noVa);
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
              detalle: detalleMovimiento({ ...antes, concepto: conceptoPago(antes.concepto) }, [
                `eCheq ${i + 1}/${n}`,
                enDolares,
                x.cobro ? `se debita el ${x.cobro.split("-").reverse().join("/")}` : "",
                conNotas,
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
            detalle: detalleMovimiento({ ...antes, concepto: conceptoPago(antes.concepto) }, [enDolares, debita, conNotas, textoAdelantos(adelantos), pp.detalle].filter(Boolean).join(" · ")),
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
            concepto: conceptoPago(antes.concepto),
            monto: resto,
            moneda,
            vence: antes.vence,
            vence2: antes.vence2,
            forma: antes.forma,
            tipo: antes.tipo,
            rubro: antes.rubro,
            // El resto no se repite: el del mes siguiente sale del pago entero.
            // V.0.12.154: ninguno de los dos lleva el N° de cheque: es otro cheque.
            repetir: false,
            // V.0.12.74: el resto sigue siendo de las mismas facturas (el del
            // mes siguiente no: es otra factura).
            facturas: antes.facturas,
            // V.0.12.203: y de la misma nota de débito, que ya está en el monto.
            notas: enJson(notas.filter((n) => n.clase === "ND").map((n) => ({ ...n, monto: 0, usa: 0 }))),
            avisar: antes.avisar,
            nota: (`Resto: de ${plataTxt(antes.monto, moneda)} se pagaron ${plataTxt(pp.monto, moneda)} el ${dia.split("-").reverse().join("/")}. ` + antes.nota).slice(0, 300),
            creadoPor: quien,
          },
        });
      // V.0.12.68: si se repite todos los meses, queda agendado el siguiente.
      let siguiente: PuntoPago | null = null, siguientes = 0;
      if (semanaDe(antes)) {
        const l = await agendarMesQueViene(tx, antes, "m-" + pp.idLocal, quien);
        siguiente = l[0] ?? null;
        siguientes = l.length;
      } else if (antes.repetir)
        siguiente = await tx.puntoPago.create({
          data: {
            grupo: "m-" + pp.idLocal,
            cuota: 1,
            cuotas: 1,
            proveedorId: antes.proveedorId,
            proveedor: antes.proveedor,
            sucursal: antes.sucursal,
            concepto: conceptoPago(antes.concepto),
            // V.0.12.203: las notas son de este mes.
            monto: montoFinal ? pp.monto : montoSinNotas(antes.monto, notas),
            moneda,
            vence: mesSiguiente(antes.vence),
            vence2: segundoDelMesQueViene(antes.vence, antes.vence2),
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
      return { pago: pagoDe(ahora), resto: nuevo ? pagoDe(nuevo) : null, siguiente: siguiente ? pagoDe(siguiente) : null, siguientes, yaEstaba: false };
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
      // V.0.12.162: por semana, el mes que viene sale del total del mes.
      const cambiaSig = sig && !semanaDe(sig) && sig.estado === "pendiente" && aCentavos(sig.monto) === aCentavos(antes.monto) && aCentavos(sig.monto) !== aCentavos(c.monto);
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
  const marca = antes.marcaPago, adelantos = adelantosGuardados(antes.notas);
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
        // V.0.12.162: por semana son varios.
        const sigs = await tx.puntoPago.findMany({ where: { grupo: "m-" + marca } });
        if (sigs.some((x) => x.estado === "pagado"))
          throw new NoSePudo(sigs.length > 1 ? "Ya se pagó uno del mes siguiente: deshacé primero ese pago." : "El del mes siguiente ya se pagó: deshacé primero ese pago.");
        if (sigs.length)
          await tx.puntoPago.updateMany({
            where: { grupo: "m-" + marca, estado: "pendiente" },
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
          // V.0.12.203: cubierto entero por notas: vuelve a valer lo de antes, sin ellas.
          ...(cubierto(antes)
            ? { monto: montoSinNotas(antes.monto, notasGuardadas(antes.notas)), notas: enJson(notasGuardadas(antes.notas).filter((n) => n.clase === "ND" && !n.monto)) }
            : {}),
          // V.0.12.205: los adelantos descontados vuelven a quedar pendientes.
          ...(adelantos.length ? { notas: [] } : {}),
          version: { increment: 1 },
        },
      });
      if (r.count !== 1) throw new NoSePudo(await porQueNo(id, "pagado"));
      await soltarAdelantos(tx, antes.sucursal, adelantos);
      return pagoDe(await tx.puntoPago.findUniqueOrThrow({ where: { id } }));
    });
  } catch (e) {
    if (e instanceof NoSePudo) return e.message;
    throw e;
  }
}

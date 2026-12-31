import { prisma } from "@/lib/db";
import { leerAdelantos } from "@/lib/punto-adelantos";
import { type Adelanto, adelantosGuardados, repartirAdelantos } from "@/lib/punto-adelantos-reglas";
import {
  type FilaPago,
  type PersonaSueldo,
  type ModoSueldo,
  type Planilla,
  GRUPO_SUELDOS,
  esSueldo,
  filasSueldos,
  grupoSueldo,
  mesDelPago,
  modoDelConcepto,
  personaDeGrupo,
  personasGuardadas,
  planillaSueldos,
  vencimientosDelMes,
} from "@/lib/punto-sueldos-reglas";

// Los sueldos en la base (V.0.12.153). La lista de personas va en la
// configuracion; cada sueldo, en la agenda de pagos (PuntoPago) con el grupo
// "sueldo-PERSONA-FECHA", que es unico: por mas veces que se arme, no se
// agenda dos veces ni vuelve a aparecer uno que se marco "no se paga".

const CLAVE = "punto.sueldos";

export async function leerPersonas(): Promise<PersonaSueldo[]> {
  const f = await prisma.setting.findUnique({ where: { key: CLAVE } });
  return f ? personasGuardadas(f.value) : [];
}

let alDia = "";
/** Agenda los sueldos que falten. Una vez por dia (o al cambiar la lista). */
export async function asegurarSueldos(hoy: string, forzar = false): Promise<void> {
  if (alDia === hoy && !forzar) return;
  const filas = filasSueldos(await leerPersonas(), hoy);
  if (filas.length)
    await prisma.puntoPago.createMany({ data: filas.map((f) => ({ ...f, cuota: 1, cuotas: 1, creadoPor: "Punto" })), skipDuplicates: true });
  alDia = hoy;
}
/** Lo mismo, para la agenda y los avisos: si falla, siguen con lo que hay. */
export async function sueldosAlDia(hoy: string): Promise<void> {
  try {
    await asegurarSueldos(hoy);
  } catch (e) {
    console.error("[sueldos] no se agendaron:", e);
  }
}

const cobranHoy = (personas: readonly PersonaSueldo[], sucursal: string, hoy: string) => personas.filter((p) => p.sucursal === sucursal && (!p.hasta || p.hasta >= hoy));
const paraRepartir = (p: { id: string; grupo: string; vence: string; monto: number }) => ({ id: p.id, persona: personaDeGrupo(p.grupo), vence: p.vence, monto: p.monto });

/** V.0.12.209: los sueldos pendientes, con el adelanto ya restado del monto y
 *  en porDescontar cuánto fue. Es para mostrar (la agenda y los avisos): en la
 *  base el sueldo sigue entero. Si no se pudo leer, van como estaban. */
export async function conAdelantos<T extends { id: string; grupo: string; sucursal: string; estado: string; vence: string; monto: number }>(
  pagos: readonly T[],
  hoy: string,
): Promise<(T & { porDescontar?: number })[]> {
  const pend = pagos.filter((p) => p.estado === "pendiente" && esSueldo(p.grupo));
  if (!pend.length) return [...pagos];
  try {
    const personas = await leerPersonas();
    const de = new Map<string, number>();
    await Promise.all(
      [...new Set(pend.map((p) => p.sucursal))].map(async (s) => {
        const l = await leerAdelantos(s, cobranHoy(personas, s, hoy), hoy);
        for (const [id, n] of repartirAdelantos(pend.filter((p) => p.sucursal === s).map(paraRepartir), l)) de.set(id, n);
      }),
    );
    return pagos.map((p) => {
      const n = de.get(p.id);
      return n ? { ...p, monto: (Math.round(p.monto * 100) - Math.round(n * 100)) / 100, porDescontar: n } : p;
    });
  } catch (e) {
    console.error("[sueldos] adelantos:", e);
    return [...pagos];
  }
}

/** adelantos: los que falta descontar (null = no se pudieron leer). */
export async function leerPlanilla(
  sucursal: string,
  mes: string,
  hoy: string,
): Promise<{ planilla: Planilla; personas: PersonaSueldo[]; atrasado: { mes: string; vence: string; modo: ModoSueldo } | null; adelantos: Adelanto[] | null }> {
  const fechas = [...vencimientosDelMes(sucursal, mes, "semanal"), ...vencimientosDelMes(sucursal, mes, "mensual")];
  const [personas, pagos, faltan] = await Promise.all([
    leerPersonas(),
    prisma.puntoPago.findMany({ where: { grupo: { startsWith: GRUPO_SUELDOS }, sucursal, vence: { in: fechas } } }),
    // Lo que falta pagar: lo que quedo de otro mes, para no perderlo de vista,
    // y de que sueldo se descuenta un adelanto (V.0.12.209: el proximo).
    prisma.puntoPago.findMany({
      where: { grupo: { startsWith: GRUPO_SUELDOS }, sucursal, estado: "pendiente" },
      orderBy: { vence: "asc" },
      take: 500,
      select: { id: true, grupo: true, vence: true, concepto: true, monto: true },
    }),
  ]);
  const cobran = cobranHoy(personas, sucursal, hoy);
  const adelantos = await leerAdelantos(sucursal, cobran, hoy).catch((e: unknown) => {
    console.error("[sueldos] adelantos:", e);
    return null;
  });
  const porDescontar = repartirAdelantos(faltan.map(paraRepartir), adelantos ?? []);
  const marcas = pagos.map((p) => p.marcaPago).filter((m): m is string => !!m);
  const con = new Set(
    marcas.length ? (await prisma.puntoMovimientoAdjunto.findMany({ where: { grupo: { in: marcas } }, select: { grupo: true } })).map((a) => a.grupo) : [],
  );
  const filas: FilaPago[] = pagos.map((p) => ({ ...p, estado: p.estado as FilaPago["estado"], recibo: !!p.marcaPago && con.has(p.marcaPago), adelantos: adelantosGuardados(p.notas), porDescontar: porDescontar.get(p.id) }));
  const deOtroMes = faltan.filter((v) => v.vence < hoy).map(({ vence, concepto }) => ({ vence, modo: modoDelConcepto(concepto) })).find((v) => mesDelPago(sucursal, v.vence, v.modo) !== mes);
  return {
    planilla: planillaSueldos(sucursal, mes, personas, filas),
    personas: cobran,
    adelantos,
    atrasado: deOtroMes ? { mes: mesDelPago(sucursal, deOtroMes.vence, deOtroMes.modo), ...deOtroMes } : null,
  };
}

/** Guarda la lista y pone al dia lo que esa persona tiene pendiente: el nombre
 *  en todo, el monto desde hoy (salvo la semana a la que se le puso otro) y lo
 *  de despues de su ultima fecha, afuera. Lo pagado no se toca. */
export async function guardarCambio(c: { lista: PersonaSueldo[]; persona: PersonaSueldo; antes: PersonaSueldo | null }, hoy: string, quien: string): Promise<void> {
  const { persona, antes } = c;
  const value = JSON.stringify(c.lista);
  const suyos = { grupo: { startsWith: grupoSueldo(persona.id, "") }, estado: "pendiente" };
  await prisma.$transaction([
    prisma.setting.upsert({ where: { key: CLAVE }, create: { key: CLAVE, value }, update: { value } }),
    ...(antes && antes.nombre !== persona.nombre
      ? [prisma.puntoPago.updateMany({ where: suyos, data: { proveedor: persona.nombre, version: { increment: 1 } } })]
      : []),
    ...(antes && antes.monto !== persona.monto
      ? [prisma.puntoPago.updateMany({ where: { ...suyos, vence: { gte: hoy }, monto: antes.monto }, data: { monto: persona.monto, version: { increment: 1 } } })]
      : []),
    ...(persona.hasta
      ? [
          prisma.puntoPago.updateMany({
            where: { ...suyos, vence: { gt: persona.hasta } },
            data: { estado: "anulado", anuladoEn: new Date(), anuladoPor: quien, motivo: "Se sacó de la lista de sueldos.", version: { increment: 1 } },
          }),
        ]
      : []),
  ]);
  await asegurarSueldos(hoy, true);
}

/** Un sueldo de la agenda, o null si ese pago no es un sueldo. */
export async function sueldoPorId(id: string) {
  const p = await prisma.puntoPago.findUnique({ where: { id } });
  return p && esSueldo(p.grupo) ? p : null;
}

const LO_CAMBIO_OTRO = "Ese sueldo lo cambió otro mientras lo mirabas: ya te muestro cómo quedó.";

/** El monto de una sola semana (o mes): lo que cobra siempre no cambia. */
export async function cambiarMonto(id: string, version: number, monto: number): Promise<string | null> {
  const r = await prisma.puntoPago.updateMany({
    where: { id, version, estado: "pendiente", grupo: { startsWith: GRUPO_SUELDOS } },
    data: { monto, version: { increment: 1 } },
  });
  return r.count === 1 ? null : LO_CAMBIO_OTRO;
}

/** Uno que se habia marcado "no se paga" vuelve a pendiente. */
export async function volverAPendiente(id: string, version: number): Promise<string | null> {
  const r = await prisma.puntoPago.updateMany({
    where: { id, version, estado: "anulado", grupo: { startsWith: GRUPO_SUELDOS } },
    data: { estado: "pendiente", anuladoEn: null, anuladoPor: null, motivo: null, version: { increment: 1 } },
  });
  return r.count === 1 ? null : LO_CAMBIO_OTRO;
}

/** El recibo de sueldo de uno ya pagado: va con el movimiento de la cuenta. */
export async function guardarRecibo(marca: string, a: { tipo: string; nombre: string; datos: Buffer }, quien: string): Promise<void> {
  const x = { tipo: a.tipo, nombre: a.nombre, datos: a.datos, usuario: quien };
  await prisma.puntoMovimientoAdjunto.upsert({ where: { grupo: marca }, create: { grupo: marca, ...x }, update: x });
}

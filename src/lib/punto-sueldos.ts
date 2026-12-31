import { prisma } from "@/lib/db";
import { adelantosGuardados } from "@/lib/punto-adelantos-reglas";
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

export async function leerPlanilla(sucursal: string, mes: string, hoy: string): Promise<{ planilla: Planilla; personas: PersonaSueldo[]; atrasado: { mes: string; vence: string; modo: ModoSueldo } | null }> {
  const fechas = [...vencimientosDelMes(sucursal, mes, "semanal"), ...vencimientosDelMes(sucursal, mes, "mensual")];
  const [personas, pagos, viejos] = await Promise.all([
    leerPersonas(),
    prisma.puntoPago.findMany({ where: { grupo: { startsWith: GRUPO_SUELDOS }, sucursal, vence: { in: fechas } } }),
    // Lo que quedo sin pagar en otro mes, para no perderlo de vista.
    prisma.puntoPago.findMany({
      where: { grupo: { startsWith: GRUPO_SUELDOS }, sucursal, estado: "pendiente", vence: { lt: hoy } },
      orderBy: { vence: "asc" },
      take: 200,
      select: { vence: true, concepto: true },
    }),
  ]);
  const marcas = pagos.map((p) => p.marcaPago).filter((m): m is string => !!m);
  const con = new Set(
    marcas.length ? (await prisma.puntoMovimientoAdjunto.findMany({ where: { grupo: { in: marcas } }, select: { grupo: true } })).map((a) => a.grupo) : [],
  );
  const filas: FilaPago[] = pagos.map((p) => ({ ...p, estado: p.estado as FilaPago["estado"], recibo: !!p.marcaPago && con.has(p.marcaPago), adelantos: adelantosGuardados(p.notas) }));
  const deOtroMes = viejos.map(({ vence, concepto }) => ({ vence, modo: modoDelConcepto(concepto) })).find((v) => mesDelPago(sucursal, v.vence, v.modo) !== mes);
  return {
    planilla: planillaSueldos(sucursal, mes, personas, filas),
    personas: personas.filter((p) => p.sucursal === sucursal && (!p.hasta || p.hasta >= hoy)),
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

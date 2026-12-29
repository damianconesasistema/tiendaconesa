import { prisma } from "@/lib/db";
import { type CierreParaSaldo, movimientosDelCierre, porQueNoSeEmpareja } from "@/lib/punto-cierre-saldo-reglas";
import { cuentaPorId, todosLosMovimientosDe, ventasCobradasPorCuenta } from "@/lib/punto-cuentas";
import { diaAR, saldoConVentas } from "@/lib/punto-cuentas-reglas";

/** V.0.12.189 (Damián: "que se ajuste", "automáticamente"): después de cerrar
 *  o abrir la caja, el saldo del efectivo en Cuentas y gastos queda igual a lo
 *  que quedó en la caja. Las reglas, en punto-cierre-saldo-reglas.ts. Con el
 *  mismo cierre otra vez no anota dos veces (idLocal + cuenta es único).
 *  Devuelve cuántos movimientos anotó. */
export async function emparejarConCierre(
  c: CierreParaSaldo & { cuentaId: string | null; caja: string; hasta: string; usuario: string },
): Promise<number> {
  const cuenta = c.cuentaId ? await cuentaPorId(c.cuentaId) : null;
  const hasta = new Date(c.hasta);
  const dia = diaAR(c.hasta);
  if (!cuenta || porQueNoSeEmpareja(cuenta, dia)) return 0;
  const [movs, ventas, otras] = await Promise.all([
    todosLosMovimientosDe([cuenta.id]),
    ventasCobradasPorCuenta([cuenta.id], cuenta.desde, hasta),
    prisma.puntoCuenta.count({ where: { sucursal: cuenta.sucursal, tipo: "efectivo", activa: true, NOT: { id: cuenta.id } } }),
  ]);
  // Lo de este mismo cierre no: si se repite, da los mismos movimientos.
  const antes = movs.filter((m) => new Date(m.fecha) < hasta);
  const saldo = saldoConVentas(cuenta, antes, ventas, dia).saldo;
  // `caja` viene con nombre solo si la sucursal tiene dos cajas, cada una con su conteo.
  const nuevos = movimientosDelCierre(saldo, c, otras === 0 || !!c.caja);
  if (!nuevos.length) return 0;
  const r = await prisma.puntoMovimiento.createMany({
    data: nuevos.map((m) => ({ ...m, grupo: m.idLocal, fecha: hasta, usuario: c.usuario, sucursal: cuenta.sucursal, cuentaId: cuenta.id })),
    skipDuplicates: true,
  });
  return r.count;
}

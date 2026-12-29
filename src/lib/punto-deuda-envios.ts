import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hoyAR } from "@/lib/punto-cuentas";
import {
  type Deuda, type EnvioDeuda, type PagoHecho, type PedidoPago,
  MARCA_PAGO, cubreElPago, detalleDelPago, deudaDe, marcaDePago, porQueNoSePaga, sucursalDePago,
} from "@/lib/punto-deuda-envios-reglas";
import { nombreSucursalPunto } from "@/lib/punto-permisos";
import { conCandado } from "@/lib/punto-transferencia";
import { EMISORAS, type RenglonEnvio, type Resolucion } from "@/lib/punto-transferencia-reglas";

// La mercadería de Buenos Aires por pagar, en la base. Las reglas están en
// src/lib/punto-deuda-envios-reglas.ts. No hay tabla propia: la deuda sale de
// los retiros (PuntoTransferencia) y los pagos, de los pases entre cuentas con
// su marca (PuntoMovimiento). El pago toma el mismo candado que los retiros: si
// se anula uno mientras se paga, el segundo ve lo que quedó.

type Db = Prisma.TransactionClient | typeof prisma;
export type Deudas = Record<string, Deuda>;

export async function leerDeudas(db: Db = prisma): Promise<Deudas> {
  const [filas, pases] = await Promise.all([
    db.puntoTransferencia.findMany({
      where: { anuladoEn: null },
      select: { id: true, numero: true, creadoEn: true, sucursal: true, lleva: true, estado: true, renglones: true, resoluciones: true },
      orderBy: { numero: "asc" },
    }),
    db.puntoMovimiento.findMany({
      where: { idLocal: { startsWith: MARCA_PAGO }, tipo: "transferencia", monto: { gt: 0 }, anuladoEn: null },
      include: { cuenta: { select: { nombre: true } } },
      orderBy: { fecha: "desc" },
    }),
  ]);
  const envios: EnvioDeuda[] = filas.map((f) => ({
    id: f.id, numero: f.numero, creadoEn: f.creadoEn.toISOString(), sucursal: f.sucursal, lleva: f.lleva, estado: f.estado, anulado: false,
    renglones: Array.isArray(f.renglones) ? (f.renglones as unknown as RenglonEnvio[]) : [],
    resoluciones: Array.isArray(f.resoluciones) ? (f.resoluciones as unknown as Resolucion[]) : [],
  }));
  const pagos: PagoHecho[] = pases.flatMap((m) => {
    const sucursal = sucursalDePago(m.idLocal);
    return sucursal ? [{ sucursal, monto: m.monto, fecha: m.fecha.toISOString(), detalle: m.detalle, usuario: m.usuario, cuenta: m.cuenta.nombre }] : [];
  });
  return Object.fromEntries(EMISORAS.map((s) => [s, deudaDe(envios, pagos, s)]));
}

export type PagoGuardado = { yaEstaba: boolean; deudas: Deudas; detalle: string; origen: string; destino: string };

/** Anota el pago: sale de la caja de Traslasierra y entra en la otra, las dos
 *  cosas o ninguna. El mismo pedido otra vez no paga dos veces. */
export async function pagarDeuda(p: PedidoPago, quien: string): Promise<PagoGuardado | string> {
  return conCandado<PagoGuardado | string>(async (tx) => {
    const marca = marcaDePago(p.de, p.idLocal);
    const [origen, destino, ya] = await Promise.all([
      tx.puntoCuenta.findUnique({ where: { id: p.cuentaId } }),
      tx.puntoCuenta.findUnique({ where: { id: p.cuentaDestinoId } }),
      tx.puntoMovimiento.findMany({ where: { idLocal: marca } }),
    ]);
    if (!origen || !destino) return "Esa caja ya no está: recargá la página.";
    const nombres = { origen: origen.nombre, destino: destino.nombre };
    if (ya.length) {
      const igual = ya.some((m) => m.cuentaId === destino.id && m.monto === p.monto) && ya.some((m) => m.cuentaId === origen.id && m.monto === -p.monto);
      if (!igual || ya.some((m) => m.anuladoEn)) return "Ese pago ya se había guardado con otros datos: cerrá la ventana y fijate en Movimientos.";
      return { yaEstaba: true, deudas: await leerDeudas(tx), detalle: ya[0].detalle, ...nombres };
    }
    const deuda = (await leerDeudas(tx))[p.de];
    const no = porQueNoSePaga(p, deuda, origen, destino, hoyAR(), nombreSucursalPunto(p.de));
    if (no) return no;
    const detalle = detalleDelPago(cubreElPago(deuda.remitos, p.monto), p.nota);
    const base = { idLocal: marca, grupo: marca, fecha: new Date(), usuario: quien, tipo: "transferencia", detalle };
    await tx.puntoMovimiento.create({ data: { ...base, cuentaId: origen.id, sucursal: origen.sucursal, monto: -p.monto } });
    await tx.puntoMovimiento.create({ data: { ...base, cuentaId: destino.id, sucursal: destino.sucursal, monto: p.monto } });
    return { yaEstaba: false, deudas: await leerDeudas(tx), detalle, ...nombres };
  });
}

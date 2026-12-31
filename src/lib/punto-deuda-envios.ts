import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hoyAR } from "@/lib/punto-cuentas";
import {
  type Deuda, type EnvioDeuda, type PagoHecho, type PedidoPago,
  MARCA_PAGO, cubreElPago, detalleDelPago, deudaDe, deudasDe, marcaDePago, parDePago, porQueNoSePaga,
} from "@/lib/punto-deuda-envios-reglas";
import { nombreSucursalPunto } from "@/lib/punto-permisos";
import { conCandado } from "@/lib/punto-transferencia";
import { type RenglonEnvio, type Resolucion } from "@/lib/punto-transferencia-reglas";

// La mercadería retirada por pagar, en la base. Las reglas están en
// src/lib/punto-deuda-envios-reglas.ts. No hay tabla propia: la deuda sale de
// los retiros (PuntoTransferencia) y los pagos, de los pases entre cuentas con
// su marca (PuntoMovimiento). El pago toma el mismo candado que los retiros: si
// se anula uno mientras se paga, el segundo ve lo que quedó.

type Db = Prisma.TransactionClient | typeof prisma;

async function retirosYPagos(db: Db): Promise<[EnvioDeuda[], PagoHecho[]]> {
  const [filas, pases] = await Promise.all([
    db.puntoTransferencia.findMany({
      where: { anuladoEn: null },
      select: { id: true, numero: true, creadoEn: true, sucursal: true, para: true, lleva: true, estado: true, renglones: true, resoluciones: true },
      orderBy: { numero: "asc" },
    }),
    db.puntoMovimiento.findMany({
      where: { idLocal: { startsWith: MARCA_PAGO }, tipo: "transferencia", monto: { gt: 0 }, anuladoEn: null },
      include: { cuenta: { select: { nombre: true } } },
      orderBy: { fecha: "desc" },
    }),
  ]);
  const envios: EnvioDeuda[] = filas.map((f) => ({
    id: f.id, numero: f.numero, creadoEn: f.creadoEn.toISOString(), sucursal: f.sucursal, para: f.para, lleva: f.lleva, estado: f.estado, anulado: false,
    renglones: Array.isArray(f.renglones) ? (f.renglones as unknown as RenglonEnvio[]) : [],
    resoluciones: Array.isArray(f.resoluciones) ? (f.resoluciones as unknown as Resolucion[]) : [],
  }));
  const pagos: PagoHecho[] = pases.flatMap((m) => {
    const par = parDePago(m.idLocal);
    return par ? [{ ...par, monto: m.monto, fecha: m.fecha.toISOString(), detalle: m.detalle, usuario: m.usuario, cuenta: m.cuenta.nombre }] : [];
  });
  return [envios, pagos];
}

/** Lo que se deben entre las sucursales: una por cada par con algo. */
export async function leerDeudas(db: Db = prisma): Promise<Deuda[]> {
  return deudasDe(...(await retirosYPagos(db)));
}

export type RetiroEliminado = { id: string; numero: number; creadoEn: string; sucursal: string; para: string; lleva: string; total: number; por: string; cuando: string; motivo: string };
/** V.0.12.205. Damián, 31/12/2026: "que no se borre del todo sino que quede en
 *  eliminados". Son los retiros anulados, del último al primero. */
export async function leerEliminados(): Promise<RetiroEliminado[]> {
  const filas = await prisma.puntoTransferencia.findMany({ where: { NOT: { anuladoEn: null } }, orderBy: { anuladoEn: "desc" }, take: 100 });
  return filas.map((f) => ({
    id: f.id, numero: f.numero, creadoEn: f.creadoEn.toISOString(), sucursal: f.sucursal, para: f.para, lleva: f.lleva,
    total: f.total, por: f.anuladoPor ?? "", cuando: (f.anuladoEn ?? f.creadoEn).toISOString(), motivo: f.motivoAnula ?? "",
  }));
}

export type PagoGuardado = { yaEstaba: boolean; deudas: Deuda[]; detalle: string; origen: string; destino: string };

/** Anota el pago: sale de la caja de la que debe y entra en la otra, las dos
 *  cosas o ninguna. El mismo pedido otra vez no paga dos veces. */
export async function pagarDeuda(p: PedidoPago, quien: string): Promise<PagoGuardado | string> {
  return conCandado<PagoGuardado | string>(async (tx) => {
    const marca = marcaDePago(p.de, p.deudor, p.idLocal);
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
    const deuda = deudaDe(...(await retirosYPagos(tx)), p.de, p.deudor);
    const acreedor = nombreSucursalPunto(p.de);
    const no = porQueNoSePaga(p, deuda, origen, destino, hoyAR(), { acreedor, deudor: nombreSucursalPunto(p.deudor) });
    if (no) return no;
    const detalle = detalleDelPago(acreedor, cubreElPago(deuda.remitos, p.monto), p.nota);
    const base = { idLocal: marca, grupo: marca, fecha: new Date(), usuario: quien, tipo: "transferencia", detalle };
    await tx.puntoMovimiento.create({ data: { ...base, cuentaId: origen.id, sucursal: origen.sucursal, monto: -p.monto } });
    await tx.puntoMovimiento.create({ data: { ...base, cuentaId: destino.id, sucursal: destino.sucursal, monto: p.monto } });
    return { yaEstaba: false, deudas: await leerDeudas(tx), detalle, ...nombres };
  });
}

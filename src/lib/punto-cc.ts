import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  type Pendiente,
  type SaldoCC,
  TIPOS_COBRANZA,
  TIPOS_DEUDA,
  TIPOS_NOTA,
  type TipoCobranza,
  cuentaCorriente,
  docCCDe,
  revisarVentaCC,
} from "@/lib/punto-cobranzas-reglas";

// La cuenta corriente de los clientes leida de la base, y el control de una
// venta en cuenta corriente (V.0.12.10; docs/superpowers/specs/2026-12-02-
// cuenta-corriente-saldo-a-favor-design.md). Las reglas estan en
// src/lib/punto-cobranzas-reglas.ts; aca solo se lee.
//
// A proposito NO importa src/lib/punto-documentos.ts: ese archivo usa
// controlarVentaCC al emitir, y src/lib/punto-cobranzas.ts (que importa
// punto-documentos) usa leerCuentaCC. Asi no hay un ciclo.

type Base = Prisma.TransactionClient | typeof prisma;

const ID = /^[A-Za-z0-9_-]{8,40}$/;

/** Todo lo vendido en cuenta corriente (sin eliminados), las cobranzas, los
 *  pagos a cuenta y las devoluciones sin anular: cuanto debe cada venta y
 *  como esta cada cliente en cada razon social. `sinDoc` deja afuera un
 *  comprobante (el que se esta editando). */
export async function leerCuentaCC(db: Base = prisma, opc: { sinDoc?: string } = {}): Promise<{ pendientes: Pendiente[]; saldos: SaldoCC[] }> {
  const tipos = [...TIPOS_DEUDA, ...TIPOS_NOTA];
  const sinDoc = opc.sinDoc && ID.test(opc.sinDoc) ? opc.sinDoc : "";
  const filas = await db.$queryRaw<
    {
      id: string;
      tipo: string;
      letra: string | null;
      pv: string;
      numero: number | null;
      pedido: number;
      sucursal: string;
      createdAt: Date;
      total: number;
      cliente: string;
      datos: Prisma.JsonValue;
    }[]
  >`
    SELECT "id", "tipo", "letra", "pv", "numero", "pedido", "sucursal", "createdAt", "total", "cliente",
           jsonb_build_object(
             'cliente', "datos"->'cliente',
             'forma', "datos"->'forma',
             'facturaId', "datos"->'facturaId'
           ) AS "datos"
      FROM "PuntoDocumento"
     WHERE "eliminadoEn" IS NULL
       AND "tipo" = ANY(${tipos}::text[])
       AND ("datos"->>'forma' LIKE '08%' OR "datos"->>'forma' ILIKE '%cuenta corriente%')
       -- V.0.11.302: la factura de un pedido no es otra deuda: se debe el pedido.
       AND "datos"->'dePedido' IS NULL
       AND "id" <> ${sinDoc}`;
  const docs = filas.map((f) =>
    docCCDe({ ...f, numero: f.numero == null ? null : Number(f.numero), pedido: Number(f.pedido), total: Number(f.total), createdAt: f.createdAt.toISOString() }),
  );
  const cobs = await db.puntoCobranza.findMany({
    where: { anuladoEn: null },
    select: { imputaciones: true, tipo: true, monto: true, sucursal: true, clienteId: true },
  });
  // Un CUIT o DNI que esta en mas de un cliente guardado: sus ventas escritas
  // a mano no se juntan con ninguno. V.0.12.103: se cuentan clientes, no
  // veces: el que tiene el mismo numero en CUIT y en DNI es uno solo.
  const repetidos = await db.$queryRaw<{ d: string }[]>`
    SELECT "d" FROM (
      SELECT "id", "cuit" AS "d" FROM "PuntoCliente" WHERE length("cuit") >= 7
      UNION ALL
      SELECT "id", "dni" AS "d" FROM "PuntoCliente" WHERE length("dni") >= 7
    ) AS "x" GROUP BY "d" HAVING count(DISTINCT "id") > 1`;
  return cuentaCorriente(
    docs.filter((d) => TIPOS_DEUDA.includes(d.tipo)),
    docs.filter((d) => TIPOS_NOTA.includes(d.tipo)),
    cobs.map((c) => ({
      imputaciones: imputacionesDe(c.imputaciones),
      anulado: false,
      tipo: (TIPOS_COBRANZA as readonly string[]).includes(c.tipo) ? (c.tipo as TipoCobranza) : "cobranza",
      monto: c.monto,
      sucursal: c.sucursal,
      clienteId: c.clienteId,
    })),
    new Set(repetidos.map((r) => r.d)),
  );
}

function imputacionesDe(x: Prisma.JsonValue): { docId: string; nro: string; monto: number }[] {
  return Array.isArray(x)
    ? x
        .filter((i): i is Prisma.JsonObject => !!i && typeof i === "object" && !Array.isArray(i))
        .map((i) => ({ docId: String(i.docId ?? ""), nro: String(i.nro ?? ""), monto: Number(i.monto) || 0 }))
    : [];
}

/** Uno a la vez por cliente: dos cajas que le venden o le cobran al mismo
 *  cliente se esperan, y la segunda ve lo que hizo la primera. Hasta que
 *  termina la transaccion (como bloquearArca en src/lib/punto-arca.ts). */
export async function bloquearCliente(tx: Prisma.TransactionClient, clienteId: string): Promise<void> {
  const clave = `punto-cc:${clienteId}`;
  await tx.$queryRaw`SELECT 1 AS "ok" FROM pg_advisory_xact_lock(hashtext(${clave}))`;
}

/** null si esa venta puede salir en cuenta corriente; si no, por que no.
 *  Adentro de la transaccion de la venta y antes de pedir el CAE. */
export async function controlarVentaCC(
  tx: Prisma.TransactionClient,
  v: { clienteId: string; sucursal: string; total: number; sinDoc?: string },
): Promise<string | null> {
  if (!ID.test(v.clienteId)) return revisarVentaCC(null, v.sucursal, v.total, []);
  await bloquearCliente(tx, v.clienteId);
  const c = await tx.puntoCliente.findUnique({
    where: { id: v.clienteId },
    select: { id: true, nombre: true, ccHabilitada: true, limite: true, inactivo: true, ccSucursales: true },
  });
  if (!c) return revisarVentaCC(null, v.sucursal, v.total, []);
  const { saldos } = await leerCuentaCC(tx, { sinDoc: v.sinDoc });
  // Un cliente dado de baja no compra en cuenta corriente.
  return revisarVentaCC(
    { id: c.id, nombre: c.nombre, ccHabilitada: c.ccHabilitada && !c.inactivo, limite: c.limite, ccSucursales: c.ccSucursales ?? [] },
    v.sucursal,
    v.total,
    saldos,
  );
}

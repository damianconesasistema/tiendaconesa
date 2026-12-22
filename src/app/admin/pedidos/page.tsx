import { nombreMedioDePago, pagoEnCamino } from "@/lib/mp-detalle";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ShoppingBag, Check, Ban, Clock } from "lucide-react";
import { getAdminSession } from "@/lib/admin-auth";
import { AdminShell } from "@/components/admin/AdminShell";
import { ArticulosDelPedido } from "@/components/admin/ArticulosDelPedido";
import { EtiquetaMp } from "@/components/admin/ControlMp";
import { controlarConMercadoPago } from "@/lib/mp-control";
import { SeguirElPago } from "@/components/admin/SeguirElPago";
import { prisma } from "@/lib/db";
import { atajoEntregado, formatPrice, fechaHoraPedido } from "@/lib/order";
import { letraComprobante, numeroFormateado } from "@/lib/afip/factura";
import { MarcarEntregado } from "@/components/admin/MarcarEntregado";

export const metadata: Metadata = {
  title: "Pedidos · Panel Admin",
  robots: { index: false, follow: false },
};

type SearchParams = Promise<{ status?: string }>;

const STATUSES = [
  { id: "", label: "Todos" },
  { id: "pendiente", label: "Pendientes" },
  { id: "confirmado", label: "Confirmados" },
  { id: "en_preparacion", label: "En preparación" },
  { id: "en_entrega", label: "En entrega" },
  { id: "entregado", label: "Entregados" },
  { id: "cancelado", label: "Cancelados" },
];

export default async function PedidosAdmin({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");

  const sp = await searchParams;
  const status = sp.status || "";

  const where = status ? { status } : {};
  // Antes de leerlos: si entro un pago que la tienda no sabia, queda guardado
  // y el pedido ya se lee confirmado.
  const mp = await controlarConMercadoPago(where);
  const orders = await prisma.order.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      customer: true,
      items: { include: { product: { select: { sku: true, itemId: true } } } },
      facturaAdjunta: { select: { numero: true } },
    },
  });

  const counts = await prisma.order.groupBy({
    by: ["status"],
    _count: true,
  });
  const countMap = Object.fromEntries(counts.map((c) => [c.status, c._count]));

  return (
    <AdminShell username={session.username} active="pedidos">
      <SeguirElPago activo={[...mp.values()].some((c) => pagoEnCamino(c.estado))} />
      <h1 className="font-display text-3xl font-black uppercase leading-tight sm:text-4xl">
        Pedidos
      </h1>
      <p className="mt-1 text-sm text-[var(--muted)]">
        {orders.length} resultados {status && `· filtro: ${status}`}
      </p>

      <div className="mt-6 flex flex-wrap gap-2">
        {STATUSES.map((s) => {
          const active = status === s.id;
          const count = s.id ? countMap[s.id] || 0 : counts.reduce((a, c) => a + c._count, 0);
          return (
            <Link
              key={s.id}
              href={s.id ? `/admin/pedidos?status=${s.id}` : "/admin/pedidos"}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                active
                  ? "bg-[var(--brand-red)] text-white"
                  : "border border-[var(--border)] bg-white text-foreground hover:border-[var(--brand-red)]/40"
              }`}
            >
              {s.label}
              <span className="opacity-60">{count}</span>
            </Link>
          );
        })}
      </div>

      {orders.length === 0 ? (
        <div className="mt-8 rounded-2xl border-2 border-dashed border-[var(--border)] bg-white p-10 text-center">
          <ShoppingBag className="mx-auto h-10 w-10 text-[var(--muted)]" strokeWidth={1.5} />
          <p className="mt-4 font-display text-sm font-bold uppercase tracking-wider text-[var(--muted)]">
            Sin pedidos{status && ` ${status}`}
          </p>
          <p className="mt-2 text-xs text-[var(--muted)]">
            Cuando un cliente confirma un pedido desde el checkout, aparece acá.
          </p>
        </div>
      ) : (
        <div className="mt-6 overflow-x-auto rounded-2xl border border-[var(--border)] bg-white shadow-sm">
          <table className="w-full min-w-[46rem]">
            <thead className="bg-[var(--surface)] text-left text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              <tr>
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">Fecha y hora</th>
                <th className="px-4 py-3">Cliente</th>
                <th className="px-4 py-3 hidden md:table-cell">Entrega</th>
                <th className="px-4 py-3 hidden md:table-cell">Pago</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-center">Estado</th>
                <th className="px-4 py-3 text-center">Factura</th>
                <th className="px-4 py-3"></th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {orders.map((o) => (
                <tr key={o.id} className="text-sm hover:bg-[var(--surface)]">
                  <td className="px-4 py-3 font-display font-bold">#{o.number}</td>
                  <td className="px-4 py-3 text-xs text-[var(--muted)]">
                    {fechaHoraPedido(o.createdAt)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium">
                      {o.customer.firstName} {o.customer.lastName}
                    </div>
                    <div className="text-xs text-[var(--muted)]">{o.customer.phone}</div>
                    <div className="mt-1">
                      <ArticulosDelPedido items={o.items} />
                    </div>
                  </td>
                  <td className="px-4 py-3 hidden md:table-cell text-xs">
                    {o.shipping === "retiro" ? (
                      <span className="text-[var(--muted)]">Retiro en tienda</span>
                    ) : (
                      <span>Envío a {o.locality}</span>
                    )}
                  </td>
                  <td className="px-4 py-3 hidden md:table-cell text-xs">
                    <div>{nombreMedioDePago(o.paymentMethod)}</div>
                    <EtiquetaMp control={mp.get(o.id)} />
                  </td>
                  <td className="px-4 py-3 text-right font-display font-black">
                    {formatPrice(o.total)}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <StatusBadge status={o.status} />
                  </td>
                  <td className="px-4 py-3 text-center">
                    <FacturaBadge pedido={o} />
                  </td>
                  <td className="px-4 py-3 text-center">
                    {atajoEntregado(o) && (
                      <MarcarEntregado
                        orderId={o.id}
                        cliente={`${o.customer.firstName} ${o.customer.lastName}`}
                      />
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/admin/pedidos/${o.id}`}
                      className="font-semibold text-[var(--brand-red)] hover:underline"
                    >
                      Ver →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminShell>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    pendiente: "bg-amber-100 text-amber-800",
    confirmado: "bg-blue-100 text-blue-800",
    en_preparacion: "bg-indigo-100 text-indigo-800",
    en_entrega: "bg-purple-100 text-purple-800",
    entregado: "bg-green-100 text-green-800",
    cancelado: "bg-red-100 text-red-700",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold ${
        map[status] || "bg-gray-100 text-gray-700"
      }`}
    >
      {status.replace("_", " ")}
    </span>
  );
}

// Si el pedido ya tiene comprobante, muestra cual. Si no, lo dice.
//
// Importa que se vea de un vistazo y desde la lista: antes habia que entrar
// pedido por pedido para saber si faltaba facturar, y lo que se factura
// tarde es un problema con ARCA, no un olvido sin consecuencias.
//
// La nota de credito gana sobre la factura a proposito: un pedido anulado
// que se muestra como "facturado" es peor que no mostrar nada.
function FacturaBadge({
  pedido,
}: {
  pedido: {
    cbteTipo: number | null;
    ptoVta: number | null;
    cbteNro: number | null;
    ncTipo: number | null;
    ncNro: number | null;
    /** La factura hecha en GBP, adjunta al pedido (src/lib/factura-gbp.ts). */
    facturaAdjunta?: { numero: string | null } | null;
  };
}) {
  const base =
    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold";

  if (pedido.ncNro && pedido.ncTipo && pedido.ptoVta)
    return (
      <span className={`${base} bg-red-100 text-red-700`} title="Anulada con nota de crédito">
        <Ban className="h-3.5 w-3.5 shrink-0" />
        anulada {letraComprobante(pedido.ncTipo)}{" "}
        {numeroFormateado(pedido.ptoVta, pedido.ncNro)}
      </span>
    );

  if (pedido.cbteNro && pedido.cbteTipo && pedido.ptoVta)
    return (
      <span
        className={`${base} bg-green-100 text-green-800`}
        title="Facturada en ARCA"
      >
        <Check className="h-3.5 w-3.5 shrink-0" />
        {letraComprobante(pedido.cbteTipo)}{" "}
        {numeroFormateado(pedido.ptoVta, pedido.cbteNro)}
      </span>
    );

  if (pedido.facturaAdjunta)
    return (
      <span className={`${base} bg-green-100 text-green-800`} title="Facturada en GBP">
        <Check className="h-3.5 w-3.5 shrink-0" />
        GBP {pedido.facturaAdjunta.numero ?? ""}
      </span>
    );

  return (
    <span
      className={`${base} bg-amber-100 text-amber-800`}
      title="Todavía no se emitió el comprobante"
    >
      <Clock className="h-3.5 w-3.5 shrink-0" />
      sin facturar
    </span>
  );
}

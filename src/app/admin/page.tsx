import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  ShoppingBag,
  Users,
  Package,
  DollarSign,
  AlertCircle,
  ArrowRight,
} from "lucide-react";
import { getAdminSession } from "@/lib/admin-auth";
import { AdminShell } from "@/components/admin/AdminShell";
import { ArticulosDelPedido } from "@/components/admin/ArticulosDelPedido";
import { EtiquetaMp } from "@/components/admin/ControlMp";
import { controlarConMercadoPago } from "@/lib/mp-control";
import { SeguirElPago } from "@/components/admin/SeguirElPago";
import { prisma } from "@/lib/db";
import { fechaHoraPedido, formatPrice } from "@/lib/order";
import { nombreMedioDePago, pagoEnCamino } from "@/lib/mp-detalle";
import { getCostosMpDelPanel } from "@/lib/settings";
import { tocaRevisarCostos } from "@/lib/costos-mp";
import { sucursalDelPanel } from "@/lib/sucursal-panel";
import { contarClientes } from "@/lib/clientes-unicos";

export const metadata: Metadata = {
  title: "Panel · Sanitarios Conesa",
  robots: { index: false, follow: false },
};

export default async function AdminDashboard() {
  const session = await getAdminSession();
  if (!session) redirect("/admin/login");

  // KPIs desde DB. Los productos, los del local del panel (la tabla de la
  // sucursal, igual que la lista de Productos). Antes salian de la tabla de
  // articulos, que es la de Traslasierra: Damian, 18/11/2026, mirando
  // "96/515" en Buenos Aires, "los productos activos ahi porque no
  // actualiza?".
  const suc = await sucursalDelPanel().catch(() => null);
  const delLocal = suc ? { branchId: suc.id } : null;
  // Antes de contar: los pedidos, al dia con Mercado Pago.
  const mp = await controlarConMercadoPago({});
  const [totalProducts, activeProducts, lowStock, totalOrders, pendingOrders, customers] =
    await Promise.all([
      delLocal ? prisma.branchProduct.count({ where: delLocal }) : prisma.product.count(),
      delLocal
        ? prisma.branchProduct.count({ where: { ...delLocal, active: true } })
        : prisma.product.count({ where: { active: true } }),
      delLocal
        ? prisma.branchProduct.count({ where: { ...delLocal, active: true, stock: { lt: 5 } } })
        : prisma.product.count({ where: { active: true, stock: { lt: 5 } } }),
      prisma.order.count(),
      prisma.order.count({ where: { status: "pendiente" } }),
      // Personas, no compras: cada compra guarda sus datos aparte (Damián,
      // 22/12/2026: "no tenes que poner 4 clientes" con 3 compras de uno).
      prisma.customer
        .findMany({ select: { id: true, dni: true, email: true } })
        .then(contarClientes),
    ]);

  // Ventas del mes: sin los cancelados ni las compras de Mercado Pago que no
  // se pagaron. El pedido se guarda antes de pagar: un intento abandonado se
  // sumaba como venta (Damian, 21/12/2026).
  const firstDayOfMonth = new Date();
  firstDayOfMonth.setDate(1);
  firstDayOfMonth.setHours(0, 0, 0, 0);

  const monthOrders = await prisma.order.findMany({
    where: {
      createdAt: { gte: firstDayOfMonth },
      status: { notIn: ["cancelado"] },
      OR: [
        { paymentMethod: null },
        { NOT: { paymentMethod: { startsWith: "mp_" } } },
        { paidAt: { not: null } },
      ],
    },
    select: { total: true },
  });
  const monthRevenue = monthOrders.reduce((s, o) => s + o.total, 0);

  // Ultimos 5 pedidos
  const recentOrders = await prisma.order.findMany({
    orderBy: { createdAt: "desc" },
    take: 5,
    include: {
      customer: true,
      items: { include: { product: { select: { sku: true, itemId: true } } } },
    },
  });

  // Los costos de Mercado Pago cambian mes a mes: si paso un mes sin
  // revisarlos, se avisa aca (ver /admin/mercadopago).
  const { revisados } = await getCostosMpDelPanel();
  const revisarMp = tocaRevisarCostos(revisados);

  return (
    <AdminShell username={session.username} active="dashboard">
      <SeguirElPago activo={[...mp.values()].some((c) => pagoEnCamino(c.estado))} />
      <h1 className="font-display text-3xl font-black uppercase leading-tight sm:text-4xl">
        Dashboard
      </h1>
      <p className="mt-2 text-sm text-[var(--muted)]">
        Resumen general del negocio.
      </p>

      {revisarMp && (
        <Link
          href="/admin/mercadopago"
          className="mt-4 block rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 hover:border-amber-400"
        >
          <strong>Revisá los costos de Mercado Pago de este mes.</strong> Cambian mes a mes y de ellos salen
          los precios en cuotas. Tocá acá →
        </Link>
      )}

      {/* KPIs */}
      <div className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard
          icon={ShoppingBag}
          label="Pedidos pendientes"
          value={String(pendingOrders)}
          href="/admin/pedidos?status=pendiente"
        />
        <KpiCard
          icon={DollarSign}
          label="Ventas del mes"
          value={formatPrice(monthRevenue)}
          hint={`${monthOrders.length} pedidos`}
        />
        <KpiCard
          icon={Package}
          label="Productos activos"
          value={`${activeProducts}/${totalProducts}`}
          hint={suc ? `en ${suc.nombre}` : undefined}
          href="/admin/productos"
        />
        <KpiCard
          icon={Users}
          label="Clientes"
          value={String(customers)}
          hint={`${totalOrders} pedidos totales`}
          href="/admin/clientes"
        />
      </div>

      {/* Alertas */}
      {lowStock > 0 && (
        <div className="mt-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div className="flex-1">
            <strong>{lowStock}</strong> {lowStock === 1 ? "producto activo tiene" : "productos activos tienen"} stock
            bajo (&lt;5 unidades).{" "}
            <Link
              href="/admin/productos?filter=low-stock"
              className="font-semibold underline hover:text-amber-700"
            >
              Ver cuáles →
            </Link>
          </div>
        </div>
      )}

      {/* Pedidos recientes */}
      <section className="mt-10">
        <div className="mb-4 flex items-end justify-between">
          <h2 className="font-display text-xl font-black uppercase tracking-tight">
            Pedidos recientes
          </h2>
          {recentOrders.length > 0 && (
            <Link
              href="/admin/pedidos"
              className="text-sm font-semibold text-[var(--brand-red)] hover:underline"
            >
              Ver todos →
            </Link>
          )}
        </div>

        {recentOrders.length === 0 ? (
          <div className="rounded-2xl border-2 border-dashed border-[var(--border)] bg-white p-10 text-center">
            <ShoppingBag
              className="mx-auto h-10 w-10 text-[var(--muted)]"
              strokeWidth={1.5}
            />
            <p className="mt-4 font-display text-sm font-bold uppercase tracking-wider text-[var(--muted)]">
              Todavía no hay pedidos
            </p>
            <p className="mt-2 text-xs text-[var(--muted)]">
              Cuando un cliente complete el checkout, el pedido aparecerá acá.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm">
            <table className="w-full">
              <thead className="bg-[var(--surface)] text-left text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                <tr>
                  <th className="px-5 py-3">#</th>
                  <th className="px-5 py-3">Fecha y hora</th>
                  <th className="px-5 py-3">Cliente</th>
                  <th className="px-5 py-3">Productos</th>
                  <th className="px-5 py-3">Total</th>
                  <th className="px-5 py-3">Pago</th>
                  <th className="px-5 py-3">Estado</th>
                  <th className="px-5 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {recentOrders.map((o) => (
                  <tr key={o.id} className="text-sm hover:bg-[var(--surface)]">
                    <td className="px-5 py-3 font-display font-bold">#{o.number}</td>
                    <td className="whitespace-nowrap px-5 py-3 text-[var(--muted)]">{fechaHoraPedido(o.createdAt)}</td>
                    <td className="px-5 py-3">
                      {o.customer.firstName} {o.customer.lastName}
                    </td>
                    {/* Lo que compro, un renglon por producto (Damian,
                        18/11/2026: "agrega tambien el producto que compro, si
                        es mas de uno deberias detallarlo por linea"). */}
                    <td className="px-5 py-3">
                      <ArticulosDelPedido items={o.items} />
                    </td>
                    <td className="px-5 py-3 font-semibold">{formatPrice(o.total)}</td>
                    <td className="px-5 py-3 text-xs">
                      <div>{nombreMedioDePago(o.paymentMethod)}</div>
                      <EtiquetaMp control={mp.get(o.id)} />
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={o.status} />
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Link
                        href={`/admin/pedidos/${o.id}`}
                        className="text-[var(--brand-red)] hover:underline"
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
      </section>
    </AdminShell>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
  href,
}: {
  icon: typeof ShoppingBag;
  label: string;
  value: string;
  hint?: string;
  href?: string;
}) {
  const content = (
    <div className="h-full rounded-2xl border border-[var(--border)] bg-white p-5 shadow-sm transition-all hover:border-[var(--brand-red)]/40 hover:shadow-md">
      <div className="flex items-center justify-between">
        <div className="font-display text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
          {label}
        </div>
        <Icon className="h-5 w-5 text-[var(--brand-red)]" />
      </div>
      <div className="mt-3 font-display text-2xl font-black text-foreground sm:text-3xl">
        {value}
      </div>
      {hint && <div className="mt-1 text-xs text-[var(--muted)]">{hint}</div>}
      {href && (
        <div className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[var(--brand-red)]">
          Ver <ArrowRight className="h-3 w-3" />
        </div>
      )}
    </div>
  );
  return href ? (
    <Link href={href} className="block">
      {content}
    </Link>
  ) : (
    content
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

import { skuDelRenglon } from "@/lib/sku";

type Renglon = {
  id: string;
  qty: number;
  title: string;
  skuManual?: string | null;
  product: { sku: string | null; itemId: string } | null;
};

/** Lo que compro, un renglon por articulo (Damian, 18/11/2026), con su SKU
 *  (Damian, 21/12/2026: "en las ordenes de los pedidos necesito que se vea el
 *  sku de cada articulo"). Lo usan el inicio del panel y la lista de pedidos. */
export function ArticulosDelPedido({ items }: { items: Renglon[] }) {
  return (
    <ul className="space-y-1 text-xs">
      {items.map((it) => (
        <li key={it.id}>
          <span className="font-semibold">{it.qty} ×</span> {it.title}
          <SkuDelArticulo product={it.product} skuManual={it.skuManual} />
        </li>
      ))}
    </ul>
  );
}

/** "SKU 1234", en su renglon. Con un clic queda seleccionado solo el codigo,
 *  para copiarlo y buscarlo en Punto. */
export function SkuDelArticulo({ product, skuManual }: { product: Renglon["product"]; skuManual?: string | null }) {
  return (
    <span className="block text-[11px] text-[var(--muted)]">
      SKU <span className="select-all font-semibold text-foreground">{skuDelRenglon({ product, skuManual })}</span>
    </span>
  );
}

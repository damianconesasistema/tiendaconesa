import { formatPrice } from "@/lib/order";
import { precioSinImpuestos } from "@/lib/transparencia-fiscal";

// V.0.12.158: junto al precio final va el neto, en letra mas chica y con esta
// leyenda (Ley 27.743, art. 99, y Res. 4/2025 de Industria y Comercio). El
// texto es el que dice la norma: no cambiarlo.
export function PrecioSinImpuestos({
  precio,
  iva,
  className = "text-[9px]",
}: {
  /** El precio final, el que se muestra al lado. */
  precio: number;
  /** El % de IVA que lleva adentro. */
  iva: number;
  className?: string;
}) {
  const neto = precioSinImpuestos(precio, iva);
  if (neto === null) return null;
  return (
    <span className={`mt-0.5 block font-sans font-normal leading-tight tracking-normal text-[var(--muted)] ${className}`}>
      PRECIO SIN IMPUESTOS NACIONALES:{" "}
      <span className="whitespace-nowrap">{formatPrice(neto)}</span>
    </span>
  );
}

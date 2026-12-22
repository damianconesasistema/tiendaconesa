import { formatPrice } from "@/lib/order";
import type { ControlMp } from "@/lib/mp-detalle";

// Lo que dice Mercado Pago de un pedido, consultado en el momento
// (src/lib/mp-control.ts). En la lista, una etiqueta; en la ficha, la frase
// entera con la operacion para buscarla en la cuenta.

const COMO: Record<ControlMp["estado"], { corto: string; etiqueta: string; caja: string }> = {
  pagado: { corto: "Pagado", etiqueta: "bg-green-100 text-green-800", caja: "border-green-300 bg-green-50 text-green-900" },
  revisar: { corto: "A revisar", etiqueta: "bg-amber-100 text-amber-800", caja: "border-amber-300 bg-amber-50 text-amber-900" },
  espera: { corto: "En proceso", etiqueta: "bg-amber-100 text-amber-800", caja: "border-amber-300 bg-amber-50 text-amber-900" },
  esperando: { corto: "Esperando el pago", etiqueta: "bg-sky-100 text-sky-800", caja: "border-sky-300 bg-sky-50 text-sky-900" },
  rechazado: { corto: "Rechazado", etiqueta: "bg-red-100 text-red-700", caja: "border-red-300 bg-red-50 text-red-900" },
  devuelto: { corto: "Devuelto", etiqueta: "bg-red-100 text-red-700", caja: "border-red-300 bg-red-50 text-red-900" },
  sin_pago: { corto: "Sin pagar", etiqueta: "bg-red-100 text-red-700", caja: "border-red-300 bg-red-50 text-red-900" },
  sin_respuesta: { corto: "Sin verificar", etiqueta: "bg-gray-100 text-gray-700", caja: "border-gray-300 bg-gray-50 text-gray-800" },
};

export function EtiquetaMp({ control }: { control: ControlMp | undefined }) {
  if (!control) return null;
  const c = COMO[control.estado];
  return (
    <span
      title={control.texto}
      className={`mt-1 inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ${c.etiqueta}`}
    >
      {c.corto}
    </span>
  );
}

export function CajaMp({ control }: { control: ControlMp | undefined }) {
  if (!control) return null;
  const c = COMO[control.estado];
  return (
    <div className={`rounded-xl border px-3 py-2 text-xs ${c.caja}`}>
      <strong>{c.corto}.</strong> {control.texto}
      {control.id && (
        <div className="mt-1">
          Operación {control.id}
          {control.monto !== null && ` · ${formatPrice(Math.round(control.monto))}`}
        </div>
      )}
    </div>
  );
}

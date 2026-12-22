"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// V.0.12.127 (Damian, 22/12/2026: "figura como pagado en mercadopago y en la
// tienda no"): la pantalla de pedidos se armaba una vez y no cambiaba. Si se
// abria mientras el cliente estaba pagando, seguia diciendo "Esperando el
// pago" aunque Mercado Pago ya lo hubiera aprobado. Mientras haya un pago por
// entrar, se vuelve a pedir cada tanto (solo con la pestana a la vista): el
// servidor le pregunta a Mercado Pago y la etiqueta cambia sola a Pagado.

const CADA_MS = 15_000;

export function SeguirElPago({ activo }: { activo: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!activo) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, CADA_MS);
    return () => clearInterval(id);
  }, [activo, router]);
  return null;
}

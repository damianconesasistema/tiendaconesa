"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ShoppingBag, X, BellRing } from "lucide-react";
import { formatPrice } from "@/lib/order";
import { leerMarca, MARCA_VENTA_VISTA, masNueva, ponerMarca } from "@/lib/marca-navegador";

// Avisa en el panel cuando entra una venta nueva, sin recargar la página.
// Una de Mercado Pago avisa cuando se paga, no cuando el cliente va a pagar
// (V.0.12.127, src/lib/aviso-ventas.ts).
//
// Guarda en el navegador la fecha del último pedido ya avisado, así al volver
// más tarde no te avisa de pedidos que ya conocías. Va en una galleta de
// .conesa.com.ar (V.0.12.141, src/lib/marca-navegador.ts): en localStorage era
// de cada dirección, y la misma venta sonaba de nuevo en tienda., en
// buenosaires. y en la solapa Web de Punto (Damián, 23/12/2026: "eso ya lo
// informó ayer"). Es por compu: en otra compu avisa también.
//
// LÍMITE IMPORTANTE: esto solo funciona con el panel ABIERTO. Para enterarte
// con el panel cerrado hace falta mail o Telegram (ver README del proyecto).

/** La marca vieja, de antes de la V.0.12.141: se lee para no repetir. */
const CLAVE_VIEJA = "conesa:ultimoPedidoVisto";
const CADA_MS = 30_000;

type Nuevo = {
  number: number;
  total: number;
  cliente: string;
  /** "Pagado con Mercado Pago", "... a revisar", o vacío si no es de MP. */
  pago: string;
  fecha: string;
};

export function AlertaVentas() {
  const [nuevos, setNuevos] = useState<Nuevo[]>([]);
  const permisoPedido = useRef(false);
  // Numeros de pedido por los que ya sono: evita repetir el mismo aviso.
  const avisados = useRef<Set<number>>(new Set());

  useEffect(() => {
    let vivo = true;

    // Un bip corto generado con WebAudio: evita tener que subir un archivo
    // de sonido y que el navegador lo bloquee por tamaño.
    function bip() {
      try {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext;
        const ctx = new Ctx();
        const osc = ctx.createOscillator();
        const vol = ctx.createGain();
        osc.connect(vol);
        vol.connect(ctx.destination);
        osc.frequency.value = 880;
        vol.gain.setValueAtTime(0.0001, ctx.currentTime);
        vol.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + 0.02);
        vol.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
        osc.start();
        osc.stop(ctx.currentTime + 0.5);
      } catch {
        /* sin audio: el aviso visual alcanza */
      }
    }

    function notificar(n: Nuevo) {
      bip();
      if (
        typeof Notification !== "undefined" &&
        Notification.permission === "granted"
      ) {
        new Notification(`Venta nueva · Pedido #${n.number}`, {
          body: `${n.cliente} — ${formatPrice(n.total)}${n.pago ? ` · ${n.pago}` : ""}`,
          icon: "/icon.png",
        });
      }
    }

    function yaVisto(): string {
      let vieja = "";
      try {
        vieja = localStorage.getItem(CLAVE_VIEJA) ?? "";
      } catch {
        /* sin localStorage: alcanza con la galleta */
      }
      return masNueva(leerMarca(MARCA_VENTA_VISTA), vieja);
    }

    async function revisar() {
      const visto = yaVisto();
      const url = visto
        ? `/api/admin/pedidos/nuevos?desde=${encodeURIComponent(visto)}`
        : "/api/admin/pedidos/nuevos";
      try {
        const r = await fetch(url, { cache: "no-store" });
        if (!r.ok) return;
        const d = (await r.json()) as {
          ok?: boolean;
          nuevos?: Nuevo[];
          ultimaFecha?: string | null;
        };
        if (!vivo || !d.ok) return;

        // Primera vez: solo fijamos el punto de partida, sin avisar.
        if (!visto) {
          ponerMarca(MARCA_VENTA_VISTA, d.ultimaFecha || new Date().toISOString());
          return;
        }

        if (d.nuevos && d.nuevos.length) {
          // Avisar UNA vez por pedido. Antes sonaba en cada vuelta del
          // intervalo mientras el cartel estuviera abierto, porque el punto
          // de partida solo se movia al tocar la X.
          const frescos = d.nuevos.filter((n) => !avisados.current.has(n.number));
          if (frescos.length) {
            for (const n of frescos) avisados.current.add(n.number);
            setNuevos((prev) => [...frescos, ...prev].slice(0, 10));
            notificar(frescos[0]);
            // Corremos el punto de partida ya: si no, al recargar la pagina
            // vuelve a sonar por los mismos pedidos.
            ponerMarca(MARCA_VENTA_VISTA, frescos[0].fecha);
          }
        }
      } catch {
        /* sin conexión: reintenta en el próximo ciclo */
      }
    }

    // Pedir permiso de notificación una sola vez
    if (
      !permisoPedido.current &&
      typeof Notification !== "undefined" &&
      Notification.permission === "default"
    ) {
      permisoPedido.current = true;
      Notification.requestPermission().catch(() => {});
    }

    revisar();
    const id = setInterval(revisar, CADA_MS);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, []);

  function marcarVisto() {
    setNuevos([]);
  }

  if (!nuevos.length) return null;

  const total = nuevos.reduce((s, n) => s + n.total, 0);

  return (
    <div className="fixed bottom-5 right-5 z-50 w-[min(92vw,22rem)] animate-banner-in rounded-2xl border-2 border-green-500 bg-white p-4 shadow-2xl">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 animate-banner-beat items-center justify-center rounded-full bg-green-500 text-white">
          <BellRing className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-display text-sm font-black uppercase tracking-wider text-green-700">
            {nuevos.length === 1
              ? "¡Venta nueva!"
              : `¡${nuevos.length} ventas nuevas!`}
          </div>
          <div className="mt-1 space-y-0.5 text-xs text-foreground">
            {nuevos.slice(0, 3).map((n) => (
              <div key={n.number}>
                <div className="flex justify-between gap-2">
                  <span className="truncate">
                    #{n.number} · {n.cliente}
                  </span>
                  <strong className="whitespace-nowrap">
                    {formatPrice(n.total)}
                  </strong>
                </div>
                {n.pago && (
                  <div
                    className={`text-[11px] font-semibold ${n.pago.includes("revisar") ? "text-amber-700" : "text-green-700"}`}
                  >
                    {n.pago}
                  </div>
                )}
              </div>
            ))}
            {nuevos.length > 3 && (
              <div className="text-[var(--muted)]">
                y {nuevos.length - 3} más · total {formatPrice(total)}
              </div>
            )}
          </div>
          <div className="mt-3 flex gap-2">
            <Link
              href="/admin/pedidos"
              onClick={marcarVisto}
              className="inline-flex items-center gap-1.5 rounded-full bg-green-600 px-3 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-white hover:bg-green-700"
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              Ver pedidos
            </Link>
            <button
              type="button"
              onClick={marcarVisto}
              className="rounded-full border border-[var(--border)] px-3 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[var(--muted)] hover:text-foreground"
            >
              Listo
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={marcarVisto}
          aria-label="Cerrar aviso"
          className="shrink-0 text-[var(--muted)] hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

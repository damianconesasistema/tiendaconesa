"use client";

import { useState, useSyncExternalStore } from "react";
import { MonitorDown, Smartphone } from "lucide-react";
import { type Donde, dondeInstala, navegadorDe, pasosInstalar } from "@/lib/punto-instalar";

/** El permiso para instalar que da el navegador (Chrome y Edge). */
type Permiso = Event & { prompt: () => Promise<unknown>; userChoice: Promise<{ outcome: string }> };
type Ventana = Window & { puntoInstalar?: Permiso | null; puntoInstalado?: boolean };

// El navegador lo avisa una sola vez, a veces antes de que cargue React: por
// eso se anota con un script suelto en la página.
const ANOTAR = `addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.puntoInstalar=e;dispatchEvent(new Event("punto-instalar"))});addEventListener("appinstalled",function(){window.puntoInstalar=null;window.puntoInstalado=true;dispatchEvent(new Event("punto-instalar"))});`;

const suscribir = (f: () => void) => {
  window.addEventListener("punto-instalar", f);
  return () => window.removeEventListener("punto-instalar", f);
};
const donde = (): Donde =>
  dondeInstala({ agente: navigator.userAgent, toques: navigator.maxTouchPoints, fino: matchMedia("(pointer: fine)").matches });
const pasosDeAca = () => pasosInstalar(navegadorDe(navigator.userAgent, "onbeforeinstallprompt" in window, donde()));
/** Desde el navegador, en una compu o en un celular; ya instalado, nada. */
const estado = () => {
  if (matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true) return "no";
  const ya = (window as Ventana).puntoInstalado;
  return donde() === "pc" ? (ya ? "instalado-pc" : "pc") : ya ? "instalado-celu" : "celu";
};

/** En un celular los pasos aparecen más abajo del borde: que se vean solos. */
const aLaVista = (e: HTMLOListElement | null) => e?.scrollIntoView({ block: "nearest" });

/** Abajo del ingreso a Punto: deja el ícono en el escritorio (V.0.12.195) o
 *  en el celular (V.0.12.202). El iPhone no deja instalar con un botón: van
 *  los pasos. */
export function InstalarPunto() {
  const como = useSyncExternalStore(suscribir, estado, () => "no");
  const [pasos, setPasos] = useState<string[]>([]);

  async function instalar() {
    const v = window as Ventana;
    const permiso = v.puntoInstalar;
    if (!permiso) {
      setPasos(pasosDeAca());
      return;
    }
    v.puntoInstalar = null; // sirve una sola vez
    setPasos([]);
    try {
      await permiso.prompt();
    } catch {
      setPasos(pasosDeAca());
    }
  }

  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: ANOTAR }} />
      {como.startsWith("instalado") && (
        <p className="mt-6 max-w-md text-center text-sm text-[var(--muted)]">
          {como === "instalado-pc"
            ? "Listo: el ícono de Conesa quedó en el escritorio. Desde ahora entrá con doble clic."
            : "Listo: el ícono de Conesa queda en el celular. Desde ahora entrá tocándolo."}
        </p>
      )}
      {(como === "pc" || como === "celu") && (
        <div className="mt-6 w-full max-w-md text-center">
          <button
            type="button"
            onClick={instalar}
            className="inline-flex items-center justify-center gap-2 rounded-full border border-[var(--border)] bg-white px-5 py-2.5 text-sm font-semibold transition hover:border-[var(--brand-red)]"
          >
            {como === "pc" ? <MonitorDown className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
            {como === "pc" ? "Poner el ícono en el escritorio" : "Poner el ícono en el celular"}
          </button>
          {pasos.length > 0 && (
            <ol ref={aLaVista} className="mt-3 scroll-mb-6 list-disc space-y-1 rounded-lg border border-[var(--border)] bg-white py-3 pl-9 pr-4 text-left text-sm text-[var(--muted)]">
              {pasos.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ol>
          )}
        </div>
      )}
    </>
  );
}

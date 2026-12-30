"use client";

import { useState, useSyncExternalStore } from "react";
import { MonitorDown } from "lucide-react";
import { navegadorDe, pasosInstalar } from "@/lib/punto-instalar";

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
/** En una compu y desde el navegador. En el celular lo ofrece Punto al entrar. */
const estado = () => {
  if (matchMedia("(display-mode: standalone)").matches || !matchMedia("(pointer: fine)").matches) return "no";
  return (window as Ventana).puntoInstalado ? "instalado" : "ofrecer";
};

/** Abajo del ingreso a Punto: deja el ícono en el escritorio (V.0.12.195). */
export function InstalarPunto() {
  const como = useSyncExternalStore(suscribir, estado, () => "no");
  const [pasos, setPasos] = useState<string[]>([]);

  async function instalar() {
    const v = window as Ventana;
    const permiso = v.puntoInstalar;
    if (!permiso) {
      setPasos(pasosInstalar(navegadorDe(navigator.userAgent, "onbeforeinstallprompt" in window)));
      return;
    }
    v.puntoInstalar = null; // sirve una sola vez
    setPasos([]);
    try {
      await permiso.prompt();
    } catch {
      setPasos(pasosInstalar(navegadorDe(navigator.userAgent, true)));
    }
  }

  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: ANOTAR }} />
      {como === "instalado" && (
        <p className="mt-6 max-w-md text-center text-sm text-[var(--muted)]">
          Listo: el ícono de Conesa quedó en el escritorio. Desde ahora entrá con doble clic.
        </p>
      )}
      {como === "ofrecer" && (
        <div className="mt-6 w-full max-w-md text-center">
          <button
            type="button"
            onClick={instalar}
            className="inline-flex items-center justify-center gap-2 rounded-full border border-[var(--border)] bg-white px-5 py-2.5 text-sm font-semibold transition hover:border-[var(--brand-red)]"
          >
            <MonitorDown className="h-4 w-4" />
            Poner el ícono en el escritorio
          </button>
          {pasos.length > 0 && (
            <ol className="mt-3 list-disc space-y-1 rounded-lg border border-[var(--border)] bg-white py-3 pl-9 pr-4 text-left text-sm text-[var(--muted)]">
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

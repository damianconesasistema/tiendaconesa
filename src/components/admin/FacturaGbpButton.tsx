"use client";

import { useRef, useState, useTransition } from "react";
import { FileUp, FileText, Loader2, X } from "lucide-react";
import { adjuntarFacturaGbp } from "@/app/admin/pedidos/actions";

// La factura hecha en GBP, adjunta al pedido (src/lib/factura-gbp.ts).
// Damian, 22/12/2026: "se va a facturar con el sistema gbp asi que quiero
// adjuntarla aca". Sin factura: el boton para adjuntarla. Con factura: el
// link para abrirla y "Reemplazar", por si se subio la equivocada.

type Props = {
  orderId: string;
  factura: { numero: string | null; por: string; creadoEn: string } | null;
};

export function FacturaGbpButton({ orderId, factura }: Props) {
  const [abierto, setAbierto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, startTransition] = useTransition();
  const archivo = useRef<HTMLInputElement>(null);
  const numero = useRef<HTMLInputElement>(null);

  const guardar = () => {
    const f = archivo.current?.files?.[0];
    if (!f) return setError("Elegí el PDF o la foto de la factura.");
    if (f.size > 10 * 1024 * 1024) return setError("La factura pesa más de 10 MB: mandá el PDF o una foto más chica.");
    setError(null);
    const form = new FormData();
    form.set("archivo", f);
    form.set("numero", numero.current?.value ?? "");
    startTransition(async () => {
      const r = await adjuntarFacturaGbp(orderId, form);
      if (r.error) return setError(r.error);
      location.reload();
    });
  };

  return (
    <>
      {factura ? (
        <div className="flex flex-col items-start gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`/api/admin/pedidos/${orderId}/factura-gbp`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-black)] px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-black"
            >
              <FileText className="h-4 w-4" />
              Factura GBP {factura.numero ?? ""}
            </a>
            <button
              type="button"
              onClick={() => setAbierto(true)}
              className="text-xs font-bold text-[var(--muted)] underline-offset-2 hover:text-foreground hover:underline"
            >
              Reemplazar
            </button>
          </div>
          <span className="text-[11px] text-[var(--muted)]">
            Adjuntada por {factura.por} el{" "}
            {new Date(factura.creadoEn).toLocaleString("es-AR", {
              timeZone: "America/Argentina/Buenos_Aires",
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-white px-4 py-2 text-sm font-bold text-foreground transition-colors hover:border-[var(--brand-black)]"
        >
          <FileUp className="h-4 w-4" />
          Adjuntar factura de GBP
        </button>
      )}

      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <h2 className="font-display text-xl font-black uppercase">
                {factura ? "Reemplazar la factura de GBP" : "Adjuntar factura de GBP"}
              </h2>
              <button
                type="button"
                onClick={() => setAbierto(false)}
                aria-label="Cerrar"
                className="text-[var(--muted)] hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-sm text-[var(--muted)]">
              La factura que se hizo en GBP, en PDF o una foto (JPG o PNG), hasta 10 MB. Con la factura adjunta, el
              pedido ya no se factura en ARCA ni se le cambian artículos.
            </p>
            <label className="mt-4 block">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">Archivo</span>
              <input
                ref={archivo}
                type="file"
                accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"
                className="mt-1 block w-full text-sm"
              />
            </label>
            <label className="mt-3 block">
              <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                Número de factura (opcional)
              </span>
              <input
                ref={numero}
                type="text"
                maxLength={40}
                defaultValue={factura?.numero ?? ""}
                placeholder="Ej.: B 0003-00001234"
                className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
              />
            </label>
            {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAbierto(false)}
                className="rounded-full border border-[var(--border)] px-4 py-2 text-sm font-bold"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={guardar}
                disabled={pendiente}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-black)] px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
              >
                {pendiente && <Loader2 className="h-4 w-4 animate-spin" />}
                Guardar la factura
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

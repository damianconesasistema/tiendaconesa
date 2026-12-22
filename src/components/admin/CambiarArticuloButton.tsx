"use client";

import { useState, useTransition } from "react";
import {
  ArrowLeftRight,
  Loader2,
  X,
  AlertTriangle,
  Search,
} from "lucide-react";
import {
  buscarArticulosParaCambio,
  cambiarArticuloPedido,
} from "@/app/admin/pedidos/actions";

// Cambiar el articulo de un renglon del pedido (Damian, 22/12/2026: "hay un
// producto que no hay en stock y se cambio por otro ... para que quede bien
// todo asentado"). El precio viene puesto con el que pago el cliente; se
// puede cambiar "por las dudas", y entonces avisa que el total deja de
// coincidir con lo cobrado. Lo que habia antes queda guardado en el renglon.
// El nuevo se elige de los articulos publicados o se escribe a mano ("que se
// pueda elegir de los articulos publicados o yo editarlo a mano").

type Art = { id: string; titulo: string; sku: string; publicado: boolean };

const pesos = (n: number) => `$ ${n.toLocaleString("es-AR")}`;

export function CambiarArticuloButton({
  orderId,
  item,
  total,
}: {
  orderId: string;
  item: { id: string; title: string; sku: string; price: number; qty: number };
  total: number;
}) {
  const [abierto, setAbierto] = useState(false);
  const [q, setQ] = useState("");
  const [arts, setArts] = useState<Art[] | null>(null);
  const [elegido, setElegido] = useState<Art | null>(null);
  const [modo, setModo] = useState<"tienda" | "mano">("tienda");
  const [manoTitulo, setManoTitulo] = useState("");
  const [manoSku, setManoSku] = useState("");
  const [precio, setPrecio] = useState(String(item.price));
  const [error, setError] = useState<string | null>(null);
  const [buscando, startBuscar] = useTransition();
  const [guardando, startGuardar] = useTransition();

  const precioNum = Number(precio.replace(/\D/g, ""));
  const otroPrecio = precioNum > 0 && precioNum !== item.price;
  const totalNuevo = total + (precioNum - item.price) * item.qty;
  const vaADecir =
    modo === "tienda"
      ? elegido && { titulo: elegido.titulo, sku: elegido.sku }
      : manoTitulo.trim() && {
          titulo: manoTitulo.trim(),
          sku: manoSku.trim() || "sin código",
        };

  const buscar = () => {
    setError(null);
    startBuscar(async () => {
      const r = await buscarArticulosParaCambio(orderId, q);
      if (r.error) setError(r.error);
      else setArts(r.arts ?? []);
    });
  };

  const cerrar = () => {
    setAbierto(false);
    setQ("");
    setArts(null);
    setElegido(null);
    setModo("tienda");
    setManoTitulo("");
    setManoSku("");
    setPrecio(String(item.price));
    setError(null);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-[var(--muted)] underline-offset-2 hover:text-foreground hover:underline"
      >
        <ArrowLeftRight className="h-3 w-3" />
        Cambiar artículo
      </button>

      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <h2 className="font-display text-xl font-black uppercase">
                Cambiar artículo
              </h2>
              <button
                type="button"
                onClick={cerrar}
                className="text-[var(--muted)] hover:text-foreground"
                aria-label="Cerrar"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-3 rounded-lg bg-[var(--surface,#f5f5f4)] p-3 text-sm">
              <div className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                Ahora dice
              </div>
              <div className="mt-0.5 font-medium">{item.title}</div>
              <div className="text-xs text-[var(--muted)]">
                SKU {item.sku} · {item.qty} × {pesos(item.price)}
              </div>
            </div>

            <div className="mt-4 text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              Artículo que se entrega en su lugar
            </div>
            <div className="mt-1 inline-flex rounded-full border border-[var(--border)] p-0.5 text-sm font-bold">
              {(
                [
                  ["tienda", "De la tienda"],
                  ["mano", "Escribirlo a mano"],
                ] as const
              ).map(([m, txt]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setModo(m);
                    setError(null);
                  }}
                  className={`rounded-full px-3 py-1 ${modo === m ? "bg-[var(--brand-black)] text-white" : "text-[var(--muted)]"}`}
                >
                  {txt}
                </button>
              ))}
            </div>

            {modo === "mano" && (
              <div className="mt-3 grid gap-3 sm:grid-cols-[2fr_1fr]">
                <label className="block">
                  <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                    Nombre del artículo
                  </span>
                  <input
                    value={manoTitulo}
                    onChange={(e) => setManoTitulo(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                    Código (SKU)
                  </span>
                  <input
                    value={manoSku}
                    onChange={(e) => setManoSku(e.target.value)}
                    placeholder="Opcional"
                    className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
                  />
                </label>
              </div>
            )}

            {modo === "tienda" && (
              <label className="mt-3 block">
                <div className="flex gap-2">
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        buscar();
                      }
                    }}
                    placeholder="Nombre, SKU o código"
                    className="w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={buscar}
                    disabled={buscando}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] px-3 text-sm font-bold disabled:opacity-60"
                  >
                    {buscando ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Search className="h-4 w-4" />
                    )}
                    Buscar
                  </button>
                </div>
              </label>
            )}

            {modo === "tienda" && arts && (
              <ul className="mt-2 max-h-56 divide-y divide-[var(--border)] overflow-y-auto rounded-lg border border-[var(--border)] text-sm">
                {arts.length === 0 && (
                  <li className="p-3 text-[var(--muted)]">
                    No encontré nada con eso.
                  </li>
                )}
                {arts.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => setElegido(a)}
                      className={`w-full p-2 text-left hover:bg-black/5 ${elegido?.id === a.id ? "bg-black/5 font-bold" : ""}`}
                    >
                      <div>{a.titulo}</div>
                      <div className="text-[11px] text-[var(--muted)]">
                        SKU {a.sku}
                        {!a.publicado && " · no publicado (pausado o sin stock)"}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {vaADecir && (
              <>
                <div className="mt-4 rounded-lg border border-[var(--border)] p-3 text-sm">
                  <div className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                    Va a decir
                  </div>
                  <div className="mt-0.5 font-medium">{vaADecir.titulo}</div>
                  <div className="text-xs text-[var(--muted)]">
                    SKU {vaADecir.sku}
                  </div>
                </div>

                <label className="mt-4 block">
                  <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                    Precio por unidad
                  </span>
                  <input
                    value={precio}
                    onChange={(e) => setPrecio(e.target.value)}
                    inputMode="numeric"
                    className="mt-1 w-full rounded-lg border border-[var(--border)] px-3 py-2 text-sm"
                  />
                  <span className="mt-1 block text-[11px] text-[var(--muted)]">
                    Viene con el que pagó el cliente ({pesos(item.price)}).
                    Dejalo así salvo que haga falta.
                  </span>
                </label>

                {otroPrecio && (
                  <p className="mt-3 flex gap-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      Con este precio el total del pedido pasa de{" "}
                      <strong>{pesos(total)}</strong> a{" "}
                      <strong>{pesos(totalNuevo)}</strong> y deja de coincidir
                      con lo que se cobró. No se cobra ni se devuelve nada:
                      queda anotado.
                    </span>
                  </p>
                )}
              </>
            )}

            {error && (
              <p className="mt-3 text-sm text-[var(--brand-red)]">{error}</p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={cerrar}
                className="rounded-full px-4 py-2 text-sm font-bold text-[var(--muted)] hover:text-foreground"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!vaADecir || guardando}
                onClick={() => {
                  if (!vaADecir) return;
                  setError(null);
                  const nuevo =
                    modo === "tienda" && elegido
                      ? { productId: elegido.id }
                      : { titulo: manoTitulo, sku: manoSku };
                  startGuardar(async () => {
                    const r = await cambiarArticuloPedido(
                      orderId,
                      item.id,
                      nuevo,
                      precioNum,
                    );
                    if (r.error) setError(r.error);
                    else location.reload();
                  });
                }}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-black)] px-5 py-2 text-sm font-bold text-white disabled:opacity-60"
              >
                {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
                Guardar el cambio
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

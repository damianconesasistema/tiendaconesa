"use client";

import { useActionState, useEffect, useState, useRef, useTransition } from "react";
import Link from "next/link";
import { Check, AlertCircle, Sparkles, Loader2, Globe, ArrowLeft } from "lucide-react";
import { Ayuda } from "@/components/admin/Ayuda";
import { precioVitrina } from "@/lib/precios";
import { formatPrice } from "@/lib/order";
import { descripcionDeFV } from "@/app/admin/productos/fotos-fv/actions";
import { MARCAS_BASE, porNombre, type Marca } from "@/lib/marcas";
import { SHIPPING_TYPES, parseShipping } from "@/lib/shipping";
import { redactarDescripcionIA } from "@/app/admin/productos/actions";
import { subrubrosDe } from "@/lib/subrubros";
import { alfabetico, OPCION_NUEVO, SIN_EXTRAS, todosLosRubros, type RubrosExtra } from "@/lib/rubros";
import { useRubrosAMano } from "@/components/admin/useRubrosAMano";
import { preguntar } from "@/components/admin/ventana";

type Product = {
  itemId: string;
  sku: string | null;
  title: string;
  description: string | null;
  category: string;
  subcategory: string | null;
  brand: string | null;
  price: number;
  salePrice: number | null;
  stock: number;
  active: boolean;
  featured: boolean;
  memo: string | null;
  shippingType: string | null;
  codigoFabricante?: string | null;
};

type State = { ok?: true } | { error: string } | null;


export function ProductForm({
  volver,
  rubrosExtra = SIN_EXTRAS,
  product,
  action,
  iaDisponible = false,
  marcas = MARCAS_BASE,
  mercadoLibre = false,
  recargoUnPago = 0,
}: {
  /** El recargo de Mercado Pago en 1 pago (%): de ahi sale la Lista 2. */
  recargoUnPago?: number;
  /** Los rubros y subrubros agregados a mano. */
  rubrosExtra?: RubrosExtra;
  /** A donde vuelve "Volver a productos" (con los filtros de la lista). */
  volver?: string;
  product: Product;
  marcas?: readonly Marca[];
  action: (prev: unknown, fd: FormData) => Promise<State>;
  // true solo si GEMINI_API_KEY esta cargada en el server
  iaDisponible?: boolean;
  /** MercadoLibre conectado: cualquier marca se puede buscar en su catalogo. */
  mercadoLibre?: boolean;
}) {
  // Precio por transferencia y Lista 2, conectados (Damian, 19/11/2026: "el
  // precio que mostras ahi es el precio de LISTA 2?" / "poneme precio con
  // transferencia y lista 2"). Se guarda el de transferencia; la Lista 2 es
  // ese mas el recargo de 1 pago (src/lib/precios.ts). Escribiendo uno, el
  // otro se calcula: asi se puede cargar directo la Lista 2 de GBP.
  const factor = 1 + Math.max(0, recargoUnPago) / 100;
  const [precioTransf, setPrecioTransf] = useState(String(product.price ?? ""));
  const [lista2, setLista2] = useState(product.price ? String(precioVitrina(product.price, recargoUnPago)) : "");
  const [oferta, setOferta] = useState(product.salePrice != null ? String(product.salePrice) : "");
  const [state, formAction, isPending] = useActionState<State, FormData>(
    action as (prev: State, fd: FormData) => Promise<State>,
    null,
  );

  // --- Borrador local mientras se edita ---
  //
  // La ficha es larga y se carga a mano. Si la pagina se recarga en el
  // medio (subir fotos con la IA de fondo come bastante memoria, un toque
  // sin querer, una caida), todo lo escrito y no guardado se pierde y hay
  // que empezar de cero. Se guarda una copia en el navegador, solo en esta
  // pestaña, y se borra al guardar de verdad.
  //
  // Las casillas de envio comparten el name (shippingType), asi que la
  // clave lleva tambien el value para no pisarse entre ellas.
  const CLAVE_BORRADOR = `conesa.borrador.${product.itemId}`;
  const VIDA_BORRADOR = 6 * 60 * 60 * 1000;
  const [borradorRecuperado, setBorradorRecuperado] = useState(false);

  // El rubro elegido, para saber que subrubros ofrecer. El desplegable del
  // rubro sigue siendo libre (lo maneja el borrador); esto solo lo escucha.
  const [rubro, setRubro] = useState(product.category);
  // Los rubros y subrubros, con los agregados a mano y la opcion de sumar
  // uno nuevo desde el mismo desplegable (src/lib/rubros.ts).
  const { extra, pedirRubro, pedirSubrubro, dialogo: dialogoRubro } = useRubrosAMano(rubrosExtra);
  const subrubros = subrubrosDe(rubro, extra);
  const rubrosLista = todosLosRubros(extra);
  if (!rubrosLista.some((r) => r.slug === product.category))
    rubrosLista.push({ slug: product.category, name: product.category });
  // El recien agregado se elige apenas aparece en el desplegable. Se avisa
  // con un "change" de verdad para que lo vea tambien el borrador.
  const nuevoPendiente = useRef<{ campo: "category" | "subcategory"; valor: string } | null>(null);
  useEffect(() => {
    const p = nuevoPendiente.current;
    if (!p) return;
    nuevoPendiente.current = null;
    const sel = formRef.current?.elements.namedItem(p.campo);
    if (sel instanceof HTMLSelectElement) {
      sel.value = p.valor;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, [extra]);
  // Si el borrador traia otro rubro, su subrubro se repone recien cuando el
  // desplegable ya tiene las opciones de ese rubro.
  const subrubroPendiente = useRef<string | null>(null);
  useEffect(() => {
    const valor = subrubroPendiente.current;
    if (valor === null) return;
    subrubroPendiente.current = null;
    const sel = formRef.current?.elements.namedItem("subcategory");
    if (sel instanceof HTMLSelectElement) sel.value = valor;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rubro]);

  function claveDe(campo: HTMLInputElement) {
    return campo.type === "checkbox" ? `${campo.name}::${campo.value}` : campo.name;
  }

  function camposDelForm(form: HTMLFormElement) {
    return Array.from(form.elements).filter((el): el is HTMLInputElement => {
      const campo = el as HTMLInputElement;
      return (
        !!campo.name &&
        campo.type !== "hidden" &&
        campo.type !== "file" &&
        campo.type !== "submit" &&
        campo.type !== "button"
      );
    });
  }

  function guardarBorrador() {
    const form = formRef.current;
    if (!form) return;
    const datos: Record<string, string | boolean> = {};
    for (const campo of camposDelForm(form))
      datos[claveDe(campo)] =
        campo.type === "checkbox" ? campo.checked : campo.value;
    try {
      sessionStorage.setItem(
        CLAVE_BORRADOR,
        JSON.stringify({ en: Date.now(), datos }),
      );
    } catch {}
  }

  function descartarBorrador() {
    try {
      sessionStorage.removeItem(CLAVE_BORRADOR);
    } catch {}
    setBorradorRecuperado(false);
  }

  // Al montar: si quedo un borrador, se repone sobre los campos.
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    let guardado: string | null = null;
    try {
      guardado = sessionStorage.getItem(CLAVE_BORRADOR);
    } catch {}
    if (!guardado) return;
    try {
      const { en, datos } = JSON.parse(guardado) as {
        en: number;
        datos: Record<string, string | boolean>;
      };
      // Un borrador de ayer confunde mas de lo que ayuda.
      if (Date.now() - en > VIDA_BORRADOR) {
        sessionStorage.removeItem(CLAVE_BORRADOR);
        return;
      }
      let cambio = false;
      for (const campo of camposDelForm(form)) {
        const valor = datos[claveDe(campo)];
        if (valor === undefined) continue;
        if (typeof valor === "boolean") {
          if (campo.checked !== valor) {
            campo.checked = valor;
            cambio = true;
          }
        } else if (campo.value !== valor) {
          // Los precios los maneja React (estan conectados con la Lista 2):
          // se escriben por el "setter" del navegador y se avisa con un
          // "input", asi corre su onChange y se recalcula la otra.
          if (campo instanceof HTMLInputElement && (campo.name === "price" || campo.name === "salePrice")) {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(campo, valor);
            campo.dispatchEvent(new Event("input", { bubbles: true }));
          } else campo.value = valor;
          cambio = true;
        }
      }
      // El rubro se repuso tocando el desplegable por fuera de React: hay que
      // avisarle, para que el subrubro muestre las opciones de ese rubro.
      const cat = form.elements.namedItem("category");
      if (cat instanceof HTMLSelectElement && cat.value !== product.category) {
        const sub = datos["subcategory"];
        subrubroPendiente.current = typeof sub === "string" ? sub : "";
        setRubro(cat.value);
      }
      if (cambio) setBorradorRecuperado(true);
      else sessionStorage.removeItem(CLAVE_BORRADOR);
    } catch {}
    // Solo al montar: despues lo maneja el onChange del form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Guardado de verdad: el borrador ya no hace falta.
  useEffect(() => {
    if (state && "ok" in state && state.ok) descartarBorrador();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // --- Descripcion con IA ---
  const formRef = useRef<HTMLFormElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);
  const [iaPending, startIA] = useTransition();
  const [iaError, setIaError] = useState<string | null>(null);
  const [iaFuentes, setIaFuentes] = useState<string[] | null>(null);
  const [iaSinBusqueda, setIaSinBusqueda] = useState(false);

  // --- "Buscar en la web" ---
  // Para cualquier marca. Damian, 16/11/2026: decia "Traer de FV" y "ojo con
  // eso porque hay muchas marcas, ponele buscar en la web".
  // - Si el articulo es FV, primero la ficha OFICIAL de fvsa.com: es la del
  //   fabricante para ese codigo, no una redaccion.
  // - Si FV no lo tiene (la jabonera Gran Gala 0172/42 ya no esta en su
  //   pagina) o es otra marca, busca en internet con la IA, como el boton
  //   "Escribir con IA".
  // Como la IA: pone el texto en el cuadro y NO guarda; se revisa y se guarda
  // con el boton de siempre.
  const [webPending, startWeb] = useTransition();
  const [webMsg, setWebMsg] = useState<{ ok: boolean; texto: string } | null>(null);
  // La marca con su pagina web cargada (Marcas): de ahi se busca primero.
  const fabricanteDe = (id: string | null | undefined) =>
    (id && marcas.find((m) => m.id === id && (m.web || mercadoLibre))?.name) || null;
  const puedeBuscarEnLaWeb = iaDisponible || fabricanteDe(product.brand) !== null;

  // La descripcion que trajo "Traer desde un link" (ProductImageUpload, a la
  // izquierda): va al cuadro como la de "Buscar en la web", sin guardar. Si ya
  // habia texto escrito, se pregunta antes de pisarlo.
  useEffect(() => {
    async function recibir(e: Event) {
      const d = (e as CustomEvent<{ itemId: string; texto: string }>).detail;
      if (!d || d.itemId !== product.itemId || !descRef.current) return;
      const actual = descRef.current.value.trim();
      if (
        actual &&
        !(await preguntar(
          "Reemplazar la descripción",
          "Este producto ya tiene descripción.\n\n¿La reemplazo por la del link? (Recién se guarda cuando apretás Guardar.)",
          "Reemplazar",
        ))
      )
        return;
      if (!descRef.current) return;
      descRef.current.value = d.texto;
      guardarBorrador();
      setWebMsg({ ok: true, texto: "Descripción traída del link. Revisala y apretá Guardar." });
    }
    window.addEventListener("conesa:descripcion-de-link", recibir);
    return () => window.removeEventListener("conesa:descripcion-de-link", recibir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product.itemId]);

  async function buscarEnLaWeb() {
    const actual = descRef.current?.value.trim();
    if (actual) {
      const ok = await preguntar(
        "Reemplazar la descripción",
        "Este producto ya tiene descripción.\n\n" +
          "Si seguís, se reemplaza por la que encuentre en la web y lo que está escrito se pierde (recién cuando apretás Guardar).",
        "Reemplazar igual",
      );
      if (!ok) return;
    }
    setWebMsg(null);
    setIaError(null);
    setIaFuentes(null);
    setIaSinBusqueda(false);
    const fd = new FormData(formRef.current!);
    const titulo = String(fd.get("title") || "");
    const categoria = String(fd.get("category") || "otros");
    const marca = String(fd.get("brand") || "");
    startWeb(async () => {
      try {
        let noEstaEnFV = false;
        // Primero la pagina oficial de la marca, si la tiene cargada en
        // Marcas (FV, Piazza o cualquier otra; src/lib/web-de-marca.ts).
        let fabricante = fabricanteDe(marca);
        if (fabricante) {
          const r = await descripcionDeFV(product.itemId);
          if (r.ok && descRef.current) {
            descRef.current.value = r.texto;
            setWebMsg({
              ok: true,
              texto: `Sacada de la página oficial de ${r.fabricante}. Revisala y apretá Guardar.`,
            });
            return;
          }
          if (!r.ok && r.fabricante) fabricante = r.fabricante;
          noEstaEnFV = true;
        }
        if (!iaDisponible) {
          setWebMsg({
            ok: false,
            texto: noEstaEnFV
              ? `No está en la página de ${fabricante}, y la búsqueda en internet no está configurada.`
              : "La búsqueda en internet no está configurada.",
          });
          return;
        }
        const r = await redactarDescripcionIA(titulo, categoria);
        if (r.ok && r.texto && descRef.current) {
          descRef.current.value = r.texto;
          setIaFuentes(r.fuentes?.length ? r.fuentes : null);
          setIaSinBusqueda(r.conBusqueda === false);
          setWebMsg({
            ok: true,
            texto: noEstaEnFV
              ? `No estaba en la página de ${fabricante}: la busqué en el resto de internet. Revisala y apretá Guardar.`
              : "Buscada en internet. Revisala y apretá Guardar.",
          });
        } else {
          setWebMsg({ ok: false, texto: r.error ?? "No se encontró nada en la web." });
        }
      } catch (e) {
        setWebMsg({ ok: false, texto: `Falló la búsqueda: ${(e as Error).message}` });
      }
    });
  }

  async function escribirConIA() {
    // Si ya hay texto escrito a mano, preguntamos antes de pisarlo.
    const actual = descRef.current?.value.trim();
    if (actual) {
      const ok = await preguntar(
        "Reemplazar la descripción",
        "Este producto ya tiene descripción.\n\nSi seguís, la IA la reemplaza por completo y lo que está escrito se pierde.",
        "Reemplazar igual",
      );
      if (!ok) return;
    }
    setIaError(null);
    setIaFuentes(null);
    setIaSinBusqueda(false);
    const fd = new FormData(formRef.current!);
    const titulo = String(fd.get("title") || "");
    const categoria = String(fd.get("category") || "otros");
    startIA(async () => {
      try {
        const r = await redactarDescripcionIA(titulo, categoria);
        if (r.ok && r.texto && descRef.current) {
          descRef.current.value = r.texto;
          setIaFuentes(r.fuentes?.length ? r.fuentes : null);
          setIaSinBusqueda(r.conBusqueda === false);
        } else {
          setIaError(r.error ?? "No se pudo generar la descripción");
        }
      } catch (e) {
        setIaError(`Falló la consulta: ${(e as Error).message}`);
      }
    });
  }

  // Se manda a mano y NO con <form action={...}>. Con action, React vuelve
  // el formulario a como estaba al abrir la pantalla apenas termina de
  // guardar: los cuadros de texto se actualizan solos, pero los
  // desplegables (rubro, subrubro, marca) volvian al valor viejo. Lo
  // elegido SI se guardaba, pero la pantalla mostraba lo de antes, y el
  // siguiente "Guardar" volvia a mandar lo viejo y lo pisaba. Damian,
  // 16/11/2026: "cuando guardo, la categoria, el subrubro y la marca se
  // resetea". Asi lo que queda en pantalla es lo que se guardo.
  const [, startGuardar] = useTransition();
  function enviar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startGuardar(() => formAction(fd));
  }

  return (
    <form
      ref={formRef}
      onSubmit={enviar}
      onChange={guardarBorrador}
      className="mt-6 space-y-5"
    >
      {dialogoRubro}
      <input type="hidden" name="itemId" value={product.itemId} />

      {/* Guardar tambien arriba. La ficha es larga y con la descripcion
          cargada el boton de abajo queda a varias pantallas de scroll.
          Es el mismo submit del form, asi que comparten el pendiente.

          Sin sticky a proposito: el <body> del sitio tiene su propio
          scroll y ahi position:sticky no agarra. */}
      {borradorRecuperado && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            Recuperamos lo que estabas editando y todavía no habías guardado.
            Revisalo y apretá Guardar cambios.
          </span>
          <button
            type="button"
            onClick={() => {
              descartarBorrador();
              window.location.reload();
            }}
            className="shrink-0 font-bold underline hover:no-underline"
          >
            Descartar y volver a lo guardado
          </button>
        </div>
      )}

      <div className="flex items-center justify-end gap-3 border-b border-[var(--border)] pb-4">
        {state && "ok" in state && state.ok && (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-green-700">
            <Check className="h-3.5 w-3.5" />
            Guardado
          </span>
        )}
        <button
          type="submit"
          disabled={isPending}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--brand-red)] px-5 py-2.5 font-display text-xs font-bold uppercase tracking-wider text-white transition-all hover:bg-[var(--brand-red-hover)] disabled:opacity-50"
        >
          {isPending ? "Guardando…" : "Guardar cambios"}
        </button>
      </div>

      <div className="grid gap-5 sm:grid-cols-[2fr_1fr]">
        <div>
          <Label ayuda="El nombre que ve el cliente y el que busca Google. Rubro, marca, línea y código: así lo encuentran.">Título</Label>
          <input
            name="title"
            defaultValue={product.title}
            required
            className="input uppercase"
          />
        </div>
        <div>
          <Label ayuda="El código con el que ustedes identifican el artículo (el de GBP). No lo ve el cliente como título, pero sirve para buscarlo.">SKU interno (opcional)</Label>
          <input
            name="sku"
            defaultValue={product.sku ?? ""}
            placeholder="Ej: GRI-001"
            className="input"
          />
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-[1fr_2fr]">
        <div>
          <Label ayuda="El código con que la marca nombra el producto (por ejemplo 0207/B1). Con este se buscan la foto y la ficha en la página de la marca.">Código de fabricante</Label>
          <input
            name="codigoFabricante"
            defaultValue={product.codigoFabricante ?? ""}
            placeholder="Ej: AGAR0IMP 13"
            maxLength={40}
            className="input"
          />
        </div>
        <p className="self-end pb-2 text-[11px] text-[var(--muted)]">
          El código con que la marca nombra al producto. Con este se lo busca
          en su página (&quot;Traer fotos desde la web de la marca&quot;): si
          trajo otro producto, corregí el código, guardá y buscá de nuevo. Se
          completa solo cuando lo encuentra.
        </p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <Label ayuda="El rubro donde aparece en la tienda.">Categoría</Label>
          <select
            name="category"
            defaultValue={product.category}
            onChange={(e) => {
              const sel = e.currentTarget;
              if (sel.value !== OPCION_NUEVO) return setRubro(sel.value);
              sel.value = rubro;
              void pedirRubro((slug) => (nuevoPendiente.current = { campo: "category", valor: slug }));
            }}
            className="input"
          >
            {rubrosLista.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}
              </option>
            ))}
            <option value={OPCION_NUEVO}>+ Agregar rubro nuevo…</option>
          </select>
          {/* Cambia con el rubro: "Lavatorio" es de Grifería, no de
              Sanitarios. Al cambiar de rubro arranca vacio. Sin subrubros
              queda deshabilitado, y un campo deshabilitado no se manda: el
              articulo queda sin subrubro. */}
          <div className="mt-3">
            <Label ayuda="La parte del rubro (por ejemplo Lavatorio dentro de Grifería). Arma los filtros de la tienda.">Subrubro</Label>
            <select
              key={rubro}
              name="subcategory"
              defaultValue={rubro === product.category ? (product.subcategory ?? "") : ""}
              onChange={(e) => {
                const sel = e.currentTarget;
                if (sel.value !== OPCION_NUEVO) return;
                sel.value = "";
                void pedirSubrubro(rubro, (slug) => (nuevoPendiente.current = { campo: "subcategory", valor: slug }));
              }}
              className="input"
            >
              <option value="">
                {subrubros.length === 0 ? "Este rubro no tiene subrubros" : "Sin subrubro"}
              </option>
              {alfabetico(subrubros).map((s) => (
                <option key={s.slug} value={s.slug}>
                  {s.name}
                </option>
              ))}
              <option value={OPCION_NUEVO}>+ Agregar subrubro nuevo…</option>
            </select>
          </div>
        </div>
        <div>
          <Label ayuda="La marca del producto. Con ella aparece al filtrar por marca en la tienda.">Marca</Label>
          <select name="brand" defaultValue={product.brand ?? ""} className="input">
            <option value="">— Sin marca —</option>
            {porNombre(marcas).map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            Con la marca cargada el producto aparece al filtrar por esa marca en
            la tienda.
          </p>
        </div>
        <div>
          <Label ayuda="Cómo lo puede recibir el cliente: retiro en el local, envío a domicilio o los dos.">Tipo de envío (podés elegir más de uno)</Label>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {SHIPPING_TYPES.map((s) => {
              const checked = parseShipping(product.shippingType).includes(
                s.id,
              );
              return (
                <label
                  key={s.id}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--border)] bg-white px-3 py-2 text-sm hover:border-[var(--brand-red)]/40 has-[:checked]:border-[var(--brand-red)] has-[:checked]:bg-[var(--brand-red)]/5"
                >
                  <input
                    type="checkbox"
                    name="shippingType"
                    value={s.id}
                    defaultChecked={checked}
                    className="h-4 w-4 accent-[var(--brand-red)]"
                  />
                  {s.label}
                </label>
              );
            })}
          </div>
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Label alineado ayuda="El precio NORMAL por transferencia: es el que se guarda. Si cargás una oferta, este sale TACHADO en la tienda.">
            Precio con transferencia
          </Label>
          <input
            name="price"
            type="number"
            min="0"
            step="1"
            value={precioTransf}
            onChange={(e) => {
              setPrecioTransf(e.target.value);
              const n = Number(e.target.value);
              setLista2(e.target.value && n > 0 ? String(precioVitrina(n, recargoUnPago)) : "");
            }}
            required
            className="input"
          />
        </div>
        <div>
          <Label
            alineado
            ayuda={`Lo que paga el cliente con tarjeta en 1 pago: el de transferencia más el recargo de Mercado Pago (${recargoUnPago.toLocaleString("es-AR")}%). Tiene que dar igual que la Lista 2 de GBP. Si escribís acá, el de transferencia se calcula solo.`}
          >
            Lista 2 · 1 pago
          </Label>
          <input
            type="number"
            min="0"
            step="1"
            value={lista2}
            onChange={(e) => {
              setLista2(e.target.value);
              const n = Number(e.target.value);
              setPrecioTransf(e.target.value && n > 0 ? String(Math.round(n / factor)) : "");
            }}
            className="input"
          />
          <p className="mt-1 text-[11px] text-[var(--muted)]">Con tarjeta en 1 pago. Se calcula con el de transferencia.</p>
        </div>
        <div>
          <Label alineado ayuda="El precio REBAJADO, por transferencia: lo que paga el cliente. Tiene que ser MENOR que el precio. Vacío = sin oferta.">Precio oferta (opcional)</Label>
          <input
            name="salePrice"
            type="number"
            min="0"
            step="1"
            value={oferta}
            onChange={(e) => setOferta(e.target.value)}
            placeholder="Vacío = sin oferta"
            className="input"
          />
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            {oferta && Number(oferta) > 0
              ? `Con tarjeta en 1 pago: ${formatPrice(precioVitrina(Number(oferta), recargoUnPago))}. Menor que el precio: el precio sale tachado.`
              : "Menor que el precio. El precio sale tachado y este al lado."}
          </p>
        </div>
        <div>
          <Label alineado ayuda="Las unidades que hay. En 0 el producto se pausa solo.">Stock</Label>
          <input
            name="stock"
            type="number"
            min="0"
            step="1"
            defaultValue={product.stock}
            required
            className="input"
          />
        </div>
      </div>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label ayuda="El texto de la ficha que lee el cliente (y Google). Medidas, materiales, qué incluye.">Descripción (opcional)</Label>
          <div className="flex flex-wrap items-center gap-2">
          {puedeBuscarEnLaWeb && (
            <button
              type="button"
              onClick={buscarEnLaWeb}
              disabled={webPending || iaPending}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--brand-red)]/40 bg-white px-3 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[var(--brand-red)] transition-colors hover:bg-[var(--brand-red)] hover:text-white disabled:opacity-50"
            >
              {webPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Globe className="h-3.5 w-3.5" />
              )}
              {webPending ? "Buscando en la web…" : "Buscar en la web"}
            </button>
          )}
          {iaDisponible && (
            <button
              type="button"
              onClick={escribirConIA}
              disabled={iaPending}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--brand-red)]/40 bg-[var(--brand-red)]/5 px-3 py-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-[var(--brand-red)] transition-colors hover:bg-[var(--brand-red)] hover:text-white disabled:opacity-50"
            >
              {iaPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {iaPending ? "Buscando en internet…" : "Escribir con IA"}
            </button>
          )}
          </div>
        </div>
        <textarea
          ref={descRef}
          name="description"
          defaultValue={product.description || ""}
          rows={16}
          placeholder="Marca, medidas, color, incluye, etc."
          className="input resize-y leading-relaxed"
        />
        {webMsg && (
          <p
            className={`mt-1 inline-flex items-start gap-1.5 text-[11px] font-bold ${
              webMsg.ok ? "text-emerald-700" : "text-red-500"
            }`}
          >
            {webMsg.ok ? (
              <Check className="mt-0.5 h-3 w-3 shrink-0" />
            ) : (
              <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
            )}
            {webMsg.texto}
          </p>
        )}
        {iaError && (
          <p className="mt-1 inline-flex items-start gap-1.5 text-[11px] font-bold text-red-500">
            <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
            {iaError}
          </p>
        )}
        {iaSinBusqueda && (
          <p className="mt-1 inline-flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
            <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
            <span>
              <strong>Esto se escribió SIN buscar en internet</strong> (se agotó
              el cupo de búsqueda de Google). Está hecho solo a partir del
              título, así que revisá bien medidas y características antes de
              guardar.
            </span>
          </p>
        )}
        {iaFuentes && (
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            <strong>Revisá el texto antes de guardar.</strong> La IA se basó en:{" "}
            {iaFuentes.join(" · ")}
          </p>
        )}
        <p className="mt-1 text-[11px] text-[var(--muted)]">
          Podés agrandar el campo arrastrando la esquina de abajo a la derecha.
        </p>
      </div>

      <div>
        <Label>Ayuda memoria (privada)</Label>
        <textarea
          name="memo"
          defaultValue={product.memo || ""}
          rows={3}
          placeholder="Proveedor, cotización, último remito, dónde está guardado, etc. Solo lo ve el admin."
          className="input resize-none"
        />
        <p className="mt-1 text-[11px] text-[var(--muted)]">
          No se publica. Es para que recuerdes información del artículo.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Toggle
          name="active"
          label="Producto activo"
          desc="Aparece en el catálogo público. Sin stock queda pausado: cargale stock para publicarlo."
          defaultChecked={product.active}
        />
        <Toggle
          name="featured"
          label="Destacado"
          desc="Aparece en la home"
          defaultChecked={product.featured}
        />
      </div>

      {/* Feedback */}
      {state && "error" in state && (
        <div className="flex items-start gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {state.error}
        </div>
      )}
      {state && "ok" in state && state.ok && (
        <div className="flex items-start gap-2 rounded-lg bg-green-50 p-3 text-sm text-green-700">
          <Check className="mt-0.5 h-4 w-4 shrink-0" />
          Cambios guardados.
        </div>
      )}

      <div className="flex items-center gap-3 border-t border-[var(--border)] pt-5">
        <button
          type="submit"
          disabled={isPending}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-[var(--brand-red)] px-6 py-3 font-display text-sm font-bold uppercase tracking-wider text-white transition-all hover:bg-[var(--brand-red-hover)] disabled:opacity-50"
        >
          {isPending ? "Guardando…" : "Guardar cambios"}
        </button>
      </div>

      {/* El mismo de arriba, para no tener que subir toda la ficha despues de
          guardar (Damian, 17/11/2026). */}
      {volver && (
        <Link
          href={volver}
          className="inline-flex items-center gap-2 text-sm font-medium text-[var(--muted)] hover:text-[var(--brand-red)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Volver a productos
        </Link>
      )}

      <style>{`
        .input {
          display: block;
          width: 100%;
          height: 2.75rem;
          padding: 0 .75rem;
          border: 1px solid var(--border);
          border-radius: .75rem;
          background: #fff;
          font-size: .875rem;
          color: var(--foreground);
          outline: none;
        }
        .input:focus {
          border-color: var(--brand-red);
          box-shadow: 0 0 0 3px rgb(230 48 32 / .18);
        }
        textarea.input {
          height: auto;
          padding: .625rem .75rem;
        }
      `}</style>
    </form>
  );
}

/** `alineado`: el titulo ocupa siempre dos renglones y apoyado abajo, asi las
 *  cajas de una misma fila quedan a la misma altura aunque un titulo sea
 *  largo y otro corto (Damian, 20/11/2026, con Precio con transferencia /
 *  Lista 2 / Oferta / Stock: "alineame eso"). */
function Label({ children, ayuda, alineado = false }: { children: React.ReactNode; ayuda?: string; alineado?: boolean }) {
  return (
    <label
      className={`mb-1.5 flex gap-1 font-display text-xs font-bold uppercase tracking-wider text-[var(--muted)] ${
        alineado ? "min-h-8 items-end" : "items-center"
      }`}
    >
      {children}
      {ayuda && <Ayuda texto={ayuda} />}
    </label>
  );
}

function Toggle({
  name,
  label,
  desc,
  defaultChecked,
}: {
  name: string;
  label: string;
  desc: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--border)] bg-white p-3 hover:border-[var(--brand-red)]/40">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="mt-0.5 h-4 w-4 accent-[var(--brand-red)]"
      />
      <div>
        <div className="font-display text-sm font-bold">{label}</div>
        <div className="text-xs text-[var(--muted)]">{desc}</div>
      </div>
    </label>
  );
}

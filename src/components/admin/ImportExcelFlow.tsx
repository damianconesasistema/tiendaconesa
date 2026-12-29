"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  Upload,
  FileSpreadsheet,
  AlertCircle,
  Check,
  Loader2,
  Download,
  Plus,
  RefreshCw,
  Image as ImageIcon,
  AlertTriangle,
  Tag,
  Boxes,
  SkipForward,
  Wallet,
  CreditCard,
} from "lucide-react";
import {
  previewExcel,
  importExcel,
  type ParsedRow,
  type ParseResult,
  type ImportResult,
  type ModoImport,
  type PrecioDelArchivo,
} from "@/app/admin/productos/importar/actions";
import type { ComboCalculado } from "@/lib/combos";
import { formatPrice } from "@/lib/order";
import { avisar } from "@/components/admin/ventana";

export function ImportExcelFlow({ dctoContado }: { dctoContado: number }) {
  const [stage, setStage] = useState<"upload" | "preview" | "done">("upload");
  const [parse, setParse] = useState<ParseResult | null>(null);
  const [importResult, setImportResult] = useState<ImportResult | null>(null);
  const [downloadImages, setDownloadImages] = useState(true);
  // Que se vino a cambiar. Se elige ANTES de subir el archivo porque de eso
  // depende que columnas son obligatorias: una lista de precios no trae
  // stock y antes el archivo se rechazaba entero por eso.
  const [modo, setModo] = useState<ModoImport>("ambos");
  // Dar de alta lo que el archivo traiga y la tienda no tenga. En la carga
  // completa es lo esperado; en una lista de precios, un codigo que no esta
  // casi siempre es algo que no vendemos.
  const [altas, setAltas] = useState(true);
  // Si la columna del archivo es el precio de contado o el de 1 pago. La
  // tienda guarda el de contado; si el archivo trae el de 1 pago hay que
  // sacarle el recargo antes de guardarlo.
  const [precioEs, setPrecioEs] = useState<PrecioDelArchivo>("unpago");
  // Recalcular los combos con las piezas del archivo, y con que descuento.
  // El archivo se guarda para poder rehacer la cuenta con otro porcentaje
  // sin tener que volver a subirlo.
  const [recalcCombos, setRecalcCombos] = useState(true);
  // El stock de los combos con el de sus piezas (y pausar los incompletos).
  const [stockCombos, setStockCombos] = useState(true);
  const [descuento, setDescuento] = useState<string>("");
  // La rebaja por llevarse el combo armado. Es OTRA cosa que la de la
  // lista: esta es la unica que le deja precio tachado al combo.
  const [descCombo, setDescCombo] = useState<string>("");
  // El descuento que se quiere MOSTRAR. No baja el precio: infla el
  // tachado hasta que la cuenta de ese numero. Es cartel, no rebaja.
  const [mostrarDcto, setMostrarDcto] = useState<string>("");
  const [archivo, setArchivo] = useState<File | null>(null);
  // V.0.11.295: los precios pueden venir de Punto en vez de un archivo.
  const [fuente, setFuente] = useState<"archivo" | "punto">("archivo");
  // V.0.11.296: y se actualizan solos (src/lib/tienda-sync-punto.ts).
  const [sync, setSync] = useState<EstadoSync | null>(null);
  const [syncCorriendo, setSyncCorriendo] = useState(false);
  useEffect(() => {
    fetch("/api/admin/precios-punto", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (d && !d.error) setSync(d); })
      .catch(() => {});
  }, []);
  async function accionSync(accion: "ahora" | "pausar" | "activar") {
    setSyncCorriendo(true);
    try {
      const r = await fetch("/api/admin/precios-punto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion }),
      });
      const d = await r.json().catch(() => null);
      if (d && !d.error) setSync((x) => ({ cadaMin: x?.cadaMin ?? 15, activo: d.activo ?? x?.activo ?? true, ultimo: d.ultimo ?? x?.ultimo ?? null }));
      else void avisar("No se pudo", (d && d.error) || "Probá de nuevo.");
    } finally {
      setSyncCorriendo(false);
    }
  }
  const [filename, setFilename] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();

  function handleFile(
    file: File,
    descPct?: number,
    descComboPct?: number,
    mostrarPct?: number,
  ) {
    setFilename(file.name);
    setArchivo(file);
    setFuente("archivo");
    startTransition(async () => {
      const fd = new FormData();
      fd.append("file", file);
      const r = await previewExcel(
        fd,
        modo,
        precioEs,
        descPct,
        descComboPct,
        mostrarPct,
      );
      setParse(r);
      if (r.ok) {
        setStage("preview");
        if (r.descuentoLista !== undefined)
          setDescuento(String(r.descuentoLista));
        if (r.descuentoCombo !== undefined)
          setDescCombo(String(r.descuentoCombo));
        if (r.mostrarDcto !== undefined) setMostrarDcto(String(r.mostrarDcto));
      }
    });
  }

  // V.0.11.295: los precios de Punto. Damian: "los productos de la pagina web
  // tienen que estar conectados con el sistema punto y tomar la lista 2 que es
  // la de 1 pago". Solo precios de 1 pago; pisa ofertas y candado.
  function traerDePunto(descComboPct?: number, mostrarPct?: number) {
    setFilename("Precios de Punto (Lista 2, 1 pago)");
    setArchivo(null);
    setFuente("punto");
    setModo("precios");
    setAltas(false);
    setPrecioEs("unpago");
    startTransition(async () => {
      const fd = new FormData();
      fd.append("fuente", "punto");
      const r = await previewExcel(fd, "precios", "unpago", undefined, descComboPct, mostrarPct);
      setParse(r);
      if (r.ok) {
        setStage("preview");
        if (r.descuentoLista !== undefined) setDescuento(String(r.descuentoLista));
        if (r.descuentoCombo !== undefined) setDescCombo(String(r.descuentoCombo));
        if (r.mostrarDcto !== undefined) setMostrarDcto(String(r.mostrarDcto));
      }
    });
  }

  // Rehace la cuenta sobre el mismo archivo, sin volver a subirlo. Nada se
  // guarda hasta que se aplica.
  const pct = (v: string) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 && n <= 90 ? n : null;
  };
  function recalcular() {
    const lista = pct(descuento);
    const combo = pct(descCombo);
    const mostrar = pct(mostrarDcto);
    if (lista === null || combo === null || mostrar === null) return;
    if (fuente === "punto") {
      traerDePunto(combo, mostrar);
      return;
    }
    if (!archivo) return;
    handleFile(archivo, lista, combo, mostrar);
  }

  function doImport() {
    if (!parse?.rows) return;
    startTransition(async () => {
      const r = await importExcel(parse.rows!, {
        downloadImages: modo === "ambos" && downloadImages,
        modo,
        altas,
        combos: recalcCombos,
        combosStock: stockCombos,
        descuentoLista: Number(descuento) || undefined,
        // El 0 es un valor valido (combo sin rebaja), asi que no se puede
        // usar || : convertiria el 0 en undefined y se guardaria el de antes.
        descuentoCombo: pct(descCombo) ?? undefined,
        mostrarDcto: pct(mostrarDcto) ?? undefined,
        pisarCandado: fuente === "punto",
      });
      setImportResult(r);
      if (r.ok) setStage("done");
    });
  }

  function elegirModo(m: ModoImport) {
    setModo(m);
    setAltas(m === "ambos");
  }

  const tocaPrecios = modo !== "stock";
  const tocaStock = modo !== "precios";
  const queCambia =
    modo === "precios"
      ? "precios"
      : modo === "stock"
        ? "stock"
        : "precios y stock";

  function reset() {
    setStage("upload");
    setParse(null);
    setImportResult(null);
    setFilename(null);
  }

  if (stage === "done" && importResult?.ok) {
    const s = importResult.stats!;
    return (
      <div className="mt-8 rounded-2xl border border-[var(--border)] bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-500 text-white">
          <Check className="h-7 w-7" strokeWidth={2.5} />
        </div>
        <h2 className="mt-5 font-display text-2xl font-black uppercase">
          Importación completa
        </h2>
        <p className="mt-2 text-sm text-[var(--muted)]">{filename}</p>

        <p className="mt-1 text-sm text-[var(--muted)]">
          Se cambiaron {queCambia}
          {parse?.local ? ` en ${parse.local}` : ""}.
        </p>

        <div className="mx-auto mt-8 grid max-w-2xl grid-cols-2 gap-3 text-left sm:grid-cols-4">
          <SummaryBox icon={RefreshCw} label="Actualizados" value={s.updated} color="blue" />
          <SummaryBox icon={Plus} label="Creados" value={s.created} color="green" />
          <SummaryBox
            icon={SkipForward}
            label="No están en la tienda"
            value={s.nuevosOmitidos}
            color="amber"
          />
          <SummaryBox
            icon={AlertCircle}
            label="Filas con error"
            value={s.rowsSkipped}
            color="red"
          />
        </div>

        {/* Lo que quedo afuera, con los codigos a la vista. Un numero solo
            obliga a adivinar cuales fueron; con los codigos se revisa. */}
        {s.bloqueados > 0 && (
          <div className="mx-auto mt-6 max-w-2xl rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-left">
            <div className="font-display text-xs font-black uppercase tracking-wider">
              🔒 {s.bloqueados} con candado: no se tocaron
            </div>
            <p className="mt-2 text-sm">
              Quedaron con el precio que tenían. Es lo que hace el candado: si
              alguno tiene un precio puesto a mano que no querés que la lista
              pise, dejalo bloqueado. Para que entre en la próxima importación,
              sacale el candado desde la lista de productos.
            </p>
          </div>
        )}

        {s.nuevosOmitidos > 0 && (
          <div className="mx-auto mt-6 max-w-2xl rounded-xl border border-amber-200 bg-amber-50 p-4 text-left">
            <div className="font-display text-xs font-black uppercase tracking-wider text-amber-900">
              {s.nuevosOmitidos} códigos del archivo no están en la tienda
            </div>
            <p className="mt-2 text-sm text-amber-900">
              No se tocaron. Si son artículos que querés publicar, volvé a
              importar con la carga completa y tildá “dar de alta”.
            </p>
            {importResult.ejemplos?.nuevos.length ? (
              <p className="mt-2 font-mono text-[11px] text-amber-800">
                {importResult.ejemplos.nuevos.join(" · ")}
                {s.nuevosOmitidos > importResult.ejemplos.nuevos.length && " …"}
              </p>
            ) : null}
          </div>
        )}

        {s.sinCargarEnLocal > 0 && (
          <div className="mx-auto mt-4 max-w-2xl rounded-xl border border-amber-200 bg-amber-50 p-4 text-left">
            <div className="font-display text-xs font-black uppercase tracking-wider text-amber-900">
              {s.sinCargarEnLocal} no los lleva este local
            </div>
            <p className="mt-2 text-sm text-amber-900">
              Están en la tienda pero no cargados acá, así que no tienen precio
              propio de este local. Para que los lleve, cargalos primero.
            </p>
            {importResult.ejemplos?.sinCargar.length ? (
              <p className="mt-2 font-mono text-[11px] text-amber-800">
                {importResult.ejemplos.sinCargar.join(" · ")}
              </p>
            ) : null}
          </div>
        )}

        {(s.combosActualizados > 0 || s.combosIncompletos > 0) && (
          <div className="mx-auto mt-4 max-w-2xl rounded-xl border border-blue-200 bg-blue-50 p-4 text-left">
            <div className="font-display text-xs font-black uppercase tracking-wider text-blue-900">
              {s.combosActualizados} combos recalculados
            </div>
            {s.combosIncompletos > 0 && (
              <p className="mt-2 text-sm text-blue-900">
                Otros {s.combosIncompletos} quedaron como estaban: les falta
                alguna pieza en este archivo. Sumar solo las que vinieron
                daría un precio más barato que el real.
              </p>
            )}
          </div>
        )}

        {((s.combosConStock ?? 0) > 0 || (s.combosPausados ?? 0) > 0) && (
          <div className="mx-auto mt-4 max-w-2xl rounded-xl border border-blue-200 bg-blue-50 p-4 text-left">
            <div className="font-display text-xs font-black uppercase tracking-wider text-blue-900">
              {s.combosConStock} combos con el stock de sus piezas
            </div>
            {(s.combosPausados ?? 0) > 0 && (
              <p className="mt-2 text-sm text-blue-900">
                {s.combosPausados} quedaron pausados porque les falta una pieza
                {importResult.ejemplos?.pausados?.length
                  ? `: ${importResult.ejemplos.pausados.join(" · ")}`
                  : ""}
                . Cuando vuelva la pieza, activalos a mano.
              </p>
            )}
          </div>
        )}

        {(s.imagesDownloaded > 0 || s.imagesFailed > 0) && (
          <p className="mt-4 text-xs text-[var(--muted)]">
            Fotos: {s.imagesDownloaded} bajadas, {s.imagesFailed} fallidas.
          </p>
        )}

        <div className="mt-8 flex items-center justify-center gap-3">
          <Link
            href="/admin/productos"
            className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-red)] px-6 py-3 font-display text-sm font-bold uppercase tracking-wider text-white"
          >
            Ver productos
          </Link>
          <button
            onClick={reset}
            className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-white px-6 py-3 font-display text-sm font-bold uppercase tracking-wider"
          >
            Importar otro
          </button>
        </div>
      </div>
    );
  }

  if (stage === "preview" && parse?.ok && parse.rows) {
    const stats = parse.stats!;
    const rows = parse.rows;
    // Todas las filas, siempre: antes se veian las primeras 10 y el resto
    // quedaba como "+ 11 filas mas (no mostradas)". Damian quiere revisar la
    // lista entera antes de aplicar, sobre todo los "No esta" (16/11/2026).
    const sample = rows;
    const hasErrors = stats.withErrors > 0;

    return (
      <div className="mt-8 space-y-6">
        {/* Que se va a cambiar y en que local, antes que cualquier otra cosa.
            El precio es de cada local: entrar por el panel equivocado es
            cambiarle el precio al otro, y eso no se ve hasta que alguien
            compra. */}
        <div className="rounded-2xl border-2 border-[var(--brand-red)]/30 bg-[var(--brand-red)]/5 p-5">
          <div className="font-display text-sm font-black uppercase tracking-wider">
            Vas a cambiar {queCambia}
            {parse.local ? ` en ${parse.local}` : ""}
          </div>
          {parse.precioEs === "lista2" && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-white/70 p-3 text-sm">
              <span>
                Lista 2 menos <strong>{parse.descuentoLista}%</strong> = precio de
                1 pago. El contado sale {dctoContado}% menos.
              </span>
              <input
                type="number"
                min={0}
                max={90}
                step={0.5}
                value={descuento}
                onChange={(e) => setDescuento(e.target.value)}
                className="w-16 rounded-lg border border-[var(--border)] px-2 py-1 text-right"
              />
              <span>%</span>
              <button
                onClick={recalcular}
                disabled={pending}
                className="rounded-full border border-[var(--border)] px-3 py-1 font-display text-[11px] font-bold uppercase tracking-wider hover:border-[var(--brand-red)] hover:text-[var(--brand-red)] disabled:opacity-50"
              >
                Rehacer cuenta
              </button>
            </div>
          )}
          {parse.precioEs === "unpago" && (
            <p className="mt-2 rounded-lg bg-white/70 p-3 text-sm">
              La <strong>Lista 2</strong> del archivo es el precio de{" "}
              <strong>1 pago</strong> (débito o crédito en una cuota). El contado
              sale {dctoContado}% menos y es el que se guarda; las cuotas las
              calcula MercadoPago sobre ese contado.
            </p>
          )}
          <p className="mt-1 text-sm text-[var(--muted)]">
            {modo === "precios" &&
              "Precio y oferta. El stock, el título y la categoría no se tocan."}
            {modo === "stock" &&
              "Solo las unidades. Los precios no se tocan."}
            {modo === "ambos" &&
              "Precio, oferta, stock y los datos del artículo que traiga el archivo."}
          </p>
        </div>

        <div className="rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--surface)] text-[var(--muted)]">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div>
                <div className="font-display text-sm font-bold">{filename}</div>
                <div className="text-xs text-[var(--muted)]">
                  {stats.total} filas · {stats.valid} válidas
                  {hasErrors && ` · ${stats.withErrors} con errores`}
                </div>
              </div>
            </div>
            <button
              onClick={reset}
              className="text-xs font-semibold text-[var(--muted)] hover:text-[var(--brand-red)]"
            >
              Cambiar archivo
            </button>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <SummaryBox
              icon={RefreshCw}
              label="A actualizar"
              value={stats.toUpdate}
              color="blue"
            />
            <SummaryBox
              icon={Plus}
              label={altas ? "A crear" : "No están"}
              value={stats.toCreate}
              color={altas ? "green" : "amber"}
            />
            {modo === "ambos" ? (
              <SummaryBox
                icon={ImageIcon}
                label="Con foto URL"
                value={stats.withImage}
                color="purple"
              />
            ) : (
              <SummaryBox
                icon={SkipForward}
                label="Sin datos para alta"
                value={stats.sinDatosParaAlta}
                color="purple"
              />
            )}
            <SummaryBox
              icon={AlertTriangle}
              label="Con errores"
              value={stats.withErrors}
              color="amber"
              detalle={motivosDeError(parse.rows)}
            />
          </div>

          {/* Lo que se entendio del archivo del sistema. Va ANTES del boton
              de importar a proposito: si la columna del precio se leyo mal,
              se ve aca y no despues en la tienda. */}
          {parse.delSistema && (
            <div className="mt-6 rounded-xl border border-blue-200 bg-blue-50 p-4">
              <div className="font-display text-xs font-black uppercase tracking-wider text-blue-900">
                {fuente === "punto" ? "Traído de Punto" : "Leído del Excel del sistema"}
              </div>
              <p className="mt-2 text-sm text-blue-900">{parse.delSistema.regla}</p>
              {parse.delSistema.avisos.map((a) => (
                <p key={a} className="mt-2 text-xs text-blue-800">
                  · {a}
                </p>
              ))}
            </div>
          )}

          {tocaPrecios && (stats.suben > 0 || stats.bajan > 0) && (
            <p className="mt-4 text-sm text-[var(--muted)]">
              Cambian de precio: <strong className="text-foreground">{stats.suben}</strong>{" "}
              para arriba y{" "}
              <strong className="text-foreground">{stats.bajan}</strong> para abajo.
            </p>
          )}
          {tocaStock && stats.stockCambia > 0 && (
            <p className="mt-1 text-sm text-[var(--muted)]">
              Cambian de stock:{" "}
              <strong className="text-foreground">{stats.stockCambia}</strong>.
            </p>
          )}
          {stats.enOtroLocal > 0 && (
            <p className="mt-3 text-sm text-amber-700">
              {stats.enOtroLocal} de estos artículos existen en la tienda pero
              este local no los lleva, así que no tienen precio propio acá y no
              se les va a tocar nada. Para que los lleve hay que cargarlos
              primero con la carga completa.
            </p>
          )}
          {stats.sinDatosParaAlta > 0 && (
            <p className="mt-3 text-sm text-amber-700">
              {stats.sinDatosParaAlta} códigos no están en la tienda y el archivo
              no alcanza para darlos de alta (hace falta título y precio). Esos
              quedan afuera y los vas a ver listados al final.
            </p>
          )}
        </div>

        {/* Opciones + confirmar */}
        <div className="rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm">
          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={altas}
              onChange={(e) => setAltas(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[var(--brand-red)]"
            />
            <div className="flex-1">
              <div className="font-display text-sm font-bold">
                Dar de alta los códigos que no estén en la tienda
              </div>
              <div className="mt-0.5 text-xs text-[var(--muted)]">
                Los que se dan de alta entran <strong>pausados</strong>: no
                aparecen en la tienda hasta que los publiques vos.
              </div>
              <div className="mt-0.5 text-xs text-[var(--muted)]">
                Sin esto, lo que el archivo traiga y la tienda no tenga se
                saltea y queda listado al final. Para una lista de precios
                suele ser lo que querés: un código que no está casi siempre es
                un artículo que no vendemos.
              </div>
            </div>
          </label>

          {modo === "ambos" && (
            <label className="mt-4 flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                checked={downloadImages}
                onChange={(e) => setDownloadImages(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[var(--brand-red)]"
              />
              <div className="flex-1">
                <div className="font-display text-sm font-bold">
                  Descargar fotos desde la columna de imagen
                </div>
                <div className="mt-0.5 text-xs text-[var(--muted)]">
                  Para cada producto con URL de imagen, bajamos la foto y la
                  asociamos. Puede tardar varios segundos según cantidad.
                </div>
              </div>
            </label>
          )}

          <div className="mt-6 flex items-center gap-3">
            <button
              onClick={doImport}
              disabled={pending || stats.valid === 0}
              className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-red)] px-6 py-3 font-display text-sm font-bold uppercase tracking-wider text-white transition-transform hover:scale-[1.02] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pending ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Importando…
                </>
              ) : (
                <>
                  <Check className="h-4 w-4" />
                  Cambiar {queCambia} de {stats.valid}
                </>
              )}
            </button>
            {hasErrors && (
              <span className="text-xs text-amber-700">
                Las {stats.withErrors} con errores se omiten.
              </span>
            )}
          </div>
        </div>

        {/* Los combos. No vienen en el archivo: salen de cruzarlo con lo que
            ya esta armado en la tienda, sumando las piezas. Va antes de la
            tabla de filas porque es lo que de verdad se vende. */}
        {parse.combos && parse.combos.length > 0 && (
          <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-6 py-3">
              <div className="font-display text-xs font-black uppercase tracking-wider text-[var(--muted)]">
                Combos que toca esta lista
              </div>
              <div className="flex items-center gap-2">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
                  <input
                    type="checkbox"
                    checked={recalcCombos}
                    onChange={(e) => setRecalcCombos(e.target.checked)}
                    className="h-4 w-4 accent-[var(--brand-red)]"
                  />
                  Recalcular
                </label>
              </div>
            </div>

            {/* La rebaja del combo. Va aca y no en la pantalla de antes
                porque solo se puede decidir mirando esta tabla: cuanto
                queda tachado y cuanto termina pagando el cliente. */}
            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-amber-50 px-6 py-3 text-sm">
              <span className="font-semibold">Rebaja por llevarlo armado:</span>
              <input
                type="number"
                min={0}
                max={90}
                step={0.5}
                value={descCombo}
                placeholder="0"
                onChange={(e) => setDescCombo(e.target.value)}
                className="w-16 rounded-lg border border-[var(--border)] px-2 py-1 text-right"
              />
              <span>%</span>
              <button
                onClick={recalcular}
                disabled={pending}
                className="rounded-full border border-[var(--border)] bg-white px-3 py-1 font-display text-[11px] font-bold uppercase tracking-wider hover:border-[var(--brand-red)] hover:text-[var(--brand-red)] disabled:opacity-50"
              >
                Rehacer cuenta
              </button>
              <span className="text-[var(--muted)]">
                baja el precio de verdad · el tachado es lo que cuestan las
                piezas sueltas
              </span>
            </div>

            {/* El otro numero. Va separado del de arriba a proposito: uno
                baja el precio y el otro es un cartel, y si estuvieran
                juntos dentro de un mes nadie sabria cual era cual. */}
            <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-white px-6 py-3 text-sm">
              <span className="font-semibold">Descuento a mostrar:</span>
              <input
                type="number"
                min={0}
                max={80}
                step={1}
                value={mostrarDcto}
                placeholder="0"
                onChange={(e) => setMostrarDcto(e.target.value)}
                className="w-16 rounded-lg border border-[var(--border)] px-2 py-1 text-right"
              />
              <span>%</span>
              <span className="text-[var(--muted)]">
                {pct(mostrarDcto) ? (
                  <>
                    <strong className="text-amber-700">no baja el precio</strong>:
                    infla el tachado para que el cartel diga{" "}
                    {pct(mostrarDcto)}%. El cliente paga lo mismo.
                  </>
                ) : (
                  <>en 0 el tachado es el de arriba, sin inflar</>
                )}
              </span>
            </div>
            <table className="w-full min-w-[800px] text-sm">
              <thead className="bg-[var(--surface)] text-left text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-2">Combo</th>
                  <th className="px-4 py-2">Piezas</th>
                  <th className="px-4 py-2 text-right">1 pago hoy</th>
                  <th className="px-4 py-2 text-right">Tachado</th>
                  <th className="px-4 py-2 text-right">1 pago nuevo</th>
                  <th className="px-4 py-2 text-right">Cambio</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {parse.combos.map((c) => (
                  <FilaCombo
                    key={c.itemId}
                    c={c}
                    recargo={parse.recargoUnPago ?? 0}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* El stock de los combos: tantos como la pieza que menos hay. Damian,
            17/11/2026: "si falta uno ... hay que pausarlo". */}
        {parse.combosStock && parse.combosStock.length > 0 && (
          <div className="overflow-x-auto rounded-2xl border border-[var(--border)] bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface)] px-6 py-3">
              <div className="font-display text-xs font-black uppercase tracking-wider text-[var(--muted)]">
                Stock de los combos (una de cada pieza)
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={stockCombos}
                  onChange={(e) => setStockCombos(e.target.checked)}
                  className="h-4 w-4 accent-[var(--brand-red)]"
                />
                Actualizar
              </label>
            </div>
            <p className="px-6 pt-3 text-xs text-[var(--muted)]">
              Cada combo queda con tantos como la pieza que menos hay. Si a uno
              le falta una pieza, se pausa. Ninguno se activa solo: cuando
              vuelva la pieza, lo activás vos.
            </p>
            <table className="mt-2 w-full min-w-[640px] text-sm">
              <thead className="bg-[var(--surface)] text-left text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-2">Combo</th>
                  <th className="px-4 py-2">Piezas (stock)</th>
                  <th className="px-4 py-2 text-right">Hoy</th>
                  <th className="px-4 py-2 text-right">Nuevo</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {parse.combosStock.map((c) => (
                  <tr key={c.itemId}>
                    <td className="px-4 py-2">
                      <div className="font-medium">{c.title}</div>
                      <div className="font-mono text-[11px] text-[var(--muted)]">{c.itemId}</div>
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px]">
                      {c.piezas.map((x) => (
                        <span
                          key={x.codigo}
                          className={`mr-2 inline-block ${x.stock <= 0 ? "font-bold text-red-600" : ""}`}
                          title={x.enArchivo ? "del archivo" : "el de hoy (no vino en el archivo)"}
                        >
                          {x.codigo}: {x.stock}
                          {x.enArchivo ? "" : "*"}
                        </span>
                      ))}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{c.stockAntes ?? "—"}</td>
                    <td className="px-4 py-2 text-right font-bold tabular-nums">
                      {c.stockAntes === null ? "—" : c.stockAhora}
                    </td>
                    <td className="px-4 py-2 text-xs">
                      {c.stockAntes === null ? (
                        <span className="text-[var(--muted)]">este local no lo lleva</span>
                      ) : c.stockAhora === 0 && c.activoAntes ? (
                        <span className="rounded bg-red-50 px-1.5 py-0.5 font-bold text-red-700">se pausa</span>
                      ) : c.stockAhora === 0 ? (
                        <span className="text-[var(--muted)]">ya pausado</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="px-6 pb-3 pt-2 text-[11px] text-[var(--muted)]">
              * Esa pieza no vino en el archivo: se usa el stock que tiene hoy.
            </p>
          </div>
        )}

        {/* Preview tabla */}
        <div className="overflow-x-auto rounded-2xl border border-[var(--border)] bg-white shadow-sm">
          <div className="border-b border-[var(--border)] bg-[var(--surface)] px-6 py-3">
            <div className="font-display text-xs font-black uppercase tracking-wider text-[var(--muted)]">
              Todas las filas del archivo ({rows.length})
            </div>
          </div>
          <table className="w-full min-w-[800px] text-sm">
            <thead className="bg-[var(--surface)] text-left text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
              <tr>
                <th className="px-4 py-2">Fila</th>
                <th className="px-4 py-2">Estado</th>
                <th className="px-4 py-2">Código</th>
                <th className="px-4 py-2">Título</th>
                <th className="px-4 py-2">Cat.</th>
                <th className={`px-4 py-2 text-right${tocaPrecios ? "" : " opacity-40"}`}>Precio</th>
                <th className={`px-4 py-2 text-right${tocaPrecios ? "" : " opacity-40"}`}>Antes</th>
                <th className={`px-4 py-2 text-right${tocaPrecios ? "" : " opacity-40"}`}>1 pago</th>
                <th className={`px-4 py-2 text-right${tocaPrecios ? "" : " opacity-40"}`}>Oferta</th>
                <th className={`px-4 py-2 text-right${tocaStock ? "" : " opacity-40"}`}>Stock</th>
                <th className={`px-4 py-2 text-right${tocaStock ? "" : " opacity-40"}`}>Antes</th>
                <th className="px-4 py-2">Foto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {sample.map((r) => (
                <PreviewRow key={r.__rowNumber} r={r} modo={modo} altas={altas} />
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Stage upload
  return (
    <div className="mt-8">
      {/* Primero QUE se viene a cambiar, despues el archivo. En ese orden a
          proposito: de esto depende que columnas son obligatorias, asi que
          elegir despues de subir obligaria a volver a subir. */}
      <div className="rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm">
        <h3 className="font-display text-sm font-black uppercase tracking-wider">
          ¿Qué vas a cambiar?
        </h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <OpcionModo
            icon={Tag}
            titulo="Solo precios"
            detalle="Precio y oferta. No toca el stock ni los datos del artículo."
            activo={modo === "precios"}
            onClick={() => elegirModo("precios")}
          />
          <OpcionModo
            icon={Boxes}
            titulo="Solo stock"
            detalle="Las unidades. No toca ningún precio."
            activo={modo === "stock"}
            onClick={() => elegirModo("stock")}
          />
          <OpcionModo
            icon={RefreshCw}
            titulo="Precios y stock"
            detalle="Carga completa: también da de alta lo que no esté."
            activo={modo === "ambos"}
            onClick={() => elegirModo("ambos")}
          />
        </div>
        {/* De que precio habla el archivo. La tienda guarda el de contado y
            le suma el recargo para mostrar el de 1 pago, asi que cargar una
            lista de 1 pago como si fuera contado deja todo un 11% mas caro
            de lo que se quiso poner. No se puede adivinar: las listas de
            proveedor vienen de las dos formas. */}
        {tocaPrecios && (
          <div className="mt-6 border-t border-[var(--border)] pt-5">
            <h3 className="font-display text-sm font-black uppercase tracking-wider">
              ¿Qué precio trae la columna?
            </h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <OpcionModo
                icon={CreditCard}
                titulo="Lista 2 de GBP"
                detalle={`Lo normal. Esa columna ya es el precio de 1 pago: el contado sale ${dctoContado}% menos.`}
                activo={precioEs === "unpago"}
                onClick={() => setPrecioEs("unpago")}
              />
              <OpcionModo
                icon={Tag}
                titulo="Lista con descuento"
                detalle="Para una lista de proveedor a la que hay que bajarle un % antes de publicarla."
                activo={precioEs === "lista2"}
                onClick={() => setPrecioEs("lista2")}
              />
              <OpcionModo
                icon={Wallet}
                titulo="Contado"
                detalle="Transferencia. Se guarda tal cual, sin cuentas."
                activo={precioEs === "contado"}
                onClick={() => setPrecioEs("contado")}
              />
            </div>

            {/* El descuento se elige antes de subir, porque afecta TODOS los
                precios del archivo y no solo los combos. */}
            {precioEs === "lista2" && (
              <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl bg-[var(--surface)] p-4 text-sm">
                <span>Descuento sobre Lista 2:</span>
                <input
                  type="number"
                  min={0}
                  max={90}
                  step={0.5}
                  value={descuento}
                  placeholder="12"
                  onChange={(e) => setDescuento(e.target.value)}
                  className="w-16 rounded-lg border border-[var(--border)] px-2 py-1 text-right"
                />
                <span>%</span>
                <span className="text-[var(--muted)]">
                  · eso da el precio de 1 pago; el contado sale {dctoContado}%
                  menos y las cuotas las calcula MercadoPago sobre el contado
                </span>
              </div>
            )}
          </div>
        )}

        <p className="mt-4 text-xs text-[var(--muted)]">
          El archivo necesita la columna del código y la de{" "}
          {modo === "stock"
            ? "stock"
            : modo === "precios"
              ? "precio"
              : "precio y stock"}
          . Lo demás es opcional. Sirve el Excel tal cual sale del sistema.
        </p>
      </div>

      {/* V.0.11.295: los precios de Punto, sin archivo. */}
      <div className="mt-6 flex flex-wrap items-center gap-4 rounded-2xl border border-[var(--border)] bg-white p-6 shadow-sm">
        <div className="min-w-[260px] flex-1">
          <h3 className="font-display text-sm font-black uppercase tracking-wider">Precios desde Punto</h3>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Cada producto de la web toma la Lista 2 (1 pago) de su artículo en Punto, con el flete y el dólar de hoy, en
            pesos sin centavos. Antes de aplicar ves qué sube y qué baja. Pisa también las ofertas y el candado; el stock
            no se toca.
          </p>
        </div>
        <EstadoSyncPunto sync={sync} corriendo={syncCorriendo} accion={accionSync} />
        <button
          type="button"
          disabled={pending}
          onClick={() => traerDePunto()}
          className="inline-flex items-center gap-2 rounded-xl bg-[var(--brand-red)] px-5 py-3 font-display text-sm font-black uppercase tracking-wider text-white disabled:opacity-60"
        >
          {pending && fuente === "punto" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Traer precios de Punto
        </button>
      </div>

      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files[0];
          if (f) handleFile(f);
        }}
        className="group mt-6 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--border)] bg-white px-6 py-14 text-center transition-colors hover:border-[var(--brand-red)] hover:bg-[var(--brand-red)]/5"
      >
        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--surface)] text-[var(--brand-red)] group-hover:bg-[var(--brand-red)] group-hover:text-white">
          {pending ? (
            <Loader2 className="h-7 w-7 animate-spin" />
          ) : (
            <Upload className="h-7 w-7" strokeWidth={1.8} />
          )}
        </div>
        <h3 className="mt-4 font-display text-lg font-black uppercase">
          {pending
            ? "Leyendo Excel…"
            : `Soltá acá el Excel con ${queCambia}`}
        </h3>
        <p className="mt-1 text-sm text-[var(--muted)]">.xlsx o .xls hasta 10 MB</p>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleFile(f);
            e.target.value = "";
          }}
        />
      </div>

      {parse && !parse.ok && (
        <div className="mt-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-500" />
          <div>
            <div className="font-bold">No pudimos leer el archivo</div>
            <div className="mt-0.5 text-xs">{parse.error}</div>
          </div>
        </div>
      )}

      <div className="mt-6 rounded-2xl border border-[var(--border)] bg-white p-6">
        <h3 className="font-display text-sm font-black uppercase tracking-wider">
          Formato esperado
        </h3>
        <p className="mt-2 text-xs text-[var(--muted)]">
          Primera fila con nombres de columna. Aceptamos variantes en español e
          inglés, y también el Excel tal cual sale del sistema de Conesa (con
          item_code, item_desc y la columna de precio como venga). El título
          solo hace falta para dar de alta algo que la tienda todavía no tenga.
        </p>
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[600px] text-xs">
            <thead className="bg-[var(--surface)] text-left text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
              <tr>
                <th className="px-3 py-2">Columna</th>
                <th className="px-3 py-2">Campo</th>
                <th className="px-3 py-2">Ejemplo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              <TemplateCol col="codigo / code / id / mla" field="Código único del producto. No puede quedar vacío." ex="MLA123456" req />
              <TemplateCol col="titulo / nombre" field="Nombre del producto. Solo obligatorio para dar de alta uno nuevo." ex="Inodoro Ferrum" />
              <TemplateCol col="precio" field="Precio base ARS" ex="150000" req />
              <TemplateCol col="sku / codigo_interno" field="Tu código interno (opcional). Sirve para sincronizar stock y matchear fotos." ex="GRI-001" />
              <TemplateCol col="oferta / precio_oferta" field="Precio oferta (opcional, menor al precio)" ex="135000" />
              <TemplateCol col="stock" field="Unidades disponibles" ex="12" />
              <TemplateCol col="categoria" field="sanitarios, griferia, banera, salamandras, calefones, accesorios, piletas, materiales, herramientas, cocina, otros" ex="sanitarios" />
              <TemplateCol col="activo" field="Publicado (SI/NO). Si queda vacío, un producto nuevo entra pausado." ex="SI" />
              <TemplateCol col="destacado" field="Aparece en home (SI/NO)" ex="SI" />
              <TemplateCol col="descripcion" field="Detalle" ex="Taza + depósito" />
              <TemplateCol col="memo" field="Nota privada (solo la ves vos en el panel)" ex="Proveedor FV - remito 1234" />
              <TemplateCol col="imagen / imagen_url" field="URL de la foto" ex="https://ejemplo.com/foto.jpg" />
            </tbody>
          </table>
        </div>
        <a
          href="/api/admin/productos/plantilla"
          className="mt-5 inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-white px-4 py-2 font-display text-xs font-bold uppercase tracking-wider hover:border-[var(--brand-red)] hover:text-[var(--brand-red)]"
        >
          <Download className="h-3.5 w-3.5" />
          Descargar plantilla Excel
        </a>
      </div>
    </div>
  );
}

/** Los motivos por los que se rechazaron filas, contados.
 *
 *  "3 con errores" no le dice nada a nadie: hay que bajar hasta la tabla y
 *  mirar fila por fila para enterarse de que paso. Esto lo resume arriba,
 *  que es donde se mira antes de decidir si aplicar o frenar. */
function motivosDeError(filas: ParsedRow[] | undefined): string | undefined {
  if (!filas) return undefined;
  const cuenta = new Map<string, number>();
  for (const f of filas)
    for (const e of f.__errors) cuenta.set(e, (cuenta.get(e) ?? 0) + 1);
  if (cuenta.size === 0) return undefined;
  return [...cuenta.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([motivo, n]) => (n > 1 ? `${n}: ${motivo}` : motivo))
    .join(" · ");
}

function SummaryBox({
  icon: Icon,
  label,
  value,
  color,
  detalle,
}: {
  icon: typeof Plus;
  label: string;
  value: number;
  color: "green" | "blue" | "purple" | "amber" | "red";
  /** Por que. Un numero sin el motivo no le sirve a nadie. */
  detalle?: string;
}) {
  const palette = {
    green: "bg-green-50 text-green-700 border-green-200",
    blue: "bg-blue-50 text-blue-700 border-blue-200",
    purple: "bg-purple-50 text-purple-700 border-purple-200",
    amber: "bg-amber-50 text-amber-700 border-amber-200",
    red: "bg-red-50 text-red-700 border-red-200",
  }[color];
  return (
    <div className={`rounded-xl border p-3 ${palette}`}>
      <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider opacity-80">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      <div className="mt-1 font-display text-2xl font-black">{value}</div>
      {detalle && (
        <div className="mt-0.5 text-[11px] leading-snug opacity-90">
          {detalle}
        </div>
      )}
    </div>
  );
}

function PreviewRow({
  r,
  modo,
  altas,
}: {
  r: ParsedRow;
  modo: ModoImport;
  altas: boolean;
}) {
  const hasError = r.__errors.length > 0;
  // Lo que este modo no toca va en gris: asi se ve de un vistazo que la
  // columna esta en el archivo pero no se va a escribir.
  const gP = modo === "stock" ? " opacity-40" : "";
  const gS = modo === "precios" ? " opacity-40" : "";
  const seCrea = !r.__exists && altas && r.__puedeCrearse;
  return (
    <tr className={hasError ? "bg-red-50/50" : undefined}>
      <td className="px-4 py-2 text-xs text-[var(--muted)]">{r.__rowNumber}</td>
      <td className="px-4 py-2">
        {hasError ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
            Error
          </span>
        ) : r.__exists ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700">
            Actualizar
          </span>
        ) : seCrea ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-[10px] font-bold text-green-700">
            Crear
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
            No está
          </span>
        )}
        {hasError && (
          <div className="mt-1 text-[10px] text-red-600">
            {r.__errors.join(", ")}
          </div>
        )}
      </td>
      <td className="px-4 py-2 font-mono text-[11px]">{r.itemId || "—"}</td>
      <td className="px-4 py-2 max-w-xs truncate">{r.title || "—"}</td>
      <td className="px-4 py-2 text-[11px] text-[var(--muted)]">{r.category}</td>
      <td className={`px-4 py-2 text-right font-display font-bold${gP}`}>
        {r.__traePrecio ? formatPrice(r.price) : "—"}
      </td>
      {/* El de antes, al lado. Es la forma mas rapida de ver que la columna se
          leyo bien: si estaba 666.100 y pasa a 69.546, algo se entendio mal y
          se ve de un vistazo. */}
      <td className={`px-4 py-2 text-right text-xs text-[var(--muted)]${gP}`}>
        {r.__precioAnterior !== null ? formatPrice(r.__precioAnterior) : "—"}
      </td>
      {/* Lo que va a mostrar la tienda. Es la columna que se compara contra
          una lista de 1 pago, sin tener que hacer la cuenta a mano. */}
      <td className={`px-4 py-2 text-right text-xs${gP}`}>
        {r.__precioUnPago !== null ? formatPrice(r.__precioUnPago) : "—"}
      </td>
      <td className={`px-4 py-2 text-right text-xs${gP}`}>
        {r.salePrice ? formatPrice(r.salePrice) : "—"}
      </td>
      <td className={`px-4 py-2 text-right${gS}`}>
        {r.__traeStock ? r.stock : "—"}
      </td>
      <td className={`px-4 py-2 text-right text-xs text-[var(--muted)]${gS}`}>
        {r.__stockAnterior !== null ? r.__stockAnterior : "—"}
      </td>
      <td className="px-4 py-2">
        {r.imageUrl ? (
          <span
            className="inline-flex items-center gap-1 text-[10px] text-purple-700"
            title={r.imageUrl}
          >
            <ImageIcon className="h-3 w-3" />
            Sí
          </span>
        ) : (
          <span className="text-[10px] text-[var(--muted)]">—</span>
        )}
      </td>
    </tr>
  );
}

function FilaCombo({
  c,
  recargo,
}: {
  c: ComboCalculado;
  recargo: number;
}) {
  const incompleto = c.faltan.length > 0;
  // c.precio y c.oferta son de contado, que es lo que guarda la base. En la
  // vitrina el cliente ve el de 1 pago, asi que el tachado se muestra en esa
  // moneda: es el numero que va a estar cruzado en la pagina.
  const tachado = Math.round(c.precio * (1 + recargo / 100));
  // Si hay tachado o no se decide con los numeros que se van a guardar, no
  // con el de vitrina: ese se arma redondeando dos veces y puede quedar un
  // peso por encima del real. Con la rebaja en 0 eso mostraba un tachado
  // de 913.505 contra un precio de 913.504: un ahorro de un peso, que es
  // peor que no mostrar nada.
  const hayTachado = c.precio > c.oferta;
  const dif =
    c.unPagoAntes !== null && c.unPagoAntes > 0
      ? Math.round(((c.unPagoAhora - c.unPagoAntes) / c.unPagoAntes) * 100)
      : null;
  return (
    <tr className={incompleto ? "bg-amber-50/60" : undefined}>
      <td className="px-4 py-2">
        <div className="font-mono text-[11px]">{c.itemId}</div>
        <div className="max-w-xs truncate text-xs text-[var(--muted)]">
          {c.title}
        </div>
      </td>
      <td className="px-4 py-2 text-[11px]">
        {c.piezas.map((p) => (
          <span
            key={p}
            className={`mr-1 inline-block rounded px-1.5 py-0.5 font-mono ${
              c.faltan.includes(p)
                ? "bg-amber-200 text-amber-900"
                : "bg-[var(--surface)] text-[var(--muted)]"
            }`}
          >
            {p}
          </span>
        ))}
        {incompleto && (
          <div className="mt-1 text-[10px] font-semibold text-amber-800">
            Falta{c.faltan.length > 1 ? "n" : ""} en el archivo: no se toca
          </div>
        )}
      </td>
      <td className="px-4 py-2 text-right text-xs text-[var(--muted)]">
        {c.unPagoAntes !== null ? formatPrice(c.unPagoAntes) : "—"}
      </td>
      <td className="px-4 py-2 text-right text-xs">
        {hayTachado ? (
          <span className="text-[var(--muted)] line-through">
            {formatPrice(tachado)}
          </span>
        ) : (
          <span className="text-[var(--muted)]">sin tachado</span>
        )}
      </td>
      <td
        className={`px-4 py-2 text-right font-display font-bold${
          incompleto ? " opacity-40" : ""
        }`}
      >
        {formatPrice(c.unPagoAhora)}
      </td>
      <td className="px-4 py-2 text-right text-xs">
        {dif === null ? (
          "—"
        ) : (
          <span
            className={
              dif > 0
                ? "font-bold text-red-700"
                : dif < 0
                  ? "font-bold text-green-700"
                  : "text-[var(--muted)]"
            }
          >
            {dif > 0 ? "+" : ""}
            {dif}%
          </span>
        )}
      </td>
    </tr>
  );
}

function OpcionModo({
  icon: Icon,
  titulo,
  detalle,
  activo,
  onClick,
}: {
  icon: typeof Plus;
  titulo: string;
  detalle: string;
  activo: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-xl border-2 p-4 text-left transition-colors ${
        activo
          ? "border-[var(--brand-red)] bg-[var(--brand-red)]/5"
          : "border-[var(--border)] bg-white hover:border-[var(--brand-red)]/40"
      }`}
    >
      <div className="flex items-center gap-2">
        <Icon
          className={`h-4 w-4 ${activo ? "text-[var(--brand-red)]" : "text-[var(--muted)]"}`}
        />
        <span className="font-display text-sm font-bold">{titulo}</span>
      </div>
      <p className="mt-1 text-xs text-[var(--muted)]">{detalle}</p>
    </button>
  );
}

function TemplateCol({
  col,
  field,
  ex,
  req,
}: {
  col: string;
  field: string;
  ex: string;
  req?: boolean;
}) {
  return (
    <tr>
      <td className="px-3 py-2 font-mono text-[11px]">
        {col}
        {req && (
          <span className="ml-1 rounded bg-[var(--brand-red)]/10 px-1 text-[9px] font-bold text-[var(--brand-red)]">
            REQ
          </span>
        )}
      </td>
      <td className="px-3 py-2 text-[var(--muted)]">{field}</td>
      <td className="px-3 py-2 font-mono text-[11px] text-[var(--muted)]">{ex}</td>
    </tr>
  );
}

// V.0.11.296: la actualizacion automatica de los precios desde Punto.
type SaltoSync = { itemId: string; titulo: string; antes: number; ahora: number };
type EstadoSync = {
  activo: boolean;
  cadaMin: number;
  ultimo: {
    en: string;
    por: string;
    enganchan: number;
    cambiaron: number;
    ofertasSacadas: number;
    combos: number;
    saltos: SaltoSync[];
    sinFila: number;
    local: string;
    error?: string;
  } | null;
};

function EstadoSyncPunto({
  sync,
  corriendo,
  accion,
}: {
  sync: EstadoSync | null;
  corriendo: boolean;
  accion: (a: "ahora" | "pausar" | "activar") => void;
}) {
  const u = sync?.ultimo;
  const cuando = u
    ? new Date(u.en).toLocaleString("es-AR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        timeZone: "America/Argentina/Buenos_Aires",
      })
    : null;
  return (
    <div className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <span className={sync?.activo === false ? "font-bold text-amber-700" : "font-bold text-green-700"}>
          {sync == null
            ? "Actualización automática…"
            : sync.activo
              ? `Se actualiza sola cada ${sync.cadaMin} minutos`
              : "Actualización automática en pausa"}
        </span>
        {cuando && (
          <span className="text-[var(--muted)]">
            · última {cuando} ({u!.por}){u!.local ? ` en ${u!.local}` : ""}:{" "}
            {u!.error
              ? <b className="text-red-700">{u!.error}</b>
              : `${u!.enganchan} de la web en Punto · ${u!.cambiaron} cambiaron${u!.combos ? ` · ${u!.combos} combos` : ""}${u!.ofertasSacadas ? ` · ${u!.ofertasSacadas} sin oferta` : ""}`}
          </span>
        )}
        <span className="ml-auto flex gap-2">
          <button
            type="button"
            disabled={corriendo}
            onClick={() => accion("ahora")}
            className="rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-xs font-bold disabled:opacity-60"
          >
            {corriendo ? "Actualizando…" : "Actualizar ahora"}
          </button>
          {sync && (
            <button
              type="button"
              disabled={corriendo}
              onClick={() => accion(sync.activo ? "pausar" : "activar")}
              className="rounded-lg border border-[var(--border)] bg-white px-3 py-1.5 text-xs font-bold disabled:opacity-60"
            >
              {sync.activo ? "Pausar" : "Activar"}
            </button>
          )}
        </span>
      </div>
      {u && u.saltos && u.saltos.length > 0 && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <div className="font-bold text-amber-900">
            {u.saltos.length} con un salto de más del 50 %: no se aplicaron solos. Revisalos en Punto; si están bien, aplicalos con
            &quot;Traer precios de Punto&quot;.
          </div>
          <ul className="mt-1 text-xs text-amber-900">
            {u.saltos.slice(0, 12).map((x) => (
              <li key={x.itemId}>
                {x.itemId} · {x.titulo}: {formatPrice(x.antes)} → {formatPrice(x.ahora)} (contado)
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

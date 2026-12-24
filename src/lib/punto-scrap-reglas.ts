// Scrap: lo roto o fallado, apartado para devolverlo al proveedor (V.0.12.39).
// Damian, 3/12/2026: "agregame el deposito tanto en Buenos Aires y Cordoba
// que tenga scrap y se pueda pasar una unidad o stock a ese deposito para
// devolucion o nota de credito con el proveedor", "y se descuente del stock
// de venta pero siga contando, ¿entendes?". Diseño:
// docs/superpowers/specs/2026-12-03-scrap-devolucion-proveedor-design.md.
//
// Las reglas, sin base: que se acepta al pasar a scrap, cuanto queda para
// vender, que renglones entran en un remito de devolucion y la nota de
// credito. La base esta en src/lib/punto-scrap.ts.
//
// Sin imports de valores a proposito: lo cargan las pruebas con node solo.

export type Dep = "BA" | "TS";
export const DEPS: readonly Dep[] = ["BA", "TS"];
export const NOMBRE_DEP: Record<Dep, string> = { BA: "Buenos Aires", TS: "Córdoba" };

/** Las sugerencias del motivo (se puede escribir otro). */
export const MOTIVOS_SCRAP: readonly string[] = ["Vino roto", "Falla de fábrica", "Se rompió en el local", "Le falta una pieza"];

/** CONESA SRL y SANITARIOS CNC usan el deposito de Buenos Aires;
 *  TRASLASIERRA, el suyo. */
const DEP_DE: Record<string, Dep> = { srl: "BA", cnc: "BA", tsl: "TS" };

export const depDeSucursal = (s: string): Dep | null => DEP_DE[s] ?? null;
export const esDep = (x: unknown): x is Dep => x === "BA" || x === "TS";

export function sucursalesDeDep(d: Dep): string[] {
  return Object.keys(DEP_DE).filter((s) => DEP_DE[s] === d);
}

/** Los depositos que ve y mueve un usuario: los de sus sucursales (null =
 *  puede cualquiera, los dos). */
export function depsDelUsuario(sucursales: readonly string[] | null): Dep[] {
  if (!sucursales) return [...DEPS];
  return DEPS.filter((d) => sucursales.some((s) => DEP_DE[s] === d));
}

/** Que hace cada usuario con el scrap. puede: el permiso de Punto (puedePunto
 *  con su lista). V.0.12.41/44, Damian: "¿se muestra en los perfiles de
 *  cajero? lo del scrap deberia", "pongas la flotante dentro de comprobantes
 *  sin que entren a proveedores y luego si gerencia o el que pueda ver
 *  proveedores ve todo lo que se cargo en scrap": el que tiene Caja pasa a
 *  scrap (lo roto que aparece en el mostrador) pero no ve el listado; el
 *  listado es de Articulos o Proveedores; sacar, de Articulos; los remitos y
 *  las notas de credito, de Proveedores.
 *  V.0.12.145, el permiso Scrap ("para que vean solo esa parte no todo el
 *  resto"): ve el listado y los remitos, pasa y corrige proveedor o motivo.
 *  V.0.12.146 (Damian: "si, que lo arme"): tambien arma el remito de
 *  devolucion. Sacar sigue siendo de Articulos; anular el remito y anotar la
 *  nota de credito, de Proveedores. */
export type PermisosScrap = {
  /** Ve lo que esta en scrap. */
  ve: boolean;
  pasa: boolean;
  /** Lo saca de scrap (fue un error). */
  saca: boolean;
  /** Cambia el proveedor o el motivo de un renglon. */
  cambia: boolean;
  /** Cambia el articulo de un renglon (V.0.12.143, Damian: "que se pueda desde
   *  gerencia modificar el articulo"). */
  articulo: boolean;
  /** Deja en scrap una unidad que esta pero no figura en el stock: se la suma
   *  (V.0.12.144). */
  suma: boolean;
  /** Ve los remitos de devolucion, sus PDF y las notas de credito. */
  remitos: boolean;
  /** Arma el remito de devolucion: las unidades salen del stock. */
  arma: boolean;
  /** Anula los remitos y les anota la nota de credito. */
  devuelve: boolean;
};
export function permisosScrap(puede: (id: string) => boolean): PermisosScrap {
  const art = puede("productos"), prv = puede("proveedores"), caja = puede("caja");
  const ve = art || prv || puede("scrap");
  return {
    ve,
    pasa: art || caja || puede("scrap"),
    saca: art,
    cambia: ve,
    articulo: ve && puede("gerencia"),
    suma: (ve || caja) && puede("gerencia"),
    remitos: ve,
    arma: prv || puede("scrap"),
    devuelve: prv,
  };
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Lo que hay para vender: el total del deposito menos lo que esta en scrap.
 *  Nunca negativo (si el total quedo por debajo, por un import o una venta,
 *  es 0). */
export function paraVender(total: number, enScrap: number): number {
  const t = Number(total), s = Number(enScrap);
  const v = (Number.isFinite(t) ? t : 0) - (Number.isFinite(s) && s > 0 ? s : 0);
  return v > 0 ? r3(v) : 0;
}

const linea = (x: unknown, max: number) =>
  typeof x === "string" ? x.replace(/[<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Un numero escrito a la argentina: "12.345,67", "0,5", "2". NaN si no. */
export function numeroAR(x: unknown): number {
  if (typeof x === "number") return x;
  if (typeof x !== "string") return Number.NaN;
  let s = x.trim().replace(/\s/g, "").replace(/^\$/, "");
  if (!s) return Number.NaN;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : Number.NaN;
}

export type PedidoScrap = {
  idLocal: string;
  cod: string;
  dep: Dep;
  cant: number;
  /** El de la lista de proveedores, o null (a definir, o uno sin ficha). */
  proveedorId: string | null;
  /** El nombre que se ve; "" = a definir. */
  proveedor: string;
  motivo: string;
};

const ID_LOCAL = /^[A-Za-z0-9_-]{8,60}$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export function limpiarPedidoScrap(x: unknown): PedidoScrap | string {
  if (!x || typeof x !== "object") return "No entendí lo que me mandaste.";
  const o = x as Record<string, unknown>;
  const idLocal = typeof o.idLocal === "string" ? o.idLocal.trim() : "";
  if (!ID_LOCAL.test(idLocal)) return "Falta la marca del pedido: recargá la página.";
  const cod = linea(o.cod, 60);
  if (!cod) return "Elegí el artículo.";
  if (!esDep(o.dep)) return "Elegí el depósito.";
  const cant = numeroAR(o.cant);
  if (!Number.isFinite(cant) || cant <= 0) return "Poné cuántas unidades pasan a scrap.";
  if (cant > 100000) return "Esa cantidad es demasiado grande.";
  const proveedorId = typeof o.proveedorId === "string" && ID.test(o.proveedorId.trim()) ? o.proveedorId.trim() : null;
  const proveedor = linea(o.proveedor, 160);
  const motivo = linea(o.motivo, 160);
  if (!motivo) return "Decí el motivo (por ejemplo: vino roto, falla de fábrica).";
  return { idLocal, cod, dep: o.dep, cant: r3(cant), proveedorId, proveedor, motivo };
}

/** "" si se puede pasar a scrap; si no, por que. `enScrapDep` = lo que ya
 *  esta pendiente en scrap de ese articulo en ese deposito. */
/** Como moverStockEnTx: un código con «+» cuyas piezas están todas en
    Artículos se mueve como combo (le descuenta a cada pieza), aunque el
    título no diga COMBO. */
export function esComboPorCodigo(cod: string, existe: (c: string) => boolean): boolean {
  const piezas = cod.includes("+") ? cod.split("+").map((x) => x.trim()).filter(Boolean) : [];
  return piezas.length > 1 && piezas.every(existe);
}

/** Cuantas unidades no figuran para vender y hay que sumarle al stock para
 *  dejar `cant` en scrap (V.0.12.144). Damian: "se saco de la venta pero ese
 *  que queda o quedaba era el roto". Un stock negativo no se tapa: se suma la
 *  unidad que esta y la diferencia sigue a la vista. */
export function faltaParaScrap(
  p: { dep: Dep; cant: number },
  art: { stockBA: number; stockTS: number },
  enScrapDep: number,
): number {
  const falta = p.cant - paraVender(Number(p.dep === "TS" ? art.stockTS : art.stockBA) || 0, enScrapDep);
  return falta > 0 ? r3(falta) : 0;
}

/** aunqueFalte: Gerencia dijo que la unidad esta (se le suma al stock lo de
 *  faltaParaScrap). */
export function revisarPase(
  p: PedidoScrap,
  art: { stockBA: number; stockTS: number; combo?: unknown; fracciona?: boolean | null } | null,
  enScrapDep: number,
  comboPorCodigo = false,
  aunqueFalte = false,
): string {
  if (!art) return "Ese artículo ya no está en Artículos.";
  if (art.combo || comboPorCodigo) return "Un combo no pasa a scrap: pasá la pieza que está rota.";
  if (!Number.isInteger(p.cant) && art.fracciona !== true)
    return "Ese artículo no se vende fraccionado: poné una cantidad entera (o tildá «Se puede fraccionar» en su ficha).";
  if (aunqueFalte) return "";
  const total = Number(p.dep === "TS" ? art.stockTS : art.stockBA) || 0;
  const hay = paraVender(total, enScrapDep);
  if (p.cant > hay + 1e-9) {
    const donde = NOMBRE_DEP[p.dep];
    return hay > 0
      ? `En ${donde} hay ${String(hay).replace(".", ",")} para vender: no se pueden pasar ${String(p.cant).replace(".", ",")} a scrap.`
      : `En ${donde} no hay stock para vender de ese artículo (el stock dice ${String(total).replace(".", ",")}${enScrapDep > 0 ? ` y ${String(enScrapDep).replace(".", ",")} ya están en scrap` : ""}). Si la unidad está, primero corregí el stock en la ficha.`;
  }
  return "";
}

/** El articulo estaba mal elegido: el renglon pasa a ser del otro, con las
 *  mismas reglas que al pasarlo (el correcto tiene que tener esa cantidad para
 *  vender en ese deposito). El de antes vuelve a estar para vender solo: ya no
 *  tiene el renglon. `enScrapDep` = lo que ya esta en scrap del correcto. */
export function cambioDeArticulo(
  r: Pick<RenglonScrap, "cod" | "tit" | "dep" | "cant">,
  art: { cod: string; tit: string; fab?: string | null; stockBA: number; stockTS: number; combo?: unknown; fracciona?: boolean | null } | null,
  enScrapDep: number,
  comboPorCodigo: boolean,
  quien: string,
  ahora: Date,
  aunqueFalte = false,
): { cod: string; tit: string; fab: string; antes: string; cambioPor: string; cambioEn: Date } | string {
  if (art && art.cod === r.cod) return "Ese es el mismo artículo que ya tiene el renglón.";
  const p: PedidoScrap = { idLocal: "", cod: art?.cod ?? "", dep: r.dep, cant: r.cant, proveedorId: null, proveedor: "", motivo: "" };
  const no = revisarPase(p, art, enScrapDep, comboPorCodigo, aunqueFalte);
  if (no || !art) return no || "Ese artículo ya no está en Artículos.";
  return {
    cod: art.cod,
    tit: String(art.tit ?? "").slice(0, 200),
    fab: String(art.fab ?? "").slice(0, 60),
    antes: `${r.cod} · ${r.tit}`.slice(0, 260),
    cambioPor: quien,
    cambioEn: ahora,
  };
}

export type EstadoScrap = "pendiente" | "devuelto" | "sacado";

export type RenglonScrap = {
  id: string;
  cod: string;
  tit: string;
  /** El codigo de fabricante, como estaba al pasarlo. */
  fab: string;
  dep: Dep;
  cant: number;
  proveedorId: string | null;
  proveedor: string;
  motivo: string;
  estado: EstadoScrap;
  usuario: string;
  creadoEn: string;
  /** El remito en el que se devolvio. */
  devolucionId: string | null;
  /** Cuando y quien lo saco de scrap (o lo devolvio). */
  resueltoEn: string | null;
  resueltoPor: string | null;
  /** El articulo que tenia antes de que Gerencia lo corrigiera, quien y cuando. */
  antes?: string;
  cambioPor?: string | null;
  cambioEn?: string | null;
  /** Lo que se le sumo al stock porque la unidad no figuraba. */
  sumado?: number;
};

/** Lo que esta en scrap de cada articulo, por deposito (solo lo pendiente). */
export function enScrapPorArticulo(
  r: readonly Pick<RenglonScrap, "cod" | "dep" | "cant" | "estado">[],
): Record<string, { BA: number; TS: number }> {
  const out: Record<string, { BA: number; TS: number }> = {};
  for (const x of r) {
    if (x.estado !== "pendiente" || !esDep(x.dep) || !(Number(x.cant) > 0)) continue;
    const a = out[x.cod] ?? (out[x.cod] = { BA: 0, TS: 0 });
    a[x.dep] = r3(a[x.dep] + Number(x.cant));
  }
  return out;
}

/** Para comparar proveedores sin id por el nombre. */
const claveNombre = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const mismoProveedor = (a: Pick<RenglonScrap, "proveedorId" | "proveedor">, b: Pick<RenglonScrap, "proveedorId" | "proveedor">) =>
  a.proveedorId || b.proveedorId ? a.proveedorId === b.proveedorId : claveNombre(a.proveedor) === claveNombre(b.proveedor);

/** Los renglones que van en un remito de devolucion: todos pendientes, de un
 *  mismo proveedor (ya definido) y de un mismo deposito, que tiene que ser
 *  el de la razon social a cuyo nombre sale. */
export function armarRemito(
  pend: readonly RenglonScrap[],
  ids: readonly string[],
  sucursal: string,
): { dep: Dep; proveedorId: string | null; proveedor: string; renglones: RenglonScrap[] } | string {
  const unicos = [...new Set(ids)];
  if (!unicos.length) return "Tildá lo que va en el remito.";
  if (unicos.length > 300) return "Son demasiados renglones para un remito.";
  const porId = new Map(pend.map((r) => [r.id, r]));
  const renglones: RenglonScrap[] = [];
  for (const id of unicos) {
    const r = porId.get(id);
    if (!r || r.estado !== "pendiente") return "Algo de lo tildado ya no está en scrap (lo devolvieron o lo sacaron): recargá la lista.";
    renglones.push(r);
  }
  const p = renglones[0];
  if (renglones.some((r) => !r.proveedorId && !r.proveedor.trim())) return "Hay renglones con el proveedor a definir: elegilo antes de armar el remito.";
  if (renglones.some((r) => !mismoProveedor(r, p))) return "Un remito es de un solo proveedor: tildá solo los de uno.";
  if (renglones.some((r) => r.dep !== p.dep)) return "Un remito es de un solo depósito: tildá solo los de uno.";
  if (depDeSucursal(sucursal) !== p.dep)
    return `Esa razón social no usa el depósito de ${NOMBRE_DEP[p.dep]}: elegí una de ${sucursalesDeDep(p.dep).length > 1 ? "las" : "la"} de ese depósito.`;
  return { dep: p.dep, proveedorId: p.proveedorId, proveedor: p.proveedor, renglones };
}

export type Resolucion = "nc" | "sin-nc";

export type PedidoNC = {
  id: string;
  resolucion: Resolucion;
  /** El numero de la nota de credito como viene ("A 0003-00012345"). */
  numero: string;
  /** AAAA-MM-DD o "". */
  fecha: string;
  importe: number | null;
  nota: string;
};

export function limpiarNC(x: unknown): PedidoNC | string {
  if (!x || typeof x !== "object") return "No entendí lo que me mandaste.";
  const o = x as Record<string, unknown>;
  const id = typeof o.id === "string" ? o.id.trim() : "";
  if (!ID.test(id)) return "No sé de qué remito es: recargá la lista.";
  if (o.resolucion !== "nc" && o.resolucion !== "sin-nc") return "Elegí si vino la nota de crédito o se resolvió sin ella.";
  const numero = o.resolucion === "nc" ? linea(o.numero, 60) : "";
  const nota = linea(o.nota, 300);
  if (o.resolucion === "nc" && !numero) return "Poné el número de la nota de crédito.";
  if (o.resolucion === "sin-nc" && !nota) return "Contá cómo se resolvió (por ejemplo: repuso la unidad).";
  const fecha = typeof o.fecha === "string" ? o.fecha.trim() : "";
  if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return "La fecha no se entiende.";
  let importe: number | null = null;
  if (o.resolucion === "nc" && o.importe != null && String(o.importe).trim() !== "") {
    const n = numeroAR(o.importe);
    if (!Number.isFinite(n) || n < 0 || n > 1e12) return "El importe no se entiende.";
    importe = Math.round(n * 100) / 100;
  }
  return { id, resolucion: o.resolucion, numero, fecha, importe, nota };
}

export type EstadoDevolucion = "anulado" | "esperando" | "con-nc" | "sin-nc";

export function estadoDevolucion(d: { anuladoEn: string | null; resolucion: string }): EstadoDevolucion {
  if (d.anuladoEn) return "anulado";
  return d.resolucion === "nc" ? "con-nc" : d.resolucion === "sin-nc" ? "sin-nc" : "esperando";
}

export const nroDevolucion = (n: number): string => "RD-" + String(Math.max(0, Math.round(n))).padStart(8, "0");

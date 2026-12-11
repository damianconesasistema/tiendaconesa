// Acopio: lo que el cliente pagó y deja en el depósito para retirar después
// (V.0.12.95, docs/superpowers/specs/2026-12-11-acopio-design.md). Damián,
// 11/12/2026: "tenemos un tema cuando tenemos una venta que pagan y no
// retiran la mercadería ... que quede descontando del stock pero en el
// artículo que diga tengo 1 artículo vendido de tal sku y que quede como a
// cuenta". Eligió "La 1, acopio propio".
//
// Las reglas, sin base: lo que falta retirar, un retiro, deshacerlo, una nota
// de crédito, la edición del comprobante y lo que hay en acopio de cada
// artículo. La base está en src/lib/punto-acopio.ts.
// - El stock baja al cobrar, como siempre: es lo que hay "para vender". El
//   acopio anota cuánto de lo vendido sigue físicamente en el depósito.
// - Los renglones van 1 a 1 con los del comprobante (las notas de crédito
//   devuelven por posición). Un combo se retira entero; para sumar lo que
//   hay en acopio de cada artículo se separa en las piezas que tenía al
//   venderse (quedan guardadas).
//
// Sin imports de valores a propósito: lo cargan las pruebas con node solo.

export type Dep = "BA" | "TS";
export type Pieza = { cod: string; cant: number };
export type RenglonAcopio = { cod: string; tit: string; cant: number; retirado: number; piezas?: Pieza[] };
export type RenglonRetiro = { i: number; cod: string; cant: number };
export type Retiro = {
  n: number;
  idLocal: string;
  en: string;
  por: string;
  nombre: string;
  renglones: RenglonRetiro[];
  nota: string;
  /** Deshecho (un clic equivocado): no cuenta, pero queda anotado. */
  deshecho?: { en: string; por: string };
};
export type CambioNota = { i: number; cod: string; baja: number };
export type Ajuste = {
  en: string;
  por: string;
  tipo: "nota" | "nota-eliminada" | "nota-recuperada" | "edicion" | "anulado" | "eliminado" | "recuperado" | "compensado" | "compensado-vuelto";
  /** La nota de crédito (o lo que lo causó). */
  ref?: string;
  cambios?: CambioNota[];
  texto: string;
};
export type EstadoAcopio = "abierto" | "completo" | "anulado";

export const MOTIVO_ELIMINADO = "Se eliminó el comprobante";
export const NOMBRE_DEP: Record<Dep, string> = { BA: "Buenos Aires", TS: "Traslasierra" };
export const SUCURSALES_ACOPIO: readonly string[] = ["srl", "cnc", "tsl"];
export const MAX_RENGLONES_ACOPIO = 200;

export const esDep = (x: unknown): x is Dep => x === "BA" || x === "TS";
const r3 = (n: number): number => Math.round((Number(n) || 0) * 1000) / 1000;
const cantTxt = (n: number): string => String(r3(n)).replace(".", ",");
const corto = (s: string): string => {
  const t = String(s || "").trim();
  return t.length > 40 ? t.slice(0, 40).trim() + "…" : t;
};
/** Una línea de texto: sin < > ni caracteres de control, cortada. */
const linea = (x: unknown, max: number): string =>
  typeof x === "string"
    ? x
        .replace(/[<>]/g, "")
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";

/** Un número escrito a la argentina: "1,5", "12.345,67", "2". NaN si no. */
function numeroAR(x: unknown): number {
  if (typeof x === "number") return x;
  if (typeof x !== "string") return Number.NaN;
  let s = x.trim().replace(/\s/g, "");
  if (!s) return Number.NaN;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : Number.NaN;
}

export function pendienteDe(r: RenglonAcopio): number {
  const p = r3((Number(r.cant) || 0) - (Number(r.retirado) || 0));
  return p > 0 ? p : 0;
}

export function pendienteTotal(rs: readonly RenglonAcopio[]): number {
  return r3(rs.reduce((s, r) => s + pendienteDe(r), 0));
}

export function estadoSegun(rs: readonly RenglonAcopio[], anulado: boolean): EstadoAcopio {
  if (anulado) return "anulado";
  return pendienteTotal(rs) > 0 ? "abierto" : "completo";
}

/** "08-Cuenta corriente 30 días": la misma regla que esCuentaCorriente
 *  (src/lib/punto-cobranzas-reglas.ts), copiada para no importar nada. */
const esCC = (forma: unknown): boolean =>
  typeof forma === "string" && (/^\s*08\s*[-.]/.test(forma) || /cuenta\s+corriente/i.test(forma));

/** null si ese comprobante puede quedar en acopio; si no, por qué. Solo una
 *  venta cobrada: factura o Recibo X. La cuenta corriente no (se lleva
 *  firmando el recibo de retiro), ni la factura de un pedido interno (la
 *  mercadería salió con el pedido), ni lo ya despachado. */
export function porQueNoAcopio(d: { tipo: string; eliminado: boolean; datos: Record<string, unknown> }): string | null {
  if (d.tipo !== "factura" && d.tipo !== "sin-comprobante") return "Solo una factura o un Recibo cobrados quedan en acopio.";
  if (d.eliminado) return "Ese comprobante está eliminado.";
  const datos = d.datos || {};
  if (esCC(datos.forma)) return "Es una venta en cuenta corriente: se lleva firmando el recibo de retiro, no queda en acopio.";
  if (datos.dePedido) return "Esa factura es de un pedido interno: la mercadería ya salió con el pedido.";
  if (datos.despacho) return "Ese comprobante ya está despachado: la mercadería ya salió.";
  return null;
}

/** Dónde se retira: el depósito del comprobante, salvo la venta "traída" de
 *  Traslasierra (baja el stock de Buenos Aires y viaja): se retira allá. */
export function depDeRetiro(datos: Record<string, unknown>): Dep {
  if (datos && datos.traida === true) return "TS";
  return datos && datos.deposito === "TS" ? "TS" : "BA";
}

/** Las piezas de un código, con la misma regla que moverStockEnTx
 *  (src/lib/punto-articulos.ts): un combo con piezas, esas; un código con
 *  "+" cuyas piezas están todas en Artículos, cada una de a 1; si no, ninguna
 *  (cuenta el código mismo). */
export function piezasDe(
  cod: string,
  combo: (c: string) => Pieza[] | null,
  existe: (c: string) => boolean,
): Pieza[] | undefined {
  const pz = combo(cod);
  if (pz && pz.length) {
    const ok = pz.filter((p) => p && typeof p.cod === "string" && p.cod && p.cod !== cod).map((p) => ({ cod: p.cod, cant: Number(p.cant) || 1 }));
    return ok.length ? ok : undefined;
  }
  const partes = cod.includes("+") ? cod.split("+").map((p) => p.trim()).filter(Boolean) : [];
  if (partes.length > 1 && partes.every(existe)) return partes.map((p) => ({ cod: p, cant: 1 }));
  return undefined;
}

export function renglonesDeDocumento(
  rs: readonly { cod: string; tit: string; cant: number }[],
  piezas: (cod: string) => Pieza[] | undefined,
): RenglonAcopio[] {
  return rs.map((r) => {
    const cod = String(r.cod ?? "").trim();
    const pz = cod ? piezas(cod) : undefined;
    return { cod, tit: String(r.tit ?? ""), cant: r3(Number(r.cant) || 0), retirado: 0, ...(pz ? { piezas: pz } : {}) };
  });
}

const ID_LOCAL = /^[A-Za-z0-9_-]{8,64}$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export type PedidoRetiro = { id: string; idLocal: string; renglones: { i: number; cant: number }[]; nota: string };

export function limpiarRetiro(x: unknown): PedidoRetiro | string {
  if (!x || typeof x !== "object") return "No entendí lo que me mandaste.";
  const o = x as Record<string, unknown>;
  const id = typeof o.id === "string" ? o.id.trim() : "";
  if (!ID.test(id)) return "No sé de qué acopio es el retiro.";
  const idLocal = typeof o.idLocal === "string" ? o.idLocal.trim() : "";
  if (!ID_LOCAL.test(idLocal)) return "Falta la marca del retiro: recargá la página.";
  const renglones = (Array.isArray(o.renglones) ? o.renglones.slice(0, MAX_RENGLONES_ACOPIO) : [])
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => ({ i: Number(r.i), cant: r3(numeroAR(r.cant)) }))
    .filter((r) => Number.isInteger(r.i) && r.i >= 0 && Number.isFinite(r.cant) && r.cant > 0);
  return { id, idLocal, renglones, nota: linea(o.nota, 200) };
}

/** Suma lo que se lleva a lo retirado de cada renglón y arma el retiro. El
 *  mismo idLocal otra vez (doble clic, se cortó la respuesta) no retira dos
 *  veces: vuelve como estaba, con el retiro de antes. */
export function aplicarRetiro(
  a: { renglones: readonly RenglonAcopio[]; retiros: readonly Retiro[] },
  p: { idLocal: string; renglones: readonly { i: number; cant: number }[]; nota: string },
  quien: { usuario: string; nombre: string },
  ahora: string,
): { renglones: RenglonAcopio[]; retiro: Retiro; repetido: boolean } | string {
  const ya = a.retiros.find((r) => r.idLocal === p.idLocal);
  if (ya) return { renglones: a.renglones.map((r) => ({ ...r })), retiro: ya, repetido: true };
  const lleva = new Map<number, number>();
  for (const x of p.renglones) {
    const c = r3(x.cant);
    if (c > 0) lleva.set(x.i, r3((lleva.get(x.i) ?? 0) + c));
  }
  if (!lleva.size) return "Marcá cuánto se lleva de algún artículo.";
  const renglones = a.renglones.map((r) => ({ ...r }));
  const salen: RenglonRetiro[] = [];
  for (const [i, c] of [...lleva].sort((x, y) => x[0] - y[0])) {
    const r = renglones[i];
    if (!r) return "Ese artículo ya no está en el acopio: recargá.";
    const queda = pendienteDe(r);
    if (c > queda + 1e-9)
      return `De ${corto(r.tit || r.cod)} quedan ${cantTxt(queda)} por retirar: no se puede llevar ${cantTxt(c)}.`;
    r.retirado = r3((Number(r.retirado) || 0) + c);
    salen.push({ i, cod: r.cod, cant: c });
  }
  const n = a.retiros.reduce((m, r) => Math.max(m, Number(r.n) || 0), 0) + 1;
  const retiro: Retiro = { n, idLocal: p.idLocal, en: ahora, por: quien.usuario, nombre: quien.nombre, renglones: salen, nota: p.nota };
  return { renglones, retiro, repetido: false };
}

/** Deshace el último retiro que cuenta (un clic equivocado): el que lo
 *  entregó o quien administra los usuarios, como el Despachado. */
export function deshacerUltimoRetiro(
  a: { renglones: readonly RenglonAcopio[]; retiros: readonly Retiro[] },
  yo: { usuario: string; admin: boolean },
  ahora: string,
): { renglones: RenglonAcopio[]; retiros: Retiro[] } | string {
  let k = -1;
  for (let j = a.retiros.length - 1; j >= 0; j--)
    if (!a.retiros[j].deshecho) {
      k = j;
      break;
    }
  if (k < 0) return "No hay retiros para deshacer.";
  const ult = a.retiros[k];
  if (ult.por !== yo.usuario && !yo.admin)
    return `Lo entregó ${ult.nombre || ult.por}: solo esa persona o quien administra los usuarios lo puede deshacer.`;
  const renglones = a.renglones.map((r) => ({ ...r }));
  // Por su posición si sigue ahí; si el comprobante se editó (se sacó o se
  // movió un renglón), por código: en los renglones de ese código que tengan
  // retirado, del último para atrás.
  for (const x of ult.renglones) {
    let falta = r3(x.cant);
    const saca = (r: RenglonAcopio | undefined) => {
      if (!r || r.cod !== x.cod || !(falta > 0)) return;
      const baja = Math.min(falta, Number(r.retirado) || 0);
      r.retirado = r3((Number(r.retirado) || 0) - baja);
      falta = r3(falta - baja);
    };
    saca(renglones[x.i]);
    for (let j = renglones.length - 1; j >= 0 && falta > 0; j--) if (j !== x.i) saca(renglones[j]);
  }
  const retiros = a.retiros.map((r, j) => (j === k ? { ...r, deshecho: { en: ahora, por: yo.usuario } } : r));
  return { renglones, retiros };
}

/** La nota de crédito sobre la factura: `cants` por posición, como la nota.
 *  Tildada ("lo devuelto sale de lo que tenía sin retirar") baja la cantidad
 *  del acopio, hasta lo pendiente; lo que no alcanzó queda en `falto`.
 *  Destildada no cambia nada: es mercadería que se llevó y la trae. */
export function aplicarNota(
  rs: readonly RenglonAcopio[],
  cants: readonly number[],
  desdePendiente: boolean,
): { renglones: RenglonAcopio[]; cambios: CambioNota[]; falto: number } {
  const renglones = rs.map((r) => ({ ...r }));
  const cambios: CambioNota[] = [];
  if (!desdePendiente) return { renglones, cambios, falto: 0 };
  let falto = 0;
  renglones.forEach((r, i) => {
    const pide = r3(Number(cants[i]) || 0);
    if (!(pide > 0)) return;
    const baja = Math.min(pide, pendienteDe(r));
    falto = r3(falto + (pide - baja));
    if (baja > 0) {
      r.cant = r3(r.cant - baja);
      cambios.push({ i, cod: r.cod, baja: r3(baja) });
    }
  });
  return { renglones, cambios, falto };
}

/** Pasar a acopio una factura que ya tenía notas de crédito: cada nota baja
 *  lo que devolvió (por posición, como la nota), en orden. Queda por nota
 *  lo que bajó, para que si después se elimina, vuelva. */
export function aplicarNotasPrevias(
  rs: readonly RenglonAcopio[],
  notas: readonly { ref: string; cants: readonly number[] }[],
): { renglones: RenglonAcopio[]; notas: { ref: string; cambios: CambioNota[] }[] } {
  let renglones = rs.map((r) => ({ ...r }));
  const hechas: { ref: string; cambios: CambioNota[] }[] = [];
  for (const n of notas) {
    const r = aplicarNota(renglones, n.cants, true);
    renglones = r.renglones;
    if (r.cambios.length) hechas.push({ ref: n.ref, cambios: r.cambios });
  }
  return { renglones, notas: hechas };
}

/** Lo que volvió a para vender al anular (por posición) y todavía no se
 *  compensó: si después se elimina el comprobante o se hace una nota de
 *  crédito, eso ya está en el stock y no tiene que volver otra vez. */
export function restanteDevuelto(ajustes: readonly Ajuste[]): CambioNota[] {
  let k = -1;
  for (let j = ajustes.length - 1; j >= 0; j--)
    if (ajustes[j].tipo === "anulado") {
      k = j;
      break;
    }
  if (k < 0) return [];
  const resto = (ajustes[k].cambios ?? []).map((c) => ({ ...c }));
  for (const x of ajustes.slice(k + 1)) {
    if (x.tipo !== "compensado" && x.tipo !== "compensado-vuelto") continue;
    for (const c of x.cambios ?? []) {
      const r = resto.find((y) => y.i === c.i && y.cod === c.cod);
      if (r) r.baja = r3(r.baja + (x.tipo === "compensado" ? -c.baja : c.baja));
    }
  }
  return resto.filter((c) => c.baja > 0);
}

/** Cuánto se saca de nuevo del stock: todo lo que quedaba (al eliminar el
 *  comprobante, `cants` null) o, con una nota, hasta lo devuelto en cada
 *  posición. */
export function aCompensar(resto: readonly CambioNota[], cants: readonly number[] | null): CambioNota[] {
  return resto
    .map((c) => ({ i: c.i, cod: c.cod, baja: r3(cants ? Math.min(c.baja, Math.max(0, Number(cants[c.i]) || 0)) : c.baja) }))
    .filter((c) => c.baja > 0);
}

/** El remito de un retiro: lo que se llevó y lo que le quedaba después de
 *  ese retiro, por código (el comprobante pudo editarse y moverse los
 *  renglones). */
export function remitoDeRetiro(
  rs: readonly RenglonAcopio[],
  retiros: readonly Retiro[],
  n: number,
): { lleva: { cod: string; tit: string; cant: number }[]; queda: { cod: string; tit: string; cant: number }[] } {
  const ret = retiros.find((r) => r.n === n);
  const titDe = (cod: string, i?: number) => (i != null && rs[i]?.cod === cod ? rs[i].tit : (rs.find((r) => r.cod === cod)?.tit ?? ""));
  const lleva = (ret?.renglones ?? []).map((x) => ({ cod: x.cod, tit: titDe(x.cod, x.i), cant: r3(x.cant) }));
  const total = new Map<string, number>();
  for (const r of rs) total.set(r.cod, r3((total.get(r.cod) ?? 0) + (Number(r.cant) || 0)));
  for (const r of retiros)
    if (!r.deshecho && r.n <= n) for (const x of r.renglones) total.set(x.cod, r3((total.get(x.cod) ?? 0) - x.cant));
  const queda = [...total].filter(([, c]) => c > 0).map(([cod, cant]) => ({ cod, tit: titDe(cod), cant }));
  return { lleva, queda };
}

/** La nota se eliminó: lo que bajó vuelve a estar pendiente. */
export function deshacerNota(rs: readonly RenglonAcopio[], cambios: readonly CambioNota[]): RenglonAcopio[] {
  const renglones = rs.map((r) => ({ ...r }));
  for (const c of cambios) {
    const r = renglones[c.i];
    if (r && r.cod === c.cod) r.cant = r3(r.cant + c.baja);
  }
  return renglones;
}

/** El comprobante se editó (Recibo X): cada renglón toma la cantidad nueva y
 *  conserva lo retirado. Lo retirado de cada código se reparte en los
 *  renglones nuevos de ese código, en orden; si no entra, no se puede. */
export function rehacerTrasEditar(
  rs: readonly RenglonAcopio[],
  nuevos: readonly { cod: string; tit: string; cant: number }[],
  piezas: (cod: string) => Pieza[] | undefined,
): RenglonAcopio[] | string {
  const retirado = new Map<string, number>();
  for (const r of rs) if (r.retirado > 0) retirado.set(r.cod, r3((retirado.get(r.cod) ?? 0) + r.retirado));
  const base = renglonesDeDocumento(nuevos, (c) => {
    const viejo = rs.find((r) => r.cod === c && r.piezas);
    return viejo ? viejo.piezas : piezas(c);
  });
  const total = new Map<string, number>();
  for (const r of base) total.set(r.cod, r3((total.get(r.cod) ?? 0) + r.cant));
  for (const [cod, ret] of retirado) {
    const hay = total.get(cod) ?? 0;
    if (ret > hay + 1e-9) return `Ya retiró ${cantTxt(ret)} de ${cod}: no puede quedar en ${cantTxt(hay)}.`;
  }
  for (const r of base) {
    const queda = retirado.get(r.cod) ?? 0;
    if (!(queda > 0)) continue;
    const pone = Math.min(queda, r.cant);
    r.retirado = r3(pone);
    retirado.set(r.cod, r3(queda - pone));
  }
  return base;
}

const hayRetiros = (retiros: readonly Retiro[]): boolean => retiros.some((r) => !r.deshecho);

/** Con retiros, el comprobante no se cambia de depósito. */
export function revisarCambioDeposito(a: { dep: Dep; retiros: readonly Retiro[] }, nuevo: Dep): string | null {
  if (nuevo === a.dep || !hayRetiros(a.retiros)) return null;
  return `Ya retiró parte en ${NOMBRE_DEP[a.dep]}: no se le cambia el depósito.`;
}

/** Lo que hay en acopio de cada artículo, por depósito: lo pendiente de los
 *  acopios abiertos, con los combos separados en sus piezas guardadas. */
export function enAcopioPorArticulo(
  acopios: readonly { dep: Dep; estado: string; renglones: readonly RenglonAcopio[] }[],
): Record<string, { BA: number; TS: number }> {
  const por: Record<string, { BA: number; TS: number }> = {};
  const sumar = (cod: string, dep: Dep, cant: number) => {
    if (!cod || !(cant > 0)) return;
    const x = (por[cod] ??= { BA: 0, TS: 0 });
    x[dep] = r3(x[dep] + cant);
  };
  for (const a of acopios) {
    if (a.estado !== "abierto" || !esDep(a.dep)) continue;
    for (const r of a.renglones) {
      const p = pendienteDe(r);
      if (!(p > 0)) continue;
      if (r.piezas && r.piezas.length) for (const pz of r.piezas) sumar(pz.cod, a.dep, p * (Number(pz.cant) || 1));
      else sumar(r.cod, a.dep, p);
    }
  }
  return por;
}

export type CargaAcopio = {
  idLocal: string;
  sucursal: string;
  dep: Dep;
  clienteId: string | null;
  cliente: string;
  origen: string;
  renglones: { cod: string; tit: string; cant: number }[];
  descontar: boolean;
  nota: string;
};

/** Un acopio cargado a mano (los de hoy, de GBP o en papel). */
export function limpiarCarga(x: unknown): CargaAcopio | string {
  if (!x || typeof x !== "object") return "No entendí lo que me mandaste.";
  const o = x as Record<string, unknown>;
  const idLocal = typeof o.idLocal === "string" ? o.idLocal.trim() : "";
  if (!ID_LOCAL.test(idLocal)) return "Falta la marca del acopio: recargá la página.";
  const sucursal = typeof o.sucursal === "string" ? o.sucursal.trim() : "";
  if (!SUCURSALES_ACOPIO.includes(sucursal)) return "Elegí la razón social.";
  if (!esDep(o.dep)) return "Elegí el depósito donde lo retira.";
  const cliente = linea(o.cliente, 160);
  if (!cliente) return "Falta el cliente.";
  const clienteId = typeof o.clienteId === "string" && ID.test(o.clienteId.trim()) ? o.clienteId.trim() : null;
  const origen = linea(o.origen, 160);
  if (!origen) return "Escribí de dónde viene (la factura o el recibo de GBP).";
  const renglones = (Array.isArray(o.renglones) ? o.renglones.slice(0, MAX_RENGLONES_ACOPIO) : [])
    .filter((r): r is Record<string, unknown> => !!r && typeof r === "object")
    .map((r) => ({ cod: linea(r.cod, 60), tit: linea(r.tit, 160), cant: r3(numeroAR(r.cant)) }))
    .filter((r) => r.cod && Number.isFinite(r.cant) && r.cant > 0 && r.cant <= 100000);
  if (!renglones.length) return "Cargá al menos un artículo con cantidad.";
  return { idLocal, sucursal, dep: o.dep, clienteId, cliente, origen, renglones, descontar: o.descontar === true, nota: linea(o.nota, 200) };
}

/** Qué puede hacer cada uno. Retirar, el que despacha (el perfil Depósito ya
 *  lo tiene). Cargar a mano y anular, solo quien administra los usuarios de
 *  Punto: crean o borran mercadería que se le debe a un cliente. */
export function permisosAcopio(puede: (id: string) => boolean, admin: boolean): { retira: boolean; carga: boolean; anula: boolean } {
  return { retira: puede("despachar"), carga: admin, anula: admin };
}

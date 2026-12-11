// Dos cajas de efectivo por razón social (V.0.12.76): las reglas, sin base.
//
// Damián, 10/12/2026: "con respecto a las cajas necesito que la de efectivo
// una sea para comprobantes de ARCA y la otra cuenta Efectivo 2 para los
// comprobantes" y "el recibo que se emite, uno que cuente una y otra lo
// otro". Cada caja se abre y se cierra con su propio conteo ("Sí, conteo
// separado") y la S.R.L. se parte igual ("No, partila igual"): se decide por
// el tipo de comprobante, no por el CAE (la S.R.L. factura por ARCA desde
// Punto recién desde la V.0.12.87). Diseño: docs/superpowers/specs/2026-12-10-dos-cajas-de-efectivo-design.md
//
// - La factura (con CAE o interna) y sus notas van a la caja marcada "arca";
//   el Recibo X ("sin-comprobante") y el pedido interno, a la marcada "x".
// - Una razón social está "partida" cuando tiene las dos cajas de efectivo
//   activas. Sin partir, todo sigue como antes: una caja y un cierre.
//
// Sin ningún import a propósito: lo usan el servidor y las pruebas con node solo.

export type ClaseCaja = "arca" | "x";
/** Para qué comprobantes es una caja de efectivo: "" todos (como antes). */
export type ParaComprobantes = "" | "arca" | "x";

export type CajaEfe = {
  id: string;
  sucursal: string;
  tipo: string;
  activa: boolean;
  nombre: string;
  comprobantes: ParaComprobantes;
};

export function limpiarComprobantes(x: unknown): ParaComprobantes {
  return x === "arca" || x === "x" ? x : "";
}

const deEfectivo = (c: CajaEfe, sucursal: string) => c.activa && c.tipo === "efectivo" && c.sucursal === sucursal;

/** Las dos cajas de una razón social partida (la primera de cada marca, en el
 *  orden dado), o null si le falta alguna. */
export function cajasPartidas(cuentas: readonly CajaEfe[], sucursal: string): { arca: CajaEfe; x: CajaEfe } | null {
  const arca = cuentas.find((c) => deEfectivo(c, sucursal) && c.comprobantes === "arca");
  const x = cuentas.find((c) => deEfectivo(c, sucursal) && c.comprobantes === "x");
  return arca && x ? { arca, x } : null;
}

/** La caja de efectivo de una razón social sin partir: la primera activa. */
export function cajaPrincipal(cuentas: readonly CajaEfe[], sucursal: string): CajaEfe | null {
  return cuentas.find((c) => deEfectivo(c, sucursal)) ?? null;
}

/** De qué caja es un comprobante. Una nota, la de su factura. */
export function claseDeDoc(tipo: string, tipoDeSuFactura?: string | null): ClaseCaja {
  if (tipo === "nota-credito" || tipo === "nota-debito") return tipoDeSuFactura === "sin-comprobante" ? "x" : "arca";
  return tipo === "sin-comprobante" || tipo === "pedido-interno" ? "x" : "arca";
}

/** En una razón social partida, la caja de una venta cobrada en efectivo es
 *  la de su comprobante, venga lo que venga de la pantalla (una vieja puede
 *  mandar la otra). null = dejar la que eligió el que cobró (sin partir, otra
 *  forma de pago, o algo que no es un cobro). */
export function cajaDeVentaEfectivo(forma: string, tipoDoc: string, p: { arca: CajaEfe; x: CajaEfe } | null): CajaEfe | null {
  if (!p || (tipoDoc !== "factura" && tipoDoc !== "sin-comprobante")) return null;
  const f = String(forma || "");
  if (!(/^\s*01\s*[-.]/.test(f) || /efectivo/i.test(f))) return null;
  return p[claseDeDoc(tipoDoc)];
}

/** Una caja que se abre y se cierra. cuentaId null = no hay cuenta de
 *  efectivo cargada (la caja de la sucursal, como antes). */
export type CajaDeCierre = { cuentaId: string | null; clase: "todo" | ClaseCaja; nombre: string };

/** V.0.12.76: de qué caja es el historial que se pide. La pantalla de Caja
 *  pide una (la que se está mirando); Gerencia no pide ninguna y ve las dos.
 *  null = todos los de la sucursal. */
export function historialDeCaja(pedida: string | null, caja: CajaDeCierre): string | null {
  return pedida && caja.clase !== "todo" ? caja.cuentaId : null;
}

/** V.0.12.76: si guardar esta cuenta parte la razón social, la junta o cambia
 *  cuál caja es de facturas o de Recibo X. Con la caja abierta no se puede: lo
 *  ya cobrado (sin caja anotada) saltaría a la otra o quedaría afuera de todo
 *  cierre. Una cuenta nueva viene con un id que no está en `antes`. */
export function cambiaElArmado(antes: readonly CajaEfe[], cuenta: CajaEfe, sucursal: string): boolean {
  const clave = (cs: readonly CajaEfe[]) => {
    const p = cajasPartidas(cs, sucursal);
    return p ? p.arca.id + "|" + p.x.id : "";
  };
  return clave(antes) !== clave([...antes.filter((c) => c.id !== cuenta.id), cuenta]);
}

export function cajasDeCierre(cuentas: readonly CajaEfe[], sucursal: string): CajaDeCierre[] {
  const p = cajasPartidas(cuentas, sucursal);
  if (p)
    return [
      { cuentaId: p.arca.id, clase: "arca", nombre: p.arca.nombre },
      { cuentaId: p.x.id, clase: "x", nombre: p.x.nombre },
    ];
  const pr = cajaPrincipal(cuentas, sucursal);
  return [{ cuentaId: pr ? pr.id : null, clase: "todo", nombre: pr ? pr.nombre : "Efectivo" }];
}

/** Un comprobante cobrado en efectivo, con lo que hace falta para saber en
 *  qué caja entró. En las notas, facturaTipo y facturaCajaId son los de su
 *  factura. */
export type DocPlata = {
  tipo: string;
  total: number;
  cajaId: string | null;
  facturaTipo: string | null;
  facturaCajaId: string | null;
  dolares: { pesos?: number; vuelto?: number; usd?: number } | null;
};

export type Partidas = { arca: { id: string }; x: { id: string } };

/** Las dos cajas vistas desde una: la otra puede no saberse (el detalle de un
 *  cierre viejo, si después se dio de baja): con una marca que no es ninguna
 *  cuenta, lo que entró en la otra igual queda afuera de esta. */
export function partidasDeCaja(cuentaId: string, clase: ClaseCaja, otraId: string | null): Partidas {
  const otra = { id: otraId || "(la otra caja)" };
  return clase === "arca" ? { arca: { id: cuentaId }, x: otra } : { arca: otra, x: { id: cuentaId } };
}

/** La caja donde entró la plata de ese comprobante: la que quedó anotada si
 *  es una de las dos (lo cobrado antes de partir entró en la caja vieja, que
 *  pasó a ser una de ellas); si no, la de su clase. */
export function cajaDelDoc(d: DocPlata, p: Partidas): string {
  const nota = d.tipo === "nota-credito" || d.tipo === "nota-debito";
  const id = nota ? d.facturaCajaId : d.cajaId;
  if (id && (id === p.arca.id || id === p.x.id)) return id;
  return p[claseDeDoc(d.tipo, d.facturaTipo)].id;
}

const cent = (n: number) => Math.round((Number(n) || 0) * 100);

/** Lo que movió esa caja: pagada en dólares, en pesos cuenta lo que dio menos
 *  el vuelto (los dólares aparte); la nota de crédito resta. */
export function plataDeCaja(docs: readonly DocPlata[], cajaId: string, p: Partidas): { pesos: number; usd: number } {
  let pesos = 0, usd = 0;
  for (const d of docs) {
    if (cajaDelDoc(d, p) !== cajaId) continue;
    if (d.dolares) {
      pesos += cent(d.dolares.pesos ?? 0) - cent(d.dolares.vuelto ?? 0);
      usd += cent(d.dolares.usd ?? 0);
    } else pesos += d.tipo === "nota-credito" ? -cent(d.total) : cent(d.total);
  }
  return { pesos: pesos / 100, usd: usd / 100 };
}

/** En qué cajas entra el efectivo de un recibo de cuenta corriente: lo que
 *  cancela de cada clase, a su caja; lo que queda a favor, a la elegida. */
export function repartirCobranza(
  imputs: readonly { monto: number; tipo: string }[],
  total: number,
  p: Partidas,
  elegidaId: string,
): { cuentaId: string; monto: number }[] {
  const por = new Map<string, number>([[p.arca.id, 0], [p.x.id, 0]]);
  let imputado = 0;
  for (const i of imputs) {
    const id = p[claseDeDoc(i.tipo)].id;
    por.set(id, (por.get(id) ?? 0) + cent(i.monto));
    imputado += cent(i.monto);
  }
  const resto = cent(total) - imputado;
  if (resto > 0) por.set(elegidaId, (por.get(elegidaId) ?? 0) + resto);
  return [...por].filter(([, c]) => c > 0).map(([cuentaId, c]) => ({ cuentaId, monto: c / 100 }));
}

// ---------------------------------------------------------------------------
// Desglose del efectivo de un cierre (V.0.12.80). Damián, 10/12/2026: "Vos
// unificas todo y en gerencia desglosas no?" → "Una caja, Gerencia desglosa",
// "En cada cierre" y los cobros de cuenta corriente "según lo que cancela".
// Diseño: docs/superpowers/specs/2026-12-10-desglose-efectivo-design.md

/** Un cobro de cuenta corriente en efectivo (el movimiento) con lo que canceló
 *  su cobranza. Sin imputaciones: pago a cuenta o devolución. */
export type CobroCC = {
  monto: number;
  imputaciones: readonly { monto: number; tipo: string | null; facturaTipo: string | null }[];
};

/** De dónde vino el efectivo: facturas y sus notas, Recibo X (y pedidos
 *  internos), y lo que no cancela nada (pagos a cuenta y devoluciones). En
 *  pesos; los dólares cobrados, aparte. */
export type Desglose = { facturas: number; x: number; aCuenta: number; usd: { facturas: number; x: number } };

// Marcas que no son ninguna cuenta: cada comprobante cae en la de su clase.
const POR_CLASE: Partidas = { arca: { id: "arca" }, x: { id: "x" } };

export function desgloseEfectivo(cobrados: readonly DocPlata[], devueltos: readonly DocPlata[], cobros: readonly CobroCC[]): Desglose {
  const de = (clase: ClaseCaja) => {
    const a = plataDeCaja(cobrados, clase, POR_CLASE), b = plataDeCaja(devueltos, clase, POR_CLASE);
    return { pesos: cent(a.pesos) - cent(b.pesos), usd: cent(a.usd) - cent(b.usd) };
  };
  const f = de("arca"), x = de("x");
  let fc = f.pesos, xc = x.pesos, ac = 0;
  for (const c of cobros) {
    let resto = cent(c.monto);
    if (resto > 0)
      for (const i of c.imputaciones) {
        const toma = Math.min(cent(i.monto), resto);
        if (toma <= 0) continue;
        if (claseDeDoc(i.tipo ?? "factura", i.facturaTipo) === "x") xc += toma;
        else fc += toma;
        resto -= toma;
      }
    ac += resto;
  }
  return { facturas: fc / 100, x: xc / 100, aCuenta: ac / 100, usd: { facturas: f.usd / 100, x: x.usd / 100 } };
}

/** El desglose de varios cierres de una misma caja con una sola lectura: cada
 *  uno se lleva lo de su tiempo (desde, hasta], como el detalle del cierre. Lo
 *  cobrado y eliminado en un cierre posterior cuenta donde entró y resta en el
 *  cierre en que se eliminó (se devolvió); cobrado y eliminado en el mismo, no
 *  pesa. */
export function desglosesPorCierre(
  tramos: readonly { id: string; desde: Date; hasta: Date }[],
  docs: readonly (DocPlata & { createdAt: Date; eliminadoEn: Date | null })[],
  cobros: readonly (CobroCC & { fecha: Date })[],
): Record<string, Desglose> {
  const r: Record<string, Desglose> = {};
  const en = (t: Date, de: Date, a: Date) => t.getTime() > de.getTime() && t.getTime() <= a.getTime();
  for (const k of tramos) {
    const cobrados = docs.filter((d) => en(d.createdAt, k.desde, k.hasta) && (d.eliminadoEn == null || d.eliminadoEn.getTime() > k.hasta.getTime()));
    const devueltos = docs.filter((d) => d.eliminadoEn != null && d.createdAt.getTime() <= k.desde.getTime() && en(d.eliminadoEn, k.desde, k.hasta));
    r[k.id] = desgloseEfectivo(cobrados, devueltos, cobros.filter((c) => en(c.fecha, k.desde, k.hasta)));
  }
  return r;
}

/** Qué cierres llevan desglose, por sucursal: los de la caja única con un
 *  tiempo (desde). También las aperturas: lo que se cobra con la caja cerrada
 *  (una cobranza de cuenta corriente, un comprobante eliminado de noche) cae
 *  en el tiempo de la apertura. Los de una caja partida, no: ya son de una clase. */
export function tramosDeDesglose(
  cierres: readonly { id: string; sucursal: string; desde: string | null; hasta: string; caja?: string | null }[],
): Map<string, { id: string; desde: Date; hasta: Date }[]> {
  const r = new Map<string, { id: string; desde: Date; hasta: Date }[]>();
  for (const c of cierres) {
    if (!c.desde || c.caja) continue;
    const l = r.get(c.sucursal) ?? [];
    l.push({ id: c.id, desde: new Date(c.desde), hasta: new Date(c.hasta) });
    r.set(c.sucursal, l);
  }
  return r;
}

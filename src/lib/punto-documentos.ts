import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { linkDocumento } from "@/lib/punto-link";
import { moverStockEnTx, type StockArticulo } from "@/lib/punto-articulos";
import { arcaDe, caeParaPunto, olvidarIntento, vaPorArca, type ArcaPunto } from "@/lib/punto-arca";
import { esCuentaCorriente, revisarFacturaDePedido, TIPOS_DEUDA } from "@/lib/punto-cobranzas-reglas";
import { controlarVentaCC } from "@/lib/punto-cc";
import { cajaParaCobro, type Cuenta } from "@/lib/punto-cuentas-reglas";
import { cajaDeVentaEfectivo, cajasPartidas } from "@/lib/punto-cajas-reglas";
import { cajasEfeDe } from "@/lib/punto-cierres";
import { limpiarPagoDolares, type PagoDolares } from "@/lib/punto-dolares";
import { cambioEnVentaPartida, limpiarPagos, type ParteGuardada } from "@/lib/punto-pago-mixto";
import { cantidadDe } from "@/lib/punto-cantidad";
import { limpiarRedondeo } from "@/lib/punto-redondeo";
import { limpiarNotaPie } from "@/lib/punto-nota-pie";
import { depositoDeVenta } from "@/lib/punto-depositos";

/** V.0.12.25: el BNA venta que guardó /sistema/dolar (null si no hay). */
async function bnaVenta(): Promise<number | null> {
  try {
    const f = await prisma.setting.findUnique({ where: { key: "punto.dolar.cotizaciones" } });
    const v = f ? Number((JSON.parse(f.value) as { oficial?: { venta?: number } | null }).oficial?.venta) : Number.NaN;
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

// Lo que se emite en el sistema Punto, guardado en la base (migracion 50).
//
// Damian, 21/11/2026: "el presupuesto que emiti donde queda? deberian
// mostrarse todos los presupuestos y ver lo que estuve presupuestando o
// facturando". Hasta ahora todo vivia en la memoria de la pestaña: el
// presupuesto gastaba el numero y desaparecia, y la venta se perdia al
// recargar.
//
// Reglas que salen de aca:
// - El NUMERO lo da el servidor, adentro de la misma transaccion que crea el
//   documento (PuntoNumerador). Dos puestos, o una pestaña recargada, nunca
//   sacan el mismo. La numeracion solo sube: el navegador manda el numero que
//   mostraba ("desde") y se usa el mayor entre ese y el ultimo + 1.
// - Se guarda TODO lo de ese momento (renglones con precio y costo, cliente,
//   forma de pago, descuento, recargo): si mañana cambia la lista, el
//   presupuesto de hoy no cambia.
// - idLocal unico: el reintento de un mismo documento devuelve el que ya
//   estaba, sin gastar otro numero.
// - Las facturas de Punto todavia NO van a ARCA: no tienen CAE. Nada de aca
//   toca src/lib/afip.
// - Lo emitido no se borra.

export const MAX_RENGLONES = 300;
export const MAX_LISTADO = 500;

export type Tipo =
  | "presupuesto"
  | "factura"
  | "remito"
  | "pedido-interno"
  | "sin-comprobante"
  | "nota-credito"
  | "nota-debito";
const TIPO_DE_LETRA: Record<string, Tipo> = {
  A: "factura",
  B: "factura",
  X: "presupuesto",
  R: "remito",
  P: "pedido-interno",
};
export const TIPOS: Tipo[] = [
  "presupuesto",
  "factura",
  "remito",
  "pedido-interno",
  "sin-comprobante",
  "nota-credito",
  "nota-debito",
];
const SUCURSALES = ["srl", "cnc", "tsl"];

export type Renglon = {
  cod: string;
  tit: string;
  cant: number;
  /** Precio de contado unitario, el que uso el ticket. */
  contado: number;
  /** Precio en 1 pago (Lista 2). */
  unPago: number;
  /** Costo con IVA unitario de ese momento. */
  costo: number;
  iva: number;
};

export type DocumentoNuevo = {
  idLocal: string;
  comp: string;
  letra: string | null;
  tipo: Tipo;
  sucursal: string;
  pv: string;
  desdeNumero: number;
  desdePedido: number;
  vendedor: string;
  puesto: string;
  cliente: { id: string; n: string; t: string; doc: string };
  forma: string;
  recargo: number;
  desc: number;
  deposito: string;
  traida: boolean;
  renglones: Renglon[];
  bruto: number;
  descuento: number;
  total: number;
  origenId: string | null;
  /** Solo en un presupuesto: el presupuesto viejo que este pone a precios de
   *  hoy (V.0.99.82). El viejo queda como estaba. */
  actualizaDe: string | null;
  /** La venta del servidor (PuntoVenta, src/lib/punto-ventas.ts) de la que
   *  sale este comprobante: al emitir pasa a "cobrada" (V.0.99.82). */
  ventaId: string | null;
  /** V.0.12.18: la cuenta de Cuentas y gastos donde entra la plata (la caja
   *  que elige el que cobra). Null = no se eligio (presupuesto, cuenta
   *  corriente, o la sucursal no tiene cuentas cargadas). */
  cuentaId: string | null;
  /** V.0.12.25: el pago en dólares tal como llegó (lo revisa crear()). */
  dolares: unknown;
  /** V.0.12.108: las dos formas de pago tal como llegaron, la principal
   *  primero (las revisa crear(); ver src/lib/punto-pago-mixto.ts). */
  pagos: unknown;
  /** V.0.12.29: lo que se redondeó el total al peso (entre −0,50 y 0,50). */
  redondeo: number;
  /** V.0.12.36: las anotaciones que salen al pie del PDF ("" = ninguna). */
  notaPie: string;
  /** V.0.12.192: el pedido de la tienda web del que sale. Lo pone solo el
   *  servidor (punto-venta-web.ts), nunca la pantalla. */
  web: VentaWeb | null;
  /** V.0.12.194: una venta web de antes. El día en que se pagó (si no, ahora) y
   *  sin tocar el stock. También lo pone solo el servidor. */
  fecha?: Date | null;
  sinStock?: boolean;
};
export type VentaWeb = { orden: string; numero: number; firma: string };

export type DocumentoGuardado = {
  id: string;
  createdAt: string;
  tipo: string;
  comp: string;
  letra: string | null;
  sucursal: string;
  pv: string;
  numero: number | null;
  pedido: number;
  /** "B 0003-00048214", o "P-2842" en la venta sin comprobante. */
  nroTexto: string;
  /** El usuario que lo emitio: en una venta, el que COBRO (el cajero). */
  usuario: string;
  /** Su nombre para mostrar (AdminUser.nombre; si no tiene, el usuario).
   *  V.0.99.82, Damian: "despues pasa a caja, que figure el nombre de quien
   *  le cobra en caja". */
  cobroNombre: string;
  /** El que atendio y tomo el pedido: "que figure el nombre del primer
   *  vendedor que lo atiende". En un ticket de caja es el que armo la venta,
   *  no el cajero (lo pone el servidor, ver ventaParaEmitir). */
  vendedor: string;
  puesto: string;
  cliente: string;
  total: number;
  origenId: string | null;
  datos: unknown;
  /** Eliminado desde Comprobantes (no se borra: se marca). */
  eliminado: { en: string; por: string } | null;
  /** El link firmado al PDF, para mandarle al cliente (src/lib/punto-link.ts). */
  link: string | null;
};

/** Texto que vuelve a la pagina adentro de innerHTML (Caja, Contable...):
 *  sin < ni >, asi no se puede leer como etiqueta. Las comillas y el & se
 *  dejan: estan en titulos de verdad (ESPIGA 1/2", "LAVATORIO & BIDET") y la
 *  pagina igual los escapa donde hace falta. */
const texto = (v: unknown, max: number) =>
  typeof v === "string" ? v.replace(/[<>]/g, "").trim().slice(0, max) : "";
const plata = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n >= 0 && n < 1e11 ? Math.round(n * 100) / 100 : NaN;
};
const entero = (v: unknown, min: number, max: number) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : min;
};

/** Un id de la base (cuid): letras, numeros, - y _. */
export const ID_VALIDO = /^[A-Za-z0-9_-]{8,40}$/;

/** Lo que manda el navegador, revisado. Lo que no tiene forma de documento
 *  se rechaza con el motivo, para que la pantalla lo diga. */
export function limpiarDocumento(x: unknown): { doc: DocumentoNuevo } | { error: string } {
  if (!x || typeof x !== "object") return { error: "No llegó el comprobante." };
  const o = x as Record<string, unknown>;
  // v2 desde el 22/11/2026, cuando Punto dejo de ser demo y la numeracion
  // arranco de cero. Una pestaña que quedo abierta con la pagina vieja
  // mandaria los numeros inventados de antes ("desde" 908, 48214...) y
  // arrancaria la serie ahi: se le pide recargar.
  if (Number(o.v) < 2 || !Number.isFinite(Number(o.v)))
    return { error: "Hay una versión nueva de Punto: recargá la página (F5) y volvé a emitir. No se guardó nada." };

  const idLocal = texto(o.idLocal, 64);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(idLocal)) return { error: "Falta la marca del comprobante (idLocal)." };

  const letra = o.letra == null || o.letra === "" ? null : texto(o.letra, 1).toUpperCase();
  if (letra !== null && !TIPO_DE_LETRA[letra]) return { error: "Ese tipo de comprobante no existe." };
  const tipo: Tipo = letra ? TIPO_DE_LETRA[letra] : "sin-comprobante";

  const sucursal = texto(o.sucursal, 8);
  if (!SUCURSALES.includes(sucursal)) return { error: "Falta la sucursal." };
  const pv = texto(o.pv, 5);
  if (!/^\d{4,5}$/.test(pv)) return { error: "Falta el punto de venta." };

  const crudos = Array.isArray(o.renglones) ? o.renglones : [];
  if (!crudos.length) return { error: "El comprobante no tiene artículos." };
  if (crudos.length > MAX_RENGLONES) return { error: `Son más de ${MAX_RENGLONES} renglones.` };
  const renglones: Renglon[] = [];
  for (const r of crudos) {
    if (!r || typeof r !== "object") return { error: "Hay un renglón vacío." };
    const ro = r as Record<string, unknown>;
    const cod = texto(ro.cod, 60);
    const tit = texto(ro.tit, 200);
    // V.0.12.26: con decimales ("1 caño, poner 0.5"), hasta 3.
    const cant = cantidadDe(ro.cant) ?? 0;
    const contado = plata(ro.contado);
    const unPago = plata(ro.unPago);
    const costo = plata(ro.costo);
    if (!cod || !tit || cant <= 0 || !Number.isFinite(contado))
      return { error: `El renglón ${cod || "sin código"} está incompleto.` };
    const iva = Number(ro.iva);
    renglones.push({
      cod,
      tit,
      cant,
      contado,
      unPago: Number.isFinite(unPago) ? unPago : contado,
      costo: Number.isFinite(costo) ? costo : 0,
      iva: iva === 10.5 || iva === 21 || iva === 27 || iva === 0 ? iva : 21,
    });
  }

  const total = plata(o.total);
  const bruto = plata(o.bruto);
  const descuento = plata(o.descuento);
  if (!Number.isFinite(total)) return { error: "El total no es un número." };

  const cli = (o.cliente && typeof o.cliente === "object" ? o.cliente : {}) as Record<string, unknown>;
  const recargo = Number(o.recargo);
  const origenId = texto(o.origenId, 40) || null;
  // "Actualizar a precios de hoy" (V.0.99.82): solo tiene sentido en un
  // presupuesto nuevo. Que exista y sea un presupuesto lo mira
  // crearDocumento, adentro de la transaccion.
  const actualizaDe = letra === "X" ? texto(o.actualizaDe, 40) || null : null;
  if (actualizaDe && !ID_VALIDO.test(actualizaDe)) return { error: "No sé qué presupuesto estás actualizando." };
  const ventaId = texto(o.ventaId, 40) || null;
  if (ventaId && !ID_VALIDO.test(ventaId)) return { error: "No sé de qué venta sale este comprobante." };
  const cuentaId = letra === "X" ? null : texto(o.cuentaId, 40) || null;
  const dolares = letra === "X" ? null : o.dolares ?? null;
  const pagos = letra === "X" ? null : o.pagos ?? null;
  if (cuentaId && !ID_VALIDO.test(cuentaId)) return { error: "No sé en qué caja entra la plata." };

  return {
    doc: {
      idLocal,
      comp: texto(o.comp, 40) || (letra ? `Comprobante ${letra}` : "Sin comprobante"),
      letra,
      tipo,
      sucursal,
      pv,
      desdeNumero: entero(o.desdeNumero, 1, 99_999_999),
      desdePedido: entero(o.desdePedido, 1, 99_999_999),
      vendedor: texto(o.vendedor, 60) || "?",
      puesto: texto(o.puesto, 60) || "?",
      cliente: {
        id: texto(cli.id, 60),
        n: texto(cli.n, 120) || "Consumidor final",
        t: texto(cli.t, 40),
        doc: texto(cli.doc, 20),
      },
      forma: texto(o.forma, 60),
      recargo: Number.isFinite(recargo) && recargo > 0 && recargo < 10 ? recargo : 1,
      desc: entero(o.desc, 0, 100),
      // V.0.12.45: CONESA SRL y SANITARIOS CNC, siempre del de Buenos Aires.
      ...depositoDeVenta(sucursal, texto(o.deposito, 4), o.traida === true),
      renglones,
      bruto: Number.isFinite(bruto) ? bruto : 0,
      descuento: Number.isFinite(descuento) ? descuento : 0,
      total,
      origenId,
      actualizaDe,
      ventaId,
      cuentaId,
      dolares,
      pagos,
      redondeo: limpiarRedondeo(o.redondeo),
      notaPie: limpiarNotaPie(o.notaPie),
      web: null,
    },
  };
}

const pad8 = (n: number) => String(n).padStart(8, "0");
/** El punto de venta como lo muestra Punto: 12 -> "0012". */
const pv4 = (n: number) => String(n).padStart(4, "0");

/** Prefijo de los numeradores desde que Punto arranco de cero (22/11/2026,
 *  migracion 53). Los de antes (sin prefijo) eran de la demo y se ignoran. */
const NUMERADOR = "n2:";

function aGuardado(d: {
  id: string;
  createdAt: Date;
  tipo: string;
  comp: string;
  letra: string | null;
  sucursal: string;
  pv: string;
  numero: number | null;
  pedido: number;
  usuario: string;
  vendedor: string;
  puesto: string;
  cliente: string;
  total: number;
  origenId: string | null;
  datos: Prisma.JsonValue;
  eliminadoEn?: Date | null;
  eliminadoPor?: string | null;
}): DocumentoGuardado {
  return {
    id: d.id,
    createdAt: d.createdAt.toISOString(),
    tipo: d.tipo,
    comp: d.comp,
    letra: d.letra,
    sucursal: d.sucursal,
    pv: d.pv,
    numero: d.numero,
    pedido: d.pedido,
    nroTexto: d.letra && d.numero != null ? `${d.letra} ${d.pv}-${pad8(d.numero)}` : `P-${d.pedido}`,
    usuario: d.usuario,
    // El nombre de verdad lo pone conNombres() (lee la tabla de usuarios);
    // hasta entonces, el usuario.
    cobroNombre: d.usuario,
    vendedor: d.vendedor,
    puesto: d.puesto,
    cliente: d.cliente,
    total: d.total,
    origenId: d.origenId,
    datos: paraLaPantalla(d.datos),
    eliminado: d.eliminadoEn ? { en: d.eliminadoEn.toISOString(), por: d.eliminadoPor ?? "?" } : null,
    link: linkDocumento(d.id),
  };
}

/** Les pone a los documentos el nombre de quien los emitio (cobroNombre),
 *  de una sola consulta para toda la lista. "admin" no esta en la tabla
 *  (src/lib/usuarios.ts) y queda como "admin". Si la tabla no contesta,
 *  quedan los usuarios: un nombre que falta no puede hacer fallar un
 *  comprobante que ya se guardo (la pantalla diria "no se pudo" y se
 *  volveria a emitir). */
async function conNombres<T extends DocumentoGuardado>(docs: T[]): Promise<T[]> {
  const usuarios = [...new Set(docs.map((d) => d.usuario))];
  if (!usuarios.length) return docs;
  try {
    const filas = await prisma.adminUser.findMany({
      where: { username: { in: usuarios } },
      select: { username: true, nombre: true },
    });
    const nombres = new Map(filas.map((f) => [f.username, f.nombre.replace(/[<>]/g, "").trim()]));
    for (const d of docs) d.cobroNombre = nombres.get(d.usuario) || d.usuario;
  } catch {
    // Quedan los usuarios (ver arriba).
  }
  return docs;
}

async function conNombre(doc: DocumentoGuardado): Promise<DocumentoGuardado> {
  return (await conNombres([doc]))[0];
}

/** Lo guardado, menos lo que es solo del servidor: las marcas de las
 *  ediciones y las versiones anteriores (pueden ser muchos renglones). */
function paraLaPantalla(datos: Prisma.JsonValue): unknown {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) return datos;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { marcas, anteriores, ...resto } = datos as Record<string, unknown>;
  return resto;
}

/** El numero que sigue de una serie, adentro de la transaccion. El lock de
 *  la fila dura hasta el COMMIT: dos puestos a la vez esperan uno al otro.
 *  Si el documento no se crea, el ROLLBACK deshace la suba y no hay huecos.
 *  Solo sube: el mayor entre el ultimo + 1 y el que mostraba la pantalla,
 *  pero nunca mas de 1000 de un saque: un error de tipeo al corregir el
 *  numero ("482150" en vez de "48215") no quema la serie para siempre. */
async function siguiente(tx: Prisma.TransactionClient, clave: string, desde: number): Promise<number> {
  // Una serie que todavia no existe arranca en lo que mando la pantalla (asi
  // se puede seguir la numeracion de GBP corrigiendo el numero a mano). El
  // pedido no tiene eso: un numero viejo guardado en una compu (el P-2842 de
  // la demo) no puede arrancarlo.
  const inicio = clave.endsWith("pedido") ? Math.min(desde, 1000) : desde;
  const filas = await tx.$queryRaw<{ ultimo: number }[]>`
    INSERT INTO "PuntoNumerador" ("clave", "ultimo") VALUES (${clave}, ${inicio}::int)
    ON CONFLICT ("clave") DO UPDATE
      SET "ultimo" = GREATEST(
        "PuntoNumerador"."ultimo" + 1,
        LEAST(EXCLUDED."ultimo", "PuntoNumerador"."ultimo" + 1000)
      )
    RETURNING "ultimo"::int AS "ultimo"`;
  const n = Number(filas[0]?.ultimo);
  if (!Number.isInteger(n) || n < 1) throw new Error("No se pudo numerar el comprobante.");
  return n;
}

/** El numero del pedido tomado (V.0.99.82, src/lib/punto-ventas.ts): de la
 *  misma serie "pedido" que los comprobantes, asi un P-NNNN no se repite
 *  entre un pedido y una venta. Adentro de la transaccion que lo guarda. */
export function siguientePedido(tx: Prisma.TransactionClient): Promise<number> {
  return siguiente(tx, `${NUMERADOR}pedido`, 1);
}

/** El numero del pedido a proveedor, OC-0001 (V.0.99.82,
 *  src/lib/punto-compras.ts): una serie propia, "n2:compra", que arranca en
 *  1. Adentro de la transaccion que lo crea, como los comprobantes: si el
 *  pedido no se guarda, el numero no se gasta. */
export function siguienteCompra(tx: Prisma.TransactionClient): Promise<number> {
  return siguiente(tx, `${NUMERADOR}compra`, 1);
}

/** El numero del recibo de cobranza de cuenta corriente (V.0.11.289,
 *  src/lib/punto-cobranzas.ts): una serie por razon social ("srl:recibo"),
 *  que arranca en 1. El lock de la fila tambien pone en fila a dos cobros de
 *  la misma razon social a la vez: el segundo ve lo que ya cobro el primero. */
/** El numero del remito de devolucion al proveedor, RD-00000001 (V.0.12.39,
 *  src/lib/punto-scrap.ts): una serie unica, "n2:devolucion", que arranca en
 *  1. Adentro de la transaccion que lo crea: si no se guarda, no se gasta. */
export function siguienteDevolucion(tx: Prisma.TransactionClient): Promise<number> {
  return siguiente(tx, `${NUMERADOR}devolucion`, 1);
}

/** El numero del acopio, "Acopio 12" (V.0.12.95, src/lib/punto-acopio.ts):
 *  una serie unica, "n2:acopio", que arranca en 1. Adentro de la transaccion
 *  que lo crea: si no se guarda, no se gasta. */
export function siguienteAcopio(tx: Prisma.TransactionClient): Promise<number> {
  return siguiente(tx, `${NUMERADOR}acopio`, 1);
}

/** El numero del envio de Buenos Aires a Cordoba, TR-00000001
 *  (src/lib/punto-transferencia.ts): una serie unica, "n2:transferencia", que
 *  arranca en 1. Adentro de la transaccion que lo crea: si no se guarda, no
 *  se gasta. */
export function siguienteTransferencia(tx: Prisma.TransactionClient): Promise<number> {
  return siguiente(tx, `${NUMERADOR}transferencia`, 1);
}

export function siguienteRecibo(tx: Prisma.TransactionClient, sucursal: string): Promise<number> {
  if (!SUCURSALES.includes(sucursal)) throw new Error("Esa razón social no existe.");
  return siguiente(tx, `${NUMERADOR}${sucursal}:recibo`, 1);
}

function esRepetido(e: unknown): boolean {
  return e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";
}

// ------------------------------------------------- LA VENTA QUE SE EMITE
// Desde la V.0.99.82 la venta que se arma vive en el servidor (PuntoVenta,
// src/lib/punto-ventas.ts). Al emitir, la pagina dice de cual sale el
// comprobante (ventaId) y aca, en la MISMA transaccion que lo crea, la venta
// pasa a "cobrada" con el id del comprobante (un presupuesto no la cierra:
// ver ventaParaEmitir). Asi:
// - dos cajeros, o dos pestañas, que emiten el mismo ticket a la vez no lo
//   cobran dos veces: el FOR UPDATE hace esperar al segundo, que despues la
//   ve cobrada;
// - si el comprobante no se crea, la venta sigue como estaba (ROLLBACK);
// - el vendedor de un ticket de caja es el que armo la venta, no el cajero:
//   asi la comision queda con el vendedor. Lo pone el servidor, no la pagina.
// Se emite solo lo que esta en las manos del que emite: su venta armandose,
// o el ticket que el mismo tomo en la caja.

type VentaAEmitir =
  /** cerrar: la venta pasa a "cobrada" con este comprobante. Un presupuesto
   *  no la cierra. */
  | { vendedor: string | null; cerrar: boolean }
  | { error: string }
  /** Ya se cobro con ESTE mismo comprobante (dos envios iguales a la vez). */
  | { yaEmitido: DocumentoGuardado };

// Un presupuesto (letra X) no cobra nada: la venta de la que sale no pasa a
// "cobrada". La que se estaba armando queda como estaba (la pagina la vacia
// sola con el guardado de siempre). Un ticket que el cajero tomo en la caja
// no se presupuesta: el cliente vino a pagar, y si se cerrara con un
// presupuesto saldria de la caja sin cobrarse.
async function ventaParaEmitir(
  tx: Prisma.TransactionClient,
  ventaId: string,
  usuario: string,
  idLocal: string,
  letra: string | null,
  sucursal: string,
): Promise<VentaAEmitir> {
  const bloqueo = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "PuntoVenta" WHERE "id" = ${ventaId} FOR UPDATE`;
  const v = bloqueo.length ? await tx.puntoVenta.findUnique({ where: { id: ventaId } }) : null;
  if (!v) return { error: "Esa venta ya no está en el servidor: recargá la página. No se emitió nada." };
  const presupuesto = letra === "X";
  switch (v.estado) {
    case "armando":
      return v.usuario === usuario
        ? { vendedor: null, cerrar: !presupuesto }
        : { error: "Esa venta es de otro usuario: recargá la página. No se emitió nada." };
    case "cobrando":
      if (v.tomadoPor !== usuario) return { error: `La está cobrando ${v.tomadoPor || "otro cajero"}.` };
      if (presupuesto) return { error: "Un ticket de caja se cobra con factura, remito o venta sin comprobante." };
      // V.0.12.17. Damián: "en comprobante no permite cambiar de sucursal o
      // punto de venta donde se va a cobrar una vez confirmado el pedido; que
      // se permita". El cajero que lo tiene lo cobra con cualquiera de SUS
      // sucursales: que esa sucursal sea suya ya lo controla /sistema/documentos
      // antes de llegar aca. El CUIT y la serie salen de la sucursal elegida,
      // igual que en una venta comun.
      return { vendedor: v.vendedor, cerrar: true };
    case "cobrada": {
      const doc = v.documentoId ? await tx.puntoDocumento.findUnique({ where: { id: v.documentoId } }) : null;
      if (doc && doc.idLocal === idLocal) return { yaEmitido: aGuardado(doc) };
      return { error: doc ? `Esa venta ya se cobró (${aGuardado(doc).nroTexto}).` : "Esa venta ya se cobró." };
    }
    case "en-caja":
      return { error: "Esa venta está esperando en la caja: tomala desde la caja para cobrarla." };
    case "borrador":
      return { error: "Esa venta quedó como borrador: retomala antes de emitirla." };
    case "anulada":
      return { error: "Esa venta se anuló." };
    case "pedido":
      return { error: "Eso es un pedido tomado: no se emite directo." };
    default:
      return { error: "Esa venta no se puede emitir." };
  }
}

/** La venta queda cobrada con ese comprobante y suelta la pestaña: ahi se
 *  puede empezar otra. */
async function cerrarVenta(
  tx: Prisma.TransactionClient,
  ventaId: string,
  documentoId: string,
  // V.0.12.17: la venta queda con la sucursal con la que se cobro (el cajero
  // la pudo cambiar al cobrarla).
  sucursal: string,
): Promise<void> {
  await tx.puntoVenta.update({
    where: { id: ventaId },
    data: { estado: "cobrada", documentoId, sucursal, lugar: null, version: { increment: 1 } },
  });
}

type Emitido = { doc: DocumentoGuardado; repetido: boolean; stock?: StockArticulo[] } | { error: string };

/** Lo emitido que se puede cambiar despues (V.0.11.192): lo que no es fiscal.
 *  La factura solo si es interna (sin CAE); la que tiene CAE se corrige con
 *  nota de credito. Las notas no: van atadas a su factura. */
const EDITABLES = ["presupuesto", "pedido-interno", "sin-comprobante", "remito", "factura"];

/** El documento que vuelve, con el nombre de quien lo emitio. */
async function conNombreSiHay(r: Emitido): Promise<Emitido> {
  return "doc" in r ? { ...r, doc: await conNombre(r.doc) } : r;
}

export async function crearDocumento(d: DocumentoNuevo, usuario: string): Promise<Emitido> {
  return conNombreSiHay(await crear(d, usuario));
}

async function crear(d: DocumentoNuevo, usuario: string): Promise<Emitido> {
  const ya = await prisma.puntoDocumento.findUnique({ where: { idLocal: d.idLocal } });
  if (ya) return { doc: aGuardado(ya), repetido: true };

  // V.0.12.18: la caja donde entra la plata. Tiene que ser de esta sucursal,
  // estar activa y ser del tipo de la forma de pago; si no, no se emite nada.
  // V.0.12.108: lo mismo para cada forma de pago de una venta con dos.
  type Caja = { id: string; nombre: string; tipo: string };
  const cajaDeParte = async (forma: string, cuentaId: string | null): Promise<{ caja: Caja | null } | { error: string }> => {
    // V.0.12.76: con dos cajas de efectivo, la factura va a la de facturas y el
    // Recibo X a la otra, sola (Damián: "uno que cuente una y otra lo otro").
    const sola =
      d.tipo === "factura" || d.tipo === "sin-comprobante"
        ? cajaDeVentaEfectivo(forma, d.tipo, cajasPartidas(await cajasEfeDe(prisma, d.sucursal), d.sucursal))
        : null;
    if (sola) return { caja: { id: sola.id, nombre: sola.nombre, tipo: "efectivo" } };
    if (!cuentaId) return { caja: null };
    const k = await prisma.puntoCuenta.findUnique({ where: { id: cuentaId } });
    const mal = cajaParaCobro(k ? { sucursal: k.sucursal, tipo: k.tipo as Cuenta["tipo"], activa: k.activa } : null, d.sucursal, forma);
    if (mal || !k) return { error: mal ?? "Esa caja ya no está." };
    return { caja: { id: k.id, nombre: k.nombre, tipo: k.tipo } };
  };
  const cp = await cajaDeParte(d.forma, d.cuentaId);
  if ("error" in cp) return cp;
  const caja = cp.caja;

  // V.0.12.108: cobrada con dos formas de pago (Damián, 15/12/2026: "tenemos
  // que poner 2 modalidades de pago"). Solo en un cobro, sin dólares; cada
  // parte con su caja. La principal es la de arriba (d.forma, d.cuentaId).
  let pagos: ParteGuardada[] | null = null;
  if (d.pagos != null) {
    if (d.tipo !== "factura" && d.tipo !== "sin-comprobante")
      return { error: "Dos formas de pago, solo en una factura o un Recibo X. No se emitió nada." };
    if (d.dolares != null) return { error: "En una venta con dos formas de pago no se cobra en dólares. No se emitió nada." };
    const lp = limpiarPagos(d.pagos, d.total, d.forma);
    if (lp && "error" in lp) return lp;
    if (lp) {
      const [p0, p1] = lp.pagos;
      if (p1.cuentaId && !ID_VALIDO.test(p1.cuentaId))
        return { error: "No sé en qué caja entra la otra forma de pago. No se emitió nada." };
      const c1 = await cajaDeParte(p1.forma, p1.cuentaId);
      if ("error" in c1) return c1;
      pagos = [
        { forma: p0.forma, monto: p0.monto, ...(caja ? { caja } : {}) },
        { forma: p1.forma, monto: p1.monto, ...(c1.caja ? { caja: c1.caja } : {}) },
      ];
    }
  }

  // V.0.12.25: pagó en dólares (en efectivo, una factura o un recibo). Se
  // revisa contra el BNA venta que tiene el servidor y queda asentado.
  let dolares: (PagoDolares & { en: string }) | null = null;
  if (d.dolares != null) {
    if (!/^\s*01\s*[-.]/.test(d.forma) || !["factura", "sin-comprobante"].includes(d.tipo))
      return { error: "En dólares se cobra en efectivo, con factura o recibo. No se emitió nada." };
    const r = limpiarPagoDolares(d.dolares, d.total, await bnaVenta());
    if (!r) return { error: "No entendí el pago en dólares. No se emitió nada." };
    if ("error" in r) return { error: r.error + " No se emitió nada." };
    dolares = { ...r.dolares, en: new Date().toISOString() };
  }

  const datos = {
    v: 1,
    cliente: d.cliente,
    forma: d.forma,
    recargo: d.recargo,
    desc: d.desc,
    deposito: d.deposito,
    traida: d.traida,
    renglones: d.renglones,
    bruto: d.bruto,
    descuento: d.descuento,
    fiscal: false,
    ...(caja ? { caja } : {}),
    ...(dolares ? { dolares } : {}),
    ...(pagos ? { pagos } : {}),
    ...(d.redondeo ? { redondeo: d.redondeo } : {}),
    // V.0.12.36: las anotaciones del pie del PDF (solo en el papel).
    ...(d.notaPie ? { notaPie: d.notaPie } : {}),
    ...(d.web ? { web: d.web } : {}),
    ...(d.sinStock ? { stock: STOCK_APARTE } : {}),
    // El presupuesto viejo que este pone a precios de hoy. No es origenId:
    // ese quiere decir "se vendio de", y el viejo no se vendio.
    ...(d.actualizaDe ? { actualizaDe: d.actualizaDe } : {}),
  };
  try {
    return await prisma.$transaction(async (tx): Promise<{ doc: DocumentoGuardado; repetido: boolean } | { error: string }> => {
      // La venta primero: si no se puede emitir, se corta antes de gastar
      // un numero.
      let vendedor = d.vendedor;
      let cerrar = false;
      if (d.ventaId) {
        const v = await ventaParaEmitir(tx, d.ventaId, usuario, d.idLocal, d.letra, d.sucursal);
        if ("error" in v) return v;
        if ("yaEmitido" in v) return { doc: v.yaEmitido, repetido: true };
        if (v.vendedor) vendedor = v.vendedor;
        cerrar = v.cerrar;
      }
      if (d.actualizaDe) {
        const viejo = await tx.puntoDocumento.findUnique({ where: { id: d.actualizaDe }, select: { tipo: true } });
        if (!viejo || viejo.tipo !== "presupuesto")
          return { error: "El presupuesto que querés actualizar no está. No se guardó nada." };
      }
      // V.0.11.302: la factura de un pedido interno (cuenta corriente: se
      // retiro con el pedido y se factura al pagar). No mueve stock ni suma
      // deuda; ver revisarFacturaDePedido en src/lib/punto-cobranzas-reglas.ts.
      let dePedido: { id: string; nro: string } | null = null;
      if (d.origenId) {
        await tx.$queryRaw`SELECT "id" FROM "PuntoDocumento" WHERE "id" = ${d.origenId} FOR UPDATE`;
        const origen = await tx.puntoDocumento.findUnique({
          where: { id: d.origenId },
          select: { id: true, tipo: true, sucursal: true, total: true, pv: true, numero: true, pedido: true, eliminadoEn: true, datos: true },
        });
        const esPedido = origen?.tipo === "pedido-interno";
        if (esPedido && origen) {
          const od = (origen.datos && typeof origen.datos === "object" && !Array.isArray(origen.datos) ? origen.datos : {}) as Record<string, unknown>;
          const mal = revisarFacturaDePedido(
            {
              tipo: origen.tipo,
              sucursal: origen.sucursal,
              total: Number(origen.total),
              eliminado: !!origen.eliminadoEn,
              renglones: Array.isArray(od.renglones) ? (od.renglones as { cod?: unknown; cant?: unknown }[]) : [],
            },
            { tipo: d.tipo, sucursal: d.sucursal, total: d.total, renglones: d.renglones },
          );
          if (mal) return { error: mal + " No se emitió nada." };
          // El numero del pedido interno ("0003-00000120"), como en Comprobantes.
          dePedido = { id: origen.id, nro: origen.numero != null ? `${origen.pv}-${pad8(Number(origen.numero))}` : `P-${origen.pedido}` };
        }
        // Un presupuesto se vende una sola vez. Dos puestos que lo pasan a
        // venta a la vez esperan uno al otro en el FOR UPDATE de arriba, y el
        // segundo encuentra aca la venta del primero. Sin esto salian dos
        // facturas del mismo presupuesto. Un pedido interno se factura una vez.
        if (d.tipo !== "presupuesto") {
          const vendido = await tx.puntoDocumento.findFirst({
            where: { origenId: d.origenId, tipo: { not: "presupuesto" }, eliminadoEn: null },
          });
          if (vendido)
            return {
              error: esPedido
                ? `Ese pedido ya se facturó (${aGuardado(vendido).nroTexto}).`
                : `Ese presupuesto ya se vendió (${aGuardado(vendido).nroTexto}).`,
            };
        }
      }
      // V.0.12.10: en cuenta corriente sale solo para un cliente habilitado
      // que no pasa su limite (src/lib/punto-cc.ts). Antes del numero y del
      // CAE: si no puede, no se gasta nada. La factura de un pedido no suma
      // deuda (ya la sumo el pedido): no se controla.
      if (TIPOS_DEUDA.includes(d.tipo) && esCuentaCorriente(d.forma) && !dePedido) {
        const no = await controlarVentaCC(tx, { clienteId: d.cliente.id, sucursal: d.sucursal, total: d.total });
        if (no) {
          // El mismo comprobante mandado dos veces a la vez: el segundo espero
          // al primero en el bloqueo del cliente y aca lo ve guardado. No es
          // un "no se emitio": es el que ya salio.
          const yaSalio = await tx.puntoDocumento.findUnique({ where: { idLocal: d.idLocal } });
          if (yaSalio) return { doc: aGuardado(yaSalio), repetido: true };
          return { error: no + " No se emitió nada." };
        }
      }
      // V.0.99.98: la factura de Traslasierra la autoriza ARCA (punto de
      // venta 6) y el numero es el suyo. Si ARCA no la autoriza, no se guarda
      // nada y la venta queda como estaba.
      let arca: ArcaPunto | null = null;
      if (vaPorArca(d.sucursal, d.tipo, d.letra)) {
        const serie = `${NUMERADOR}${d.sucursal}:${d.letra}`;
        const r = await caeParaPunto(tx, {
          idLocal: d.idLocal,
          sucursal: d.sucursal,
          tipo: d.tipo,
          letra: d.letra ?? "",
          total: d.total,
          renglones: d.renglones,
          cliente: d.cliente,
          claveSerie: serie,
        });
        if ("error" in r) return r;
        // El mismo comprobante entro mientras se esperaba el lock de ARCA
        // (doble clic, reintento): vuelve ese, sin pedir otro CAE.
        if ("repetidoId" in r) {
          const otro = await tx.puntoDocumento.findUnique({ where: { id: r.repetidoId } });
          return otro ? { doc: aGuardado(otro), repetido: true } : { error: "Probá de nuevo: no se emitió nada." };
        }
        arca = r;
      }
      const numero = arca
        ? arca.cbteNro
        : d.letra
          ? await siguiente(tx, `${NUMERADOR}${d.sucursal}:${d.letra}`, d.desdeNumero)
          : null;
      const pedido = await siguiente(tx, `${NUMERADOR}pedido`, d.desdePedido);
      const creado = await tx.puntoDocumento.create({
        data: {
          idLocal: d.idLocal,
          ...(d.fecha ? { createdAt: d.fecha } : {}),
          tipo: d.tipo,
          comp: d.comp,
          letra: d.letra,
          sucursal: d.sucursal,
          // V.0.12.02: con CAE, el punto de venta es el de ARCA (CNC factura
          // en el 12 aunque la pantalla tenga otro).
          pv: arca ? pv4(arca.ptoVta) : d.pv,
          numero,
          pedido,
          usuario,
          vendedor,
          puesto: d.puesto,
          cliente: d.cliente.n,
          total: d.total,
          origenId: d.origenId,
          // La factura de un pedido: el stock ya salio con el pedido.
          datos: {
            ...(arca ? { ...datos, fiscal: true, arca } : datos),
            ...(dePedido ? { dePedido, stock: STOCK_EN_PEDIDO } : {}),
          } as Prisma.InputJsonValue,
        },
      });
      if (arca) await olvidarIntento(tx, d.idLocal);
      if (d.ventaId && cerrar) await cerrarVenta(tx, d.ventaId, creado.id, d.sucursal);
      return { doc: aGuardado(creado), repetido: false };
    }, { maxWait: 15_000, timeout: 120_000 });
  } catch (e) {
    // Dos pedidos con el mismo idLocal a la vez: el segundo choca contra el
    // unico y se devuelve el que gano.
    if (esRepetido(e)) {
      const otro = await prisma.puntoDocumento.findUnique({ where: { idLocal: d.idLocal } });
      if (otro) return { doc: aGuardado(otro), repetido: true };
    }
    throw e;
  }
}

// ------------------------------------------------------- EDITAR PRESUPUESTOS
// Damian, 22/11/2026: "esto si fue emitido tendria que bajar el pdf o
// dejarme editarlo". Se editan SOLO los presupuestos: no son fiscales y el
// cliente vuelve a pedir otra cantidad u otro modelo. Una factura, un remito
// o una venta no se tocan (una factura se anula con nota de credito).
//
// - Conserva su numero, su pedido, su fecha y su sucursal: es el mismo
//   presupuesto, cambiado. La version anterior queda guardada (anteriores).
// - Uno vendido no se edita: la venta salio de lo que decia.
// - Dos puestos editando el mismo: gana el primero. El segundo trae la
//   version de la que partio (base) y si ya no es la ultima, se le avisa en
//   vez de pisarle el cambio al otro.
// - El reintento (se corto la respuesta) trae la misma marca: si esa
//   edicion ya entro, vuelve el presupuesto sin cambiarlo dos veces.

export type Edicion = { id: string; base: number };

export function limpiarEdicion(x: unknown): Edicion | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const id = texto(o.id, 40);
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) return null;
  return { id, base: entero(o.base, 0, 1_000_000) };
}

const MAX_ANTERIORES = 20;
const MAX_MARCAS = 30;

export async function editarPresupuesto(ed: Edicion, d: DocumentoNuevo, usuario: string): Promise<Emitido> {
  return conNombreSiHay(await editar(ed, d, usuario));
}

async function editar(ed: Edicion, d: DocumentoNuevo, usuario: string): Promise<Emitido> {
  return prisma.$transaction(async (tx): Promise<Emitido> => {
    // FOR UPDATE: el otro puesto que guarda el mismo presupuesto espera a
    // que este termine, y despues ve la version nueva.
    const bloqueo = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "PuntoDocumento" WHERE "id" = ${ed.id} FOR UPDATE`;
    if (!bloqueo.length) return { error: "Ese presupuesto no está." };
    const actual = await tx.puntoDocumento.findUnique({ where: { id: ed.id } });
    if (!actual) return { error: "Ese presupuesto no está." };
    if (!EDITABLES.includes(actual.tipo)) return { error: "Ese comprobante no se puede cambiar." };
    if (arcaDe(actual.datos))
      return { error: "Ese comprobante tiene CAE de ARCA: no se cambia. Se corrige con una nota de crédito." };
    // Se guarda como el mismo comprobante: un pedido interno sigue siendo
    // pedido interno, con su letra y su numero.
    if (d.tipo !== actual.tipo || (d.letra ?? null) !== (actual.letra ?? null))
      return { error: `Al cambiarlo se guarda como el mismo comprobante (${actual.comp.replace(/^\d+\./, "")}).` };
    const esPresu = actual.tipo === "presupuesto";

    const prev = (actual.datos && typeof actual.datos === "object" && !Array.isArray(actual.datos)
      ? actual.datos
      : {}) as Record<string, unknown>;
    const marcas = Array.isArray(prev.marcas) ? (prev.marcas as unknown[]).filter((m) => typeof m === "string") : [];
    if (marcas.includes(d.idLocal)) return { doc: aGuardado(actual), repetido: true };
    // V.0.12.192: la de la web sigue a su pedido.
    if (prev.web && !d.web)
      return { error: "Es una venta de la tienda web: el artículo se cambia en Web → Pedidos y acá se actualiza sola." };
    if (actual.eliminadoEn) return { error: "Ese comprobante está eliminado: recuperalo antes de cambiarlo." };

    const veces = entero(prev.ed, 0, 1_000_000);
    if (veces !== ed.base)
      return {
        error:
          "Alguien cambió este comprobante mientras lo editabas. Abrilo de nuevo desde Comprobantes para ver cómo quedó.",
      };
    if (esPresu) {
      const vendido = await tx.puntoDocumento.findFirst({
        where: { origenId: ed.id, tipo: { not: "presupuesto" }, eliminadoEn: null },
        select: { id: true },
      });
      if (vendido) return { error: "Ese presupuesto ya se vendió: no se puede cambiar." };
    } else {
      const nota = await tx.puntoDocumento.findFirst({
        where: { tipo: { in: ["nota-credito", "nota-debito"] }, eliminadoEn: null, datos: { path: ["facturaId"], equals: ed.id } },
        select: { id: true },
      });
      if (nota) return { error: "Esa factura tiene notas de crédito o débito: no se cambia." };
      // V.0.11.302: el pedido ya facturado no se cambia (la factura salio de
      // lo que decia), y la factura de un pedido tampoco (su stock es el del
      // pedido): se elimina y se factura de nuevo.
      if (prev.dePedido) return { error: "Esa factura salió de un pedido: no se cambia. Eliminala y facturá el pedido de nuevo." };
      if (actual.tipo === "pedido-interno") {
        const fac = await tx.puntoDocumento.findFirst({
          where: { origenId: ed.id, tipo: { not: "presupuesto" }, eliminadoEn: null },
        });
        if (fac) return { error: `Ese pedido ya se facturó (${aGuardado(fac).nroTexto}): no se cambia.` };
      }
    }
    // La venta en la que se estaba editando (V.0.99.82) se revisa como al
    // emitir (que sea suya, que no sea un ticket de caja). Como es un
    // presupuesto no se cierra: queda como estaba (ver ventaParaEmitir).
    let cerrar = false;
    if (d.ventaId) {
      const v = await ventaParaEmitir(tx, d.ventaId, usuario, "", d.letra, d.sucursal);
      if ("error" in v) return v;
      if ("cerrar" in v) cerrar = v.cerrar;
    }
    // V.0.12.10: si queda en cuenta corriente y pasa a deber mas (otro
    // cliente, recien pasada a cuenta corriente, o un total mayor), el mismo
    // control que al emitir, sin contar lo que ya sumaba este comprobante.
    // Bajarle el total a una venta que ya estaba no se frena.
    if (TIPOS_DEUDA.includes(actual.tipo) && esCuentaCorriente(d.forma)) {
      const antes = (prev.cliente && typeof prev.cliente === "object" ? prev.cliente : {}) as Record<string, unknown>;
      const debeMas =
        !esCuentaCorriente(prev.forma) || antes.id !== d.cliente.id || Math.round(d.total * 100) > Math.round(Number(actual.total) * 100);
      if (debeMas) {
        const no = await controlarVentaCC(tx, { clienteId: d.cliente.id, sucursal: actual.sucursal, total: d.total, sinDoc: ed.id });
        if (no) return { error: no + " No se guardó el cambio." };
      }
    }
    // V.0.12.108: cobrada con dos formas de pago, sin tocar el total ni la forma.
    {
      const no = cambioEnVentaPartida(prev, { forma: d.forma, total: d.total }, Number(actual.total));
      if (no) return { error: no };
    }

    const editadoAntes = prev.editado as { en?: string } | undefined;
    const anterior = {
      hasta: new Date().toISOString(),
      desde: editadoAntes?.en ?? actual.createdAt.toISOString(),
      total: actual.total,
      cliente: prev.cliente ?? null,
      forma: prev.forma ?? null,
      desc: prev.desc ?? 0,
      descuento: prev.descuento ?? 0,
      bruto: prev.bruto ?? 0,
      renglones: prev.renglones ?? [],
    };
    const anteriores = [...(Array.isArray(prev.anteriores) ? prev.anteriores : []), anterior].slice(-MAX_ANTERIORES);
    const datos = {
      v: 1,
      cliente: d.cliente,
      forma: d.forma,
      recargo: d.recargo,
      desc: d.desc,
      deposito: d.deposito,
      traida: d.traida,
      renglones: d.renglones,
      bruto: d.bruto,
      descuento: d.descuento,
      fiscal: false,
      // Lo que no viene de la pantalla queda como estaba: si el stock ya
      // salio, quien lo despacho.
      ...(prev.stock !== undefined ? { stock: prev.stock } : {}),
      ...(prev.despacho !== undefined ? { despacho: prev.despacho } : {}),
      // V.0.12.29: el redondeo del total, el de ahora.
      ...(d.redondeo ? { redondeo: d.redondeo } : {}),
      // V.0.12.36: las anotaciones del pie, las de ahora (vienen de la pantalla).
      ...(d.notaPie ? { notaPie: d.notaPie } : {}),
      ...(d.web ? { web: d.web } : {}),
      // V.0.12.18: la caja donde entro la plata no cambia al editarlo.
      ...(prev.caja !== undefined ? { caja: prev.caja } : {}),
      // V.0.12.108: y las dos formas de pago, como estaban.
      ...(Array.isArray(prev.pagos) ? { pagos: prev.pagos } : {}),
      ed: veces + 1,
      editado: { en: new Date().toISOString(), por: usuario, veces: veces + 1 },
      marcas: [...marcas, d.idLocal].slice(-MAX_MARCAS),
      anteriores,
      // Si este presupuesto puso a otro a precios de hoy (V.0.99.82), lo
      // sigue diciendo despues de editarlo.
      ...(typeof prev.actualizaDe === "string" ? { actualizaDe: prev.actualizaDe } : {}),
    };
    // El stock (V.0.11.192): si lo de este comprobante ya salio del deposito,
    // vuelve lo de antes y sale lo de ahora (asi tambien si cambio el
    // deposito). En la misma transaccion: cambia todo o nada.
    let stock: StockArticulo[] = [];
    if (prev.stock === "salio" && MUEVEN_STOCK.includes(actual.tipo)) {
      const ren = (x: unknown) => (Array.isArray(x) ? (x as Partial<Renglon>[]) : []);
      const dep = (x: unknown) => (x === "TS" ? "TS" : "BA");
      const entra = await moverStockEnTx(
        tx,
        dep(prev.deposito),
        ren(prev.renglones).map((r) => ({ cod: String(r?.cod ?? ""), cant: Number(r?.cant) || 0 })),
      );
      const sale = await moverStockEnTx(
        tx,
        dep(d.deposito),
        d.renglones.map((r) => ({ cod: r.cod, cant: -(Number(r.cant) || 0) })),
      );
      const porCod = new Map<string, StockArticulo>();
      for (const x of [...entra, ...sale]) porCod.set(x.cod, x);
      stock = [...porCod.values()];
    }
    // El vendedor, el puesto, el numero, el pedido y la fecha son los del
    // comprobante original. Quien lo cambio queda en datos.editado.
    const nuevo = await tx.puntoDocumento.update({
      where: { id: ed.id },
      data: { cliente: d.cliente.n, total: d.total, datos: datos as Prisma.InputJsonValue },
    });
    if (d.ventaId && cerrar) await cerrarVenta(tx, d.ventaId, nuevo.id, d.sucursal);
    return { doc: aGuardado(nuevo), repetido: false, stock };
  }, { maxWait: 15_000, timeout: 60_000 });
}

// ------------------------------------------------------------- ELIMINAR
// Damian, 22/11/2026: "ahi tambien debes dar la posiblidad de imprimir,
// eliminar". No se borra la fila (migracion 51): se marca con quien y
// cuando. Sale de la lista, de los totales y de la Caja; queda en
// "Eliminados" y se puede recuperar. El numero no vuelve a usarse.

export async function eliminarDocumento(
  id: string,
  usuario: string,
  recuperar: boolean,
): Promise<{ doc: DocumentoGuardado } | { error: string }> {
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) return { error: "No sé cuál es ese comprobante." };
  const actual = await prisma.puntoDocumento.findUnique({ where: { id } });
  if (!actual) return { error: "Ese comprobante no está." };
  // Ya estaba como se pide (doble clic, otro puesto): no se toca de nuevo.
  if (!!actual.eliminadoEn === !recuperar) return { doc: await conNombre(aGuardado(actual)) };
  // V.0.99.98: un comprobante con CAE ya esta en ARCA: no se elimina, se
  // anula con nota de credito.
  if (!recuperar && arcaDe(actual.datos))
    return { error: "Ese comprobante tiene CAE de ARCA: no se elimina. Se anula con una nota de crédito." };
  // Una factura con notas de credito o debito vigentes no se elimina: lo
  // devuelto por la nota volveria al stock dos veces (V.0.99.96).
  if (!recuperar && actual.tipo === "factura") {
    const nota = await prisma.puntoDocumento.findFirst({
      where: { tipo: { in: ["nota-credito", "nota-debito"] }, eliminadoEn: null, datos: { path: ["facturaId"], equals: id } },
      select: { comp: true, letra: true, pv: true, numero: true },
    });
    if (nota)
      return {
        error: `Esa factura tiene la ${nota.comp} ${nota.pv}-${pad8(nota.numero ?? 0)}: eliminá primero la nota.`,
      };
  }
  // V.0.11.302: un pedido facturado no se elimina (la mercaderia salio con
  // el y la factura no movio stock): primero la factura.
  if (!recuperar && actual.tipo === "pedido-interno") {
    const fac = await prisma.puntoDocumento.findFirst({
      where: { origenId: id, tipo: { not: "presupuesto" }, eliminadoEn: null },
    });
    if (fac) return { error: `Ese pedido está facturado (${aGuardado(fac).nroTexto}): eliminá o anulá primero la factura.` };
  }
  if (recuperar && actual.origenId && actual.tipo !== "presupuesto") {
    const otra = await prisma.puntoDocumento.findFirst({
      where: { origenId: actual.origenId, tipo: { not: "presupuesto" }, eliminadoEn: null, id: { not: id } },
      select: { comp: true, letra: true, pv: true, numero: true, pedido: true },
    });
    const dp = (actual.datos && typeof actual.datos === "object" && !Array.isArray(actual.datos) ? actual.datos : {}) as Record<string, unknown>;
    if (otra)
      return {
        error: `${dp.dePedido ? "Ese pedido ya se facturó de nuevo" : "Ese presupuesto ya se vendió de nuevo"} (${otra.comp.replace(/^\d+\./, "")} ${
          otra.letra && otra.numero != null ? `${otra.pv}-${pad8(otra.numero)}` : `P-${otra.pedido}`
        }). Si recupero esta venta quedarían dos.`,
      };
  }
  const nuevo = await prisma.puntoDocumento.update({
    where: { id },
    data: recuperar
      ? { eliminadoEn: null, eliminadoPor: null }
      : { eliminadoEn: new Date(), eliminadoPor: usuario },
  });
  return { doc: await conNombre(aGuardado(nuevo)) };
}

// ------------------------------------------- NOTAS DE CREDITO Y DE DEBITO
// V.0.99.96. Damian: "NC/ND A y B atadas a la factura". Salen de una factura
// A o B que no este eliminada, con su misma letra, sucursal, punto de venta,
// pedido y cliente; cada una con su propia serie (NC A, NC B, ND A, ND B por
// sucursal). Internas, como las facturas de Punto: no van a ARCA.
// - Credito: los renglones que se devuelven y cuantos (no mas de lo que
//   queda sin devolver entre todas las notas vigentes de esa factura). El
//   total es la parte de la factura que representan, con su descuento o
//   recargo; la que devuelve lo ultimo da justo lo que faltaba. Lo devuelto
//   vuelve al stock (ajustarStockDe).
// - Debito: un monto con IVA y el motivo. No toca el stock.

export type NotaNueva = {
  clase: "credito" | "debito";
  idLocal: string;
  /** Credito: cuantos de cada renglon de la factura (por posicion). */
  cants: number[];
  /** Debito: el monto con IVA. */
  monto: number;
  motivo: string;
  puesto: string;
};

export function limpiarNota(x: unknown): { facturaId: string; nota: NotaNueva } | { error: string } {
  if (!x || typeof x !== "object") return { error: "No llegó la nota." };
  const o = x as Record<string, unknown>;
  const facturaId = texto(o.facturaId, 40);
  if (!ID_VALIDO.test(facturaId)) return { error: "No sé de qué factura es la nota." };
  const idLocal = texto(o.idLocal, 64);
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(idLocal)) return { error: "Falta la marca de la nota (idLocal)." };
  if (o.clase !== "credito" && o.clase !== "debito") return { error: "¿Nota de crédito o de débito?" };
  // V.0.12.26: la devolución también con decimales (0 = ese renglón no se devuelve).
  const cants = (Array.isArray(o.cants) ? o.cants.slice(0, MAX_RENGLONES) : []).map((c) => cantidadDe(c) ?? 0);
  const monto = plata(o.monto);
  return {
    facturaId,
    nota: {
      clase: o.clase,
      idLocal,
      cants,
      monto: Number.isFinite(monto) ? monto : 0,
      motivo: texto(o.motivo, 200),
      puesto: texto(o.puesto, 60) || "?",
    },
  };
}

const red2 = (n: number) => Math.round(n * 100) / 100;

export async function crearNota(facturaId: string, n: NotaNueva, usuario: string): Promise<Emitido> {
  const ya = await prisma.puntoDocumento.findUnique({ where: { idLocal: n.idLocal } });
  if (ya) return conNombreSiHay({ doc: aGuardado(ya), repetido: true });
  try {
    const r = await prisma.$transaction(
      async (tx): Promise<Emitido> => {
        // La factura bloqueada: dos notas de la misma a la vez esperan una a
        // la otra, y la segunda ve lo que ya devolvio la primera.
        const bloqueo = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "PuntoDocumento" WHERE "id" = ${facturaId} FOR UPDATE`;
        const f = bloqueo.length ? await tx.puntoDocumento.findUnique({ where: { id: facturaId } }) : null;
        if (!f) return { error: "Esa factura no está." };
        if (f.tipo !== "factura" || (f.letra !== "A" && f.letra !== "B"))
          return { error: "Las notas de crédito y de débito se hacen sobre una factura A o B." };
        if (f.eliminadoEn) return { error: "Esa factura está eliminada: no lleva notas." };
        const fd = (f.datos && typeof f.datos === "object" && !Array.isArray(f.datos) ? f.datos : {}) as Record<
          string,
          unknown
        >;
        const fren = (Array.isArray(fd.renglones) ? fd.renglones : []) as Renglon[];
        const tipo: Tipo = n.clase === "credito" ? "nota-credito" : "nota-debito";
        const facturaNro = `${f.letra} ${f.pv}-${pad8(f.numero ?? 0)}`;
        let renglones: Renglon[];
        let total: number;
        let bruto: number;
        let descuento = 0;
        let cants: number[] = [];
        if (tipo === "nota-credito") {
          const otras = await tx.puntoDocumento.findMany({
            where: { tipo: "nota-credito", eliminadoEn: null, datos: { path: ["facturaId"], equals: f.id } },
            select: { datos: true, total: true },
          });
          const devuelto = fren.map(() => 0);
          let totalOtras = 0;
          for (const o of otras) {
            totalOtras += o.total;
            const od = (o.datos && typeof o.datos === "object" && !Array.isArray(o.datos) ? o.datos : {}) as Record<
              string,
              unknown
            >;
            const c = Array.isArray(od.cants) ? od.cants : [];
            fren.forEach((_, i) => (devuelto[i] += Number(c[i]) || 0));
          }
          cants = fren.map((_, i) => n.cants[i] || 0);
          for (let i = 0; i < fren.length; i++) {
            const queda = Math.max(0, Math.round(((Number(fren[i].cant) || 0) - devuelto[i]) * 1000) / 1000);
            if (cants[i] > queda)
              return {
                error: `Del ${fren[i].cod} ${queda ? `queda${queda === 1 ? "" : "n"} ${queda} para devolver` : "ya se devolvió todo"}.`,
              };
          }
          if (!cants.some((c) => c > 0)) return { error: "Marcá cuántos de cada artículo se devuelven." };
          const peso = (cs: number[]) => fren.reduce((a, r, i) => a + (Number(r.contado) || 0) * cs[i], 0);
          const todo = peso(fren.map((r) => Number(r.cant) || 0));
          const ratio = todo > 0 ? peso(cants) / todo : 0;
          const ultima = fren.every((r, i) => Math.round((cants[i] + devuelto[i]) * 1000) >= Math.round((Number(r.cant) || 0) * 1000));
          total = ultima ? red2(f.total - totalOtras) : red2(f.total * ratio);
          bruto = red2((Number(fd.bruto) || 0) * ratio);
          descuento = red2((Number(fd.descuento) || 0) * ratio);
          renglones = fren.map((r, i) => ({ ...r, cant: cants[i] })).filter((r) => r.cant > 0);
        } else {
          if (!(n.monto > 0)) return { error: "Poné el monto de la nota de débito." };
          if (!n.motivo) return { error: "Poné el motivo de la nota de débito." };
          total = n.monto;
          bruto = n.monto;
          renglones = [{ cod: "ND", tit: n.motivo, cant: 1, contado: n.monto, unPago: n.monto, costo: 0, iva: 21 }];
        }
        if (!(total > 0)) return { error: "La nota da $ 0: no hay nada para hacer." };
        const serie = `${NUMERADOR}${f.sucursal}:${tipo === "nota-credito" ? "NC" : "ND"}${f.letra}`;
        // V.0.99.98: la nota de una factura con CAE tambien va por ARCA, con
        // esa factura asociada. La de una factura interna queda interna.
        const fArca = arcaDe(f.datos);
        let arca: ArcaPunto | null = null;
        if (fArca) {
          if (!vaPorArca(f.sucursal, tipo, f.letra))
            return { error: "Esa factura tiene CAE pero su sucursal ya no factura por ARCA: no se puede hacer la nota desde acá." };
          const r = await caeParaPunto(tx, {
            idLocal: n.idLocal,
            sucursal: f.sucursal,
            tipo,
            letra: f.letra ?? "",
            total,
            renglones,
            cliente: fd.cliente as { doc?: string; t?: string } | undefined,
            asociado: { cbteTipo: fArca.cbteTipo, ptoVta: fArca.ptoVta, cbteNro: fArca.cbteNro, fecha: fArca.fecha },
            claveSerie: serie,
          });
          if ("error" in r) return r;
          if ("repetidoId" in r) {
            const otro = await tx.puntoDocumento.findUnique({ where: { id: r.repetidoId } });
            return otro ? { doc: aGuardado(otro), repetido: true } : { error: "Probá de nuevo: no se emitió nada." };
          }
          arca = r;
        }
        const numero = arca ? arca.cbteNro : await siguiente(tx, serie, 1);
        const datos = {
          v: 1,
          cliente: fd.cliente,
          forma: fd.forma,
          recargo: fd.recargo,
          desc: fd.desc,
          deposito: fd.deposito,
          traida: fd.traida,
          renglones,
          bruto,
          descuento,
          fiscal: false,
          facturaId: f.id,
          facturaNro,
          motivo: n.motivo,
          ...(tipo === "nota-credito" ? { cants } : {}),
          ...(arca ? { fiscal: true, arca } : {}),
        };
        const creado = await tx.puntoDocumento.create({
          data: {
            idLocal: n.idLocal,
            tipo,
            comp: `${tipo === "nota-credito" ? "Nota de crédito" : "Nota de débito"} ${f.letra}`,
            letra: f.letra,
            sucursal: f.sucursal,
            pv: arca ? pv4(arca.ptoVta) : f.pv,
            numero,
            pedido: f.pedido,
            usuario,
            vendedor: f.vendedor,
            puesto: n.puesto,
            cliente: f.cliente,
            total,
            origenId: null,
            datos: datos as Prisma.InputJsonValue,
          },
        });
        if (arca) await olvidarIntento(tx, n.idLocal);
        return { doc: aGuardado(creado), repetido: false };
      },
      { maxWait: 15_000, timeout: 120_000 },
    );
    return conNombreSiHay(r);
  } catch (e) {
    if (esRepetido(e)) {
      const otro = await prisma.puntoDocumento.findUnique({ where: { idLocal: n.idLocal } });
      if (otro) return conNombreSiHay({ doc: aGuardado(otro), repetido: true });
    }
    throw e;
  }
}

// ------------------------------------------------------------- STOCK
// V.0.99.94. Damian, 23/11/2026: descuenta "al cobrar": la factura, el sin
// comprobante y el pedido interno ("tiene que descontar cuando vendes en
// negro o vendes en blanco"). El presupuesto no: todavia no se vendio. El
// remito tampoco: acompaña una venta que ya desconto.
const MUEVEN_STOCK = ["factura", "sin-comprobante", "pedido-interno", "nota-credito"];
/** V.0.11.302: la factura de un pedido interno: su stock es el del pedido. */
const STOCK_EN_PEDIDO = "en-pedido";
/** V.0.12.194: su stock ya se descontó por otro lado: no se mueve nunca, tampoco
 *  si se elimina o se recupera. */
export const STOCK_APARTE = "aparte";
/** V.0.99.96: lo de la nota de credito vuelve al deposito: mueve al reves. */
const ENTRA_STOCK = ["nota-credito"];

/** Pone el stock como corresponde al comprobante (devuelve como quedo cada
 *  articulo que cambio, para la pantalla): si esta vigente, lo suyo
 *  salio del deposito; si esta eliminado, volvio. Lo anota en datos.stock
 *  ("salio" / "devuelto"), asi un reintento o un doble clic no lo mueve dos
 *  veces. Uno de antes de V.0.99.94 (sin la marca) solo se toca al emitirlo.
 *  Nunca corta nada: si falla, la venta ya esta y queda en el log. */
export async function ajustarStockDe(id: string, alEmitir = false): Promise<StockArticulo[]> {
  if (!ID_VALIDO.test(id)) return [];
  try {
    return await prisma.$transaction(
      async (tx): Promise<StockArticulo[]> => {
        const bloqueo = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "PuntoDocumento" WHERE "id" = ${id} FOR UPDATE`;
        const actual = bloqueo.length ? await tx.puntoDocumento.findUnique({ where: { id } }) : null;
        if (!actual || !MUEVEN_STOCK.includes(actual.tipo)) return [];
        const datos = (actual.datos && typeof actual.datos === "object" && !Array.isArray(actual.datos)
          ? actual.datos
          : {}) as Record<string, unknown>;
        const quiere = actual.eliminadoEn ? "devuelto" : "salio";
        const esta = datos.stock;
        if (esta === quiere || esta === STOCK_EN_PEDIDO || esta === STOCK_APARTE) return [];
        if (esta !== "salio" && esta !== "devuelto" && !(alEmitir && quiere === "salio")) return [];
        // "salio" = lo del comprobante esta hecho: en una venta salio del
        // deposito; en una nota de credito, entro.
        const signo = (quiere === "salio" ? -1 : 1) * (ENTRA_STOCK.includes(actual.tipo) ? -1 : 1);
        const renglones = Array.isArray(datos.renglones) ? (datos.renglones as Partial<Renglon>[]) : [];
        const stock = await moverStockEnTx(
          tx,
          datos.deposito === "TS" ? "TS" : "BA",
          renglones.map((r) => ({ cod: String(r?.cod ?? ""), cant: signo * (Number(r?.cant) || 0) })),
        );
        await tx.puntoDocumento.update({
          where: { id },
          data: { datos: { ...datos, stock: quiere } as Prisma.InputJsonValue },
        });
        return stock;
      },
      { maxWait: 15_000, timeout: 60_000 },
    );
  } catch (e) {
    console.error("Punto: no se pudo mover el stock del comprobante", id, e);
    return [];
  }
}

// ------------------------------------------------------------- DESPACHAR
// V.0.99.82. Damian, 22/11/2026: "Que figure el nombre del primer vendedor
// que lo atiende y le toma el pedido. Despues pasa a caja, que figure el
// nombre de quien le cobra en caja. Y por tercero, si va a deposito a buscar
// caños o mercaderia de deposito, que figure quien lo despacha". El vendedor
// y el que cobro ya estan en el documento (vendedor, usuario/cobroNombre); el
// que despacha se anota aca, en datos.despacho, cuando la mercaderia sale del
// deposito. Se hace sobre el comprobante ya emitido: no cambia nada de lo
// fiscal ni de lo cobrado.

export type Despacho = { por: string; nombre: string; en: string; nota: string };

function despachoDe(datos: Prisma.JsonValue): Despacho | null {
  const d = datos && typeof datos === "object" && !Array.isArray(datos) ? (datos as Record<string, unknown>).despacho : null;
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  const o = d as Record<string, unknown>;
  return {
    por: typeof o.por === "string" ? o.por : "?",
    nombre: typeof o.nombre === "string" ? o.nombre : "",
    en: typeof o.en === "string" ? o.en : "",
    nota: typeof o.nota === "string" ? o.nota : "",
  };
}

/** "22/11/2026 a las 15:30", en la hora de Argentina (UTC-3, sin horario de
 *  verano, como inicioDelDiaAR): el servidor corre en UTC. */
function fechaYHoraAR(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "?";
  const ar = new Date(t - 3 * 3600_000);
  const dos = (n: number) => String(n).padStart(2, "0");
  return `${dos(ar.getUTCDate())}/${dos(ar.getUTCMonth() + 1)}/${ar.getUTCFullYear()} a las ${dos(ar.getUTCHours())}:${dos(ar.getUTCMinutes())}`;
}

/** La nota del despacho: sin < > (va a innerHTML), sin caracteres de
 *  control (Postgres no acepta el 0x00 en un JSONB), cortada y sin mitades
 *  de emoji. */
const notaDespacho = (v: unknown): string =>
  typeof v === "string"
    ? v
        .replace(/[<>]/g, "")
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 200)
        .toWellFormed()
    : "";

/** Marca que salio del deposito (o lo deshace: un clic equivocado). En una
 *  transaccion que bloquea el comprobante: dos que despachan el mismo a la
 *  vez esperan uno al otro, y el segundo ve quien lo despacho. Deshacer lo
 *  puede el mismo que lo despacho o quien administra los usuarios de Punto. */
export async function despacharDocumento(
  id: string,
  yo: { usuario: string; nombre: string; admin: boolean },
  p: { deshacer: boolean; nota: unknown },
): Promise<{ doc: DocumentoGuardado; cambio: boolean } | { error: string }> {
  if (!ID_VALIDO.test(id)) return { error: "No sé cuál es ese comprobante." };
  const r = await prisma.$transaction(
    async (tx): Promise<{ doc: DocumentoGuardado; cambio: boolean } | { error: string }> => {
      const bloqueo = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "PuntoDocumento" WHERE "id" = ${id} FOR UPDATE`;
      const actual = bloqueo.length ? await tx.puntoDocumento.findUnique({ where: { id } }) : null;
      if (!actual) return { error: "Ese comprobante no está." };
      // Un presupuesto no entrega nada: la mercaderia sale con la venta.
      if (actual.tipo === "presupuesto") return { error: "Un presupuesto no se despacha: primero hay que venderlo." };
      if (actual.eliminadoEn) return { error: "Ese comprobante está eliminado: no se despacha." };
      const datos = (actual.datos && typeof actual.datos === "object" && !Array.isArray(actual.datos)
        ? actual.datos
        : {}) as Record<string, unknown>;
      const ya = despachoDe(actual.datos);

      if (p.deshacer) {
        // Ya estaba sin despachar (doble clic, otro puesto): no se toca.
        if (!ya) return { doc: aGuardado(actual), cambio: false };
        if (ya.por !== yo.usuario && !yo.admin)
          return {
            error: `Lo despachó ${ya.nombre || ya.por}: solo esa persona o quien administra los usuarios lo puede deshacer.`,
          };
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { despacho, ...resto } = datos;
        const nuevo = await tx.puntoDocumento.update({
          where: { id },
          data: { datos: resto as Prisma.InputJsonValue },
        });
        return { doc: aGuardado(nuevo), cambio: true };
      }

      // El mismo que lo despacho otra vez: es el reintento (se corto la
      // respuesta, doble clic), no un error. Vuelve como esta, sin tocarlo:
      // si no, el que despacho leia "Ya lo despachó" con su propio nombre.
      if (ya && ya.por === yo.usuario) return { doc: aGuardado(actual), cambio: false };
      if (ya) return { error: `Ya lo despachó ${ya.nombre || ya.por} el ${fechaYHoraAR(ya.en)}.` };
      const despacho: Despacho = {
        por: yo.usuario,
        nombre: yo.nombre.replace(/[<>]/g, "").trim() || yo.usuario,
        en: new Date().toISOString(),
        nota: notaDespacho(p.nota),
      };
      const nuevo = await tx.puntoDocumento.update({
        where: { id },
        data: { datos: { ...datos, despacho } as Prisma.InputJsonValue },
      });
      return { doc: aGuardado(nuevo), cambio: true };
    },
    { maxWait: 10_000, timeout: 15_000 },
  );
  return "doc" in r ? { ...r, doc: await conNombre(r.doc) } : r;
}

/** Un documento por su id (para el PDF). */
export async function documentoPorId(id: string): Promise<DocumentoGuardado | null> {
  if (!/^[A-Za-z0-9_-]{8,40}$/.test(id)) return null;
  const d = await prisma.puntoDocumento.findUnique({ where: { id } });
  return d ? conNombre(aGuardado(d)) : null;
}

/** Las 00:00 de Argentina (UTC-3, sin horario de verano) de hace `diasAtras`
 *  dias. El servidor corre en UTC: sin esto, una venta de las 22:00 caeria
 *  en el dia siguiente. */
export function inicioDelDiaAR(diasAtras = 0, ahora = Date.now()): Date {
  const ar = new Date(ahora - 3 * 3600_000);
  const base = Date.UTC(ar.getUTCFullYear(), ar.getUTCMonth(), ar.getUTCDate()) + 3 * 3600_000;
  return new Date(base - diasAtras * 86_400_000);
}

export type ConVenta = DocumentoGuardado & {
  /** En un presupuesto: la venta que salio de el; en un pedido interno
   *  (V.0.11.302), su factura. Aunque no entre en los
   *  filtros de la lista (otro dia, otra sucursal, otro tipo). */
  vendidoEn?: { id: string; comp: string; nroTexto: string; tipo: string } | null;
  /** En un presupuesto: el mas nuevo que lo puso a precios de hoy
   *  (datos.actualizaDe = este id), o null. V.0.99.82. */
  actualizadoEn?: { id: string; nroTexto: string } | null;
  /** En una nota de credito o debito: la caja de su factura, que es la que se
   *  mueve (como en ventasCobradasPorCuenta). V.0.12.204. */
  cajaFactura?: { id: string; nombre: string } | null;
};

export async function listarDocumentos(f: {
  dias: number;
  tipo?: string;
  sucursal?: string;
}): Promise<{ documentos: ConVenta[]; hayMas: boolean }> {
  const desde = inicioDelDiaAR(Math.max(0, f.dias - 1));
  const where: Prisma.PuntoDocumentoWhereInput = {};
  // Lo eliminado no aparece, salvo en su propio filtro, que mira cuándo se
  // eliminó (un presupuesto viejo eliminado hoy aparece en "Hoy").
  if (f.tipo === "eliminados") where.eliminadoEn = { gte: desde };
  else {
    where.createdAt = { gte: desde };
    where.eliminadoEn = null;
    if (f.tipo && (TIPOS as string[]).includes(f.tipo)) where.tipo = f.tipo;
  }
  if (f.sucursal && SUCURSALES.includes(f.sucursal)) where.sucursal = f.sucursal;
  const filas = await prisma.puntoDocumento.findMany({
    where,
    orderBy: f.tipo === "eliminados" ? { eliminadoEn: "desc" } : { createdAt: "desc" },
    take: MAX_LISTADO + 1,
  });
  // Con el nombre de quien cobro (cobroNombre) y, en datos.despacho, quien
  // lo despacho en el deposito (despacharDocumento).
  const documentos: ConVenta[] = await conNombres(filas.slice(0, MAX_LISTADO).map(aGuardado));
  // Si un presupuesto ya se vendio se sabe aparte de los filtros: si no, con
  // "solo presupuestos" volvia a ofrecer "Pasar a venta" y se vendia dos veces.
  // V.0.11.302: el pedido interno facturado tambien (no se factura dos veces).
  const presus = documentos.filter((d) => d.tipo === "presupuesto").map((d) => d.id);
  const conHijos = documentos.filter((d) => d.tipo === "presupuesto" || d.tipo === "pedido-interno").map((d) => d.id);
  if (conHijos.length) {
    const hijos = await prisma.puntoDocumento.findMany({
      where: { origenId: { in: conHijos }, tipo: { not: "presupuesto" }, eliminadoEn: null },
      orderBy: { createdAt: "asc" },
      select: { id: true, comp: true, letra: true, pv: true, numero: true, pedido: true, tipo: true, origenId: true },
    });
    const porOrigen = new Map<string, ConVenta["vendidoEn"]>();
    for (const h of hijos) {
      if (!h.origenId || porOrigen.has(h.origenId)) continue;
      porOrigen.set(h.origenId, {
        id: h.id,
        comp: h.comp,
        tipo: h.tipo,
        nroTexto: h.letra && h.numero != null ? `${h.letra} ${h.pv}-${pad8(h.numero)}` : `P-${h.pedido}`,
      });
    }
    for (const d of documentos) if (d.tipo === "presupuesto" || d.tipo === "pedido-interno") d.vendidoEn = porOrigen.get(d.id) ?? null;
  }
  if (presus.length) {

    // "Actualizar a precios de hoy" (V.0.99.82): el viejo queda intacto y la
    // lista dice que ya hay uno nuevo, aunque el nuevo no entre en el filtro.
    // Uno nuevo eliminado no cuenta. Se lee solo la marca, no los renglones.
    const nuevos = await prisma.$queryRaw<
      { id: string; letra: string | null; pv: string; numero: number | null; pedido: number; de: string }[]
    >`
      SELECT "id", "letra", "pv", "numero", "pedido", "datos"->>'actualizaDe' AS "de"
        FROM "PuntoDocumento"
       WHERE "tipo" = 'presupuesto'
         AND "eliminadoEn" IS NULL
         AND "datos"->>'actualizaDe' = ANY(${presus}::text[])
       ORDER BY "createdAt" DESC`;
    const porViejo = new Map<string, { id: string; nroTexto: string }>();
    for (const n of nuevos) {
      // Ordenados del mas nuevo al mas viejo: queda el primero.
      if (porViejo.has(n.de)) continue;
      porViejo.set(n.de, {
        id: n.id,
        nroTexto: n.letra && n.numero != null ? `${n.letra} ${n.pv}-${pad8(Number(n.numero))}` : `P-${n.pedido}`,
      });
    }
    for (const d of documentos) if (d.tipo === "presupuesto") d.actualizadoEn = porViejo.get(d.id) ?? null;
  }
  // V.0.12.204 (Damian: "ahi se puede agregar a que caja fue"): la nota no
  // guarda caja propia, es la de su factura, aunque no entre en el filtro.
  const facturaDe = (d: ConVenta): string => {
    const x = objetoDatos(d.datos);
    return (d.tipo === "nota-credito" || d.tipo === "nota-debito") && !x.caja && typeof x.facturaId === "string" ? x.facturaId : "";
  };
  const deFactura = [...new Set(documentos.map(facturaDe).filter(Boolean))];
  if (deFactura.length) {
    const facturas = await prisma.puntoDocumento.findMany({ where: { id: { in: deFactura } }, select: { id: true, datos: true } });
    const cajas = new Map(facturas.map((x) => [x.id, objetoDatos(objetoDatos(x.datos).caja)]));
    for (const d of documentos) {
      const c = cajas.get(facturaDe(d));
      if (c && typeof c.nombre === "string" && c.nombre) d.cajaFactura = { id: String(c.id ?? ""), nombre: c.nombre };
    }
  }
  return { documentos, hayMas: filas.length > MAX_LISTADO };
}
const objetoDatos = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

/** Cuantos comprobantes de un cliente se traen para su ficha. */
const MAX_DEL_CLIENTE = 200;

/** Lo emitido a un cliente, para su ficha en la solapa Clientes (V.0.11.242).
 *  Damian, 24/11/2026: lo que compro y cuando. Cada comprobante guarda el
 *  cliente de ese momento en datos.cliente ({id, n, t, doc}): se busca por
 *  el id del cliente y tambien por su CUIT o DNI (los que se vendieron antes
 *  de tenerlo guardado, o con el cliente escrito a mano). Sin eliminados, el
 *  mas nuevo primero, sin limite de fecha. */
export async function documentosDeCliente(c: {
  id: string;
  cuit: string;
  dni: string;
}): Promise<{ documentos: DocumentoGuardado[]; hayMas: boolean }> {
  const id = /^[A-Za-z0-9_-]{8,40}$/.test(c.id) ? c.id : "";
  const cuit = /^\d{11}$/.test(c.cuit) ? c.cuit : "";
  const dni = /^\d{7,8}$/.test(c.dni) ? c.dni : "";
  if (!id && !cuit && !dni) return { documentos: [], hayMas: false };
  const filas = await prisma.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "PuntoDocumento"
     WHERE "eliminadoEn" IS NULL
       AND (
         (${id}::text <> '' AND "datos"->'cliente'->>'id' = ${id}::text)
         OR (${cuit}::text <> '' AND regexp_replace(coalesce("datos"->'cliente'->>'doc', ''), '[^0-9]', '', 'g') = ${cuit}::text)
         OR (${dni}::text <> '' AND regexp_replace(coalesce("datos"->'cliente'->>'doc', ''), '[^0-9]', '', 'g') = ${dni}::text)
       )
     ORDER BY "createdAt" DESC
     LIMIT ${Prisma.raw(String(MAX_DEL_CLIENTE + 1))}`;
  const ids = filas.slice(0, MAX_DEL_CLIENTE).map((f) => f.id);
  if (!ids.length) return { documentos: [], hayMas: false };
  const docs = await prisma.puntoDocumento.findMany({ where: { id: { in: ids } }, orderBy: { createdAt: "desc" } });
  return { documentos: await conNombres(docs.map(aGuardado)), hayMas: filas.length > MAX_DEL_CLIENTE };
}

/** El documento con esa marca, si quedo guardado. Para cuando se corto la
 *  respuesta: la pagina pregunta antes de volver a mandarlo. */
export async function documentoPorMarca(idLocal: string): Promise<DocumentoGuardado | null> {
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(idLocal)) return null;
  const d = await prisma.puntoDocumento.findUnique({ where: { idLocal } });
  if (d) return conNombre(aGuardado(d));
  // La marca de una edicion de presupuesto queda adentro de datos.marcas.
  const editado = await prisma.puntoDocumento.findFirst({
    where: { tipo: "presupuesto", datos: { path: ["marcas"], array_contains: [idLocal] } },
  });
  return editado ? conNombre(aGuardado(editado)) : null;
}

/** El ultimo numero usado de cada serie: la pantalla muestra el siguiente. */
export async function contadores(): Promise<Record<string, number>> {
  const filas = await prisma.puntoNumerador.findMany({ where: { clave: { startsWith: NUMERADOR } } });
  const salida: Record<string, number> = {};
  // La pantalla los conoce sin el prefijo: "tsl:X", "pedido".
  for (const f of filas) salida[f.clave.slice(NUMERADOR.length)] = f.ultimo;
  return salida;
}

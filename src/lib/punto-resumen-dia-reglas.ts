// El resumen del día de una sucursal, para el cierre de caja. Damián,
// 29/12/2026: "cuando el encargado haga el cierre del día, hagas un resumen de
// todo", "de cada una de las sucursales". El cierre cuenta solo el efectivo;
// esto muestra además lo que entró por transferencia, tarjetas y Mercado Pago.
//
// Las mismas cuentas que el cierre (punto-cierres.ts): la nota de crédito
// resta, lo de otro día que se eliminó hoy se devolvió, cobrada con dos formas
// cada parte va a la suya, y los dólares van aparte de los pesos.
//
// Sin imports a propósito: lo cargan las pruebas con node solo.

export type DocDia = {
  tipo: string;
  total: number;
  forma: string;
  /** La caja donde entró ("" si no quedó anotada). */
  caja: string;
  pagos: unknown;
  dolares: { usd?: number; cotizacion?: number; pesos?: number; vuelto?: number } | null;
  /** De otro día y eliminado hoy: la plata se devolvió. */
  devuelto: boolean;
  /** V.0.12.192: entró sola de la tienda web. */
  web?: boolean;
};
export type MovDia = { tipo: string; monto: number; cuenta: string; efectivo: boolean };
export type LineaDia = { que: string; n: number; monto: number };
export type ResumenDia = {
  /** Facturas y Recibos X del día (las notas no son ventas). */
  ventas: number;
  vendido: number;
  cobrado: LineaDia[];
  /** En pesos: los dólares van en `usd`. */
  totalCobrado: number;
  usd: number;
  /** Vendido que queda debiendo el cliente: no entró plata. */
  cuentaCorriente: { n: number; monto: number };
  comprobantes: LineaDia[];
  anotado: LineaDia[];
};

const cent = (n: unknown): number => Math.round((Number(n) || 0) * 100);
const COMPROBANTE: Record<string, string> = {
  factura: "Facturas", "nota-credito": "Notas de crédito", "nota-debito": "Notas de débito", "sin-comprobante": "Recibos X",
};
const ANOTADO: Record<string, string> = {
  ajuste: "Ajustes", cobranza: "Cobranzas de cuenta corriente", devolucion: "Devoluciones a clientes", gasto: "Gastos",
  "pago-proveedor": "Pagos a proveedores", retiro: "Retiros", sena: "Señas", transferencia: "Pases entre cuentas",
};
/** Las que no son Gerencia ven del banco solo lo que cobran. */
const DE_CLIENTES = ["cobranza", "sena", "devolucion"];
const esCuentaCorriente = (f: string) => /cuenta corriente/i.test(f);
const esEfectivo = (f: string) => /^\s*01\s*[-.]/.test(f) || /efectivo/i.test(f);

/** La medianoche de Argentina de ese momento (UTC-3, sin horario de verano). */
export function inicioDelDia(d: Date): Date {
  return new Date(new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 10) + "T03:00:00.000Z");
}

/** Suma por nombre, al centavo. `orden` decide el lugar. */
function juntador() {
  const m = new Map<string, { orden: string; n: number; c: number }>();
  return {
    sumar(que: string, orden: string, c: number) {
      const x = m.get(que) ?? { orden, n: 0, c: 0 };
      x.n++;
      x.c += c;
      m.set(que, x);
    },
    lista: (): LineaDia[] =>
      [...m.entries()].sort(([a, x], [b, y]) => x.orden.localeCompare(y.orden) || a.localeCompare(b, "es")).map(([que, x]) => ({ que, n: x.n, monto: x.c / 100 })),
  };
}

export function resumenDelDia(docs: readonly DocDia[], movs: readonly MovDia[], soloCaja = false): ResumenDia {
  const cobrado = juntador(), comp = juntador(), anotado = juntador();
  const cc = { n: 0, c: 0 };
  let ventas = 0, vendido = 0, total = 0, usd = 0;
  const entra = (forma: string, caja: string, c: number) => {
    if (esCuentaCorriente(forma)) {
      cc.n++;
      cc.c += c;
      return;
    }
    const nombre = forma.replace(/^\s*\d+\s*[-.]\s*/, "").trim() || "Sin forma de pago";
    // El efectivo es una sola caja: con el nombre de la forma alcanza.
    cobrado.sumar(nombre + (caja && !esEfectivo(forma) ? " · " + caja : ""), /^\s*\d+/.exec(forma)?.[0].trim() ?? "99", c);
    total += c;
  };
  for (const d of docs) {
    const signo = (d.tipo === "nota-credito" ? -1 : 1) * (d.devuelto ? -1 : 1);
    const t = signo * cent(d.total);
    vendido += t;
    if (d.devuelto) comp.sumar("Eliminados de otro día (se devolvió)", "2", t);
    else {
      if (d.tipo === "factura" || d.tipo === "sin-comprobante") ventas++;
      comp.sumar(d.web ? "Ventas de la tienda web" : (COMPROBANTE[d.tipo] ?? d.tipo), "1", t);
    }
    if (Array.isArray(d.pagos) && d.pagos.length) {
      for (const p of d.pagos as { forma?: unknown; monto?: unknown; caja?: { nombre?: unknown } }[])
        entra(String(p?.forma ?? ""), String(p?.caja?.nombre ?? ""), signo * cent(p?.monto));
    } else if (d.dolares) {
      usd += signo * cent(d.dolares.usd);
      entra(d.forma, d.caja, signo * (cent(d.dolares.pesos) - cent(d.dolares.vuelto)));
    } else entra(d.forma, d.caja, t);
  }
  for (const m of movs) {
    if (soloCaja && !m.efectivo && !DE_CLIENTES.includes(m.tipo)) continue;
    anotado.sumar(`${ANOTADO[m.tipo] ?? m.tipo} · ${m.cuenta}`, "", cent(m.monto));
  }
  return {
    ventas, vendido: vendido / 100, cobrado: cobrado.lista(), totalCobrado: total / 100, usd: usd / 100,
    cuentaCorriente: { n: cc.n, monto: cc.c / 100 }, comprobantes: comp.lista(), anotado: anotado.lista(),
  };
}

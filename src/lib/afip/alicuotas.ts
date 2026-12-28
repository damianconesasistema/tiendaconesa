// El IVA por alícuota de lo que se factura por ARCA. Lo usan Punto
// (src/lib/punto-arca.ts) y la tienda (src/lib/afip/emitir.ts).
//
// Sin importar nada: lo prueban los tests.

/** La alicuota de IVA en ARCA: 3 = 0 %, 4 = 10,5 %, 5 = 21 %, 6 = 27 %. */
export const ID_IVA: Record<string, number> = { "0": 3, "10.5": 4, "21": 5, "27": 6 };

export type Alicuota = { id: number; pct: number; base: number; importe: number };

const red2 = (n: number) => Math.round(n * 100) / 100;

/** El total partido en neto e IVA por alicuota, en proporcion a lo que pesa
 *  cada una en los renglones (el descuento y el recargo de la forma de pago se
 *  reparten igual). El IVA sale por diferencia y lo que sobra de redondear va
 *  a la ultima: la suma da justo el total, si no ARCA lo rechaza. */
export function alicuotasDe(renglones: Array<{ cant: number; contado: number; iva: number }>, total: number): Alicuota[] {
  const peso = new Map<number, number>();
  for (const r of renglones) {
    const pct = ID_IVA[String(r.iva)] ? Number(r.iva) : 21;
    peso.set(pct, (peso.get(pct) ?? 0) + (Number(r.contado) || 0) * (Number(r.cant) || 0));
  }
  const todo = [...peso.values()].reduce((a, b) => a + b, 0);
  const pcts = todo > 0 ? [...peso.keys()].filter((p) => (peso.get(p) ?? 0) > 0).sort((a, b) => b - a) : [21];
  let resto = Math.round(total * 100);
  const out: Alicuota[] = [];
  pcts.forEach((pct, i) => {
    const centavos = i === pcts.length - 1 ? resto : Math.round((total * 100 * (peso.get(pct) ?? 0)) / (todo || 1));
    resto -= centavos;
    const t = centavos / 100;
    const base = red2(t / (1 + pct / 100));
    out.push({ id: ID_IVA[String(pct)], pct, base, importe: red2(t - base) });
  });
  return out.filter((a) => a.base !== 0 || a.importe !== 0);
}

/** El neto y el IVA de todas juntas. */
export function sumaDe(l: readonly Alicuota[]): { neto: number; iva: number } {
  return { neto: red2(l.reduce((a, x) => a + x.base, 0)), iva: red2(l.reduce((a, x) => a + x.importe, 0)) };
}

/** Las de un pedido de la tienda, o por que no se puede facturar.
 *
 *  El envio va al 21 %, como siempre. Un combo con piezas de distinto IVA
 *  tiene un promedio (15,75 %) que ARCA no conoce: no se emite, porque una
 *  factura con el IVA mal solo se arregla con nota de credito. */
export function alicuotasDelPedido(o: {
  total: number;
  shippingCost: number;
  items: { codigo: string; title: string; qty: number; price: number; iva: number }[];
}): Alicuota[] | { error: string } {
  const raro = o.items.find((i) => i.price > 0 && !ID_IVA[String(i.iva)]);
  if (raro)
    return {
      error:
        `"${raro.title}" (${raro.codigo}) junta artículos con distinto IVA y la tienda no lo puede separar. ` +
        `No se emitió nada: facturá este pedido con sus piezas por separado.`,
    };
  return alicuotasDe(
    [
      ...o.items.map((i) => ({ cant: i.qty, contado: i.price, iva: i.iva })),
      ...(o.shippingCost > 0 ? [{ cant: 1, contado: o.shippingCost, iva: 21 }] : []),
    ],
    o.total,
  );
}

/** Lo guardado en el pedido al facturar (Order.facturaAlicuotas). Las facturas
 *  de antes de guardarlo fueron todas al 21 %. */
export function alicuotasGuardadas(json: string | null | undefined, total: number): Alicuota[] {
  try {
    const l = JSON.parse(json || "null") as Alicuota[] | null;
    if (Array.isArray(l) && l.length && l.every((a) => a && ID_IVA[String(a.pct)] === a.id && Number.isFinite(a.base) && Number.isFinite(a.importe))) {
      const s = sumaDe(l);
      if (Math.abs(s.neto + s.iva - total) < 0.005) return l;
    }
  } catch {
    /* no se entiende: como las de antes */
  }
  return alicuotasDe([], total);
}

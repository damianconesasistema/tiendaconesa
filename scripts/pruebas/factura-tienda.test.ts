// node --test scripts/pruebas/factura-tienda.test.ts
// V.0.12.159: la factura propia de la tienda (Damián, 28/12/2026: "Sí,
// corregila"). Los datos de quien factura, y no siempre los de Traslasierra, y
// el IVA de cada artículo, y no todo al 21 %. ARCA y la base son de mentira:
// se mira qué se pediría. Datos inventados.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import zlib from "node:zlib";

type Fila = Record<string, unknown>;
const M = {
  order: null as Fila | null,
  branches: {} as Record<string, Fila>,
  setting: {} as Record<string, string>,
  /** Lo que se le mandó a ARCA. */
  pedidos: [] as string[],
  qr: [] as string[],
  /** Los artículos de Punto. */
  punto: [] as Fila[] | null,
  prisma: {
    order: {
      findUnique: async () => (M.order ? { ...M.order } : null),
      update: async ({ data }: { data: Fila }) => Object.assign(M.order as Fila, data),
    },
    branch: { findUnique: async (o: { where: { slug: string } }) => M.branches[o.where.slug] ?? null },
    setting: { findUnique: async (o: { where: { key: string } }) => (o.where.key in M.setting ? { key: o.where.key, value: M.setting[o.where.key] } : null) },
  },
};
(globalThis as unknown as { __F: typeof M }).__F = M;
Object.assign(process.env, {
  NEXT_PUBLIC_CUIT: "20-11111111-2", NEXT_PUBLIC_RAZON_SOCIAL: "TITULAR DEL VALLE", NEXT_PUBLIC_IIBB: "111", NEXT_PUBLIC_INICIO_ACTIVIDADES: "01/01/2001",
  AFIP_CUIT: "20111111112", AFIP_CERT: "x", AFIP_KEY: "x", AFIP_PTO_VTA: "6",
  AFIP_CUIT_BSAS: "30222222223", AFIP_CERT_BSAS: "x", AFIP_KEY_BSAS: "x", AFIP_PTO_VTA_BSAS: "6",
});
const FALSOS: Record<string, string> = {
  "@/lib/db": "export const prisma = M.prisma;",
  "@/lib/punto-articulos": "export const leerArticulos = async () => { if (!M.punto) throw new Error('sin base'); return { articulos: M.punto }; };",
  "@/lib/afip/wsaa": "export const auth = async (s) => ({ token: 't', sign: 's', cuit: process.env[s === 'bsas' ? 'AFIP_CUIT_BSAS' : 'AFIP_CUIT'] });",
  qrcode: "export default { toBuffer: async (u) => { M.qr.push(u); return Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'); } };",
};
registerHooks({
  resolve: (q, ctx, sigue) =>
    FALSOS[q]
      ? { url: "data:text/javascript," + encodeURIComponent("const M = globalThis.__F;" + FALSOS[q]), shortCircuit: true }
      : q.startsWith("@/")
        ? { url: new URL("../../src/" + q.slice(2) + ".ts", import.meta.url).href, shortCircuit: true }
        : sigue(q, ctx),
});
const entre = (x: string, t: string) => x.match(new RegExp(`<ar:${t}>([\\s\\S]*?)</ar:${t}>`))?.[1] ?? "";
globalThis.fetch = (async (_u: string, o: { body: string }) => {
  if (o.body.includes("FECompUltimoAutorizado")) return new Response("<r><CbteNro>40</CbteNro></r>");
  M.pedidos.push(o.body);
  return new Response(
    `<r><FeCabResp><Cuit>${entre(o.body, "Cuit")}</Cuit><PtoVta>6</PtoVta><Resultado>A</Resultado></FeCabResp><CAE>12345678901234</CAE><CAEFchVto>20270110</CAEFchVto></r>`,
  );
}) as unknown as typeof fetch;

const { emitirFactura, emitirNotaCredito } = await import("../../src/lib/afip/emitir.ts");
const { pdfDeComprobante } = await import("../../src/lib/afip/armar-pdf.ts");

const BSAS = { slug: "bsas", name: "Balvanera", cuit: "30-22222222-3" };
const VALLE = { slug: "traslasierra", name: "Traslasierra", cuit: "20-11111111-2" };
type Item = { price: number; qty?: number; iva?: number; skuManual?: string | null; itemId?: string };
function pedido(branch: Fila | null, items: Item[], o: Fila = {}): void {
  const subtotal = items.reduce((a, i) => a + i.price * (i.qty ?? 1), 0);
  M.order = {
    id: "p", number: 9, branch, branchId: branch ? "b" : null, cae: null, ncCae: null, createdAt: new Date("2027-01-05T15:00:00Z"),
    customer: { firstName: "Ana", lastName: "Prueba", dni: "11222333", email: null }, shipping: "retiro", zonaEnvio: null, shippingCost: 0, surcharge: 0,
    items: items.map((i, n) => ({
      title: "ARTÍCULO INVENTADO " + n, price: i.price, qty: i.qty ?? 1, skuManual: i.skuManual ?? null,
      product: { sku: null, itemId: i.itemId ?? "700" + n, iva: i.iva ?? 21 },
    })),
    subtotal, total: subtotal + Number(o.shippingCost ?? 0) + Number(o.surcharge ?? 0), ...o,
  };
}
beforeEach(() => {
  M.pedidos.length = 0;
  M.qr.length = 0;
  M.setting = {};
  M.punto = [{ cod: "8001", iva: 10.5 }, { cod: "8002", iva: 10.5, eliminado: true }];
  M.branches = {
    bsas: { address: "Avenida Inventada 100", city: "Ciudad de Prueba", province: "", phone: "11 5555-0000", email: "", razonSocial: "EMPRESA DE PRUEBA SRL", cuit: BSAS.cuit, iibb: "222", inicioAct: "02/02/2002" },
    traslasierra: { address: "Ruta Inventada 5", city: "Pueblo", province: "", phone: "3544 55-0000", email: "", razonSocial: "", cuit: VALLE.cuit, iibb: "", inicioAct: "" },
  };
});
/** Los renglones de IVA que van a ARCA: [id, base, importe]. */
const alic = (x: string) =>
  [...x.matchAll(/<ar:AlicIva><ar:Id>(\d+)<\/ar:Id><ar:BaseImp>([\d.]+)<\/ar:BaseImp><ar:Importe>([\d.]+)<\/ar:Importe><\/ar:AlicIva>/g)].map((m) => [Number(m[1]), Number(m[2]), Number(m[3])]);
function cierra(x: string): void {
  const cent = (n: number) => Math.round(n * 100), l = alic(x);
  assert.equal(l.reduce((a, r) => a + cent(r[1]), 0), cent(Number(entre(x, "ImpNeto"))), "las bases dan el neto");
  assert.equal(l.reduce((a, r) => a + cent(r[2]), 0), cent(Number(entre(x, "ImpIVA"))), "los importes dan el IVA");
  assert.equal(cent(Number(entre(x, "ImpNeto"))) + cent(Number(entre(x, "ImpIVA"))), cent(Number(entre(x, "ImpTotal"))), "neto + IVA = total");
}
async function hoja(tipo: "factura" | "nc" = "factura"): Promise<string> {
  const r = await pdfDeComprobante("p", tipo);
  assert.ok("pdf" in r, JSON.stringify(r));
  let t = "";
  for (let i = 0; (i = r.pdf.indexOf("stream\n", i)) >= 0; ) {
    const fin = r.pdf.indexOf("\nendstream", i + 7);
    try {
      for (const m of zlib.inflateSync(r.pdf.subarray(i + 7, fin)).toString("latin1").matchAll(/\[([^\]]*)\] TJ/g))
        t += [...m[1].matchAll(/<([0-9a-f]*)>/g)].map((h) => Buffer.from(h[1], "hex").toString("latin1")).join("") + " ";
    } catch { /* las imágenes y las letras */ }
    i = fin + 10;
  }
  return t.replace(/\s+/g, " ");
}
const cuitDelQr = () => JSON.parse(Buffer.from(String(M.qr.at(-1)).split("?p=")[1], "base64").toString()).cuit;

/* ----------------------------------------------------------------- el IVA */

test("todo al 21 %: a ARCA le llega lo mismo que hasta ahora", async () => {
  pedido(BSAS, [{ price: 100001 }, { price: 33333, qty: 3 }]);
  assert.ok((await emitirFactura("p")).ok);
  const x = M.pedidos[0], neto = Math.round((200000 / 1.21) * 100) / 100;
  assert.deepEqual(alic(x), [[5, neto, Math.round((200000 - neto) * 100) / 100]]);
  cierra(x);
});

test("un artículo al 10,5 % se declara al 10,5 %", async () => {
  pedido(BSAS, [{ price: 110500, iva: 10.5 }]);
  assert.ok((await emitirFactura("p")).ok);
  assert.deepEqual(alic(M.pedidos[0]), [[4, 100000, 10500]]);
  cierra(M.pedidos[0]);
  assert.match(await hoja(), /IVA Contenido: \$\s?10\.500,00/);
});

test("mezclados, cada uno con el suyo; el envío va al 21 % y el recargo se reparte", async () => {
  pedido(BSAS, [{ price: 121000 }, { price: 110500, iva: 10.5 }], { shipping: "envio", shippingCost: 12100 });
  assert.ok((await emitirFactura("p")).ok);
  assert.deepEqual(alic(M.pedidos[0]), [[5, 110000, 23100], [4, 100000, 10500]]);
  for (const [a, b, recargo] of [[99999, 77777, 0], [135512, 1, 3333], [7, 3, 1], [303961, 135512, 41237]]) {
    pedido(BSAS, [{ price: a, qty: 3 }, { price: b, iva: 10.5 }], { surcharge: recargo });
    assert.ok((await emitirFactura("p")).ok);
    cierra(M.pedidos.at(-1) as string);
    assert.equal(alic(M.pedidos.at(-1) as string).length, 2);
  }
});

test("la nota de crédito anula con el mismo IVA de la factura, aunque el artículo haya cambiado", async () => {
  pedido(BSAS, [{ price: 121000 }, { price: 110500, iva: 10.5 }]);
  assert.ok((await emitirFactura("p")).ok);
  for (const it of (M.order as { items: { product: { iva: number } }[] }).items) it.product.iva = 21;
  assert.ok((await emitirNotaCredito("p", "prueba")).ok);
  assert.deepEqual(alic(M.pedidos[1]), alic(M.pedidos[0]));
  assert.match(await hoja("nc"), /IVA Contenido: \$\s?31\.500,00/);
});

test("una factura de antes (sin el detalle guardado) sigue toda al 21 %", async () => {
  pedido(VALLE, [{ price: 121000 }], { cbteTipo: 6, cbteNro: 3, ptoVta: 6, cae: "1", caeVto: new Date(), facturadoAt: new Date(), facturaNeto: 100000, facturaIva: 21000, afipRaw: "" });
  assert.match(await hoja(), /IVA Contenido: \$\s?21\.000,00/);
  assert.ok((await emitirNotaCredito("p", "prueba")).ok);
  assert.deepEqual(alic(M.pedidos[0]), [[5, 100000, 21000]]);
});

test("si no se sabe con qué IVA va, no se emite: un combo con piezas de distinto IVA", async () => {
  pedido(BSAS, [{ price: 231500, iva: 15.75, itemId: "1+2" }]);
  const r = await emitirFactura("p");
  assert.equal(r.ok, false);
  assert.match((r as { error: string }).error, /1\+2|ARTÍCULO INVENTADO 0/);
  assert.equal(M.pedidos.length, 0, "a ARCA no se le pidió nada");
  assert.equal((M.order as Fila).cae, null);
});

/* -------------------------------------------------------- de quién es */

test("la de Buenos Aires sale con los datos de Buenos Aires, también en el QR", async () => {
  pedido(BSAS, [{ price: 121000 }]);
  assert.ok((await emitirFactura("p")).ok);
  assert.equal(entre(M.pedidos[0], "Cuit"), "30222222223");
  const t = await hoja();
  for (const x of ["EMPRESA DE PRUEBA SRL", "Avenida Inventada 100", "11 5555-0000", "30-22222222-3", "Ingresos Brutos: 222", "02/02/2002"]) assert.ok(t.includes(x), x + " en " + t);
  assert.doesNotMatch(t, /DEL VALLE|20-11111111-2|Ruta Inventada|01\/01\/2001/);
  assert.equal(cuitDelQr(), 30222222223);
});

test("la de Traslasierra, y los pedidos viejos sin sucursal, siguen con los suyos", async () => {
  for (const b of [VALLE, null]) {
    pedido(b, [{ price: 121000 }]);
    assert.ok((await emitirFactura("p")).ok);
    const t = await hoja();
    for (const x of ["TITULAR DEL VALLE", "20-11111111-2", "Ingresos Brutos: 111", "01/01/2001"]) assert.ok(t.includes(x), x + " en " + t);
    assert.equal(cuitDelQr(), 20111111112);
  }
});

test("manda el CUIT con el que ARCA la autorizó: nunca los datos de otro", async () => {
  pedido(BSAS, [{ price: 121000 }]);
  assert.ok((await emitirFactura("p")).ok);
  M.branches.bsas = { ...M.branches.bsas, cuit: "30-99999999-9", razonSocial: "OTRA EMPRESA" };
  const t = await hoja();
  assert.ok(t.includes("30-22222222-3"), t);
  assert.doesNotMatch(t, /OTRA EMPRESA|99999999|DEL VALLE/);
  assert.equal(cuitDelQr(), 30222222223);
});

test("la alícuota de CABA sigue saliendo solo en la de Buenos Aires", async () => {
  M.setting["punto.iibb.caba"] = JSON.stringify({ srl: [{ desde: "2020-01-01", pct: 3, convenio: true }] });
  pedido(BSAS, [{ price: 121000 }]);
  assert.ok((await emitirFactura("p")).ok);
  assert.match(await hoja(), /ALÍCUOTA ISIB CABA 3,00%/);
  pedido(VALLE, [{ price: 121000 }]);
  assert.ok((await emitirFactura("p")).ok);
  assert.doesNotMatch(await hoja(), /ISIB/);
});

test("el escrito a mano va con el IVA de su código en Punto, no con el del que reemplazó", async () => {
  pedido(BSAS, [{ price: 110500, iva: 21, skuManual: "8001" }]);
  assert.ok((await emitirFactura("p")).ok);
  assert.deepEqual(alic(M.pedidos[0]), [[4, 100000, 10500]]);
  // Sin código, o con uno que no está (o está eliminado): el general.
  for (const skuManual of ["", "no está", "8002"]) {
    pedido(BSAS, [{ price: 121000, iva: 10.5, skuManual }]);
    assert.ok((await emitirFactura("p")).ok);
    assert.deepEqual(alic(M.pedidos.at(-1) as string), [[5, 100000, 21000]], skuManual);
  }
  // Si Punto no contesta, no se adivina.
  M.punto = null;
  const antes = M.pedidos.length;
  pedido(BSAS, [{ price: 121000, skuManual: "8001" }]);
  assert.equal((await emitirFactura("p")).ok, false);
  assert.equal(M.pedidos.length, antes);
});

test("el artículo escrito a mano lleva su código y no el del que reemplazó", async () => {
  pedido(BSAS, [{ price: 121000, skuManual: "9999", itemId: "00396" }, { price: 1210, skuManual: "", itemId: "00397" }]);
  assert.ok((await emitirFactura("p")).ok);
  const t = await hoja();
  assert.ok(t.includes("9999"));
  assert.doesNotMatch(t, /0039[67]/);
});

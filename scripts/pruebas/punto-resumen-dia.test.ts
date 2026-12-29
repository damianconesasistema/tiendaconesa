// El resumen del día al cerrar la caja. Damián, 29/12/2026: "estaría bueno que
// cuando el encargado haga el cierre del día, hagas un resumen de todo", "de
// cada una de las sucursales". Datos inventados.
// Correr: node --test scripts/pruebas/punto-resumen-dia.test.ts
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { type DetalleCierrePdf, generarCierrePdf } from "../../src/lib/punto-cierre-pdf.ts";
import { type DocDia, type MovDia, inicioDelDia, resumenDelDia } from "../../src/lib/punto-resumen-dia-reglas.ts";

const doc = (o: Partial<DocDia> = {}): DocDia => ({ tipo: "factura", total: 100, forma: "01-Efectivo", caja: "EFECTIVO", pagos: null, dolares: null, devuelto: false, ...o });
const mov = (o: Partial<MovDia> = {}): MovDia => ({ tipo: "gasto", monto: -10, cuenta: "EFECTIVO", efectivo: true, ...o });

test("cada forma de pago con su caja, en el orden de la venta", () => {
  const r = resumenDelDia(
    [
      doc({ forma: "05-Tarjeta de crédito 1 pago", caja: "MERCADO PAGO", total: 50.1 }),
      doc({ total: 100.1 }), doc({ total: 0.2, tipo: "sin-comprobante" }),
      doc({ forma: "02-Transferencia", caja: "BANCO B", total: 30 }), doc({ forma: "02-Transferencia", caja: "BANCO A", total: 20 }),
    ],
    [],
  );
  assert.deepEqual(r.cobrado, [
    { que: "Efectivo", n: 2, monto: 100.3 },
    { que: "Transferencia · BANCO A", n: 1, monto: 20 },
    { que: "Transferencia · BANCO B", n: 1, monto: 30 },
    { que: "Tarjeta de crédito 1 pago · MERCADO PAGO", n: 1, monto: 50.1 },
  ]);
  assert.equal(r.totalCobrado, 200.4);
  assert.equal(r.vendido, 200.4);
  assert.equal(r.ventas, 5);
});

test("lo vendido en cuenta corriente no es plata que entró", () => {
  const r = resumenDelDia([doc(), doc({ forma: "08-Cuenta corriente 30 días", caja: "", total: 500 })], []);
  assert.equal(r.totalCobrado, 100);
  assert.deepEqual(r.cuentaCorriente, { n: 1, monto: 500 });
  assert.equal(r.vendido, 600);
  assert.deepEqual(r.cobrado.map((x) => x.que), ["Efectivo"]);
});

test("con dos formas de pago, cada parte en la suya y una sola venta", () => {
  const r = resumenDelDia(
    [doc({ total: 150, pagos: [{ forma: "01-Efectivo", monto: 100, caja: { nombre: "EFECTIVO" } }, { forma: "02-Transferencia", monto: 50, caja: { nombre: "BANCO A" } }] })],
    [],
  );
  assert.deepEqual(r.cobrado, [{ que: "Efectivo", n: 1, monto: 100 }, { que: "Transferencia · BANCO A", n: 1, monto: 50 }]);
  assert.equal(r.ventas, 1);
  assert.equal(r.totalCobrado, 150);
});

test("pagada en dólares: los dólares aparte y en pesos lo que dio menos el vuelto", () => {
  const r = resumenDelDia([doc({ total: 170000, dolares: { usd: 100, cotizacion: 1700, pesos: 5000, vuelto: 5000 } }), doc({ total: 174000, dolares: { usd: 100, pesos: 4000 } })], []);
  assert.equal(r.usd, 200);
  assert.equal(r.totalCobrado, 4000);
  assert.equal(r.vendido, 344000);
});

test("la nota de crédito resta, la de débito suma, y se cuentan aparte", () => {
  const r = resumenDelDia([doc({ total: 300 }), doc({ tipo: "nota-credito", total: 100 }), doc({ tipo: "nota-debito", total: 10 }), doc({ tipo: "sin-comprobante", total: 40 })], []);
  assert.equal(r.totalCobrado, 250);
  assert.equal(r.ventas, 2, "las notas no son ventas");
  assert.deepEqual(r.comprobantes, [
    { que: "Facturas", n: 1, monto: 300 },
    { que: "Notas de crédito", n: 1, monto: -100 },
    { que: "Notas de débito", n: 1, monto: 10 },
    { que: "Recibos X", n: 1, monto: 40 },
  ]);
});

test("lo de otro día que se eliminó hoy, se devolvió: resta", () => {
  const r = resumenDelDia([doc({ total: 300 }), doc({ total: 80, devuelto: true })], []);
  assert.equal(r.totalCobrado, 220);
  assert.equal(r.vendido, 220);
  assert.equal(r.ventas, 1);
  assert.deepEqual(r.comprobantes, [{ que: "Facturas", n: 1, monto: 300 }, { que: "Eliminados de otro día (se devolvió)", n: 1, monto: -80 }]);
});

test("lo anotado: cobranzas, gastos, pagos y retiros, cada uno con su total", () => {
  const r = resumenDelDia([], [
    mov({ monto: -10.1 }), mov({ monto: -0.2 }), mov({ tipo: "retiro", monto: -500 }), mov({ tipo: "cobranza", monto: 1000 }),
    mov({ tipo: "cobranza", monto: 250, cuenta: "BANCO A", efectivo: false }), mov({ tipo: "pago-proveedor", monto: -70, cuenta: "BANCO A", efectivo: false }),
  ]);
  assert.deepEqual(r.anotado, [
    { que: "Cobranzas de cuenta corriente · BANCO A", n: 1, monto: 250 },
    { que: "Cobranzas de cuenta corriente · EFECTIVO", n: 1, monto: 1000 },
    { que: "Gastos · EFECTIVO", n: 2, monto: -10.3 },
    { que: "Pagos a proveedores · BANCO A", n: 1, monto: -70 },
    { que: "Retiros · EFECTIVO", n: 1, monto: -500 },
  ]);
});

test("el que no es Gerencia: del banco ve las cobranzas, no los gastos ni los pagos", () => {
  const movs = [mov(), mov({ cuenta: "BANCO A", efectivo: false }), mov({ tipo: "cobranza", monto: 5, cuenta: "BANCO A", efectivo: false }), mov({ tipo: "pago-proveedor", cuenta: "BANCO A", efectivo: false })];
  assert.deepEqual(resumenDelDia([], movs, true).anotado.map((x) => x.que), ["Cobranzas de cuenta corriente · BANCO A", "Gastos · EFECTIVO"]);
  assert.equal(resumenDelDia([], movs, false).anotado.length, 4);
});

test("un día sin nada da todo en cero", () => {
  assert.deepEqual(resumenDelDia([], []), {
    ventas: 0, vendido: 0, cobrado: [], totalCobrado: 0, usd: 0, cuentaCorriente: { n: 0, monto: 0 }, comprobantes: [], anotado: [],
  });
  // Una forma vieja o vacía no se pierde.
  assert.deepEqual(resumenDelDia([doc({ forma: "", caja: "" })], []).cobrado, [{ que: "Sin forma de pago", n: 1, monto: 100 }]);
});

test("el día es el de Argentina", () => {
  assert.equal(inicioDelDia(new Date("2026-12-30T01:30:00.000Z")).toISOString(), "2026-12-29T03:00:00.000Z");
  assert.equal(inicioDelDia(new Date("2026-12-29T03:00:00.000Z")).toISOString(), "2026-12-29T03:00:00.000Z");
});

// ------------------------------------------------ en el PDF y en la ventana
const DIA = {
  desde: "2026-12-29T03:00:00.000Z",
  ...resumenDelDia(
    [doc({ total: 1000 }), doc({ forma: "03-QR o billetera", caja: "MERCADO PAGO", total: 250.5 }), doc({ forma: "08-Cuenta corriente 30 días", caja: "", total: 700 }), doc({ total: 170000, dolares: { usd: 100 } }), doc({ tipo: "nota-credito", forma: "03-QR o billetera", caja: "MERCADO PAGO", total: 5 })],
    [mov({ monto: -40 })],
  ),
};
const cierre = (o: Partial<DetalleCierrePdf> = {}): DetalleCierrePdf => ({
  sucursalNombre: "SUCURSAL DE PRUEBA", tipo: "cierre", desde: "2026-12-29T12:00:00.000Z", hasta: "2026-12-29T21:00:00.000Z",
  apertura: 5000, ventas: 1000, movimientos: -40, esperado: 5960, contado: 5960, diferencia: 0, retiro: 0, destino: "", queda: 5960,
  billetes: { "1000": 5 }, nota: "", cerro: "Ana", anulado: false, ventasDetalle: [], movimientosDetalle: [], ...o,
});
/** El texto del PDF en una línea (como en punto-cierre-retiro.test.ts). */
async function leer(c: DetalleCierrePdf): Promise<string> {
  const b = await generarCierrePdf(c, { nombre: "SANITARIOS DE PRUEBA", razonSocial: "PRUEBA SA", cuit: "30-00000000-7", direccion: "Calle Inventada 123", telefono: "000", email: "" });
  const crudo = b.toString("latin1");
  let t = "";
  for (const m of crudo.matchAll(/stream\r?\n/g)) {
    const desde = (m.index ?? 0) + m[0].length;
    try {
      const s = inflateSync(b.subarray(desde, crudo.indexOf("endstream", desde))).toString("latin1");
      for (const l of s.matchAll(/\[([^\]]*)\]\s*TJ/g)) t += [...l[1].matchAll(/<([0-9a-f]*)>/gi)].map((x) => Buffer.from(x[1], "hex").toString("latin1")).join("") + " ";
    } catch {
      /* una imagen */
    }
  }
  return t.replace(/[\s\u00a0]+/g, " ");
}

test("el PDF del cierre trae todo lo del día, no solo el efectivo", async () => {
  const t = await leer(cierre({ dia: DIA }));
  assert.match(t, /RESUMEN DEL D\u00cdA/);
  assert.match(t, /Efectivo \(2\) .{0,3}\$ 1\.000,00/);
  assert.match(t, /QR o billetera \u00b7 MERCADO PAGO \(2\) .{0,3}\$ 245,50/);
  assert.match(t, /Total cobrado en ventas .{0,3}\$ 1\.245,50/);
  assert.match(t, /Cobrado en d\u00f3lares US\$ 100/);
  assert.match(t, /cuenta corriente.{0,40}\$ 700,00/);
  assert.match(t, /Facturas \(4\)/);
  assert.match(t, /Notas de cr\u00e9dito \(1\) - \$ 5,00/);
  assert.match(t, /Gastos \u00b7 EFECTIVO \(1\) - \$ 40,00/);
  assert.ok(!/costo|margen|ganancia/i.test(t), "sin costos ni márgenes");
});

test("sin resumen (o en la apertura), el PDF de siempre", async () => {
  assert.ok(!(await leer(cierre())).includes("RESUMEN DEL D\u00cdA"));
  assert.ok(!(await leer(cierre({ tipo: "apertura", dia: DIA }))).includes("RESUMEN DEL D\u00cdA"));
});

test("si la caja quedó abierta de otro día, dice desde cuándo cuenta", async () => {
  assert.match(await leer(cierre({ dia: { ...DIA, desde: "2026-12-28T20:10:00.000Z" } })), /desde el 28\/12,? 17:10/);
  assert.ok(!/desde el 2/.test(await leer(cierre({ dia: DIA }))));
});

test("la ventana de cerrar muestra lo mismo", () => {
  const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
  const b = /\/\* \[diacierre:ini\] \*\/([\s\S]*?)\/\* \[diacierre:fin\] \*\//.exec(fuente);
  assert.ok(b, "falta el bloque [diacierre]");
  const html = new Function("txt", "fmt2", "fechaHoraAR", `${b[1].replace(/\\\\/g, "\\")}; return resumenDiaHtml;`)(
    (x: string) => String(x).replace(/</g, "&lt;"), (n: number) => "$" + n.toFixed(2), (x: string) => "F" + x,
  ) as (d: typeof DIA | null, suc: string) => string;
  const h = html(DIA, "SUCURSAL <1>");
  assert.match(h, /SUCURSAL &lt;1>/);
  assert.match(h, /Efectivo.*\$1000\.00/);
  assert.match(h, /QR o billetera · MERCADO PAGO.*\$245\.50/);
  assert.match(h, /Total cobrado.*\$1245\.50/);
  assert.match(h, /US\$ 100/);
  assert.match(h, /cuenta corriente.*\$700\.00/);
  assert.match(h, /Gastos · EFECTIVO.*−\$40\.00/);
  assert.ok(!h.includes("Cuenta desde"));
  assert.match(html({ ...DIA, desde: "2026-12-28T20:10:00.000Z" }, "S"), /Cuenta desde/);
  assert.match(html({ desde: DIA.desde, ...resumenDelDia([], []) }, "S"), /No hubo ventas/);
  assert.equal(html(null, "S"), "");
});

test("V.0.12.192: las ventas de la tienda web van aparte de los recibos", () => {
  const r = resumenDelDia(
    [doc({ tipo: "sin-comprobante", total: 40 }), doc({ tipo: "sin-comprobante", total: 500, forma: "09-Tienda web", caja: "MERCADO PAGO", web: true })],
    [],
  );
  assert.equal(r.ventas, 2);
  assert.deepEqual(r.comprobantes.map((x) => [x.que, x.monto]), [["Recibos X", 40], ["Ventas de la tienda web", 500]]);
  assert.deepEqual(r.cobrado.map((x) => x.que), ["Efectivo", "Tienda web · MERCADO PAGO"]);
});

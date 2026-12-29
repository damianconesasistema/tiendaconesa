// node --test scripts/pruebas/punto-cierre-retiro.test.ts
// V.0.12.185 (Damián, 29/12/2026: "la parte de dólares que se retiraron para
// el dueño, eso deberías poner la nota que se puso"). Adónde fue lo retirado
// se guarda y se imprime también cuando son solo dólares. Datos inventados.
import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import { destinoDelRetiro } from "../../src/lib/punto-cierres-reglas.ts";
import { type DetalleCierrePdf, generarCierrePdf } from "../../src/lib/punto-cierre-pdf.ts";

const EMISOR = { nombre: "SANITARIOS DE PRUEBA", razonSocial: "PRUEBA SA", cuit: "30-00000000-7", direccion: "Calle Inventada 123", telefono: "000", email: "" };
const USD = { apertura: 90, ventas: 0, esperado: 90, contado: 90, diferencia: 0, retiro: 90, queda: 0 };
const cierre = (o: Partial<DetalleCierrePdf> = {}): DetalleCierrePdf => ({
  sucursalNombre: "SUCURSAL DE PRUEBA", tipo: "cierre", desde: "2026-12-01T12:00:00.000Z", hasta: "2026-12-01T21:00:00.000Z",
  apertura: 5000, ventas: 0, movimientos: 0, esperado: 5000, contado: 5000, diferencia: 0, retiro: 0, destino: "", queda: 5000,
  billetes: { "1000": 5 }, nota: "", cerro: "Ana", usd: USD, anulado: false, ventasDetalle: [], movimientosDetalle: [], ...o,
});
/** El texto del PDF (como en punto-transferencia-pdf.test.ts), en una línea. */
async function leer(c: DetalleCierrePdf): Promise<string> {
  const b = await generarCierrePdf(c, EMISOR), crudo = b.toString("latin1");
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
  return t.replace(/\s+/g, " ");
}

test("el destino se guarda si se retiran pesos o dólares; sin retiro, no", () => {
  assert.equal(destinoDelRetiro("Para el dueño", 0, 90), "Para el dueño");
  assert.equal(destinoDelRetiro("Banco", 1000, 0), "Banco");
  assert.equal(destinoDelRetiro("Banco", 0, 0), "");
  assert.equal(destinoDelRetiro("", 0, 90), "");
});

test("el PDF dice adónde fueron los dólares y la nota", async () => {
  const t = await leer(cierre({ destino: "Para el dueño", nota: "Se los lleva Beto" }));
  assert.match(t, /Se retiraron al cerrar \(Para el dueño · Se los lleva Beto\) US\$ 90,00/);
  assert.match(t, /Se retiró al cerrar \$ ?0,00/, "sin pesos retirados, el destino no va en los pesos: " + t);
});

test("solo con la nota, o sin nada", async () => {
  assert.match(await leer(cierre({ nota: "Se los lleva Beto" })), /Se retiraron al cerrar \(Se los lleva Beto\) US\$/);
  assert.match(await leer(cierre()), /Se retiraron al cerrar US\$ 90,00/);
});

test("si no se retiraron dólares, el destino va solo en los pesos", async () => {
  const t = await leer(cierre({ retiro: 1000, queda: 4000, destino: "Banco", usd: { ...USD, retiro: 0, queda: 90 } }));
  assert.match(t, /Se retiró al cerrar \(Banco\)/);
  assert.match(t, /Se retiraron al cerrar US\$ 0,00/);
});

const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8");
const bloque = /\/\* \[cieret:ini\] \*\/([\s\S]*?)\/\* \[cieret:fin\] \*\//.exec(fuente);
test("en la lista de cierres se ve lo retirado, en pesos y en dólares", () => {
  assert.ok(bloque, "falta el bloque [cieret]");
  const f = new Function("fmt2", "txt", `${bloque[1].replace(/\\\\/g, "\\")}; return retiradoTxt;`)(
    (n: number) => "$" + n, (s: string) => s.replace(/</g, "&lt;"),
  ) as (c: unknown) => string;
  assert.equal(f({ retiro: 0, destino: "", usd: { retiro: 0 } }), "—");
  assert.equal(f({ retiro: 0, destino: "", usd: null }), "—");
  assert.equal(f({ retiro: 1000, destino: "Banco", usd: { retiro: 0 } }), "$1000<small>Banco</small>");
  assert.equal(f({ retiro: 0, destino: "Para el dueño", usd: { retiro: 90 } }), "US$ 90<small>Para el dueño</small>");
  assert.equal(f({ retiro: 1000, destino: "<b>", usd: { retiro: 90 } }), "$1000 · US$ 90<small>&lt;b></small>");
});

// node --test scripts/pruebas/punto-pago-mixto-pantalla.test.ts
// V.0.12.108: la venta cobrada con dos formas de pago, del lado de la pantalla
// (Damián, 15/12/2026: "tenemos que poner 2 modalidades de pago"). El código
// vive en la página (src/app/sistema/punto.ts): se saca de ahí, entre marcas.
// Montos inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const FUENTE = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function trozo(marca: string): string {
  const a = FUENTE.indexOf("/* [" + marca + ":ini]"), b = FUENTE.indexOf("/* [" + marca + ":fin]");
  assert.ok(a > 0 && b > a, "falta la marca " + marca + " en punto.ts");
  return new Function("return `" + FUENTE.slice(a, b) + "`;")() as string;
}
/* eslint-disable @typescript-eslint/no-explicit-any */
const { partesVta, repartoPorForma, formasTxtVta } = new Function(
  trozo("pagoMixto") + "; return { partesVta, repartoPorForma, formasTxtVta };",
)() as {
  partesVta: (forma: string, total: number, otra: any) => any;
  repartoPorForma: (forma: string, cobrado: number, pagos: any) => [string, number][];
  formasTxtVta: (forma: string, pagos: any, corta: (f: string) => string) => string;
};

const EFE = "01-Efectivo";
const TRA = "02-Transferencia";
const corta = (f: string) => f.replace(/^\d+-/, "");

test("sin otra forma de pago no hay partes", () => {
  assert.equal(partesVta(EFE, 100700, null), null);
});

test("el caso de Daniel: la de arriba se queda con el resto", () => {
  assert.deepEqual(partesVta(EFE, 100700, { forma: TRA, monto: 700 }), {
    partes: [
      { forma: EFE, monto: 100000 },
      { forma: TRA, monto: 700 },
    ],
  });
});

test("los centavos se reparten justo", () => {
  assert.deepEqual(partesVta(TRA, 1000.3, { forma: EFE, monto: 0.1 }), {
    partes: [
      { forma: TRA, monto: 1000.2 },
      { forma: EFE, monto: 0.1 },
    ],
  });
});

test("si cambian los artículos y el total no alcanza, no se emite", () => {
  const e = { error: "La otra forma de pago es igual o más que el total: corregí el monto." };
  assert.deepEqual(partesVta(EFE, 100700, { forma: TRA, monto: 100700 }), e);
  assert.deepEqual(partesVta(EFE, 100700, { forma: TRA, monto: 120000 }), e);
});

test("sin monto, sin forma, la misma, o con recargo: avisa", () => {
  assert.deepEqual(partesVta(EFE, 100700, { forma: TRA, monto: 0 }), { error: "Poné cuánto paga con la otra forma de pago." });
  assert.deepEqual(partesVta(EFE, 100700, { forma: "", monto: 700 }), { error: "Elegí la otra forma de pago." });
  assert.deepEqual(partesVta(EFE, 100700, { forma: EFE, monto: 700 }), { error: "Elegí otra forma de pago distinta de la de arriba." });
  const rec = { error: "Con dos formas de pago, las dos tienen que ser sin recargo." };
  assert.deepEqual(partesVta(EFE, 100700, { forma: "06-Tarjeta de crédito 3 cuotas", monto: 700 }), rec);
  assert.deepEqual(partesVta("07-Tarjeta de crédito 6 cuotas", 100700, { forma: TRA, monto: 700 }), rec);
  assert.deepEqual(partesVta(EFE, 100700, { forma: "08-Cuenta corriente 30 días", monto: 700 }), rec);
});

test("los informes suman cada parte en su forma; sin dos formas, como siempre", () => {
  assert.deepEqual(repartoPorForma(EFE, 5000, null), [[EFE, 5000]]);
  assert.deepEqual(
    repartoPorForma(EFE, 100700, [
      { forma: EFE, monto: 100000 },
      { forma: TRA, monto: 700 },
    ]),
    [
      [EFE, 100000],
      [TRA, 700],
    ],
  );
});

test("en las listas se ve «Efectivo + Transferencia»", () => {
  const ps = [
    { forma: EFE, monto: 100000 },
    { forma: TRA, monto: 700 },
  ];
  assert.equal(formasTxtVta(EFE, ps, corta), "Efectivo + Transferencia");
  assert.equal(formasTxtVta(EFE, null, corta), "Efectivo");
});

// Revisión final: la otra forma de pago a medio cargar no puede pasar a la
// venta siguiente (tomar otro ticket de la caja, borrador, «Borrar datos»...):
// saldría partida sin que nadie lo pida y el efectivo pediría de menos. Todo
// lo que reemplaza la venta entera la olvida en el mismo bloque.
test("lo que cambia de venta olvida la otra forma de pago", () => {
  const lineas = FUENTE.split("\n");
  const faltan: string[] = [];
  lineas.forEach((l, i) => {
    if (!/\bS\.linea\s*=(?!=)/.test(l) || /S\.linea\s*=\s*S\.linea\./.test(l)) return;
    let ok = false;
    for (let j = i; j < Math.min(lineas.length, i + 12); j++) {
      if (j > i && /^(async\s+)?function\s|^\}/.test(lineas[j])) break;
      if (/S\.otra\s*=\s*null/.test(lineas[j])) { ok = true; break; }
    }
    if (!ok) faltan.push(i + 1 + ": " + l.trim().slice(0, 60));
  });
  assert.deepEqual(faltan, []);
});

// V.0.12.109 (Damián: "Sí, que lo arregle"): con Remito no va la otra forma
// de pago. El servidor solo la acepta en una factura o un Recibo X, y antes
// lo decía recién después de la ventana del efectivo.
test("con Remito no aparece la otra forma de pago", () => {
  const { otraFormaVa } = new Function(
    trozo("pagoMixto") + "; return { otraFormaVa: typeof otraFormaVa === 'function' ? otraFormaVa : null };",
  )() as { otraFormaVa: ((forma: string, comp: string) => boolean) | null };
  assert.equal(typeof otraFormaVa, "function", "falta otraFormaVa en el bloque [pagoMixto]");
  const va = otraFormaVa!;
  assert.equal(va(EFE, "04.Remito"), false);
  assert.equal(va(TRA, "04.Remito"), false);
  assert.equal(va(EFE, "02.Factura B"), true);
  assert.equal(va(EFE, "01.Factura A"), true);
  // Con Presupuesto arriba, «Emitir factura» lo pasa a la factura y «Emitir Recibo» saca un Recibo X.
  assert.equal(va(EFE, "03.Presupuesto"), true);
  // Con cuotas o cuenta corriente, como siempre: no va.
  assert.equal(va("06-Tarjeta de crédito 3 cuotas", "02.Factura B"), false);
  assert.equal(va("08-Cuenta corriente 30 días", "02.Factura B"), false);
});

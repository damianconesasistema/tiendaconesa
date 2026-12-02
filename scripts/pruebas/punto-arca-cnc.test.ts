// node --test scripts/pruebas/punto-arca-cnc.test.ts
// V.0.12.02: SANITARIOS CNC factura por ARCA (CUIT de Carlos Nicolas, punto
// de venta 12) solo cuando su certificado esta cargado en el servidor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { confArcaDe } from "../../src/lib/punto-arca-sucursales.ts";

const sinClaves = () => false;
const conClaveDe = (slug: string) => (s: string) => s === slug;

test("sin certificado propio, CNC sigue con comprobantes internos", () => {
  assert.equal(confArcaDe("cnc", sinClaves), null);
  // El certificado de otro (el de Traslasierra) no cuenta.
  assert.equal(confArcaDe("cnc", conClaveDe("traslasierra")), null);
});

test("con su certificado, CNC factura con el CUIT de Carlos Nicolas y el punto 12", () => {
  const c = confArcaDe("cnc", conClaveDe("cnc"));
  assert.ok(c);
  assert.equal(c?.cuit, "20102997752");
  assert.equal(c?.pv, 12);
  assert.equal(c?.slug, "cnc");
});

test("Traslasierra sigue igual, con o sin certificado propio", () => {
  for (const clave of [sinClaves, conClaveDe("cnc")]) {
    const t = confArcaDe("tsl", clave);
    assert.equal(t?.cuit, "20275870685");
    assert.equal(t?.pv, 6);
    assert.equal(t?.slug, "traslasierra");
  }
});

test("la S.R.L. y lo que no es una sucursal no facturan por ARCA", () => {
  assert.equal(confArcaDe("srl", conClaveDe("srl")), null);
  assert.equal(confArcaDe("toString", sinClaves), null);
  assert.equal(confArcaDe("", sinClaves), null);
});

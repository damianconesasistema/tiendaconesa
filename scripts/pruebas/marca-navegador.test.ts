// node --test scripts/pruebas/marca-navegador.test.ts
// Damián, 23/12/2026: "desde la web sale que hay ventas nuevas, eso ya lo
// informó ayer", y "No autorizado" al adjuntar una factura. La sesión es una
// sola para todas las direcciones (.conesa.com.ar), pero el reloj de
// inactividad y la última venta avisada se guardaban en cada una por separado:
// al abrir una dirección quieta desde ayer se cerraba la sesión de todas, y la
// misma venta se avisaba una vez por dirección.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { leerMarcaDe, masNueva, textoDeLaMarca } from "../../src/lib/marca-navegador.ts";

const FUENTE = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
type DePunto = {
  marcaLeer: (nombre: string, galletas: string) => string;
  marcaTexto: (nombre: string, valor: string, host: string, https: boolean) => string;
};
function dePunto(): DePunto {
  const a = FUENTE.indexOf("/* [marcaNav:ini]"), b = FUENTE.indexOf("/* [marcaNav:fin]");
  assert.ok(a > 0 && b > a, "falta la marca marcaNav en punto.ts");
  const js = new Function("return `" + FUENTE.slice(a, b) + "`;")() as string;
  return new Function(js + "; return { marcaLeer, marcaTexto };")() as DePunto;
}

const PANEL = "tienda.conesa.com.ar", OTRO = "buenosaires.conesa.com.ar", PUNTO = "conesa.com.ar";

/** Un navegador de mentira: guarda galletas y muestra las que ve cada sitio. */
function navegador() {
  const guardadas = new Map<string, { host: string; dominio: string | null; par: string }>();
  return {
    poner(host: string, texto: string) {
      const [par, ...resto] = texto.split(";").map((x) => x.trim());
      const dominio = resto.find((x) => x.startsWith("domain="))?.slice(7).replace(/^\./, "") ?? null;
      // El navegador rechaza un dominio que no es el del sitio.
      if (dominio && host !== dominio && !host.endsWith("." + dominio)) return;
      const clave = `${par.split("=")[0]}|${dominio ?? host}`;
      if (resto.includes("max-age=0")) guardadas.delete(clave);
      else guardadas.set(clave, { host, dominio, par });
    },
    ver(host: string) {
      return [...guardadas.values()]
        .filter((g) => (g.dominio ? host === g.dominio || host.endsWith("." + g.dominio) : host === g.host))
        .map((g) => g.par)
        .join("; ");
    },
  };
}

test("lo que se hace en una dirección se ve en las otras", () => {
  const n = navegador();
  n.poner(PANEL, textoDeLaMarca("conesa_actividad", "1790000000000", PANEL, true));
  for (const host of [PANEL, OTRO, PUNTO]) assert.equal(leerMarcaDe(n.ver(host), "conesa_actividad"), "1790000000000");
});

test("Punto y el panel leen y escriben la misma marca", () => {
  const p = dePunto();
  const n = navegador();
  n.poner(PUNTO, p.marcaTexto("conesa_actividad", "1790000000001", PUNTO, true));
  assert.equal(leerMarcaDe(n.ver(OTRO), "conesa_actividad"), "1790000000001");
  // La misma galleta y no otra con el mismo nombre: la de despues pisa.
  n.poner(OTRO, textoDeLaMarca("conesa_actividad", "1790000000002", OTRO, true));
  assert.equal(n.ver(PUNTO), "conesa_actividad=1790000000002");
  assert.equal(p.marcaLeer("conesa_actividad", n.ver(PUNTO)), "1790000000002");
});

test("borrarla en una la borra en todas", () => {
  const n = navegador();
  n.poner(PANEL, textoDeLaMarca("conesa_actividad", "1", PANEL, true));
  n.poner(PUNTO, dePunto().marcaTexto("conesa_actividad", "", PUNTO, true));
  assert.equal(n.ver(PANEL), "");
});

test("la fecha de la venta vuelve igual, y no se confunde con otra galleta", () => {
  const fecha = "2026-03-10T13:12:01.966Z";
  const n = navegador();
  n.poner(PANEL, "otra_conesa_venta_vista=no; path=/");
  assert.equal(leerMarcaDe(n.ver(PANEL), "conesa_venta_vista"), "");
  n.poner(PANEL, textoDeLaMarca("conesa_venta_vista", fecha, PANEL, true));
  assert.equal(leerMarcaDe(n.ver(OTRO), "conesa_venta_vista"), fecha);
  assert.equal(leerMarcaDe(n.ver(PANEL), "conesa_venta_vista"), fecha);
});

test("en una prueba local no se pone dominio: el navegador la rechazaría", () => {
  for (const host of ["localhost", "127.0.0.1"]) {
    const t = textoDeLaMarca("x", "1", host, false);
    assert.ok(!/domain=|secure/i.test(t), t);
    assert.equal(dePunto().marcaTexto("x", "1", host, false), t);
  }
});

test("entre la marca compartida y la vieja de cada dirección, vale la más nueva", () => {
  const ayer = "2026-03-10T13:12:01.966Z", antes = "2026-03-09T10:00:00.000Z";
  assert.equal(masNueva(ayer, antes), ayer);
  assert.equal(masNueva("", ayer), ayer);
  assert.equal(masNueva("cualquier cosa", ayer), ayer);
  assert.equal(masNueva("", ""), "");
});

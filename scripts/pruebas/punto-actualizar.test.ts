// V.0.12.204. Damián, 31/12/2026: "al lado de asistente poneme un actualizar"
// y "cuando cambio a Traslasierra no hace el cambio, sigo viendo Sanitarios
// CNC" (pasaba con un ticket cargado para cobrar).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync("src/app/sistema/punto.ts", "utf8");
const parte = (n: string) => {
  const m = new RegExp(`/\\* \\[${n}:ini\\][^\\n]*\\*/([\\s\\S]*?)/\\* \\[${n}:fin\\] \\*/`).exec(src);
  assert.ok(m, `faltan las marcas [${n}]`);
  return m[1].replace(/\\\\/g, "\\");
};

type Campo = { tagName: string; type: string; value: string; defaultValue: string; hidden: boolean; isConnected: boolean; visible: boolean; getClientRects: () => unknown[]; closest: () => unknown };
const campo = (value = "", x: Partial<Campo> = {}): Campo => {
  const c: Campo = { tagName: "INPUT", type: "text", value, defaultValue: value, hidden: false, isConnected: true, visible: true, getClientRects: () => (c.visible ? [1] : []), closest: () => null, ...x };
  return c;
};

/** algoAMedias con una página inventada, sin nada a medio cargar. */
function pagina(x: Record<string, unknown> = {}) {
  const altaCuerpo = { hidden: true }, adjCuerpo = { hidden: true }, ventanas: Campo[] = [];
  const g: Record<string, unknown> = {
    US_SUCIO: {}, GBP: { lotes: {} }, CAT_PEND: new Set(), CAT_SUBIENDO: false, OC: { ed: null }, ADJ: { filas: [] }, APLI: null, WEB_ESCRITO: { hay: () => false },
    document: { getElementById: (id: string) => ({ altaCuerpo, adjCuerpo })[id], querySelector: () => null, querySelectorAll: () => ventanas }, ...x,
  };
  const f = new Function(...Object.keys(g), parte("amedias") + "; return { algoAMedias, anotarCampo };")(...Object.values(g)) as
    { algoAMedias: () => boolean; anotarCampo: (e: Campo, escribe: boolean) => void };
  return { ...f, altaCuerpo, adjCuerpo, ventanas };
}

test("sin nada a medio cargar, actualiza sin preguntar", () => {
  assert.equal(pagina().algoAMedias(), false);
});

test("con una ventana abierta (un pago, una nota, el arqueo) no se recarga sin preguntar", () => {
  const p = pagina();
  p.ventanas.push(campo("", { visible: false }));   // una cerrada, que sigue en la página
  assert.equal(p.algoAMedias(), false);
  p.ventanas.push(campo());
  assert.equal(p.algoAMedias(), true);
});

test("lo que ya se cuidaba con la versión nueva sigue igual", () => {
  assert.equal(pagina({ US_SUCIO: { u1: {} } }).algoAMedias(), true);
  assert.equal(pagina({ CAT_PEND: new Set(["A1"]) }).algoAMedias(), true);
  assert.equal(pagina({ CAT_SUBIENDO: true }).algoAMedias(), true);
  assert.equal(pagina({ OC: { ed: { sucio: true } } }).algoAMedias(), true);
  assert.equal(pagina({ APLI: { guardado: false } }).algoAMedias(), true);
  assert.equal(pagina({ GBP: { lotes: { x: 1 } } }).algoAMedias(), true);
  const alta = pagina(); alta.altaCuerpo.hidden = false;
  assert.equal(alta.algoAMedias(), true);
});

test("lo escrito cuenta mientras no se guardó", () => {
  const p = pagina(), e = campo("lo de antes");
  p.anotarCampo(e, false);
  assert.equal(p.algoAMedias(), false, "entrar a un campo no es escribir");
  e.value = "algo nuevo"; p.anotarCampo(e, true);
  assert.equal(p.algoAMedias(), true);
  e.value = "lo de antes";
  assert.equal(p.algoAMedias(), false, "volvió a como estaba");
  e.value = "algo nuevo"; e.visible = false;
  assert.equal(p.algoAMedias(), false, "no se ve");
  e.visible = true; e.isConnected = false;
  assert.equal(p.algoAMedias(), false, "se rehizo al guardar");
});

test("los buscadores, las tildes y la venta (se guarda sola) no preguntan", () => {
  const p = pagina();
  for (const x of [{ closest: () => ({}) }, { type: "checkbox" }, { type: "date" }]) {
    const e = campo("", x); p.anotarCampo(e, false); e.value = "algo"; p.anotarCampo(e, true);
  }
  assert.equal(p.algoAMedias(), false);
  assert.match(parte("amedias"), /SIN_CUIDAR = '#v-mostrador, #v-pedidos,[^']*\[type="search"\]'/);
});

test("al cambiar de sucursal, la pantalla abierta pasa a esa sucursal", () => {
  const armar = (vista: string) => {
    const hizo: string[] = [], sel = { value: "cnc" }, n = (x: string) => () => { hizo.push(x); };
    new Function("S", "VISTA_ABIERTA", "GERENCIA_ADENTRO", "CP", "document", "informesEnMiSucursal", "avisarVista", "pgSegunSucursal", "traerPorCobrar", "traerPresuHoy", "pintarComprobantes",
      parte("sucvista") + "; vistaSegunSucursal();")({ suc: "tsl" }, vista, ["gerencia", "cuentas"], {}, { getElementById: () => sel },
      n("informes"), (v: string) => hizo.push("vista " + v), n("pagos"), n("por cobrar"), n("presupuestos"), n("comprobantes"));
    assert.equal(sel.value, "tsl", "el de arriba queda en la elegida");
    return hizo;
  };
  assert.deepEqual(armar("cuentas"), ["informes", "vista cuentas"]);
  assert.deepEqual(armar("caja"), ["informes", "vista caja"]);
  assert.deepEqual(armar("mostrador"), ["pagos"]);
  assert.ok(armar("comprobantes").includes("comprobantes"));
});

test("los dos caminos (vendiendo y cobrando un ticket) repintan", () => {
  const cobra = /function cobrarComoSucursal\(nueva\)\{[\s\S]*?\n\}/.exec(src);
  assert.match(cobra?.[0] || "", /S\.suc = nueva;[\s\S]*vistaSegunSucursal\(\);/);
  const arriba = /getElementById\("selSuc"\)\.addEventListener\("change"[\s\S]*?\n\}\);/.exec(src);
  assert.match(arriba?.[0] || "", /vistaSegunSucursal\(\);/);
});

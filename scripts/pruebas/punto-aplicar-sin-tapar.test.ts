/* V.0.12.94: mientras se aplica un Excel se puede seguir trabajando. Estas son
   las reglas que cuidan que eso no rompa nada: lo que se está cambiando no se
   toca a mano, va uno por vez, y para repintar se espera a que la persona
   termine de escribir. El código vive en la página (src/app/sistema/punto.ts):
   se saca de ahí, entre marcas. Datos inventados. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const FUENTE = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function trozo(marca: string): string {
  const a = FUENTE.indexOf("/* [" + marca + ":ini]"), b = FUENTE.indexOf("/* [" + marca + ":fin]");
  assert.ok(a > 0 && b > a, "falta la marca " + marca + " en punto.ts");
  return new Function("return `" + FUENTE.slice(a, b) + "`;")() as string;
}
type Foco = { tagName: string; type?: string; id?: string; adentro?: boolean } | null;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function apli(op: { cods?: string[]; foco?: Foco; ficha?: boolean; subiendo?: boolean; pend?: string[]; emitiendo?: boolean; ventanas?: boolean[]; busca?: string; vista?: string } = {}): any {
  const dichos: string[] = [];
  const foco = op.foco && { type: "", id: "", ...op.foco, closest: () => (op.foco?.adentro === false ? null : {}) };
  const doc = { activeElement: foco || { tagName: "BODY" }, getElementById: (id: string) => (id === "q" ? { value: op.busca || "" } : { hidden: !op.ficha }),
    // Las ventanas abiertas: true si se ve, false si quedó en otra pantalla.
    querySelectorAll: () => (op.ventanas || []).map((v) => ({ getClientRects: () => (v ? [1] : []) })) };
  const f = new Function("document", "toast", "CAT_SUBIENDO", "CAT_PEND", "EMITIENDO", "vistaActual", "poner",
    trozo("apli") + "; APLI = poner; return { apliReloj, apliTardo, apliFrena, apliYaHay, apliOcupado };");
  return { ...f(doc, (t: string) => dichos.push(t), !!op.subiendo, new Set(op.pend || []), !!op.emitiendo, () => op.vista || "mostrador", op.cods ? { cods: new Set(op.cods) } : null), dichos };
}

test("el reloj y cuánto tardó", () => {
  const a = apli();
  assert.equal(a.apliReloj(0), "0:00");
  assert.equal(a.apliReloj(65_400), "1:05");
  assert.equal(a.apliTardo(900), "1 segundo");
  assert.equal(a.apliTardo(75_000), "1:15 minutos");
});

test("lo que se está cambiando no se toca a mano; lo demás sí", () => {
  const a = apli({ cods: ["P1", "P2"] });
  assert.equal(a.apliFrena(["P9"]), false);
  assert.equal(a.apliFrena([undefined]), false);
  assert.deepEqual(a.dichos, []);
  assert.equal(a.apliFrena(["P9", "P2"]), true);
  assert.match(a.dichos[0], /^P2 es uno de los que se están cambiando/);
  assert.equal(apli().apliFrena(["P2"]), false, "si no se está aplicando nada, no frena");
});

test("va uno por vez", () => {
  const a = apli({ cods: ["P1"] });
  assert.equal(a.apliYaHay(), true);
  assert.equal(a.dichos.length, 1);
  assert.equal(apli().apliYaHay(), false);
});

test("no repinta mientras se escribe, se edita una ficha o falta guardar", () => {
  assert.equal(apli().apliOcupado(), "");
  assert.match(apli({ foco: { tagName: "INPUT", type: "text" } }).apliOcupado(), /casillero/);
  assert.match(apli({ ficha: true }).apliOcupado(), /artículo que estás editando/);
  assert.match(apli({ subiendo: true }).apliOcupado(), /cambio que hiciste a mano/);
  assert.match(apli({ pend: ["P1"] }).apliOcupado(), /cambio que hiciste a mano/);
});

test("no cambia los precios en el medio de un cobro", () => {
  assert.match(apli({ emitiendo: true }).apliOcupado(), /comprobante/);
  assert.match(apli({ ventanas: [true] }).apliOcupado(), /ventana que tenés abierta/);
  assert.equal(apli({ ventanas: [false] }).apliOcupado(), "", "la que quedó en otra pantalla no cuenta");
});

test("con una búsqueda abierta en Venta espera: repintar vuelve a marcar el primero", () => {
  assert.match(apli({ busca: "codo 110" }).apliOcupado(), /búsqueda/);
  assert.equal(apli({ busca: "codo 110", vista: "productos" }).apliOcupado(), "", "en otra pantalla no molesta");
});

test("los buscadores, los tildes y lo de otras pantallas no hacen esperar", () => {
  assert.equal(apli({ foco: { tagName: "INPUT", type: "text", id: "q" } }).apliOcupado(), "");
  assert.equal(apli({ foco: { tagName: "INPUT", type: "text", id: "fBusca" } }).apliOcupado(), "");
  assert.equal(apli({ foco: { tagName: "INPUT", type: "text", id: "qCant" } }).apliOcupado(), "", "la cantidad a sumar no se repinta");
  assert.equal(apli({ foco: { tagName: "INPUT", type: "checkbox" } }).apliOcupado(), "");
  assert.equal(apli({ foco: { tagName: "BUTTON" } }).apliOcupado(), "");
  assert.equal(apli({ foco: { tagName: "INPUT", type: "text", adentro: false } }).apliOcupado(), "");
});

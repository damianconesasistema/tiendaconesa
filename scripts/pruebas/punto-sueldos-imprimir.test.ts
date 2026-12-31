// V.0.12.205. Damián, 31/12/2026, por la ventana de Sueldos: "ahí podés poner
// para imprimir lo que se pagó, si se quiere volver a imprimir". Datos inventados.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const src = readFileSync("src/app/sistema/punto.ts", "utf8");
const m = /\/\* \[suimp:ini\][\s\S]*?\*\/([\s\S]*?)\/\* \[suimp:fin\] \*\//.exec(src);
type Uno = { nombre: string; monto: number; sucursal: string; cuando: string; pagado: string; por: string; cuenta: string; nro: string };
const hoja = (l: Uno[]) => {
  assert.ok(m, "faltan las marcas [suimp]");
  const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return new Function("txt", "fmt2", m[1] + "; return hojaSueldos;")(esc, (n: number) => "$" + n.toFixed(2))(l, "Impreso hoy") as string;
};
const uno = (x: Partial<Uno> = {}): Uno => ({ nombre: "Persona Inventada", monto: 100, sucursal: "TRASLASIERRA", cuando: "Sábado 02/01/2027", pagado: "02/01/2027", por: "prueba", cuenta: "EFECTIVO", nro: "ABC12345", ...x });

test("un comprobante por persona, que no se corta entre dos hojas", () => {
  const h = hoja([uno(), uno({ nombre: "Otra <b> Inventada", monto: 200.5 })]);
  assert.equal(h.split('<div class="uno">').length - 1, 2);
  assert.match(h, /\.uno\{break-inside:avoid/);
  const [, a, b] = h.split('<div class="uno">');
  assert.ok(a.includes("Persona Inventada") && a.includes("$100.00") && !a.includes("$200.50"), "el de uno no lleva el monto del otro");
  assert.ok(b.includes("Otra &lt;b> Inventada") && b.includes("$200.50"));
});

test("dice qué se pagó, cuándo, de dónde salió y deja lugar para firmar", () => {
  const h = hoja([uno()]);
  for (const x of ["Comprobante de pago de sueldo", "Sábado 02/01/2027", "Pagado el", "EFECTIVO", "Entregó", "Recibió: firma, aclaración y DNI"]) assert.ok(h.includes(x), x);
  assert.ok(!hoja([uno({ cuenta: "", por: "" })]).includes("Salió de"), "sin cuenta no va el renglón vacío");
});

test("se imprime solo lo pagado, y el botón aparece solo si hay algo pagado", () => {
  assert.match(src, /celdas\[i\]\.estado === "pagado" && \(!soloId/);
  assert.match(src, /f\.pagado > 0 \? '<br><button class="b3" type="button" data-su-imp="/);
});

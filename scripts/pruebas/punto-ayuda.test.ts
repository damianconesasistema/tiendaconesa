// node --test scripts/pruebas/punto-ayuda.test.ts
// V.0.12.47. Damián, 3/12/2026: "aca en el asistente podes hacer con
// screenshot y texto explicacion de todo como se hace cada cosa?", "datos de
// ventas y esas cosas que no diga", "solo ayuda con el sistema en el uso".
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AYUDA, GRUPOS_AYUDA } from "../../src/lib/punto-ayuda.ts";
import { AREAS_PUNTO, esPermisoPunto, leerPunto } from "../../src/lib/punto-permisos.ts";

const PUBLICO = fileURLToPath(new URL("../../public", import.meta.url));
const textos = (t: (typeof AYUDA)[number]) => [t.titulo, t.resumen, ...t.pasos, ...(t.ojo ?? []), ...t.capturas.map((c) => c.pie)];

test("cada tema tiene título, grupo, pasos y permisos que existen", () => {
  const ids = new Set<string>();
  for (const t of AYUDA) {
    assert.match(t.id, /^[a-z0-9-]+$/, t.id);
    assert.ok(!ids.has(t.id), "repetido: " + t.id);
    ids.add(t.id);
    assert.ok(GRUPOS_AYUDA.includes(t.grupo), t.id + ": grupo " + t.grupo);
    assert.ok(t.titulo.trim() && t.resumen.trim(), t.id);
    assert.ok(t.pasos.length >= 2, t.id + ": pocos pasos");
    for (const p of t.permisos) assert.ok(esPermisoPunto(p), t.id + ": no existe el permiso " + p);
    assert.ok(t.palabras.length >= 2, t.id + ": faltan palabras para el buscador");
  }
  for (const g of GRUPOS_AYUDA) assert.ok(AYUDA.some((t) => t.grupo === g), "grupo vacío: " + g);
});

test("las capturas están en public/punto-ayuda y tienen su epígrafe", () => {
  for (const t of AYUDA)
    for (const c of t.capturas) {
      assert.match(c.src, /^\/punto-ayuda\/[a-z0-9-]+\.(jpg|png)$/, t.id + ": " + c.src);
      assert.ok(existsSync(PUBLICO + c.src), t.id + ": no está el archivo " + c.src);
      assert.ok(c.pie.trim(), t.id + ": captura sin epígrafe");
    }
  assert.ok(AYUDA.filter((t) => t.capturas.length).length >= 10, "la mayoría de los temas lleva su pantalla");
});

test("están los temas de uso, incluido dónde está cada reporte", () => {
  const ids = AYUDA.map((t) => t.id);
  for (const id of ["vender", "cobrar", "caja", "comprobantes", "nota-credito-cliente", "clientes", "articulos-buscar",
    "proveedores", "pedidos-proveedor", "scrap-pasar", "scrap-devolver", "scrap-nota-credito", "reportes", "usuarios"])
    assert.ok(ids.includes(id), "falta el tema " + id);
  const rep = textos(AYUDA.find((t) => t.id === "reportes")!).join(" ");
  for (const que of ["Gerencia", "Sacar faltantes", "Excel", "PDF", "Contable"]) assert.ok(rep.includes(que), "reportes: falta " + que);
});

// V.0.12.180: una sola caja de efectivo por sucursal. Damián, 29/12/2026:
// "la caja de efectivo que sea una sola" (del 11/12 al 29/12 fueron dos).
test("la ayuda explica la caja única de efectivo", () => {
  const de = (id: string) => AYUDA.find((t) => t.id === id)!;
  const caja = textos(de("caja")).join(" ");
  for (const que of ["**EFECTIVO**", "Recibo X", "factura", "una sola caja"]) assert.ok(caja.includes(que), "caja: falta " + que);
  assert.doesNotMatch(caja, /dos cajas/i, "caja: ya no son dos");
  // V.0.12.182: juntadas las tres, la otra ya no se nombra.
  for (const t of AYUDA) assert.doesNotMatch(textos(t).concat(t.palabras).join(" "), /efectivo 2/i, t.id);
  const cobrar = textos(de("cobrar")).join(" ");
  assert.doesNotMatch(cobrar, /EFECTIVO 2/, "cobrar: todo el efectivo va a la misma caja");
  assert.match(cobrar, /aunque pague con tarjeta/, "cobrar: la caja tiene que estar abierta con cualquier forma de pago");
  assert.doesNotMatch(textos(de("cuenta-corriente")).join(" "), /EFECTIVO 2/, "cuenta corriente: todo a la misma caja");
});

test("no da números del negocio: ningún importe en los textos", () => {
  for (const t of AYUDA) for (const s of textos(t)) assert.doesNotMatch(s, /\$\s?\d/, t.id + ": " + s);
});

test("el Asistente lo ven todos: ya no es un permiso para tildar", () => {
  assert.ok(!AREAS_PUNTO.some((a) => a.id === "asistente"));
  assert.deepEqual(leerPunto("venta,asistente"), ["venta"], "lo guardado con asistente se ignora al leer");
});

// V.0.12.95: el acopio. Damián, 11/12/2026: "una venta que pagan y no
// retiran la mercaderia ... que quede como a cuenta".
test("la ayuda explica el acopio", () => {
  const t = AYUDA.find((x) => x.id === "acopio");
  assert.ok(t, "falta el tema acopio");
  assert.equal(t.grupo, "Comprobantes");
  const s = textos(t).join(" ");
  for (const que of ["Lo retira después", "**Retiro**", "remito", "firma", "Pasar a acopio", "Cargar acopio", "en acopio", "para vender", "Nota de crédito", "Anular"])
    assert.ok(s.includes(que), "acopio: falta " + que);
  for (const p of ["acopio", "retira despues", "pagado sin retirar"]) assert.ok(t.palabras.includes(p), "el buscador no encuentra: " + p);
  assert.match(textos(AYUDA.find((x) => x.id === "comprobantes")!).join(" "), /En acopio/, "comprobantes: falta el tipo En acopio");
});

// Los envíos entre depósitos. Damián, 12/12/2026: "es cuando se pasa
// mercaderia de buenos aires a cordoba", "internamente al valor de costo".
test("la ayuda explica los retiros de mercadería", () => {
  const t = AYUDA.find((x) => x.id === "envios");
  assert.ok(t, "falta el tema envios");
  assert.equal(t.grupo, "Comprobantes");
  assert.deepEqual(t.permisos, ["envios"]);
  const s = textos(t).join(" ");
  for (const que of ["Anotar retiro", "Confirmar el retiro", "CONESA SRL", "SANITARIOS CNC", "Pagar", "remito", "en camino", "Llegó todo", "Llegó distinto", "Resolver", "costo", "Anular", "Retiros de mercadería", "no pasa por ARCA"])
    assert.ok(s.includes(que), "envios: falta " + que);
  for (const p of ["retirar mercaderia", "transferencia de depositos", "cordoba", "pasar mercaderia"]) assert.ok(t.palabras.includes(p), "el buscador no encuentra: " + p);
  assert.match(textos(AYUDA.find((x) => x.id === "comprobantes")!).join(" "), /Retiros de mercadería/, "comprobantes: falta el tipo Retiros de mercadería");
});

// El fichero de empleados. No es un permiso de Punto (el que tiene "todo"
// tampoco lo ve si no se lo dan), así que el tema tampoco va por permisos. Son
// dos: al encargado no se le nombran las sanciones ni los sueldos.
test("la ayuda explica el fichero de empleados, a cada uno lo suyo", () => {
  const t = AYUDA.find((x) => x.id === "empleados"), g = AYUDA.find((x) => x.id === "empleados-gerencia");
  assert.ok(t && g, "falta un tema de empleados");
  assert.equal(t.empleados, "todos");
  assert.equal(g.empleados, "gerencia");
  assert.deepEqual(AYUDA.filter((x) => x.empleados).map((x) => x.id), ["empleados", "empleados-gerencia"]);
  const s = textos(t).join(" "), sg = textos(g).join(" ");
  for (const que of ["Gerencia", "**Empleados**", "**Anotar**", "**Anular**", "cumpleaños", "vacaciones"]) assert.ok(s.includes(que), "empleados: falta " + que);
  assert.doesNotMatch(s + " " + t.palabras.join(" "), /sanci|suspensi|apercib|sueldo|certificado/i, "el encargado no tiene que leer esto");
  for (const que of ["**Nueva ficha**", "sueldo", "sanciones", "certificado", "encargado", "**Dar de baja**", "Fichero de empleados"]) assert.ok(sg.includes(que), "empleados-gerencia: falta " + que);
  for (const p of ["falta", "cumpleaños", "llegada tarde", "vacaciones"]) assert.ok(t.palabras.includes(p), "el buscador no encuentra: " + p);
  for (const p of ["sancion", "sueldo", "certificado"]) assert.ok(g.palabras.includes(p), "el buscador no encuentra: " + p);
  const punto = readFileSync(fileURLToPath(new URL("../../src/app/sistema/punto.ts", import.meta.url)), "utf8");
  assert.ok(punto.includes('t.empleados === "gerencia" ? emAcceso() === "gerencia" : t.empleados ? !!emAcceso() :'), "la página lo muestra solo con el acceso");
  assert.match(textos(AYUDA.find((x) => x.id === "usuarios")!).join(" "), /Fichero de empleados/, "usuarios: falta cómo se da el acceso");
});

// V.0.12.153: los sueldos son de Gerencia. El que no tiene Cuentas y gastos no
// ve el tema, y en los demas temas de la agenda no se nombran.
test("la ayuda explica los sueldos, solo al que ve Cuentas y gastos", () => {
  const t = AYUDA.find((x) => x.id === "sueldos");
  assert.ok(t);
  assert.deepEqual(t.permisos, ["cuentas"]);
  const s = JSON.stringify(t);
  for (const que of ["**Personas y montos**", "sábado", "del 1 al 10", "recibo", "**Pagar**"]) assert.ok(s.includes(que), "falta: " + que);
  const pagos = AYUDA.find((x) => x.id === "pagos");
  assert.doesNotMatch(JSON.stringify(pagos), /sueldo/i);
});

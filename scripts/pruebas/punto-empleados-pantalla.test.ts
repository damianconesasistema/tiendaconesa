// node --test scripts/pruebas/punto-empleados-pantalla.test.ts
// Fichero de empleados: lo que calcula la página (src/app/sistema/punto.ts,
// entre marcas) da lo mismo que las reglas del servidor, y la pantalla no le
// ofrece al encargado lo que es de Gerencia. Datos inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type Horario, TIPOS_NOVEDAD, minutosTarde } from "../../src/lib/punto-empleados-reglas.ts";

const FUENTE = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function trozo(marca: string): string {
  const a = FUENTE.indexOf("/* [" + marca + ":ini]"), b = FUENTE.indexOf("/* [" + marca + ":fin]");
  assert.ok(a > 0 && b > a, "falta la marca " + marca + " en punto.ts");
  return new Function("return `" + FUENTE.slice(a, b) + "`;")() as string;
}
/* eslint-disable @typescript-eslint/no-explicit-any */
const P = new Function(trozo("empleados") +
  "; return { EM_TIPOS, emTarde, emHorarioFilas, emCuando, emTitulo, emTotales, emVacTxt, emCumpleTxt, emTiposPara, usFicheroFijo, usEmpPedido };")() as Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

const CORTADO: Horario = [
  ...Array.from({ length: 5 }, () => [["09:00", "13:00"], ["16:00", "20:00"]] as [string, string][]),
  [["09:00", "13:00"]],
  [],
];
const VACIO: Horario = [[], [], [], [], [], [], []];

test("los minutos de tardanza de la página son los del servidor", () => {
  for (const f of ["2026-12-07", "2026-12-12", "2026-12-13"])
    for (let m = 0; m < 1440; m += 5) {
      const hora = String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
      const t = P.emTarde(CORTADO, f, hora);
      assert.equal(t ? t.min : null, minutosTarde(CORTADO, f, hora), f + " " + hora);
    }
  assert.deepEqual(P.emTarde(CORTADO, "2026-12-07", "16:20"), { min: 20, entra: "16:00" });
  assert.equal(P.emTarde(VACIO, "2026-12-07", "16:20"), null);
});

test("el horario junta los días seguidos iguales", () => {
  assert.deepEqual(P.emHorarioFilas(CORTADO), [
    ["Lunes a viernes", "09:00 a 13:00 y 16:00 a 20:00"], ["Sábado", "09:00 a 13:00"], ["Domingo", "franco"],
  ]);
  assert.deepEqual(P.emHorarioFilas(VACIO), [], "sin cargar no dice que tiene franco toda la semana");
  const dos: Horario = [[], [], [["08:00", "12:00"]], [["08:00", "12:00"]], [], [], []];
  assert.deepEqual(P.emHorarioFilas(dos).map((x: string[]) => x[0]), ["Lunes y martes", "Miércoles y jueves", "Viernes a domingo"]);
});

test("cada novedad se dice en castellano", () => {
  const n = (x: object) => ({ tipo: "falta", desde: "2026-12-07", hasta: "2026-12-07", horaDesde: null, horaHasta: null, minutos: null, dias: 1, justificada: false, sancion: null, ...x });
  assert.equal(P.emTitulo(n({})), "Falta sin justificar");
  assert.equal(P.emTitulo(n({ justificada: true, dias: 3 })), "Falta justificada, 3 días");
  assert.equal(P.emTitulo(n({ tipo: "tarde", horaDesde: "09:20", minutos: 20 })), "Llegó 20 minutos tarde");
  assert.equal(P.emTitulo(n({ tipo: "tarde", horaDesde: "09:01", minutos: 1 })), "Llegó 1 minuto tarde");
  assert.equal(P.emTitulo(n({ tipo: "tarde", horaDesde: "14:00" })), "Llegó tarde");
  assert.equal(P.emTitulo(n({ tipo: "vacaciones", dias: 14 })), "Vacaciones, 14 días");
  assert.equal(P.emTitulo(n({ tipo: "sancion", sancion: "suspension", dias: 2 })), "Suspensión, 2 días");
  assert.equal(P.emTitulo(n({ tipo: "sancion", sancion: "llamado", dias: null })), "Llamado de atención");
  assert.equal(P.emCuando(n({})), "el lunes 07/12");
  assert.equal(P.emCuando(n({ hasta: "2026-12-09" })), "del lunes 07/12 al miércoles 09/12");
  assert.equal(P.emCuando(n({ tipo: "tarde", horaDesde: "09:20" })), "el lunes 07/12, a las 09:20");
  assert.equal(P.emCuando(n({ tipo: "medica", horaDesde: "10:00", horaHasta: "11:30" })), "el lunes 07/12, de 10:00 a 11:30");
  assert.equal(P.emCuando(n({ tipo: "medica", horaDesde: "10:00" })), "el lunes 07/12, desde las 10:00");
  for (const t of TIPOS_NOVEDAD) assert.ok(P.EM_TIPOS[t], "falta el nombre de " + t);
});

test("los totales: solo lo que hay, y la sanción solo si vino", () => {
  const cero = { faltas: 0, sinJustificar: 0, tardanzas: 0, minutosTarde: 0, salidas: 0, vacaciones: 0 };
  assert.deepEqual(P.emTotales(cero), []);
  const txt = (t: object) => P.emTotales({ ...cero, ...t }).map((x: string[]) => x[0]);
  assert.deepEqual(txt({ faltas: 1, tardanzas: 2, salidas: 1, vacaciones: 7 }), ["1 falta", "2 tardanzas", "1 salida", "7 días de vacaciones"]);
  assert.deepEqual(txt({ faltas: 4, sinJustificar: 3 }), ["4 faltas, 3 sin justificar"]);
  assert.deepEqual(txt({ faltas: 2, sinJustificar: 2, tardanzas: 1, minutosTarde: 25 }), ["2 faltas sin justificar", "1 tardanza (25 min)"]);
  assert.deepEqual(txt({ sanciones: 0 }), []);
  assert.deepEqual(txt({ sanciones: 1 }), ["1 sanción"]);
});

// "Anotados" y no "usados": las vacaciones se cargan antes de que empiecen.
test("las vacaciones: las anotadas y las que quedan", () => {
  assert.equal(P.emVacTxt(7, 14), "7 días anotados de los 14 que le tocan: le quedan 7");
  assert.equal(P.emVacTxt(13, 14), "13 días anotados de los 14 que le tocan: le queda 1");
  assert.equal(P.emVacTxt(1, 14), "1 día anotado de los 14 que le tocan: le quedan 13");
  assert.equal(P.emVacTxt(14, 14), "los 14 días ya están anotados");
  assert.equal(P.emVacTxt(16, 14), "16 días anotados, 2 más de los 14 que le tocan");
  assert.equal(P.emVacTxt(0, 14), "le quedan los 14 días");
});

test("cuándo cumple", () => {
  assert.equal(P.emCumpleTxt({ faltan: 0, fecha: "2026-12-14" }), "hoy");
  assert.equal(P.emCumpleTxt({ faltan: 1, fecha: "2026-12-15" }), "mañana");
  assert.equal(P.emCumpleTxt({ faltan: 6, fecha: "2026-12-20" }), "el domingo 20/12");
});

test("al encargado no se le ofrecen sanciones ni vacaciones", () => {
  assert.deepEqual(P.emTiposPara(true), [...TIPOS_NOVEDAD]);
  assert.deepEqual(P.emTiposPara(false), TIPOS_NOVEDAD.filter((t) => t !== "sancion" && t !== "vacaciones"));
});

test("la pantalla está adentro de Gerencia y solo con el acceso puesto", () => {
  assert.match(FUENTE, /const GERENCIA_ADENTRO = \[[^\]]*"empleados"\]/);
  assert.match(FUENTE, /const vistas = \[[^\]]*"empleados"/);
  assert.match(FUENTE, /if\(v === "empleados"\) return !!emAcceso\(\);/);
  assert.match(FUENTE, /<button type="button" data-g="empleados">Empleados<\/button>/);
  // Nadie entra por tener "todo": el acceso no sale de los permisos.
  assert.doesNotMatch(FUENTE, /AREA_DE_VISTA = \{[^}]*empleados/);
});

// Tocar el aviso del celular abre /sistema#empleados: la página va derecho a
// la pantalla al arrancar, y todo lo que usa ya tiene que estar definido.
test("se puede abrir Punto directo en Empleados", () => {
  const arranque = FUENTE.indexOf("aplicarPermisos(); aplicarCobrar();");
  assert.ok(arranque > 0);
  for (const x of ["const EM = {", "const EM_PUSH = {", "const emChips =", "const PG = {", "const pgPushPuede =", "const pgDia ="]) {
    const en = FUENTE.indexOf(x);
    assert.ok(en > 0 && en < arranque, x + " se define después del arranque");
  }
});

// Usuarios: el acceso al fichero viaja solo si se tocó. Si no, una pantalla
// abierta de antes le devuelve a alguien lo que otro le acaba de sacar.
test("en Usuarios, el acceso al fichero se manda solo si cambió", () => {
  const u = (x: object = {}) => ({ adminPunto: false, empleadosFijo: false, empleados: "", ...x });
  const s = (value: string, disabled = false) => ({ value, disabled });
  assert.equal(P.usEmpPedido(u({ empleados: "gerencia" }), false, s("gerencia")), undefined, "sin tocar, no va");
  assert.equal(P.usEmpPedido(u(), false, s("encargado")), "encargado");
  assert.equal(P.usEmpPedido(u({ empleados: "encargado" }), false, s("")), "", "sacarlo sí va");
  // El que administra usuarios lo ve entero, y no se elige.
  const adm = u({ adminPunto: true, empleadosFijo: true, empleados: "gerencia" });
  assert.equal(P.usEmpPedido(adm, true, s("gerencia", true)), undefined);
  assert.equal(P.usEmpPedido(adm, false, s("gerencia", true)), "", "recién sacado: queda en No, como se ve");
  assert.equal(P.usEmpPedido(adm, false, s("gerencia")), "gerencia", "y si se lo eligen a mano, va");
  // Tildar y destildar «administra usuarios» no le saca lo que tenía.
  assert.equal(P.usEmpPedido(u({ empleados: "encargado" }), false, s("gerencia", true)), undefined);
  assert.equal(P.usEmpPedido(u(), false, null), undefined);
});

test("el árbol del sistema no ofrece Empleados al que no lo ve", () => {
  assert.match(FUENTE, /it\[2\] !== "empleados" \|\| !!emAcceso\(\)/);
});

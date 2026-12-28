// node --test scripts/pruebas/punto-pin.test.ts
// El PIN para entrar a Gerencia (V.0.12.161). Damián, 28/12/2026: "cuando
// ingreso en gerencia podes ponerle que tenga un codigo de acceso ... un pin
// de 4 numeros, y si intentan entrar que me avise ... pero cada vez que
// ingreso siempre lo pida" / "solamente el usuario daniel, en las 3
// sucursales".
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { claveCorrecta, huella } from "../../src/lib/claves-reglas.ts";
import {
  AVISAR_A,
  DURA_PASE_MS,
  FRENO_MS,
  MAX_FALLAS,
  PIDEN_PIN,
  frenoPin,
  leerPase,
  limpiarPin,
  paseVale,
  resumenIntentos,
  sinGerencia,
  textoPase,
} from "../../src/lib/punto-pin-reglas.ts";

const MIN = 60_000;
const AHORA = Date.parse("2026-12-28T21:00:00Z");

test("lo pide solo el usuario de Daniel, y el aviso es para Damián", () => {
  assert.deepEqual([...PIDEN_PIN], ["daniel"]);
  assert.ok(AVISAR_A.includes("damian"));
  assert.ok(!AVISAR_A.includes("daniel"), "el que intenta entrar está con ese usuario: no se le avisa ahí");
});

test("el PIN son 4 números, y los que se adivinan no van", () => {
  assert.equal(limpiarPin(" 7306 "), "7306");
  assert.equal(limpiarPin("0918"), "0918", "con cero adelante también");
  for (const mal of ["730", "73061", "73a6", "", null, 7306, "７３０６"])
    assert.deepEqual(limpiarPin(mal), { error: "El PIN son 4 números." }, String(mal));
  for (const facil of ["0000", "7777", "1234", "4321", "9876"])
    assert.deepEqual(limpiarPin(facil), { error: "Ese PIN se adivina enseguida: elegí otro." }, facil);
});

test("se guarda la huella, no el PIN", () => {
  const h = huella("7306");
  assert.match(h, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.equal(claveCorrecta("7306", h), true);
  assert.equal(claveCorrecta("7307", h), false);
});

test("el pase: vale un rato, para esa sesión y con esa firma", () => {
  const vence = AHORA + DURA_PASE_MS;
  const p = leerPase(textoPase(111, vence, "abc123"));
  assert.deepEqual(p, { sesion: 111, vence, firma: "abc123" });
  assert.equal(paseVale(p, 111, AHORA, "abc123"), true);
  assert.equal(paseVale(p, 222, AHORA, "abc123"), false, "salió y volvió a entrar");
  assert.equal(paseVale(p, 111, vence, "abc123"), false, "ya venció");
  assert.equal(paseVale(p, 111, AHORA, "abc124"), false, "firma de otro PIN");
  assert.equal(paseVale(p, 111, AHORA, ""), false);
  assert.equal(paseVale({ sesion: 111, vence: AHORA + 10 * DURA_PASE_MS, firma: "abc123" }, 111, AHORA, "abc123"), false, "más largo que lo que se da");
  for (const mal of [null, "", "a.b", "1.2.3.4", "x.y.z", "1.2."]) assert.equal(leerPase(mal), null, String(mal));
  assert.equal(paseVale(null, 111, AHORA, "abc123"), false);
});

test("a los 5 PIN equivocados se frena 15 minutos", () => {
  assert.equal(MAX_FALLAS, 5);
  assert.equal(FRENO_MS, 15 * MIN);
  const mal = (hace: number) => ({ resultado: "mal", t: AHORA - hace * MIN });
  assert.deepEqual(frenoPin([], AHORA), { frenado: false, hasta: 0, fallas: 0 });
  assert.deepEqual(frenoPin([mal(4), mal(3), mal(2), mal(1)], AHORA), { frenado: false, hasta: 0, fallas: 4 });
  const cinco = [mal(6), mal(4), mal(3), mal(2), mal(1)];
  assert.deepEqual(frenoPin(cinco, AHORA), { frenado: true, hasta: AHORA - MIN + FRENO_MS, fallas: 5 });
  // Pasados los 15 minutos puede probar una vez; si falla, otros 15.
  assert.equal(frenoPin(cinco, AHORA + 15 * MIN).frenado, false);
  assert.equal(frenoPin([...cinco, { resultado: "mal", t: AHORA + 15 * MIN }], AHORA + 16 * MIN).frenado, true);
});

test("entrar bien o cambiar el PIN borra la cuenta; el que está a medio probar cuenta como equivocado", () => {
  const f = (resultado: string, hace: number) => ({ resultado, t: AHORA - hace * MIN });
  assert.equal(frenoPin([f("mal", 9), f("mal", 8), f("mal", 7), f("mal", 6), f("bien", 5), f("mal", 1)], AHORA).fallas, 1);
  assert.equal(frenoPin([f("mal", 6), f("mal", 5), f("mal", 4), f("mal", 3), f("mal", 2), f("cambio", 1)], AHORA).frenado, false);
  // Muchos a la vez: cada uno ya está anotado cuando se mira el siguiente.
  assert.equal(frenoPin([1, 1, 1, 1, 1].map((h) => f("probando", h)), AHORA).frenado, true);
  // Abrir la ventana y cerrarla no es equivocarse, y lo de ayer no cuenta.
  assert.equal(frenoPin([1, 1, 1, 1, 1, 1].map((h) => f("cerro", h)), AHORA).fallas, 0);
  assert.equal(frenoPin([1, 2, 3, 4, 5].map((h) => f("mal", 25 * 60 + h)), AHORA).fallas, 0);
  // El orden en que vienen no importa.
  assert.equal(frenoPin([f("bien", 5), f("mal", 1), f("mal", 9)], AHORA).fallas, 1);
});

test("sin el PIN: nada de Gerencia ni de usuarios, y lo del mostrador igual", () => {
  const yo = {
    usuario: "daniel", permisos: ["venta", "caja", "cobrar", "pagos", "renta", "contable", "cuentas", "gerencia"],
    sucursales: null, adminUsuarios: true, empleados: "gerencia" as const,
  };
  const v = sinGerencia(yo);
  assert.deepEqual(v.permisos, ["venta", "caja", "cobrar", "pagos"]);
  assert.equal(v.adminUsuarios, false);
  assert.equal(v.empleados, "");
  assert.equal(v.usuario, "daniel");
  assert.equal(yo.permisos.length, 8, "no toca el original");
});

test("el resumen para el aviso: cuántas veces, dónde y si después entró bien", () => {
  const f = (resultado: string, hace: number, sucursal = "tsl", visto = false) =>
    ({ usuario: "daniel", resultado, sucursal, t: AHORA - hace * MIN, visto });
  assert.deepEqual(resumenIntentos([]), []);
  assert.deepEqual(resumenIntentos([f("bien", 3)]), [], "entrar bien no avisa");
  assert.deepEqual(resumenIntentos([f("mal", 5), f("mal", 4), f("cerro", 2)]), [
    { usuario: "daniel", mal: 2, cerro: 1, ultimo: AHORA - 2 * MIN, sucursales: ["tsl"], entro: 0 },
  ]);
  assert.deepEqual(resumenIntentos([f("mal", 5), f("bien", 4)]), [
    { usuario: "daniel", mal: 1, cerro: 0, ultimo: AHORA - 5 * MIN, sucursales: ["tsl"], entro: AHORA - 4 * MIN },
  ]);
  assert.equal(resumenIntentos([f("mal", 60), f("bien", 4)])[0].entro, 0, "una hora después no es la misma vez");
  // Lo ya visto no vuelve; frenado y a medio probar también son intentos.
  const r = resumenIntentos([f("mal", 90, "srl", true), f("frenado", 6, "srl"), f("probando", 5)]);
  assert.deepEqual(r, [{ usuario: "daniel", mal: 2, cerro: 0, ultimo: AHORA - 5 * MIN, sucursales: ["srl", "tsl"], entro: 0 }]);
});

// ---------------------------------------------------------------- la pantalla
const PUNTO = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function trozo(marca: string): string {
  const a = PUNTO.indexOf(`/* [${marca}:ini]`), b = PUNTO.indexOf(`/* [${marca}:fin] */`);
  assert.ok(a > 0 && b > a, `falta el trozo ${marca} en punto.ts`);
  return PUNTO.slice(a, b).replace(/\\\\/g, "\\");
}

test("la pantalla pide el PIN en Gerencia y Usuarios, y solo al que lo tiene", () => {
  const armar = new Function(
    "PUNTO_YO", "GERENCIA_ADENTRO",
    trozo("pinger") + "\nreturn { faltaPin, PINGER };",
  ) as (yo: unknown, g: string[]) => { faltaPin: (v: string) => boolean; PINGER: { abierta: boolean } };
  const ger = ["gerencia", "renta", "contable", "cuentas", "empleados"];
  const daniel = armar({ usuario: "daniel", pin: true }, ger);
  for (const v of [...ger, "usuarios"]) assert.equal(daniel.faltaPin(v), true, v);
  for (const v of ["mostrador", "caja", "proveedores", "clientes", "inicio"]) assert.equal(daniel.faltaPin(v), false, v);
  daniel.PINGER.abierta = true;
  assert.equal(daniel.faltaPin("cuentas"), false, "adentro no lo vuelve a pedir en cada solapita");
  const otro = armar({ usuario: "damian" }, ger);
  assert.equal(otro.faltaPin("gerencia"), false);
  assert.equal(armar(null, ger).faltaPin("gerencia"), false);
});

test("el aviso que ve Damián", () => {
  const pinAvisoTxt = new Function(
    "txt", "haceCuanto", "nomSuc",
    trozo("pinaviso") + "\nreturn pinAvisoTxt;",
  )((s: string) => s.replace(/</g, "&lt;"), () => "hace 5 minutos", (s: string) => ({ tsl: "TRASLASIERRA", srl: "CONESA SRL" })[s] ?? s) as (l: unknown[]) => string;
  const b = { usuario: "daniel", nombre: "Persona Inventada", mal: 0, cerro: 0, ultimo: AHORA, sucursales: ["tsl"], entro: 0 };
  assert.equal(pinAvisoTxt([{ ...b, mal: 2 }]),
    "<b>Intentaron entrar a Gerencia con el usuario de Persona Inventada:</b> 2 PIN equivocados, hace 5 minutos, en TRASLASIERRA.");
  assert.equal(pinAvisoTxt([{ ...b, mal: 1, entro: AHORA, sucursales: ["srl", "tsl"] }]),
    "<b>Intentaron entrar a Gerencia con el usuario de Persona Inventada:</b> 1 PIN equivocado, hace 5 minutos, en CONESA SRL y TRASLASIERRA. Enseguida entraron con el PIN correcto.");
  assert.equal(pinAvisoTxt([{ ...b, cerro: 1, sucursales: [] }]),
    "<b>Intentaron entrar a Gerencia con el usuario de Persona Inventada:</b> abrieron la ventana del PIN y la cerraron sin ponerlo, hace 5 minutos.");
  assert.equal(pinAvisoTxt([{ ...b, mal: 3, cerro: 2 }]),
    "<b>Intentaron entrar a Gerencia con el usuario de Persona Inventada:</b> 3 PIN equivocados y 2 veces cerraron la ventana sin ponerlo, hace 5 minutos, en TRASLASIERRA.");
  assert.ok(!pinAvisoTxt([{ ...b, nombre: "<b>x", mal: 1 }]).includes("de <b>x"));
});

// ---------------------------------------------------------------- el servidor
const ruta = (r: string) => readFileSync(new URL(`../../src/app/sistema/${r}/route.ts`, import.meta.url), "utf8");
test("cada dirección de Gerencia mira el PIN", () => {
  for (const r of ["sueldos", "iibb", "usuarios", "empleados", "cuentas", "pagos"])
    assert.match(ruta(r), /yo\.cerrada/, r);
});
test("el PIN no se anota ni sale en la lista de usuarios", () => {
  const u = ruta("usuarios");
  assert.doesNotMatch(u, /pinGerencia: u\.pinGerencia/);
  for (const m of [...(u + ruta("pin")).matchAll(/registrar\(([\s\S]*?)\);/g)]) assert.doesNotMatch(m[1], /\$\{pin\}|c\.pin|\bpin,/);
});

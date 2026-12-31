import assert from "node:assert/strict";
import { test } from "node:test";
import { registerHooks } from "node:module";
import type { FilaPago, PersonaSueldo } from "../../src/lib/punto-sueldos-reglas.ts";

registerHooks({
  resolve: (q, ctx, sigue) => (q.startsWith("@/") ? { url: new URL("../../src/" + q.slice(2) + ".ts", import.meta.url).href, shortCircuit: true } : sigue(q, ctx)),
});
const {
  cambiarPersona, conceptoSueldo, esSueldo, fechasParaElegir, filasSueldos, juntarSueldos, mesPorDefecto, modoDe, personaDe, personaDeGrupo,
  personasGuardadas, planillaSueldos, sabadosDelMes, sacarPersona, sueldosPrevistos, vencimientosDelMes,
} = await import("../../src/lib/punto-sueldos-reglas.ts");
const { avisoPush, resumenAgenda, situacion } = await import("../../src/lib/punto-pagos-reglas.ts");

// Damián, 24/12/2026: en Traslasierra los sueldos se pagan todos los sábados
// (4 o 5, según el mes); en CONESA SRL y SANITARIOS CNC son mensuales, con
// recibo, y se cobran del 1 al 10. Gente y montos inventados.

const HOY = "2026-12-24";
const persona = (x: Partial<PersonaSueldo> = {}): PersonaSueldo => ({
  id: "aaa", nombre: "Persona Uno", sucursal: "tsl", monto: 100, desde: "2026-12-26", hasta: null, ...x,
});
const pago = (x: Partial<FilaPago> = {}): FilaPago => ({
  id: "x1", grupo: "sueldo-aaa-2026-12-26", sucursal: "tsl", vence: "2026-12-26", monto: 100, estado: "pendiente", version: 1,
  montoPagado: null, pagadoDia: null, pagadoPor: null, cuentaId: null, marcaPago: null, ...x,
});

test("los sábados del mes: a veces 4, a veces 5", () => {
  assert.deepEqual(sabadosDelMes("2026-12"), ["2026-12-05", "2026-12-12", "2026-12-19", "2026-12-26"]);
  assert.deepEqual(sabadosDelMes("2027-01"), ["2027-01-02", "2027-01-09", "2027-01-16", "2027-01-23", "2027-01-30"]);
  assert.equal(sabadosDelMes("2028-02").length, 4);
});

test("Traslasierra va por semana; las de Buenos Aires, por mes", () => {
  assert.equal(modoDe("tsl"), "semanal");
  assert.equal(modoDe("srl"), "mensual");
  assert.equal(modoDe("cnc"), "mensual");
  assert.equal(vencimientosDelMes("tsl", "2027-01").length, 5);
  assert.deepEqual(vencimientosDelMes("srl", "2026-12"), ["2027-01-10"]);
  assert.equal(conceptoSueldo("tsl", "2026-12-26"), "Sueldo del sábado 26/12/2026");
  assert.equal(conceptoSueldo("cnc", "2027-01-10"), "Sueldo de diciembre 2026");
});

test("al entrar muestra el mes que toca pagar", () => {
  assert.equal(mesPorDefecto("tsl", "2026-12-24"), "2026-12");
  assert.equal(mesPorDefecto("tsl", "2026-12-26"), "2026-12");
  assert.equal(mesPorDefecto("tsl", "2026-12-27"), "2027-01");
  assert.equal(mesPorDefecto("srl", "2026-12-24"), "2026-12");
  assert.equal(mesPorDefecto("srl", "2027-01-10"), "2026-12");
  assert.equal(mesPorDefecto("srl", "2027-01-11"), "2027-01");
});

test("agenda todos los sábados hasta fin del mes que viene, desde el primero que cobra", () => {
  const f = filasSueldos([persona()], HOY);
  assert.deepEqual(f.map((x) => x.vence), ["2026-12-26", "2027-01-02", "2027-01-09", "2027-01-16", "2027-01-23", "2027-01-30"]);
  assert.equal(f[0].grupo, "sueldo-aaa-2026-12-26");
  assert.equal(f[0].tipo, "gasto");
  assert.equal(f[0].rubro, "Sueldos");
  assert.equal(f[0].proveedor, "Persona Uno");
  assert.equal(f[0].monto, 100);
  assert.equal(new Set(f.map((x) => x.grupo)).size, f.length);
});

test("el recordatorio: el viernes y el sábado; en Buenos Aires, del 1 al 10", () => {
  const [s] = filasSueldos([persona()], HOY);
  const como = (f: { vence: string; avisar: number }, hoy: string) => situacion({ estado: "pendiente", vence: f.vence, avisar: f.avisar }, hoy);
  assert.equal(como(s, "2026-12-24"), "despues");
  assert.equal(como(s, "2026-12-25"), "pronto");
  assert.equal(como(s, "2026-12-26"), "hoy");
  assert.equal(como(s, "2026-12-27"), "vencido");
  const m = filasSueldos([persona({ sucursal: "srl", desde: "2027-01-10" })], HOY);
  assert.deepEqual(m.map((x) => x.vence), ["2027-01-10"]);
  assert.equal(como(m[0], "2026-12-31"), "despues");
  assert.equal(como(m[0], "2027-01-01"), "pronto");
  assert.equal(como(m[0], "2027-01-10"), "hoy");
  assert.equal(como(m[0], "2027-01-11"), "vencido");
});

test("al que se sacó no se le agenda más que hasta su última fecha", () => {
  assert.deepEqual(filasSueldos([persona({ hasta: "2027-01-02" })], HOY).map((x) => x.vence), ["2026-12-26", "2027-01-02"]);
  assert.deepEqual(filasSueldos([persona({ hasta: "2026-12-23" })], HOY), []);
});

test("un año después no vuelve a armar las semanas viejas", () => {
  const f = filasSueldos([persona()], "2027-12-24");
  assert.ok(f.every((x) => x.vence >= "2027-11-01"));
  assert.ok(f.length < 20);
});

test("elegir desde cuándo cobra: solo días de pago", () => {
  assert.deepEqual(fechasParaElegir("tsl", HOY), ["2026-12-19", "2026-12-26", "2027-01-02", "2027-01-09", "2027-01-16", "2027-01-23"]);
  assert.deepEqual(fechasParaElegir("srl", HOY), ["2026-12-10", "2027-01-10", "2027-02-10"]);
});

test("cargar una persona", () => {
  const ok = personaDe({ nombre: "  Persona   <b>Dos ", sucursal: "tsl", monto: "250.5", desde: "2026-12-26" }, HOY, "bbb");
  assert.deepEqual(ok, { id: "bbb", nombre: "Persona bDos", sucursal: "tsl", modo: "semanal", monto: 250.5, desde: "2026-12-26", hasta: null });
  const mal = (x: object) => personaDe({ nombre: "Persona Dos", sucursal: "tsl", monto: 10, desde: "2026-12-26", ...x }, HOY, "bbb");
  assert.match(String(mal({ nombre: " " })), /nombre/);
  assert.match(String(mal({ monto: 0 })), /cuánto cobra/i);
  assert.match(String(mal({ monto: "abc" })), /cuánto cobra/i);
  assert.match(String(mal({ sucursal: "otra" })), /razón social/);
  assert.match(String(mal({ desde: "2026-12-25" })), /desde/i);
});

test("la lista: agregar, cambiar y no repetir", () => {
  const uno = persona();
  const l = cambiarPersona([uno], { nombre: "Persona Dos", sucursal: "tsl", monto: 50, desde: "2026-12-26" }, HOY, "bbb");
  assert.ok(typeof l !== "string");
  assert.deepEqual(l.lista.map((x) => x.id), ["bbb", "aaa"]);
  assert.equal(l.antes, null);
  assert.match(String(cambiarPersona([uno], { nombre: "persona  uno", sucursal: "tsl", monto: 50, desde: "2026-12-26" }, HOY, "ccc")), /ya está/);
  // En otra razón social sí puede estar.
  assert.ok(typeof cambiarPersona([uno], { nombre: "Persona Uno", sucursal: "srl", monto: 50, desde: "2027-01-10" }, HOY, "ccc") !== "string");
  const c = cambiarPersona([uno], { id: "aaa", nombre: "Persona Uno", monto: 130, sucursal: "srl", desde: "2020-01-01" }, HOY, "zzz");
  assert.ok(typeof c !== "string");
  assert.deepEqual(c.persona, { ...uno, monto: 130 });
  assert.deepEqual(c.antes, uno);
  assert.match(String(cambiarPersona([uno], { id: "nadie", nombre: "X Y", monto: 1 }, HOY, "z")), /ya no está/);
});

test("sacar a una persona: ahora o después de un pago", () => {
  const uno = persona();
  const ya = sacarPersona([uno], "aaa", null, HOY);
  assert.ok(typeof ya !== "string");
  assert.equal(ya.persona.hasta, "2026-12-23");
  const queda = sacarPersona([uno], "aaa", "2026-12-26", HOY);
  assert.ok(typeof queda !== "string");
  assert.equal(queda.persona.hasta, "2026-12-26");
  assert.match(String(sacarPersona([uno], "aaa", "2026-12-25", HOY)), /fecha/);
  assert.match(String(sacarPersona([uno], "nadie", null, HOY)), /ya no está/);
  assert.match(String(sacarPersona([{ ...uno, hasta: "2026-12-19" }], "aaa", null, HOY)), /ya no está/);
});

test("lo guardado se lee aunque venga algo roto", () => {
  const uno = persona();
  assert.deepEqual(personasGuardadas(JSON.stringify([uno, { id: "x" }, null])), [uno]);
  assert.deepEqual(personasGuardadas("no es json"), []);
  assert.deepEqual(personasGuardadas("{}"), []);
});

test("la planilla de Traslasierra: las personas contra los sábados", () => {
  const dos = persona({ id: "bbb", nombre: "Persona Dos", monto: 40.1, desde: "2027-01-02" });
  const r = planillaSueldos("tsl", "2027-01", [persona(), dos], [
    pago({ id: "x2", grupo: "sueldo-aaa-2027-01-02", vence: "2027-01-02", estado: "pagado", montoPagado: 90, marcaPago: "m1", cuentaId: "c1", pagadoDia: "2027-01-02" }),
    pago({ id: "x3", grupo: "sueldo-aaa-2027-01-09", vence: "2027-01-09", version: 4 }),
    pago({ id: "x4", grupo: "sueldo-bbb-2027-01-02", vence: "2027-01-02", monto: 40.1, estado: "anulado" }),
  ]);
  assert.equal(r.modo, "semanal");
  assert.equal(r.fechas.length, 5);
  assert.deepEqual(r.filas.map((f) => f.nombre), ["Persona Dos", "Persona Uno"]);
  const [b, a] = r.filas;
  assert.deepEqual(a.celdas.map((c) => c?.estado), ["pagado", "pendiente", "previsto", "previsto", "previsto"]);
  assert.equal(a.celdas[0]?.monto, 90);
  assert.equal(a.celdas[1]?.version, 4);
  assert.equal(b.celdas[0]?.estado, "anulado");
  // Lo que no se paga no suma.
  assert.equal(a.total, 490);
  assert.equal(b.total, 160.4);
  assert.deepEqual(r.fechas[0], { vence: "2027-01-02", modo: "semanal", total: 90, pagado: 90, adelantado: 0, pendientes: 0 });
  assert.deepEqual(r.fechas[1], { vence: "2027-01-09", modo: "semanal", total: 140.1, pagado: 0, adelantado: 0, pendientes: 1 });
  assert.equal(r.total, 650.4);
  assert.equal(r.pagado, 90);
});

test("en la planilla no sale el que todavía no cobra o ya no está", () => {
  const r = planillaSueldos("tsl", "2026-12", [
    persona(), persona({ id: "bbb", nombre: "Nueva En Enero", desde: "2027-01-02" }), persona({ id: "ccc", nombre: "Se Fue", desde: "2026-10-03", hasta: "2026-12-05" }),
    persona({ id: "ddd", nombre: "De Buenos Aires", sucursal: "srl", desde: "2027-01-10" }),
  ], []);
  assert.deepEqual(r.filas.map((f) => f.nombre), ["Persona Uno", "Se Fue"]);
  assert.deepEqual(r.filas[0].celdas.map((c) => c?.estado ?? null), [null, null, null, "previsto"]);
});

test("la planilla de Buenos Aires: un sueldo por mes, que se paga del 1 al 10", () => {
  const r = planillaSueldos("cnc", "2026-12", [persona({ sucursal: "cnc", desde: "2027-01-10", monto: 900 })], []);
  assert.equal(r.modo, "mensual");
  assert.deepEqual(r.fechas.map((f) => f.vence), ["2027-01-10"]);
  assert.equal(r.total, 900);
});

test("en la agenda y en los avisos van juntos: un renglón por día de pago", () => {
  const base = { avisar: 1, proveedor: "Persona Uno", tipo: "gasto" as const, rubro: "Sueldos", concepto: "Sueldo del sábado 26/12/2026" };
  const luz = { ...pago({ id: "luz", grupo: "abc123", monto: 7 }), ...base, proveedor: "La Luz", rubro: "Luz" };
  const l = juntarSueldos([
    { ...pago(), ...base },
    luz,
    { ...pago({ id: "x2", grupo: "sueldo-bbb-2026-12-26", monto: 50.5 }), ...base, proveedor: "Persona Dos" },
    { ...pago({ id: "x3", grupo: "sueldo-ccc-2027-01-10", sucursal: "srl", vence: "2027-01-10", monto: 900 }), ...base, avisar: 9, proveedor: "Persona Tres" },
    { ...pago({ id: "x4", grupo: "sueldo-ddd-2026-12-26", monto: 999, estado: "anulado" }), ...base },
  ]);
  assert.equal(l.length, 3);
  assert.equal(l[0].proveedor, "Sueldos de TRASLASIERRA · 2 personas");
  assert.equal(l[0].monto, 150.5);
  assert.equal(l[0].sueldos, 2);
  assert.equal(l[1], luz);
  assert.equal(l[2].proveedor, "Sueldos de CONESA SRL · 1 persona");
  assert.notEqual(l[0].id, l[2].id);
  assert.equal(resumenAgenda(l, "2026-12-26").hoy.n, 2);
  // El nombre de cada uno y lo que cobra no viajan en el aviso.
  const a = avisoPush(l, "2026-12-26");
  assert.match(a?.cuerpo ?? "", /Sueldos de TRASLASIERRA · 2 personas \$ 151/);
  assert.doesNotMatch(a?.cuerpo ?? "", /Persona Uno/);
});

// V.0.12.177 (Damián: "por qué dice 1 persona, el nombre completo").
test("en la agenda, con el nombre completo de cada uno", () => {
  const base = { avisar: 1, tipo: "gasto" as const, rubro: "Sueldos", concepto: "Sueldo del sábado 26/12/2026" };
  const l = juntarSueldos([
    { ...pago(), ...base, proveedor: "Zoe Prueba" },
    { ...pago({ id: "x2", grupo: "sueldo-bbb-2026-12-26" }), ...base, proveedor: "Ángel Prueba" },
    { ...pago({ id: "x3", grupo: "sueldo-ccc-2027-01-02", vence: "2027-01-02" }), ...base, proveedor: "Zoe Prueba" },
  ], true);
  assert.deepEqual(l.map((x) => [x.proveedor, x.sueldos]), [["Ángel Prueba, Zoe Prueba", 2], ["Zoe Prueba", 1]]);
});

test("lo pagado se junta por el día en que se pagó", () => {
  const base = { avisar: 1, proveedor: "Persona Uno", tipo: "gasto" as const, rubro: "Sueldos", concepto: "" };
  const l = juntarSueldos([
    { ...pago({ estado: "pagado", montoPagado: 90, pagadoDia: "2026-12-26", cuentaId: "c1", marcaPago: "m1" }), ...base },
    { ...pago({ id: "x2", grupo: "sueldo-bbb-2026-12-26", estado: "pagado", montoPagado: 10, pagadoDia: "2026-12-26", cuentaId: "c1", marcaPago: "m2" }), ...base },
    { ...pago({ id: "x3", grupo: "sueldo-ccc-2026-12-26", estado: "pagado", montoPagado: 5, pagadoDia: "2026-12-28", cuentaId: "c2", marcaPago: "m3" }), ...base },
  ]);
  assert.deepEqual(l.map((x) => [x.montoPagado, x.cuentaId, x.marcaPago]), [[100, "c1", null], [5, "c2", null]]);
  assert.equal(new Set(l.map((x) => x.id)).size, 2);
});

// V.0.12.209 (Damián, 31/12/2026: el aviso del sueldo tiene que decir el
// adelanto, y el sueldo bajar a lo que se le da).
test("el aviso del sábado dice que hay un adelanto y muestra lo que falta dar", () => {
  const base = { avisar: 1, tipo: "gasto" as const, rubro: "Sueldos", concepto: "Sueldo del sábado 26/12/2026" };
  const pagos = [
    { ...pago({ monto: 80 }), ...base, proveedor: "Persona Uno", porDescontar: 20 },
    { ...pago({ id: "x2", grupo: "sueldo-bbb-2026-12-26", monto: 50 }), ...base, proveedor: "Persona Dos" },
  ];
  const [l] = juntarSueldos(pagos);
  assert.deepEqual([l.monto, l.porDescontar], [130, 20]);
  assert.equal(l.proveedor, "Sueldos de TRASLASIERRA · 2 personas (ya restados $ 20 de adelantos)");
  assert.match(avisoPush([l], "2026-12-25")?.cuerpo ?? "", /ya restados \$ 20 de adelantos\) \$ 130/);
  assert.equal(juntarSueldos(pagos, true)[0].proveedor, "Persona Dos, Persona Uno", "en la agenda va aparte, en el monto");
});

test("la planilla separa lo adelantado, en lo pagado y en lo que falta", () => {
  const r = planillaSueldos("tsl", "2026-12", [persona(), persona({ id: "bbb", nombre: "Persona Dos" })], [
    pago({ porDescontar: 20 }),
    pago({ id: "x2", grupo: "sueldo-bbb-2026-12-26", estado: "pagado", montoPagado: 70, adelantos: [{ id: "m", dia: "2026-12-20", monto: 30, tipo: "retiro", rubro: "" }] }),
  ]);
  const i = r.fechas.findIndex((f) => f.vence === "2026-12-26");
  assert.deepEqual(r.filas.map((f) => { const c = f.celdas[i]; return c && c.estado !== "previsto" ? [c.monto, c.adelantado] : null; }).sort(), [[100, 20], [100, 30]]);
  assert.deepEqual([r.fechas[i].total, r.fechas[i].adelantado], [200, 50]);
  assert.deepEqual([r.total, r.pagado, r.adelantado, r.adelantadoPagado], [200, 100, 50, 30]);
});

test("cuál es un sueldo", () => {
  assert.equal(personaDeGrupo("sueldo-aaa-2026-12-26"), "aaa");
  assert.equal(personaDeGrupo("pgabc123"), "");
  assert.equal(esSueldo("sueldo-aaa-2026-12-26"), true);
  assert.equal(esSueldo("pgabc123"), false);
});

// V.0.12.175 (Damián, 29/12/2026: "debería preguntar si es semanal o mensual el
// pago del sueldo"): va con cada persona, en cualquier razón social.
test("V.0.12.175: en la misma razón social, uno cobra por semana y otro por mes", () => {
  const hoy = "2026-12-29";
  const uno = personaDe({ nombre: "Persona Uno", sucursal: "tsl", modo: "semanal", monto: 100, desde: "2027-01-02" }, hoy, "aaa");
  const dos = personaDe({ nombre: "Persona Dos", sucursal: "tsl", modo: "mensual", monto: 900, desde: "2027-01-10" }, hoy, "bbb");
  assert.ok(typeof uno === "object" && typeof dos === "object", String(uno) + String(dos));
  const filas = filasSueldos([uno, dos], hoy);
  assert.deepEqual(filas.filter((f) => f.monto === 100).map((f) => f.vence), sabadosDelMes("2027-01"));
  assert.deepEqual(filas.filter((f) => f.monto === 900).map((f) => [f.vence, f.concepto, f.avisar]), [["2027-01-10", "Sueldo de diciembre 2026", 9]]);
  // En la planilla: los sábados y, al final, el del mes.
  const p = planillaSueldos("tsl", "2027-01", [uno, dos], []);
  assert.deepEqual(p.fechas.map((f) => f.modo), [...sabadosDelMes("2027-01").map(() => "semanal"), "mensual"]);
  assert.deepEqual(p.filas.map((f) => [f.nombre, f.total, f.celdas.filter(Boolean).length]), [["Persona Dos", 900, 1], ["Persona Uno", 500, 5]]);
  assert.equal(p.total, 1400);
});

test("V.0.12.175: hay que decir cómo cobra; los de antes siguen como estaban", () => {
  const hoy = "2026-12-29", x = { nombre: "Persona Uno", sucursal: "srl", monto: 100 };
  assert.match(String(personaDe({ ...x, modo: "", desde: "2027-01-02" }, hoy, "a")), /por semana o por mes/);
  assert.match(String(personaDe({ ...x, modo: "semanal", monto: 0, desde: "2027-01-02" }, hoy, "a")), /por semana/);
  // La fecha tiene que ser de las de su forma.
  assert.match(String(personaDe({ ...x, modo: "semanal", desde: "2027-01-10" }, hoy, "a")), /desde cuándo/);
  const vieja = persona({ sucursal: "srl", desde: "2027-01-10" });
  assert.deepEqual(personasGuardadas(JSON.stringify([vieja])), [vieja]);
  assert.deepEqual(filasSueldos([vieja], hoy).map((f) => f.concepto), ["Sueldo de diciembre 2026"]);
  // Al cambiarle el monto no cambia cómo cobra.
  const sem = persona({ sucursal: "srl", modo: "semanal", desde: "2027-01-02" });
  const c = cambiarPersona([sem], { id: "aaa", nombre: "Persona Uno", monto: 120, modo: "mensual" }, hoy, "x");
  assert.ok(typeof c === "object" && c.persona.modo === "semanal" && c.persona.monto === 120);
});

test("V.0.12.175: un 10 que cae sábado no mezcla los semanales con los mensuales", () => {
  const base = { estado: "pendiente", sucursal: "tsl", vence: "2027-07-10", monto: 100, proveedor: "x" };
  const l = juntarSueldos([
    { ...base, id: "1", grupo: "sueldo-aaa-2027-07-10", concepto: conceptoSueldo("tsl", "2027-07-10") },
    { ...base, id: "2", grupo: "sueldo-bbb-2027-07-10", concepto: conceptoSueldo("tsl", "2027-07-10", "mensual") },
  ]);
  assert.deepEqual(l.map((p) => p.sueldoModo), ["semanal", "mensual"]);
  assert.notEqual(l[0].id, l[1].id);
});

test("V.0.12.175: lo previsto para el Calendario sigue donde termina la agenda, hasta el mismo mes del año que viene", () => {
  const hoy = "2026-12-29", uno = persona({ desde: "2027-01-02" }), dos = persona({ id: "bbb", nombre: "Persona Dos", modo: "mensual", monto: 900, desde: "2027-01-10" });
  const agenda = filasSueldos([uno, dos], hoy).map((f) => f.vence), l = sueldosPrevistos([uno, dos], hoy);
  assert.ok(l.every((s) => !agenda.includes(s.vence)));
  assert.equal(l[0].vence, "2027-02-06");
  assert.equal(l.at(-1)?.vence, "2027-12-25");
  assert.deepEqual(l.filter((s) => s.vence === "2027-02-10"), [{ sucursal: "tsl", vence: "2027-02-10", monto: 900, personas: 1, nombres: "Persona Dos" }]);
  assert.deepEqual(l.filter((s) => s.vence === "2027-07-10").map((s) => [s.monto, s.personas, s.nombres]), [[1000, 2, "Persona Dos, Persona Uno"]], "un sábado 10, los dos");
  // El que deja de cobrar no sigue.
  assert.deepEqual(sueldosPrevistos([{ ...uno, hasta: "2027-01-30" }], hoy), []);
});

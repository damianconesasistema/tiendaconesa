// node --test scripts/pruebas/punto-empleados.test.ts
// Fichero de empleados (docs/superpowers/specs/2026-12-14-empleados-design.md).
// TODO INVENTADO: ningún nombre, fecha ni novedad de acá es de alguien de
// verdad (el repositorio es público).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  type Empleado,
  type Horario,
  type Novedad,
  type NovedadPedida,
  type Quien,
  avisoCumples,
  avisoRepetida,
  cumplesDe,
  paraRevisar,
  diasDeFalta,
  empleadoPara,
  leerAcceso,
  leerCumple,
  limpiarBaja,
  limpiarFicha,
  limpiarNovedad,
  menorAcceso,
  minutosTarde,
  novedadPara,
  problemaAnotar,
  problemaAnular,
  tallesTxt,
  textoRegistro,
  totalesDe,
  veFicha,
  yaGuardado,
} from "../../src/lib/punto-empleados-reglas.ts";

const gerencia: Quien = { usuario: "jefa", acceso: "gerencia", sucursales: null };
const encargado: Quien = { usuario: "encargada", acceso: "encargado", sucursales: ["cnc"] };
const nadie: Quien = { usuario: "cajera", acceso: "", sucursales: null };

// Lunes a viernes cortado, sábado a la mañana, domingo franco.
const CORTADO: Horario = [
  ...Array.from({ length: 5 }, () => [["09:00", "13:00"], ["16:00", "20:00"]] as [string, string][]),
  [["09:00", "13:00"]],
  [],
];
const SIN_HORARIO: Horario = [[], [], [], [], [], [], []];

const empleado = (x: Partial<Empleado> = {}): Empleado => ({
  id: "emp00001", version: 1, nombre: "Ana Prueba", sucursal: "cnc", puesto: "Ventas", usuario: "ana",
  documento: "00.000.001", telefono: "000-0001", emergencia: "Contacto de prueba", ingreso: "2020-03-02",
  cumpleDia: 20, cumpleMes: 12, nacAnio: 1990, notas: "nota interna", vacacionesDias: 14, sueldo: 987654, horario: CORTADO, bajaEn: null, bajaMotivo: "",
  tallePantalon: "42", talleRemera: "L", talleCalzado: "41", revisada: "2026-12-14", ...x,
});
const novedad = (x: Partial<Novedad> = {}): Novedad => ({
  id: "nov00001", empleadoId: "emp00001", tipo: "falta", desde: "2026-12-07", hasta: "2026-12-07", horaDesde: null, horaHasta: null,
  minutos: null, dias: 1, justificada: false, sancion: null, nota: "", archivo: null,
  creadoEn: "2026-12-07T12:00:00.000Z", usuario: "encargada", nombre: "Encargada Prueba", anuladaEn: null, anuladaPor: null, motivoAnula: null, ...x,
});

// ------------------------------------------------------------------ acceso

test("el acceso: lo que no se conoce es ninguno, y entre dos gana el menor", () => {
  assert.equal(leerAcceso("gerencia"), "gerencia");
  assert.equal(leerAcceso("encargado"), "encargado");
  for (const x of ["", null, undefined, "todo", "Gerencia", 1, {}]) assert.equal(leerAcceso(x), "");
  assert.equal(menorAcceso("gerencia", "encargado"), "encargado");
  assert.equal(menorAcceso("encargado", "gerencia"), "encargado");
  assert.equal(menorAcceso("gerencia", ""), "");
  assert.equal(menorAcceso("gerencia", "gerencia"), "gerencia");
});

test("qué fichas ve cada uno", () => {
  assert.ok(veFicha(encargado, empleado()));
  assert.ok(!veFicha(encargado, empleado({ sucursal: "tsl" })), "otra sucursal");
  assert.ok(!veFicha(encargado, empleado({ bajaEn: "2026-11-01" })), "el que se fue");
  assert.ok(veFicha({ ...encargado, sucursales: null }, empleado({ sucursal: "tsl" })), "sin sucursal fija, todas");
  for (const e of [empleado(), empleado({ sucursal: "tsl" }), empleado({ bajaEn: "2026-11-01" })]) {
    assert.ok(veFicha(gerencia, e));
    assert.ok(!veFicha(nadie, e), "sin acceso no ve ninguna");
    assert.equal(empleadoPara(nadie, e), null);
  }
});

test("la ficha del encargado sale sin lo reservado (ni la clave del campo)", () => {
  const v = empleadoPara(encargado, empleado())!;
  assert.equal(v.nombre, "Ana Prueba");
  assert.equal(v.puesto, "Ventas");
  assert.equal(v.cumpleDia, 20);
  assert.equal(v.cumpleMes, 12);
  assert.deepEqual(v.horario, CORTADO);
  assert.deepEqual([v.tallePantalon, v.talleRemera, v.talleCalzado], ["42", "L", "41"], "los talles los ve el encargado");
  for (const k of ["documento", "telefono", "emergencia", "ingreso", "notas", "nacAnio", "usuario", "bajaEn", "bajaMotivo", "version", "vacacionesDias", "sueldo", "revisada"])
    assert.ok(!(k in v), "el encargado no recibe " + k);
  assert.doesNotMatch(JSON.stringify(v), /1990|nota interna|000-0001|00\.000\.001|987654/);
  const g = empleadoPara(gerencia, empleado())!;
  assert.equal(g.documento, "00.000.001");
  assert.equal(g.nacAnio, 1990);
  assert.equal(empleadoPara(encargado, empleado({ sucursal: "tsl" })), null);
});

test("las novedades del encargado: sin sanciones ni lo reservado de lo médico", () => {
  assert.equal(novedadPara(encargado, novedad({ tipo: "sancion", sancion: "llamado", nota: "x" })), null);
  assert.equal(novedadPara(nadie, novedad()), null);
  const medica = novedad({ tipo: "medica", nota: "motivo reservado", archivo: { tipo: "image/jpeg", nombre: "certificado.jpg" }, anuladaEn: "2026-12-08T12:00:00.000Z", anuladaPor: "jefa", motivoAnula: "otro motivo reservado" });
  const v = novedadPara(encargado, medica)!;
  assert.equal(v.tipo, "medica");
  for (const k of ["nota", "archivo", "motivoAnula"]) assert.ok(!(k in v), "no recibe " + k);
  assert.doesNotMatch(JSON.stringify(v), /reservado|certificado/);
  assert.equal(novedadPara(encargado, novedad({ nota: "avisó tarde" }))!.nota, "avisó tarde");
  const g = novedadPara(gerencia, medica)!;
  assert.equal(g.nota, "motivo reservado");
  assert.deepEqual(g.archivo, { tipo: "image/jpeg", nombre: "certificado.jpg" });
});

test("quién puede anotar qué", () => {
  assert.equal(problemaAnotar(encargado, empleado(), "falta"), null);
  assert.equal(problemaAnotar(encargado, empleado(), "medica"), null);
  assert.equal(problemaAnotar(gerencia, empleado(), "sancion"), null);
  assert.match(problemaAnotar(encargado, empleado(), "sancion")!, /Gerencia/);
  // La de otra sucursal contesta lo mismo que una que no existe.
  assert.equal(problemaAnotar(encargado, empleado({ sucursal: "tsl" }), "falta"), problemaAnotar(encargado, null, "falta"));
  assert.match(problemaAnotar(encargado, empleado({ usuario: "encargada" }), "falta")!, /tu propia ficha/i);
  assert.equal(problemaAnotar({ ...gerencia, usuario: "ana" }, empleado(), "falta"), null, "Gerencia sí puede en la suya");
  assert.match(problemaAnotar(gerencia, empleado({ bajaEn: "2026-11-01" }), "falta")!, /baja/);
  assert.ok(problemaAnotar(nadie, empleado(), "falta"));
});

test("quién puede anular qué", () => {
  const e = empleado();
  assert.equal(problemaAnular(encargado, e, novedad()), null);
  assert.match(problemaAnular(encargado, e, novedad({ usuario: "jefa" }))!, /la anotó otra persona|anotaste vos/i);
  assert.equal(problemaAnular(gerencia, e, novedad({ usuario: "encargada" })), null);
  assert.match(problemaAnular(gerencia, e, novedad({ anuladaEn: "2026-12-08T12:00:00.000Z" }))!, /ya estaba anulada/i);
  assert.match(problemaAnular(encargado, empleado({ usuario: "encargada" }), novedad())!, /tu propia ficha/i);
  // Una sanción y una que no existe contestan igual: no se entera de que está.
  assert.equal(problemaAnular(encargado, e, novedad({ tipo: "sancion" })), problemaAnular(encargado, e, null));
  assert.equal(problemaAnular(encargado, empleado({ sucursal: "tsl" }), novedad()), problemaAnular(encargado, e, null));
});

// ------------------------------------------------------------------ cuentas

test("los minutos de la tardanza salen del horario de ese día", () => {
  // 2026-12-07 es lunes; 12, sábado; 13, domingo.
  assert.equal(minutosTarde(CORTADO, "2026-12-07", "09:20"), 20);
  assert.equal(minutosTarde(CORTADO, "2026-12-07", "16:05"), 5, "el turno de la tarde");
  assert.equal(minutosTarde(CORTADO, "2026-12-07", "14:00"), null, "entre los dos turnos no se sabe");
  assert.equal(minutosTarde(CORTADO, "2026-12-07", "08:50"), null, "antes de entrar");
  assert.equal(minutosTarde(CORTADO, "2026-12-07", "09:00"), null, "en hora");
  assert.equal(minutosTarde(CORTADO, "2026-12-07", "21:00"), null, "después de salir");
  assert.equal(minutosTarde(CORTADO, "2026-12-12", "09:10"), 10);
  assert.equal(minutosTarde(CORTADO, "2026-12-13", "09:10"), null, "franco");
  assert.equal(minutosTarde(SIN_HORARIO, "2026-12-07", "09:10"), null);
});

test("los días de falta no cuentan los francos", () => {
  assert.equal(diasDeFalta(CORTADO, "2026-12-07", "2026-12-09"), 3);
  assert.equal(diasDeFalta(CORTADO, "2026-12-11", "2026-12-14"), 3, "viernes, sábado y lunes");
  assert.equal(diasDeFalta(SIN_HORARIO, "2026-12-11", "2026-12-14"), 4, "sin horario, corridos");
  assert.equal(diasDeFalta(CORTADO, "2026-12-13", "2026-12-13"), 1, "nunca cero");
});

test("los totales del año: lo anulado no suma y el encargado no recibe sanciones", () => {
  const l = [
    novedad({ dias: 3 }), novedad({ dias: 1, justificada: true }), novedad({ dias: 5, anuladaEn: "2026-12-08T12:00:00.000Z" }),
    novedad({ tipo: "tarde", minutos: 20 }), novedad({ tipo: "tarde", minutos: null }),
    novedad({ tipo: "antes" }), novedad({ tipo: "medica" }), novedad({ tipo: "cumple" }), novedad({ tipo: "colegio" }), novedad({ tipo: "otra" }),
    novedad({ tipo: "sancion", sancion: "llamado" }), novedad({ desde: "2025-12-07", hasta: "2025-12-07", dias: 9 }),
  ];
  const g = totalesDe(gerencia, l, 2026);
  assert.deepEqual(g, { faltas: 4, sinJustificar: 3, tardanzas: 2, minutosTarde: 20, salidas: 5, vacaciones: 0, sanciones: 1 });
  const e = totalesDe(encargado, l, 2026);
  assert.ok(!("sanciones" in e), "ni la clave");
  assert.equal(e.faltas, 4);
  assert.equal(e.salidas, 5);
});

test("avisa antes de anotar dos veces lo mismo, sin nombrar sanciones", () => {
  const p = (x: Partial<NovedadPedida>): NovedadPedida => ({ ...(limpiarNovedad({ idLocal: "loc-1", empleadoId: "emp00001", tipo: "falta", desde: "2026-12-08" }, "2026-12-14", CORTADO) as NovedadPedida), ...x });
  const larga = novedad({ desde: "2026-12-07", hasta: "2026-12-09" });
  assert.match(avisoRepetida(encargado, p({}), [larga])!, /ya hay una falta/i);
  assert.equal(avisoRepetida(encargado, p({}), [{ ...larga, anuladaEn: "x" }]), null);
  assert.equal(avisoRepetida(encargado, p({}), [novedad({ tipo: "tarde" })]), null, "otra cosa, otro día");
  assert.match(avisoRepetida(encargado, p({ tipo: "cumple", desde: "2026-12-21", hasta: "2026-12-21" }), [novedad({ tipo: "cumple", desde: "2026-02-03", hasta: "2026-02-03" })])!, /ya usó la salida por cumpleaños/i);
  assert.equal(avisoRepetida(encargado, p({ tipo: "cumple", desde: "2026-12-21", hasta: "2026-12-21" }), [novedad({ tipo: "cumple", desde: "2025-12-21", hasta: "2025-12-21" })]), null, "la del año pasado no");
  assert.equal(avisoRepetida(encargado, p({}), [novedad({ tipo: "sancion", desde: "2026-12-08", hasta: "2026-12-08" })]), null);
});

// ------------------------------------------------------------------ lo que manda la página

test("una novedad bien cargada", () => {
  const hoy = "2026-12-14";
  const f = limpiarNovedad({ idLocal: "loc-1", empleadoId: "emp00001", tipo: "falta", desde: "2026-12-07", hasta: "2026-12-09", justificada: true, nota: " avisó <b> " }, hoy, CORTADO);
  assert.deepEqual(f, { idLocal: "loc-1", empleadoId: "emp00001", tipo: "falta", desde: "2026-12-07", hasta: "2026-12-09", horaDesde: null, horaHasta: null, minutos: null, dias: 3, justificada: true, sancion: null, nota: "avisó b" });
  const t = limpiarNovedad({ idLocal: "loc-2", empleadoId: "emp00001", tipo: "tarde", desde: "2026-12-14", horaDesde: "09:25" }, hoy, CORTADO) as NovedadPedida;
  assert.equal(t.minutos, 25);
  assert.equal(t.hasta, "2026-12-14");
  const m = limpiarNovedad({ idLocal: "loc-3", empleadoId: "emp00001", tipo: "medica", desde: "2026-12-20", horaDesde: "10:00", horaHasta: "11:30" }, hoy, CORTADO) as NovedadPedida;
  assert.deepEqual([m.horaDesde, m.horaHasta], ["10:00", "11:30"], "un turno que todavía no llegó se puede anotar");
  const reposo = limpiarNovedad({ idLocal: "loc-4", empleadoId: "emp00001", tipo: "medica", desde: "2026-12-07", hasta: "2026-12-09" }, hoy, CORTADO) as NovedadPedida;
  assert.equal(reposo.dias, 3, "un reposo de varios días");
  // "Pedido para salir antes" (Damián): el del cumpleaños también lleva hora.
  for (const tipo of ["medica", "cumple", "colegio", "otra"]) {
    const x = limpiarNovedad({ idLocal: "loc-6", empleadoId: "emp00001", tipo, desde: "2026-12-18", horaDesde: "16:00", nota: "x" }, hoy, CORTADO) as NovedadPedida;
    assert.deepEqual([x.horaDesde, x.horaHasta, x.dias], ["16:00", null, null], tipo);
  }
  const s = limpiarNovedad({ idLocal: "loc-5", empleadoId: "emp00001", tipo: "sancion", desde: "2026-12-14", sancion: "suspension", dias: 2, nota: "motivo" }, hoy, CORTADO) as NovedadPedida;
  assert.deepEqual([s.sancion, s.dias], ["suspension", 2]);
});

test("una novedad mal cargada dice qué falta", () => {
  const hoy = "2026-12-14";
  const mal = (x: object, que: RegExp) => {
    const r = limpiarNovedad({ idLocal: "loc-1", empleadoId: "emp00001", tipo: "falta", desde: "2026-12-07", ...x }, hoy, CORTADO);
    assert.equal(typeof r, "string", JSON.stringify(x));
    assert.match(r as string, que);
  };
  mal({ tipo: "fiesta" }, /qué/i);
  mal({ idLocal: "" }, /recargá/i);
  mal({ empleadoId: "../x" }, /recargá/i);
  mal({ desde: "" }, /fecha/i);
  mal({ desde: "2026-02-31" }, /fecha/i);
  mal({ desde: "2026-12-09", hasta: "2026-12-07" }, /antes/i);
  mal({ desde: "2024-01-01", hasta: "2026-12-07" }, /un año/i);
  mal({ desde: "2029-01-01" }, /fecha/i);
  mal({ tipo: "tarde" }, /hora/i);
  mal({ tipo: "tarde", horaDesde: "9:75" }, /hora/i);
  mal({ tipo: "tarde", desde: "2026-12-15", horaDesde: "09:20" }, /todavía no/i);
  mal({ tipo: "antes", desde: "2026-12-15", horaDesde: "18:00" }, /todavía no/i);
  mal({ tipo: "colegio", horaDesde: "11:00", horaHasta: "10:00" }, /hora/i);
  mal({ tipo: "otra" }, /motivo/i);
  mal({ tipo: "sancion", nota: "x" }, /sanción/i);
  mal({ tipo: "sancion", sancion: "llamado" }, /motivo/i);
  mal({ tipo: "sancion", sancion: "suspension", nota: "x" }, /días/i);
  for (const x of [null, 3, "hola", []]) assert.equal(typeof limpiarNovedad(x, hoy, CORTADO), "string");
});

test("una ficha bien cargada, con el año de nacimiento opcional", () => {
  const f = limpiarFicha({ idLocal: "loc-1", nombre: "  ana   prueba ", sucursal: "cnc", puesto: "Ventas", cumpleDia: "29", cumpleMes: 2, nacAnio: "", ingreso: "2020-03-02", horario: CORTADO, notas: "<i>hola" });
  assert.ok(typeof f === "object", String(f));
  if (typeof f !== "object") return;
  assert.equal(f.nombre, "ana prueba");
  assert.deepEqual([f.cumpleDia, f.cumpleMes, f.nacAnio], [29, 2, null]);
  assert.deepEqual(f.horario, CORTADO);
  assert.equal(f.notas, "i hola");
  assert.equal(f.usuario, null);
  const minima = limpiarFicha({ idLocal: "loc-2", nombre: "Beto Prueba", sucursal: "tsl" });
  assert.ok(typeof minima === "object");
  if (typeof minima === "object") assert.deepEqual([minima.cumpleDia, minima.ingreso, minima.horario], [null, null, SIN_HORARIO]);
});

test("una ficha mal cargada dice qué falta", () => {
  const mal = (x: object, que: RegExp) => {
    const r = limpiarFicha({ idLocal: "loc-1", nombre: "Ana Prueba", sucursal: "cnc", ...x });
    assert.equal(typeof r, "string", JSON.stringify(x));
    assert.match(r as string, que);
  };
  mal({ nombre: " " }, /nombre/i);
  mal({ sucursal: "xyz" }, /sucursal/i);
  mal({ cumpleDia: 30, cumpleMes: 2 }, /cumpleaños/i);
  mal({ cumpleDia: 31, cumpleMes: 4 }, /cumpleaños/i);
  mal({ cumpleDia: 10 }, /cumpleaños/i);
  mal({ cumpleDia: 29, cumpleMes: 2, nacAnio: 1991 }, /cumpleaños/i);
  mal({ cumpleDia: 10, cumpleMes: 2, nacAnio: 190 }, /año/i);
  mal({ ingreso: "ayer" }, /ingreso/i);
  mal({ horario: [[["13:00", "09:00"]], [], [], [], [], [], []] }, /lunes/i);
  mal({ horario: [[], [["09:00", "13:00"], ["12:00", "18:00"]], [], [], [], [], []] }, /martes/i);
  mal({ horario: [[]] }, /horario/i);
  mal({ usuario: "con espacio" }, /usuario/i);
});

test("la baja lleva fecha", () => {
  assert.deepEqual(limpiarBaja({ fecha: "2026-12-10", motivo: "renunció" }, "2026-12-14"), { fecha: "2026-12-10", motivo: "renunció" });
  assert.match(limpiarBaja({ fecha: "" }, "2026-12-14") as string, /fecha/i);
  assert.match(limpiarBaja({ fecha: "2027-03-01" }, "2026-12-14") as string, /todavía no/i);
});

// ------------------------------------------------------------------ vacaciones y sueldo
// Damián, 14/12/2026: "ok agregalo tambien eso como opcional en la ficha".

test("las vacaciones: las carga Gerencia, cuentan días corridos y las ve el encargado", () => {
  const hoy = "2026-12-14";
  const pedido = { idLocal: "loc-v", empleadoId: "emp00001", tipo: "vacaciones", desde: "2026-12-21", hasta: "2027-01-03" };
  const v = limpiarNovedad(pedido, hoy, CORTADO) as NovedadPedida;
  assert.deepEqual([v.tipo, v.desde, v.hasta, v.dias], ["vacaciones", "2026-12-21", "2027-01-03", 14], "corridos, con los francos");
  assert.match(limpiarNovedad({ ...pedido, hasta: "" }, hoy, CORTADO) as string, /hasta/i);
  assert.match(limpiarNovedad({ ...pedido, hasta: "2027-06-30" }, hoy, CORTADO) as string, /días/i);
  assert.match(problemaAnotar(encargado, empleado(), "vacaciones")!, /Gerencia/);
  assert.equal(problemaAnotar(gerencia, empleado(), "vacaciones"), null);
  const n = novedad({ tipo: "vacaciones", desde: "2026-07-06", hasta: "2026-07-12", dias: 7, usuario: "jefa" });
  assert.equal(novedadPara(encargado, n)!.tipo, "vacaciones", "sabe que no está");
  const t = totalesDe(encargado, [n, novedad({ tipo: "vacaciones", dias: 14, desde: "2026-12-21" }), novedad({ tipo: "vacaciones", dias: 3, anuladaEn: "x" })], 2026);
  assert.deepEqual([t.vacaciones, t.salidas, t.faltas], [21, 0, 0]);
  assert.match(avisoRepetida(gerencia, v, [novedad({ tipo: "vacaciones", desde: "2026-12-28", hasta: "2027-01-10" })])!, /ya hay unas vacaciones/i);
});

test("los días de vacaciones y el sueldo son opcionales", () => {
  const f = (x: object) => limpiarFicha({ idLocal: "loc-1", nombre: "Ana Prueba", sucursal: "cnc", ...x });
  const vacia = f({});
  assert.ok(typeof vacia === "object");
  if (typeof vacia === "object") assert.deepEqual([vacia.vacacionesDias, vacia.sueldo], [null, null]);
  const llena = f({ vacacionesDias: "14", sueldo: 1234567.891 });
  assert.ok(typeof llena === "object", String(llena));
  if (typeof llena === "object") assert.deepEqual([llena.vacacionesDias, llena.sueldo], [14, 1234567.89]);
  assert.match(f({ vacacionesDias: 90 }) as string, /vacaciones/i);
  assert.match(f({ vacacionesDias: "dos" }) as string, /vacaciones/i);
  for (const sueldo of [-1, "mucho", Number.NaN, 1e12]) assert.match(f({ sueldo }) as string, /sueldo/i, String(sueldo));
});

// ------------------------------------------------------------------ cumpleaños

const cu = (nombre: string, cumpleDia: number | null, cumpleMes: number | null, x: Partial<Empleado> = {}) =>
  empleado({ id: "emp-" + nombre, nombre, cumpleDia, cumpleMes, nacAnio: null, ...x });

test("los próximos cumpleaños, en orden y cruzando el año", () => {
  const l = cumplesDe([cu("Dic", 30, 12), cu("Ene", 5, 1), cu("Hoy", 28, 12, { nacAnio: 1990 }), cu("Lejos", 1, 6), cu("Sin", null, null), cu("Baja", 29, 12, { bajaEn: "2026-12-01" })], "2026-12-28", 30);
  assert.deepEqual(l.map((c) => [c.nombre, c.fecha, c.faltan, c.cumple]), [["Hoy", "2026-12-28", 0, 36], ["Dic", "2026-12-30", 2, null], ["Ene", "2027-01-05", 8, null]]);
});

test("el 29 de febrero se festeja el 28 si el año no es bisiesto", () => {
  assert.equal(cumplesDe([cu("Bis", 29, 2)], "2027-02-20", 30)[0].fecha, "2027-02-28");
  assert.equal(cumplesDe([cu("Bis", 29, 2)], "2028-02-20", 30)[0].fecha, "2028-02-29");
  assert.equal(cumplesDe([cu("Bis", 29, 2)], "2028-02-28", 1)[0].faltan, 1);
  // Ya pasó el 28: no vuelve a avisar el 1 de marzo.
  assert.deepEqual(cumplesDe([cu("Bis", 29, 2)], "2027-03-01", 1), []);
});

test("el aviso nombra a los de hoy y los de mañana, sin la edad", () => {
  const l = (hoy: string) => cumplesDe([cu("Ana", 14, 12, { nacAnio: 1990 }), cu("Beto", 15, 12), cu("Caro", 15, 12), cu("Dani", 16, 12)], hoy, 1);
  const a = avisoCumples(l("2026-12-14"))!;
  assert.match(a.titulo + " " + a.cuerpo, /Hoy cumple años Ana/);
  assert.match(a.titulo + " " + a.cuerpo, /mañana cumplen años Beto y Caro/i);
  assert.doesNotMatch(a.titulo + a.cuerpo, /36|1990|Dani/);
  assert.match(avisoCumples(l("2026-12-13"))!.titulo, /Mañana cumple años Ana/);
  assert.equal(avisoCumples(l("2026-12-01")), null);
});

// Si un día cumplen muchos clientes, el aviso no los nombra a todos.
test("con muchos en un día nombra cuatro y dice cuántos más", () => {
  const l = cumplesDe(["Ana", "Beto", "Caro", "Dani", "Eva", "Fede"].map((x) => cu(x, 14, 12)), "2026-12-14", 1);
  assert.equal(avisoCumples(l)!.titulo, "🎂 Hoy cumplen años Ana, Beto, Caro, Dani y 2 más");
  assert.equal(avisoCumples(l.slice(0, 4))!.titulo, "🎂 Hoy cumplen años Ana, Beto, Caro y Dani");
  assert.equal(avisoCumples(l.slice(0, 5))!.titulo, "🎂 Hoy cumplen años Ana, Beto, Caro, Dani y 1 más");
});

test("el aviso de los clientes dice que son clientes", () => {
  const cli = (nombre: string, cumpleDia: number, cumpleMes: number) => ({ id: "c-" + nombre, nombre, cumpleDia, cumpleMes, nacAnio: 1990 });
  const l = (hoy: string) => cumplesDe([cli("Ana", 14, 12), cli("Beto", 15, 12)], hoy, 1);
  assert.deepEqual(avisoCumples(l("2026-12-14"), true), { titulo: "🎂 Clientes: hoy cumple años Ana", cuerpo: "Mañana cumple años Beto." });
  assert.deepEqual(avisoCumples(l("2026-12-13"), true), { titulo: "🎂 Clientes: mañana cumple años Ana", cuerpo: "" });
  assert.equal(avisoCumples([], true), null);
});

test("la fecha de cumpleaños: día y mes, y el año si se sabe", () => {
  const nada = { cumpleDia: null, cumpleMes: null, nacAnio: null };
  assert.deepEqual(leerCumple(undefined, undefined, undefined), nada);
  assert.deepEqual(leerCumple("", null, ""), nada);
  assert.deepEqual(leerCumple("20", "12", ""), { cumpleDia: 20, cumpleMes: 12, nacAnio: null });
  assert.deepEqual(leerCumple(29, 2, null), { cumpleDia: 29, cumpleMes: 2, nacAnio: null }, "sin el año vale");
  assert.deepEqual(leerCumple(1, 3, "1985"), { cumpleDia: 1, cumpleMes: 3, nacAnio: 1985 });
  // Con un año que todavía no llegó decía "hoy (cumple -4)".
  const este = new Date().getUTCFullYear();
  assert.match(String(leerCumple(1, 3, este + 1)), /año/i);
  assert.deepEqual(leerCumple(1, 1, este), { cumpleDia: 1, cumpleMes: 1, nacAnio: este });
  for (const [d, m, a] of [[31, 4, ""], [10, "", ""], ["", 5, ""], ["", "", 1990], [29, 2, 1991], [0, 1, ""], [1, 13, ""], ["x", 1, ""]])
    assert.match(leerCumple(d, m, a) as string, /cumpleaños/i, [d, m, a].join("/"));
  for (const a of [85, 1800, "85", 2500]) assert.match(leerCumple(1, 3, a) as string, /año/i, String(a));
});

// El Registro de actividad lo puede leer un encargado que entra al panel. Como
// ve todos los demás tipos, "anotó una novedad" sin nada nuevo en la ficha
// solo podría ser una sanción: se anota como un cambio cualquiera de la ficha.
test("el Registro no delata una sanción", () => {
  for (const que of ["anotar", "anular", "adjuntar"] as const)
    assert.equal(textoRegistro(que, "sancion"), "Punto: cambió la ficha de un empleado");
  assert.equal(textoRegistro("anotar", "falta"), "Punto: anotó una novedad de un empleado");
  assert.equal(textoRegistro("anular", "medica"), "Punto: anuló una novedad de un empleado");
  const ruta = readFileSync(new URL("../../src/app/sistema/empleados/route.ts", import.meta.url), "utf8");
  assert.doesNotMatch(ruta, /registrar\("Punto: (anotó|anuló|adjuntó) /, "la ruta usa textoRegistro");
});

// Damián, 14/12/2026: "dame la posibilidad de elejir mas de una".
test("una ficha puede ser de más de una sucursal", () => {
  const f = (sucursal: unknown) => {
    const r = limpiarFicha({ idLocal: "loc-1", nombre: "Ana Prueba", sucursal });
    return typeof r === "string" ? r : r.sucursal;
  };
  assert.equal(f(["tsl", "srl", "srl"]), "srl,tsl", "siempre en el mismo orden y sin repetir");
  assert.equal(f(["cnc"]), "cnc");
  assert.equal(f("cnc"), "cnc", "una página abierta de antes manda una sola, como texto");
  for (const mal of [[], "", null, ["cnc", "xyz"], [1], "cnc,xyz"]) assert.match(f(mal), /^Elegí la sucursal/, JSON.stringify(mal));
  // La ve el encargado de cualquiera de las dos, y el de la otra no.
  const dos = empleado({ sucursal: "srl,cnc" });
  assert.ok(veFicha(encargado, dos));
  assert.ok(veFicha({ ...encargado, sucursales: ["srl"] }, dos));
  assert.ok(!veFicha({ ...encargado, sucursales: ["tsl"] }, dos));
  assert.equal(empleadoPara(encargado, dos)!.sucursal, "srl,cnc");
});

// Se guardó, se cortó la respuesta y se toca Guardar otra vez.
test("reintentar un cambio de la ficha que ya entró no da error", () => {
  const data = { nombre: "Ana Inventada", horario: [[["09:00", "13:00"]], [], [], [], [], [], []], sueldo: null };
  const fila = { id: "e1", version: 4, puesto: "x", ...data };
  assert.equal(yaGuardado(fila, 3, data), true);
  assert.equal(yaGuardado(fila, 2, data), false, "hubo otro cambio en el medio");
  assert.equal(yaGuardado({ ...fila, nombre: "Otro" }, 3, data), false, "la cambió otro");
  assert.equal(yaGuardado({ ...fila, horario: [[], [], [], [], [], [], []] }, 3, data), false);
  assert.equal(yaGuardado(fila, 4, data), false);
});

// Una página abierta de la V.0.12.100 muestra una sola sucursal de las que
// haya: si cambiaba el teléfono, borraba la otra sin avisar.
test("una página de antes no puede cambiar una ficha: pide recargar", () => {
  const f = (x: object) => limpiarFicha({ idLocal: "loc-1", nombre: "Ana Prueba", ...x });
  assert.match(String(f({ id: "emp-1", sucursal: "srl" })), /recargá la página/i);
  assert.equal(typeof f({ id: "emp-1", sucursal: ["srl"] }), "object");
  assert.equal(typeof f({ sucursal: "srl" }), "object", "una ficha nueva no pisa nada");
});

// ------------------------------------------------------------------ indumentaria y revisión (V.0.12.107)
// Damián, 15/12/2026: "talles de la ropa y calzado también para reposición de
// indumentaria, pantalón remera y calzado", "la indumentaria se renueva una
// vez por año por cada cumpleaños", "que aparezca por alerta que después de 1
// año volver a ver si algún dato cambió".

test("los talles son opcionales y cortos", () => {
  const f = limpiarFicha({ idLocal: "loc-t", nombre: "Ana Prueba", sucursal: "cnc", tallePantalon: " 42 ", talleRemera: "xl", talleCalzado: "41/42 y algo más largo" });
  assert.ok(typeof f === "object", String(f));
  if (typeof f !== "object") return;
  assert.deepEqual([f.tallePantalon, f.talleRemera, f.talleCalzado], ["42", "xl", "41/42 y al"]);
  const sin = limpiarFicha({ idLocal: "loc-u", nombre: "Beto Prueba", sucursal: "tsl" });
  assert.ok(typeof sin === "object");
  if (typeof sin === "object") assert.deepEqual([sin.tallePantalon, sin.talleRemera, sin.talleCalzado], ["", "", ""]);
  assert.ok(!("revisada" in (sin as object)), "la fecha de revisión no la manda la pantalla");
});

test("los talles en una línea, solo los cargados", () => {
  assert.equal(tallesTxt(empleado()), "pantalón 42 · remera L · calzado 41");
  assert.equal(tallesTxt(empleado({ tallePantalon: "", talleCalzado: "" })), "remera L");
  assert.equal(tallesTxt(empleado({ tallePantalon: "", talleRemera: "", talleCalzado: "" })), "");
  assert.equal(tallesTxt({}), "");
});

test("el cumpleaños trae los talles para la indumentaria nueva", () => {
  const [a, b] = cumplesDe([cu("Ana", 14, 12), cu("Beto", 15, 12, { tallePantalon: "", talleRemera: "", talleCalzado: "" })], "2026-12-14", 30);
  assert.equal(a.talles, "pantalón 42 · remera L · calzado 41");
  assert.equal(b.talles, "");
  const [c] = cumplesDe([{ id: "c-1", nombre: "Cliente", cumpleDia: 14, cumpleMes: 12, nacAnio: null }], "2026-12-14", 30);
  assert.ok(!("talles" in c), "los clientes no tienen indumentaria");
});

test("el aviso de los empleados recuerda la indumentaria y revisar la ficha; el de los clientes no", () => {
  const l = (hoy: string) => cumplesDe([cu("Ana", 14, 12), cu("Beto", 15, 12), cu("Caro", 15, 12)], hoy, 1);
  const hoy = avisoCumples(l("2026-12-14"))!;
  assert.match(hoy.cuerpo, /Mañana cumplen años Beto y Caro\./);
  assert.match(hoy.cuerpo, /Le toca la indumentaria nueva: revisá sus talles y si cambió algún dato de la ficha\./);
  assert.match(avisoCumples(l("2026-12-13"))!.cuerpo, /^Le toca la indumentaria nueva/);
  assert.match(avisoCumples(l("2026-12-15"))!.cuerpo, /^Les toca la indumentaria nueva/);
  const cli = cumplesDe([{ id: "c-1", nombre: "Cliente", cumpleDia: 14, cumpleMes: 12, nacAnio: null }], "2026-12-14", 1);
  assert.doesNotMatch(avisoCumples(cli, true)!.cuerpo, /indumentaria/);
});

test("una ficha que no se revisa hace un año o más aparece para revisar", () => {
  const l = paraRevisar([
    empleado({ id: "a", nombre: "Ana", revisada: "2025-12-15" }),
    empleado({ id: "b", nombre: "Beto", revisada: "2025-12-16" }),
    empleado({ id: "c", nombre: "Caro", revisada: "2024-06-01" }),
    empleado({ id: "d", nombre: "Dani", revisada: "2024-01-01", bajaEn: "2025-01-01" }),
    empleado({ id: "e", nombre: "Eva", revisada: null }),
  ], "2026-12-15");
  assert.deepEqual(l, [{ id: "c", nombre: "Caro", desde: "2024-06-01" }, { id: "a", nombre: "Ana", desde: "2025-12-15" }]);
});

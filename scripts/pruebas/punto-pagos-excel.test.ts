// node --test scripts/pruebas/punto-pagos-excel.test.ts
// La agenda de pagos por Excel: se baja, se corrige y se vuelve a subir
// (V.0.12.85). Todo inventado.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type Pago, fechaDeExcel, limpiarExcelPagos, numeroDeExcel, revisarExcelPagos } from "../../src/lib/punto-pagos-reglas.ts";

const PAGO: Pago = {
  id: "p1", grupo: "g1", cuota: 1, cuotas: 1, proveedorId: "prv9", proveedor: "PROVEEDOR UNO", sucursal: "tsl",
  concepto: "Factura A 0001-00000011", monto: 250000.5, moneda: "ARS", pesos: null, vence: "2026-12-15", forma: "echeq", tipo: "pago-proveedor", rubro: "",
  repetir: false, avisar: 3, nota: "", nroCheque: "", estado: "pendiente", version: 4, creadoPor: "prueba", creadoEn: "2026-12-01T12:00:00Z",
  pagadoDia: null, pagadoPor: null, montoPagado: null, cuentaId: null, marcaPago: null, anuladoPor: null, motivo: null, facturas: [],
};
const LUZ: Pago = { ...PAGO, id: "p2", grupo: "g2", proveedorId: null, proveedor: "Empresa de luz", concepto: "Luz", monto: 85000, vence: "2026-12-20",
  forma: "", tipo: "gasto", rubro: "Servicios", repetir: true, version: 1 };
const PAGADO: Pago = { ...PAGO, id: "p3", grupo: "g3", estado: "pagado", version: 2, pagadoDia: "2026-12-02", montoPagado: 250000.5 };

const TIT = ["Vence", "A quién", "Concepto", "Monto", "Qué es", "Rubro", "Paga", "Forma", "Se repite", "Avisar (días antes)", "Nota", "Cuota", "Situación", "Código (no tocar)"];
/** El renglón como lo baja la página: la fecha es el número de Excel. */
const serie = (d: string) => Date.parse(d + "T00:00:00Z") / 864e5 + 25569;
const QUE: Record<string, string> = { "pago-proveedor": "Proveedor", gasto: "Gasto", personal: "Personal" };
const PAGA: Record<string, string> = { srl: "CONESA SRL", cnc: "SANITARIOS CNC", tsl: "TRASLASIERRA" };
const FORMA: Record<string, string> = { "": "", transferencia: "Transferencia", echeq: "eCheq" };
const fila = (p: Pago, cambio: Record<string, unknown> = {}) => {
  const f: unknown[] = [serie(p.vence), p.proveedor, p.concepto, p.monto, QUE[p.tipo], p.rubro, PAGA[p.sucursal], FORMA[p.forma],
    p.repetir ? "sí" : "", p.avisar, p.nota, "", "En 5 días", `${p.id}.${p.version}`];
  for (const [k, v] of Object.entries(cambio)) f[TIT.indexOf(k)] = v;
  return f;
};
const CTX = { pagos: [PAGO, LUZ, PAGADO], rubros: ["Servicios", "Alquiler"], rubrosPersonales: ["Obra social"], avisar: 3, noPuede: () => null };
const revisar = (filas: unknown[][], ctx: Partial<typeof CTX> = {}) => {
  const r = revisarExcelPagos([TIT, ...filas], { ...CTX, ...ctx });
  assert.ok(typeof r === "object", String(r));
  return r as Exclude<typeof r, string>;
};

test("la fecha del Excel: el número de la planilla o escrita a mano (día/mes/año)", () => {
  assert.equal(fechaDeExcel(serie("2026-12-15")), "2026-12-15");
  assert.equal(fechaDeExcel(String(serie("2026-12-15"))), "2026-12-15");
  assert.equal(fechaDeExcel("5/1/2027"), "2027-01-05");
  assert.equal(fechaDeExcel("05-01-27"), "2027-01-05");
  assert.equal(fechaDeExcel("2027-01-05"), "2027-01-05");
  for (const mal of ["31/02/2027", "mañana", "", 12, null]) assert.equal(fechaDeExcel(mal), null);
});

test("el número: de la planilla o escrito a mano como acá", () => {
  assert.equal(numeroDeExcel(1234.5), 1234.5);
  assert.equal(numeroDeExcel("$ 1.234,50"), 1234.5);
  assert.equal(numeroDeExcel("250.000"), 250000);
  assert.equal(numeroDeExcel("1.250.000"), 1250000);
  assert.equal(numeroDeExcel("1234.56"), 1234.56);
  assert.equal(numeroDeExcel("doce"), null);
  assert.equal(numeroDeExcel(""), null);
});

test("el mismo Excel que se bajó no cambia nada", () => {
  const r = revisar([fila(PAGO), fila(LUZ), fila(PAGADO)]);
  assert.deepEqual(r.renglones, []);
  assert.equal(r.iguales, 2);
  assert.equal(r.cerrados, 1);
});

test("cambiar la fecha y el monto: dice qué cambia y manda lo demás como estaba", () => {
  const r = revisar([fila(PAGO, { Vence: "20/12/2026", Monto: "300.000" })]);
  assert.equal(r.renglones.length, 1);
  const x = r.renglones[0];
  assert.equal(x.que, "cambio");
  assert.deepEqual(x.cambios, [
    { campo: "Vence", antes: "15/12/2026", ahora: "20/12/2026" },
    { campo: "Monto", antes: "$ 250.000,50", ahora: "$ 300.000,00" },
  ]);
  assert.equal(x.dudoso, false);
  assert.deepEqual(x.datos, { id: "p1", version: 4, proveedorId: "prv9", proveedor: "PROVEEDOR UNO", sucursal: "tsl", concepto: "Factura A 0001-00000011",
    monto: 300000, moneda: "ARS", vence: "2026-12-20", vence2: "", forma: "echeq", nroCheque: "", tipo: "pago-proveedor", rubro: "", repetir: false, avisar: 3, nota: "" });
});

test("cambiar a quién: se suelta el proveedor de antes (lo busca la página por el nombre)", () => {
  const x = revisar([fila(PAGO, { "A quién": "OTRO PROVEEDOR" })]).renglones[0];
  assert.equal(x.datos?.proveedorId, null);
  assert.equal(x.datos?.proveedor, "OTRO PROVEEDOR");
});

test("el rubro, la forma y quién paga se entienden aunque estén escritos distinto", () => {
  const x = revisar([fila(LUZ, { Rubro: "ALQUILER", Forma: "mercado pago", Paga: "conesa s.r.l.", "Se repite": "no" })]).renglones[0];
  assert.equal(x.que, "cambio");
  assert.equal(x.datos?.rubro, "Alquiler");
  assert.equal(x.datos?.forma, "mercadopago");
  assert.equal(x.datos?.sucursal, "srl");
  assert.equal(x.datos?.repetir, false);
});

test("lo que no se entiende queda como error, con el motivo, y no se puede aplicar", () => {
  const casos: [Record<string, unknown>, RegExp][] = [
    [{ Vence: "pronto" }, /fecha/i],
    [{ Monto: "" }, /monto/i],
    [{ Monto: -5 }, /mayor que cero/i],
    [{ "A quién": " " }, /quién|proveedor/i],
    [{ Paga: "La otra" }, /razón social/i],
    [{ Forma: "trueque" }, /forma/i],
    [{ "Qué es": "cosa" }, /qué es/i],
    [{ "Avisar (días antes)": 90 }, /aviso/i],
  ];
  for (const [c, re] of casos) {
    const x = revisar([fila(PAGO, c)]).renglones[0];
    assert.equal(x.que, "error", JSON.stringify(c));
    assert.match(x.error ?? "", re);
    assert.equal(x.datos, undefined);
  }
  assert.match(revisar([fila(LUZ, { Rubro: "Inventado" })]).renglones[0].error ?? "", /Inventado.*rubros/);
});

test("si en Punto lo cambiaron después de bajar el Excel, avisa y no va tildado", () => {
  const x = revisar([fila(PAGO, { Vence: "20/12/2026", "Código (no tocar)": "p1.3" })]).renglones[0];
  assert.equal(x.que, "cambio");
  assert.equal(x.dudoso, true);
  assert.match(x.avisos.join(" "), /después de bajar/);
  assert.equal(x.datos?.version, 4);
});

test("uno ya pagado no se toca aunque el Excel lo cambie", () => {
  const r = revisar([fila(PAGADO, { Monto: 1 })]);
  assert.equal(r.renglones.length, 0);
  assert.equal(r.cerrados, 1);
});

test("poner «Pagado» en Situación no lo paga: lo dice", () => {
  const x = revisar([fila(PAGO, { "Situación": "Pagado" })]).renglones[0];
  assert.equal(x.que, "error");
  assert.match(x.error ?? "", /botón Pagar/);
});

test("un código que ya no está es error", () => {
  assert.match(revisar([fila(PAGO, { "Código (no tocar)": "zz.1" })]).renglones[0].error ?? "", /no está en la agenda/);
});

// V.0.12.150: la columna Código baja oculta, así que no se le puede pedir que lo borre.
test("un renglón copiado de otro es un pago nuevo, esté arriba o abajo del original", () => {
  const copia = fila(PAGO, { Vence: "20/02/2027", Monto: 10 });
  for (const filas of [[fila(PAGO), copia], [copia, fila(PAGO)]]) {
    const r = revisar(filas);
    assert.equal(r.iguales, 1);
    assert.equal(r.renglones.length, 1);
    const x = r.renglones[0];
    assert.equal(x.que, "nuevo");
    assert.equal(x.dudoso, false);
    assert.equal(x.datos?.id, undefined);
    assert.equal(x.datos?.monto, 10);
    assert.match(x.avisos.join(" "), /copia/i);
  }
  // Copiado sin cambiarle nada: ya hay uno igual, no va tildado.
  const igual = revisar([fila(PAGO), fila(PAGO)]).renglones[0];
  assert.equal(igual.que, "nuevo");
  assert.equal(igual.dudoso, true);
  // Copiar uno ya pagado para agendarlo de nuevo.
  const p = revisar([fila(PAGADO), fila(PAGADO, { Vence: "20/02/2027" })]);
  assert.equal(p.cerrados, 1);
  assert.equal(p.renglones[0].que, "nuevo");
});

test("un renglón sin código es un pago nuevo", () => {
  const r = revisar([["10/01/2027", "EPEC", "Luz de enero", 90000, "Gasto", "servicios", "Traslasierra", "", "", "", "", "", "", ""]]);
  const x = r.renglones[0];
  assert.equal(x.que, "nuevo");
  assert.equal(x.dudoso, false);
  assert.deepEqual(x.datos, { proveedorId: null, proveedor: "EPEC", sucursal: "tsl", concepto: "Luz de enero", monto: 90000, moneda: "ARS", vence: "2027-01-10", vence2: "",
    forma: "", nroCheque: "", tipo: "gasto", rubro: "Servicios", repetir: false, avisar: 3, nota: "" });
});

test("un nuevo igual a uno que ya está (el mismo Excel subido dos veces) no va tildado", () => {
  const x = revisar([fila(LUZ, { "Código (no tocar)": "" })]).renglones[0];
  assert.equal(x.que, "nuevo");
  assert.equal(x.dudoso, true);
  assert.match(x.avisos.join(" "), /ya hay uno igual/i);
});

test("el total escrito abajo no se toma como un pago", () => {
  const r = revisar([fila(PAGO), ["", "", "", 335000.5, "", "", "", "", "", "", "", "", "", ""], ["TOTAL", "", "", 335000.5]]);
  assert.deepEqual(r.renglones, []);
});

test("lo que ese usuario no puede tocar es error", () => {
  const x = revisar([fila(PAGO, { Monto: 10 })], { noPuede: () => "Ese pago lo maneja Gerencia." } as never).renglones[0];
  assert.equal(x.que, "error");
  assert.match(x.error ?? "", /Gerencia/);
});

test("si falta una columna, eso queda como estaba; sin la del Código no se lee", () => {
  const i = TIT.indexOf("Nota"), conNota = { ...PAGO, nota: "pagar por la mañana" };
  const sin = (f: unknown[]) => f.filter((_, k) => k !== i);
  const r = revisarExcelPagos([sin(TIT), sin(fila(conNota, { Monto: 10 }))], { ...CTX, pagos: [conNota] });
  assert.ok(typeof r === "object");
  if (typeof r === "object") assert.equal(r.renglones[0].datos?.nota, "pagar por la mañana");
  const c = TIT.length - 1;
  assert.match(String(revisarExcelPagos([TIT.slice(0, c), fila(PAGO).slice(0, c)], CTX)), /Código/);
  assert.match(String(revisarExcelPagos([["Hola"]], CTX)), /Excel/);
});

test("aplicar: todo o nada, sin repetidos y con tope", () => {
  const c = { id: "p1", version: 4, proveedorId: null, proveedor: "UNO", sucursal: "srl", concepto: "", monto: 10, vence: "2026-12-20", vence2: "", forma: "", tipo: "pago-proveedor", rubro: "", repetir: false, avisar: 3, nota: "" };
  const n = { ...c, id: undefined, version: undefined, idLocal: "xl-abc123" };
  const ok = limpiarExcelPagos({ cambios: [c], nuevos: [n] });
  assert.ok(typeof ok === "object");
  if (typeof ok === "object") {
    assert.equal(ok.cambios[0].monto, 10);
    assert.equal(ok.nuevos[0].cuotas, 1);
  }
  assert.match(String(limpiarExcelPagos({ cambios: [c, { ...c, monto: 0 }], nuevos: [] })), /UNO/);
  assert.match(String(limpiarExcelPagos({ cambios: [c, c], nuevos: [] })), /dos veces/);
  assert.match(String(limpiarExcelPagos({ cambios: [], nuevos: [n, n] })), /dos veces/);
  assert.match(String(limpiarExcelPagos({ cambios: [], nuevos: [] })), /nada/i);
  assert.match(String(limpiarExcelPagos({ cambios: Array.from({ length: 501 }, (_, i) => ({ ...c, id: "p" + i })), nuevos: [] })), /500/);
});

test("V.0.12.152: en el Excel, el rubro de un gasto personal sale de la lista de los personales", () => {
  const con = (rubro: string, tipo: string) => revisar([fila({ ...PAGO, rubro, tipo: tipo as Pago["tipo"] }, { "Código (no tocar)": "" })]);
  assert.equal(con("OBRA SOCIAL", "personal").renglones[0].datos?.rubro, "Obra social");
  assert.match(String(con("Obra social", "gasto").renglones[0].error), /rubros de gasto/);
  assert.match(String(con("Fletes", "personal").renglones[0].error), /personales/);
});

// V.0.12.154: el N° de cheque o eCheq, en su columna.
test("V.0.12.154: el N° de cheque se puede cargar y cambiar por Excel", () => {
  const i = TIT.indexOf("Forma") + 1;
  const con = (f: unknown[], nro: unknown) => [...f.slice(0, i), nro, ...f.slice(i)];
  const conNro: Pago = { ...PAGO, nroCheque: "00004512" };
  const rev = (filas: unknown[][]) => {
    const r = revisarExcelPagos([con(TIT, "N° de cheque"), ...filas], { ...CTX, pagos: [conNro, LUZ] });
    assert.ok(typeof r === "object", String(r));
    return r as Exclude<typeof r, string>;
  };
  assert.equal(rev([con(fila(conNro), "00004512")]).iguales, 1);
  const x = rev([con(fila(conNro), 4513)]).renglones[0];
  assert.deepEqual(x.cambios, [{ campo: "N° de cheque", antes: "00004512", ahora: "4513" }]);
  assert.equal(x.datos?.nroCheque, "4513");
  // Un número en un pago que no va con cheque: se avisa, no se pierde callado.
  const mal = rev([con(fila(LUZ), "777")]).renglones[0];
  assert.equal(mal.que, "error");
  assert.match(String(mal.error), /eCheq/);
  // Si pasa a transferencia, el número viejo se va con el cheque.
  const t = rev([con(fila(conNro, { Forma: "Transferencia" }), "00004512")]).renglones[0];
  assert.equal(t.datos?.nroCheque, "");
  // Un Excel bajado antes, sin la columna: el número queda como estaba.
  const viejo = revisar([fila(conNro, { Monto: 10 })], { pagos: [conNro] });
  assert.equal(viejo.renglones[0].datos?.nroCheque, "00004512");
});

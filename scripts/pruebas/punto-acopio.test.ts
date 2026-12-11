// node --test scripts/pruebas/punto-acopio.test.ts
// Acopio: lo que el cliente pagó y deja para retirar después (V.0.12.95,
// docs/superpowers/specs/2026-12-11-acopio-design.md). Damián: "que quede
// descontando del stock pero en el artículo que diga tengo 1 artículo vendido
// de tal sku y que quede como a cuenta". Datos inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type Ajuste,
  type Pieza,
  type Retiro,
  aCompensar,
  aplicarNota,
  aplicarNotasPrevias,
  aplicarRetiro,
  depDeRetiro,
  deshacerNota,
  deshacerUltimoRetiro,
  enAcopioPorArticulo,
  estadoSegun,
  limpiarCarga,
  limpiarRetiro,
  pendienteDe,
  pendienteTotal,
  permisosAcopio,
  piezasDe,
  porQueNoAcopio,
  rehacerTrasEditar,
  remitoDeRetiro,
  renglonesDeDocumento,
  restanteDevuelto,
  revisarCambioDeposito,
} from "../../src/lib/punto-acopio-reglas.ts";

const ANA = { usuario: "ana", nombre: "Ana" };
const sinPiezas = () => undefined;
const de = (rs: { cod: string; tit: string; cant: number }[]) => ({ renglones: renglonesDeDocumento(rs, sinPiezas), retiros: [] as Retiro[] });

test("solo factura o Recibo cobrados, sin cuenta corriente, pedido ni despacho", () => {
  const ok = (tipo: string, datos: Record<string, unknown> = {}, eliminado = false) => porQueNoAcopio({ tipo, eliminado, datos });
  assert.equal(ok("factura", { forma: "01-Efectivo" }), null);
  assert.equal(ok("sin-comprobante", { forma: "01-Efectivo" }), null);
  assert.match(ok("pedido-interno")!, /factura o un Recibo/);
  assert.match(ok("presupuesto")!, /factura o un Recibo/);
  assert.match(ok("nota-credito")!, /factura o un Recibo/);
  assert.match(ok("factura", { forma: "08-Cuenta corriente 30 días" })!, /cuenta corriente/);
  assert.match(ok("factura", { dePedido: { id: "x", nro: "P-1" } })!, /pedido interno/);
  assert.match(ok("factura", { despacho: { por: "ana" } })!, /despachado/);
  assert.match(ok("factura", {}, true)!, /eliminado/);
});

test("la traída a Traslasierra se retira en Traslasierra", () => {
  assert.equal(depDeRetiro({ deposito: "BA", traida: true }), "TS");
  assert.equal(depDeRetiro({ deposito: "TS" }), "TS");
  assert.equal(depDeRetiro({ deposito: "BA" }), "BA");
  assert.equal(depDeRetiro({}), "BA");
});

test("piezas como moverStockEnTx: combo, código con + y suelto", () => {
  const combos: Record<string, Pieza[]> = { K1: [{ cod: "A", cant: 2 }, { cod: "B", cant: 1 }] };
  const hay = new Set(["A", "B", "C", "K1"]);
  const pz = (c: string) => piezasDe(c, (x) => combos[x] ?? null, (x) => hay.has(x));
  assert.deepEqual(pz("K1"), [{ cod: "A", cant: 2 }, { cod: "B", cant: 1 }]);
  assert.deepEqual(pz("A+C"), [{ cod: "A", cant: 1 }, { cod: "C", cant: 1 }]);
  assert.equal(pz("A+Z"), undefined);
  assert.equal(pz("A"), undefined);
});

test("los renglones del comprobante pasan 1 a 1, con sus piezas", () => {
  const rs = renglonesDeDocumento(
    [{ cod: "K1", tit: "Combo baño", cant: 1 }, { cod: "A", tit: "Inodoro", cant: 2 }],
    (c) => (c === "K1" ? [{ cod: "A", cant: 1 }, { cod: "B", cant: 1 }] : undefined),
  );
  assert.deepEqual(rs, [
    { cod: "K1", tit: "Combo baño", cant: 1, retirado: 0, piezas: [{ cod: "A", cant: 1 }, { cod: "B", cant: 1 }] },
    { cod: "A", tit: "Inodoro", cant: 2, retirado: 0 },
  ]);
});

test("retiro en partes, hasta completar", () => {
  let a = de([{ cod: "A", tit: "Inodoro", cant: 2 }, { cod: "B", tit: "Caño 110", cant: 10 }]);
  const r1 = aplicarRetiro(a, { idLocal: "r1aaaaaa", renglones: [{ i: 1, cant: 4 }], nota: "" }, ANA, "2026-12-11T12:00:00.000Z");
  assert.ok(typeof r1 !== "string");
  assert.equal(r1.retiro.n, 1);
  assert.equal(r1.repetido, false);
  assert.deepEqual(r1.retiro.renglones, [{ i: 1, cod: "B", cant: 4 }]);
  assert.equal(r1.retiro.por, "ana");
  assert.equal(r1.retiro.nombre, "Ana");
  assert.equal(pendienteTotal(r1.renglones), 8);
  assert.equal(estadoSegun(r1.renglones, false), "abierto");
  a = { renglones: r1.renglones, retiros: [r1.retiro] };
  const r2 = aplicarRetiro(a, { idLocal: "r2aaaaaa", renglones: [{ i: 0, cant: 2 }, { i: 1, cant: 6 }], nota: "lo llevó el flete" }, ANA, "2026-12-12T12:00:00.000Z");
  assert.ok(typeof r2 !== "string");
  assert.equal(r2.retiro.n, 2);
  assert.equal(r2.retiro.nota, "lo llevó el flete");
  assert.equal(estadoSegun(r2.renglones, false), "completo");
  assert.equal(estadoSegun(r2.renglones, true), "anulado");
});

test("no se lleva más de lo pendiente ni un retiro vacío", () => {
  const a = de([{ cod: "A", tit: "Inodoro", cant: 2 }]);
  assert.match(aplicarRetiro(a, { idLocal: "r1aaaaaa", renglones: [{ i: 0, cant: 3 }], nota: "" }, ANA, "x") as string, /quedan 2/);
  assert.match(aplicarRetiro(a, { idLocal: "r1aaaaaa", renglones: [{ i: 0, cant: 0 }], nota: "" }, ANA, "x") as string, /Marcá cuánto/);
  assert.match(aplicarRetiro(a, { idLocal: "r1aaaaaa", renglones: [{ i: 5, cant: 1 }], nota: "" }, ANA, "x") as string, /ya no está/);
});

test("el mismo idLocal no retira dos veces (doble clic)", () => {
  const a = de([{ cod: "A", tit: "Inodoro", cant: 5 }]);
  const r1 = aplicarRetiro(a, { idLocal: "r1aaaaaa", renglones: [{ i: 0, cant: 2 }], nota: "" }, ANA, "x");
  assert.ok(typeof r1 !== "string");
  const r2 = aplicarRetiro({ renglones: r1.renglones, retiros: [r1.retiro] }, { idLocal: "r1aaaaaa", renglones: [{ i: 0, cant: 2 }], nota: "" }, ANA, "y");
  assert.ok(typeof r2 !== "string");
  assert.equal(r2.repetido, true);
  assert.equal(r2.retiro.n, 1);
  assert.equal(pendienteDe(r2.renglones[0]), 3);
});

test("mismo código en dos renglones: retiro y nota por posición", () => {
  const a = de([{ cod: "A", tit: "Inodoro", cant: 2 }, { cod: "A", tit: "Inodoro", cant: 3 }]);
  const r = aplicarRetiro(a, { idLocal: "r1aaaaaa", renglones: [{ i: 1, cant: 3 }], nota: "" }, ANA, "x");
  assert.ok(typeof r !== "string");
  assert.equal(pendienteDe(r.renglones[0]), 2);
  assert.equal(pendienteDe(r.renglones[1]), 0);
  assert.deepEqual(enAcopioPorArticulo([{ dep: "BA", estado: "abierto", renglones: r.renglones }]), { A: { BA: 2, TS: 0 } });
  const n = aplicarNota(r.renglones, [1, 0], true);
  assert.equal(n.renglones[0].cant, 1);
  assert.equal(n.renglones[1].cant, 3);
});

test("fracciones: 0,1 + 0,2 de 0,3 completa", () => {
  const a = de([{ cod: "C", tit: "Caño x metro", cant: 0.3 }]);
  const r1 = aplicarRetiro(a, { idLocal: "r1aaaaaa", renglones: [{ i: 0, cant: 0.1 }], nota: "" }, ANA, "x");
  assert.ok(typeof r1 !== "string");
  const r2 = aplicarRetiro({ renglones: r1.renglones, retiros: [r1.retiro] }, { idLocal: "r2aaaaaa", renglones: [{ i: 0, cant: 0.2 }], nota: "" }, ANA, "y");
  assert.ok(typeof r2 !== "string");
  assert.equal(estadoSegun(r2.renglones, false), "completo");
  assert.equal(pendienteTotal(r2.renglones), 0);
  assert.equal(pendienteDe({ cod: "C", tit: "", cant: 1.5, retirado: 0.5 }), 1);
});

test("deshacer el último retiro: el mismo o el admin", () => {
  const a = de([{ cod: "A", tit: "Inodoro", cant: 5 }]);
  const r1 = aplicarRetiro(a, { idLocal: "r1aaaaaa", renglones: [{ i: 0, cant: 2 }], nota: "" }, ANA, "x");
  assert.ok(typeof r1 !== "string");
  const con = { renglones: r1.renglones, retiros: [r1.retiro] };
  assert.match(deshacerUltimoRetiro(con, { usuario: "beto", admin: false }, "z") as string, /Lo entregó Ana/);
  const d = deshacerUltimoRetiro(con, { usuario: "beto", admin: true }, "z");
  assert.ok(typeof d !== "string");
  assert.equal(pendienteDe(d.renglones[0]), 5);
  assert.deepEqual(d.retiros[0].deshecho, { en: "z", por: "beto" });
  assert.match(deshacerUltimoRetiro(d, { usuario: "ana", admin: false }, "w") as string, /No hay retiros/);
  assert.match(deshacerUltimoRetiro(a, { usuario: "ana", admin: true }, "w") as string, /No hay retiros/);
  const propio = deshacerUltimoRetiro(con, { usuario: "ana", admin: false }, "z");
  assert.ok(typeof propio !== "string");
});

test("nota de crédito: tildada baja lo pendiente; destildada no toca; deshacer la devuelve", () => {
  const rs = [{ cod: "A", tit: "Inodoro", cant: 5, retirado: 2 }];
  const n1 = aplicarNota(rs, [2], true);
  assert.equal(n1.renglones[0].cant, 3);
  assert.deepEqual(n1.cambios, [{ i: 0, cod: "A", baja: 2 }]);
  assert.equal(n1.falto, 0);
  const n2 = aplicarNota(rs, [4], true);
  assert.equal(n2.renglones[0].cant, 2);
  assert.deepEqual(n2.cambios, [{ i: 0, cod: "A", baja: 3 }]);
  assert.equal(n2.falto, 1);
  const n3 = aplicarNota(rs, [2], false);
  assert.deepEqual(n3.renglones, rs);
  assert.deepEqual(n3.cambios, []);
  assert.equal(deshacerNota(n1.renglones, n1.cambios)[0].cant, 5);
  assert.equal(rs[0].cant, 5, "no cambia el original");
});

test("editar: toma la cantidad nueva y conserva lo retirado; no baja de lo retirado", () => {
  const r = rehacerTrasEditar([{ cod: "A", tit: "Inodoro", cant: 5, retirado: 2 }], [{ cod: "A", tit: "Inodoro", cant: 4 }, { cod: "B", tit: "Bidet", cant: 1 }], sinPiezas);
  assert.deepEqual(r, [
    { cod: "A", tit: "Inodoro", cant: 4, retirado: 2 },
    { cod: "B", tit: "Bidet", cant: 1, retirado: 0 },
  ]);
  assert.match(rehacerTrasEditar([{ cod: "A", tit: "Inodoro", cant: 5, retirado: 4 }], [{ cod: "A", tit: "Inodoro", cant: 3 }], sinPiezas) as string, /ya retiró 4 de A/i);
  assert.match(rehacerTrasEditar([{ cod: "A", tit: "Inodoro", cant: 5, retirado: 1 }], [{ cod: "B", tit: "Bidet", cant: 1 }], sinPiezas) as string, /ya retiró 1 de A/i);
  // Lo retirado de un código repetido se reparte en orden.
  const rep = rehacerTrasEditar([{ cod: "A", tit: "Inodoro", cant: 2, retirado: 2 }, { cod: "A", tit: "Inodoro", cant: 3, retirado: 1 }],
    [{ cod: "A", tit: "Inodoro", cant: 2 }, { cod: "A", tit: "Inodoro", cant: 4 }], sinPiezas);
  assert.ok(typeof rep !== "string");
  assert.deepEqual(rep.map((x) => x.retirado), [2, 1]);
});

test("con retiros no se cambia el depósito", () => {
  const vigente: Retiro = { n: 1, idLocal: "r1aaaaaa", en: "x", por: "ana", nombre: "Ana", renglones: [{ i: 0, cod: "A", cant: 1 }], nota: "" };
  assert.match(revisarCambioDeposito({ dep: "BA", retiros: [vigente] }, "TS")!, /depósito/);
  assert.equal(revisarCambioDeposito({ dep: "BA", retiros: [vigente] }, "BA"), null);
  assert.equal(revisarCambioDeposito({ dep: "BA", retiros: [] }, "TS"), null);
  assert.equal(revisarCambioDeposito({ dep: "BA", retiros: [{ ...vigente, deshecho: { en: "y", por: "ana" } }] }, "TS"), null);
});

test("en acopio por artículo: solo abiertos, por depósito, combos por pieza guardada", () => {
  const r = enAcopioPorArticulo([
    { dep: "BA", estado: "abierto", renglones: [{ cod: "K1", tit: "Combo", cant: 2, retirado: 0, piezas: [{ cod: "A", cant: 2 }, { cod: "B", cant: 1 }] }] },
    { dep: "TS", estado: "abierto", renglones: [{ cod: "A", tit: "Inodoro", cant: 1, retirado: 0 }] },
    { dep: "BA", estado: "completo", renglones: [{ cod: "A", tit: "Inodoro", cant: 9, retirado: 9 }] },
    { dep: "TS", estado: "anulado", renglones: [{ cod: "B", tit: "Bidet", cant: 5, retirado: 0 }] },
  ]);
  assert.deepEqual(r, { A: { BA: 4, TS: 1 }, B: { BA: 2, TS: 0 } });
});

test("carga a mano: sucursal, depósito, renglones y origen", () => {
  const base = { idLocal: "c1aaaaaa", sucursal: "srl", dep: "BA", cliente: "Cliente de prueba", origen: "GBP Factura B 0002-00000001",
    renglones: [{ cod: "A", tit: "Inodoro", cant: 2 }], nota: "" };
  const ok = limpiarCarga(base);
  assert.ok(typeof ok !== "string");
  assert.equal(ok.descontar, false);
  assert.equal(ok.clienteId, null);
  assert.equal((limpiarCarga({ ...base, descontar: true }) as { descontar: boolean }).descontar, true);
  assert.match(limpiarCarga({ ...base, renglones: [] }) as string, /artículo/);
  assert.match(limpiarCarga({ ...base, renglones: [{ cod: "A", tit: "x", cant: 0 }] }) as string, /artículo/);
  assert.match(limpiarCarga({ ...base, cliente: " " }) as string, /cliente/);
  assert.match(limpiarCarga({ ...base, dep: "XX" }) as string, /depósito/);
  assert.match(limpiarCarga({ ...base, origen: "" }) as string, /de dónde viene/);
  assert.match(limpiarCarga({ ...base, sucursal: "otra" }) as string, /razón social/);
  assert.equal((limpiarCarga({ ...base, cliente: "Juan <b>" }) as { cliente: string }).cliente, "Juan b");
});

test("el pedido de retiro se limpia", () => {
  const r = limpiarRetiro({ id: "ckabc123", idLocal: "r1aaaaaa", renglones: [{ i: 0, cant: "1,5" }, { i: 1, cant: 0 }], nota: " ok " });
  assert.ok(typeof r !== "string");
  assert.deepEqual(r.renglones, [{ i: 0, cant: 1.5 }]);
  assert.equal(r.nota, "ok");
  assert.match(limpiarRetiro({ idLocal: "r1aaaaaa", renglones: [] }) as string, /acopio/);
  assert.match(limpiarRetiro({ id: "ckabc123", renglones: [] }) as string, /marca/);
});

test("permisos: retira el de Despachar; cargar y anular, solo el admin", () => {
  assert.deepEqual(permisosAcopio((id) => id === "despachar", false), { retira: true, carga: false, anula: false });
  assert.deepEqual(permisosAcopio(() => false, true), { retira: false, carga: true, anula: true });
});

test("el remito de retiro se llama por acopio y retiro", async () => {
  const { nombreArchivoRetiro } = await import("../../src/lib/punto-acopio-pdf.ts");
  assert.equal(nombreArchivoRetiro(12, 3), "Remito-de-retiro-Acopio-12-3.pdf");
});

// ------------------------------------------- revisión final (V.0.12.95)

// Se editó el Recibo X y se sacó el primer renglón: el retiro guardado
// apunta a una posición que ya no está. Deshacer y el remito van por código.
test("después de editar, deshacer el retiro y el remito van por código", () => {
  const a0 = de([{ cod: "A", tit: "Artículo A", cant: 2 }, { cod: "B", tit: "Artículo B", cant: 10 }]);
  const r = aplicarRetiro(a0, { idLocal: "ret-0001", renglones: [{ i: 1, cant: 4 }], nota: "" }, ANA, "2026-12-11T10:00:00Z");
  assert.ok(typeof r === "object");
  if (typeof r !== "object") return;
  const editado = rehacerTrasEditar(r.renglones, [{ cod: "B", tit: "Artículo B", cant: 10 }], sinPiezas);
  assert.ok(Array.isArray(editado));
  if (!Array.isArray(editado)) return;
  assert.equal(editado[0].retirado, 4);
  const rem = remitoDeRetiro(editado, [r.retiro], 1);
  assert.deepEqual(rem.lleva, [{ cod: "B", tit: "Artículo B", cant: 4 }]);
  assert.deepEqual(rem.queda, [{ cod: "B", tit: "Artículo B", cant: 6 }]);
  const d = deshacerUltimoRetiro({ renglones: editado, retiros: [r.retiro] }, { usuario: "ana", admin: false }, "2026-12-11T11:00:00Z");
  assert.ok(typeof d === "object");
  if (typeof d === "object") assert.equal(d.renglones[0].retirado, 0, "vuelve a quedar todo pendiente");
});

test("el remito sin edición: lo que lleva y lo que le quedaba después de ese retiro", () => {
  const a0 = de([{ cod: "A", tit: "Artículo A", cant: 2 }, { cod: "B", tit: "Artículo B", cant: 10 }]);
  const r1 = aplicarRetiro(a0, { idLocal: "ret-0001", renglones: [{ i: 1, cant: 4 }], nota: "" }, ANA, "2026-12-11T10:00:00Z");
  assert.ok(typeof r1 === "object");
  if (typeof r1 !== "object") return;
  const r2 = aplicarRetiro({ renglones: r1.renglones, retiros: [r1.retiro] }, { idLocal: "ret-0002", renglones: [{ i: 0, cant: 2 }], nota: "" }, ANA, "2026-12-12T10:00:00Z");
  assert.ok(typeof r2 === "object");
  if (typeof r2 !== "object") return;
  const viejo = remitoDeRetiro(r2.renglones, [r1.retiro, r2.retiro], 1);
  assert.deepEqual(viejo.queda, [{ cod: "A", tit: "Artículo A", cant: 2 }, { cod: "B", tit: "Artículo B", cant: 6 }]);
  const ult = remitoDeRetiro(r2.renglones, [r1.retiro, r2.retiro], 2);
  assert.deepEqual(ult.lleva, [{ cod: "A", tit: "Artículo A", cant: 2 }]);
  assert.deepEqual(ult.queda, [{ cod: "B", tit: "Artículo B", cant: 6 }]);
});

// Factura de 5 con nota de crédito por 2: si después se pasa a acopio, le
// quedan 3 por retirar, no 5.
test("pasar a acopio una factura que ya tenía nota de crédito", () => {
  const base = renglonesDeDocumento([{ cod: "A", tit: "Inodoro", cant: 5 }, { cod: "B", tit: "Caño", cant: 1 }], sinPiezas);
  const r = aplicarNotasPrevias(base, [{ ref: "nota1", cants: [2, 0] }, { ref: "nota2", cants: [0, 1] }]);
  assert.deepEqual(r.renglones.map((x) => x.cant), [3, 0]);
  assert.deepEqual(r.notas, [{ ref: "nota1", cambios: [{ i: 0, cod: "A", baja: 2 }] }, { ref: "nota2", cambios: [{ i: 1, cod: "B", baja: 1 }] }]);
  assert.equal(pendienteTotal(r.renglones), 3);
});

// Anulado con "vuelve a para vender" y después se elimina el Recibo o se
// hace la nota: lo que ya volvió al anular no vuelve otra vez.
test("lo que volvió al anular no vuelve dos veces", () => {
  const anulado: Ajuste = { en: "2026-12-11T10:00:00Z", por: "ana", tipo: "anulado", texto: "x", cambios: [{ i: 0, cod: "A", baja: 3 }, { i: 1, cod: "B", baja: 1.5 }] };
  assert.deepEqual(restanteDevuelto([anulado]), [{ i: 0, cod: "A", baja: 3 }, { i: 1, cod: "B", baja: 1.5 }]);
  assert.deepEqual(aCompensar(restanteDevuelto([anulado]), null), [{ i: 0, cod: "A", baja: 3 }, { i: 1, cod: "B", baja: 1.5 }], "eliminar: todo");
  assert.deepEqual(aCompensar(restanteDevuelto([anulado]), [5, 0]), [{ i: 0, cod: "A", baja: 3 }], "nota: hasta lo que volvió");
  assert.deepEqual(aCompensar(restanteDevuelto([anulado]), [1, 1]), [{ i: 0, cod: "A", baja: 1 }, { i: 1, cod: "B", baja: 1 }]);
  const nota: Ajuste = { en: "2026-12-12T10:00:00Z", por: "ana", tipo: "compensado", ref: "n1", texto: "x", cambios: [{ i: 0, cod: "A", baja: 1 }] };
  assert.deepEqual(restanteDevuelto([anulado, nota]), [{ i: 0, cod: "A", baja: 2 }, { i: 1, cod: "B", baja: 1.5 }], "la segunda nota ve lo que quedó");
  const vuelta: Ajuste = { ...nota, tipo: "compensado-vuelto", en: "2026-12-13T10:00:00Z" };
  assert.deepEqual(restanteDevuelto([anulado, nota, vuelta]), [{ i: 0, cod: "A", baja: 3 }, { i: 1, cod: "B", baja: 1.5 }], "se eliminó la nota");
  const sinDevolver: Ajuste = { ...anulado, cambios: undefined };
  assert.deepEqual(restanteDevuelto([sinDevolver]), [], "anulado sin devolver: nada que compensar");
});

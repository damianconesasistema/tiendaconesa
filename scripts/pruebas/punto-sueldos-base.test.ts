// node --test scripts/pruebas/punto-sueldos-base.test.ts
// Los sueldos contra la base (src/lib/punto-sueldos.ts y el pago de
// src/lib/punto-pagos.ts), los de verdad, con una base de mentira en memoria.
// Gente y montos inventados.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";

type Fila = Record<string, unknown>;
let n = 0;
/** Lo que usan esos dos archivos de Prisma: igualdad, in, notIn, startsWith, gt, gte, lt, not, NOT y OR. */
function cumple(f: Fila, w: Fila = {}): boolean {
  return Object.entries(w).every(([k, v]) => {
    if (k === "NOT") return !cumple(f, v as Fila);
    if (k === "OR") return (v as Fila[]).some((x) => cumple(f, x));
    const a = f[k];
    if (v === null || typeof v !== "object") return a === v;
    return Object.entries(v as Fila).every(([op, x]) => {
      if (op === "in") return (x as unknown[]).includes(a);
      if (op === "notIn") return !(x as unknown[]).includes(a);
      if (op === "startsWith") return String(a).startsWith(String(x));
      if (op === "not") return a !== x;
      if (op === "gt") return (a as string) > (x as string);
      if (op === "gte") return (a as string) >= (x as string);
      if (op === "lt") return (a as string) < (x as string);
      throw new Error("la base de mentira no sabe " + op);
    });
  });
}
function tabla(inicial: Fila, unico: (f: Fila) => string) {
  const t = { filas: [] as Fila[] };
  const poner = (f: Fila, d: Fila) => {
    for (const [k, v] of Object.entries(d)) f[k] = v && typeof v === "object" && "increment" in v ? (f[k] as number) + (v.increment as number) : v;
  };
  const crear = (d: Fila) => {
    if (t.filas.some((f) => unico(f) === unico(d))) throw new Error("repetido");
    const f = { ...inicial, id: "id" + ++n, creadoEn: new Date(), ...d };
    t.filas.push(f);
    return { ...f };
  };
  const buscar = async ({ where }: { where?: Fila } = {}) => t.filas.filter((f) => cumple(f, where)).map((f) => ({ ...f }));
  return Object.assign(t, {
    findMany: buscar,
    findFirst: async (o: { where?: Fila; orderBy?: { vence?: string } }) => (await buscar(o)).sort((a, b) => (o.orderBy?.vence ? String(a.vence).localeCompare(String(b.vence)) : 0))[0] ?? null,
    findUnique: async (o: { where: Fila }) => (await buscar(o))[0] ?? null,
    findUniqueOrThrow: async (o: { where: Fila }) => (await buscar(o))[0],
    create: async ({ data }: { data: Fila }) => crear(data),
    createMany: async ({ data }: { data: Fila[] }) => ({ count: data.filter((d) => !t.filas.some((f) => unico(f) === unico(d)) && crear(d)).length }),
    updateMany: async ({ where, data }: { where: Fila; data: Fila }) => {
      const l = t.filas.filter((f) => cumple(f, where));
      for (const f of l) poner(f, data);
      return { count: l.length };
    },
    update: async ({ where, data }: { where: Fila; data: Fila }) => {
      const f = t.filas.find((x) => cumple(x, where)) as Fila;
      poner(f, data);
      return { ...f };
    },
    upsert: async (o: { where: Fila; create: Fila; update: Fila }) => {
      const f = t.filas.find((x) => cumple(x, o.where));
      if (f) poner(f, o.update);
      else crear(o.create);
    },
  });
}
const pago = tabla(
  { cuota: 1, cuotas: 1, proveedorId: null, forma: "", nroCheque: "", repetir: false, nota: "", estado: "pendiente", version: 1, pagadoDia: null, pagadoPor: null, montoPagado: null, cuentaId: null, marcaPago: null, facturas: [], anuladoPor: null, motivo: null },
  (f) => `${f.grupo}/${f.cuota}`,
);
const mov = tabla({ anuladoEn: null }, (f) => String(f.idLocal));
const adj = tabla({}, (f) => String(f.grupo));
const conf = tabla({}, (f) => String(f.key));
const prisma = {
  puntoPago: pago, puntoMovimiento: mov, puntoMovimientoAdjunto: adj, setting: conf,
  $transaction: async (x: Promise<unknown>[] | ((tx: unknown) => Promise<unknown>)) => (typeof x === "function" ? x(prisma) : Promise.all(x)),
};
(globalThis as unknown as { __P: typeof prisma }).__P = prisma;

const FALSOS: Record<string, string> = {
  "@/lib/db": "export const prisma = globalThis.__P;",
  "@prisma/client": "export const Prisma = { PrismaClientKnownRequestError: class extends Error {} };",
};
registerHooks({
  resolve: (q, ctx, sigue) =>
    FALSOS[q]
      ? { url: "data:text/javascript," + encodeURIComponent(FALSOS[q]), shortCircuit: true }
      : q.startsWith("@/")
        ? { url: new URL("../../src/" + q.slice(2) + ".ts", import.meta.url).href, shortCircuit: true }
        : sigue(q, ctx),
});
const SU = await import("../../src/lib/punto-sueldos.ts");
const PG = await import("../../src/lib/punto-pagos.ts");
const R = await import("../../src/lib/punto-sueldos-reglas.ts");

const HOY = "2026-12-24";
const SABADO = "2026-12-26";
const caja = { id: "c1", tipo: "efectivo", nombre: "CAJA", sucursal: "tsl", activa: true } as never;
const agregar = async (nombre: string, monto: number, id: string, x: object = {}) => {
  const c = R.cambiarPersona(await SU.leerPersonas(), { nombre, monto, sucursal: "tsl", desde: SABADO, ...x }, HOY, id);
  assert.ok(typeof c !== "string", String(c));
  await SU.guardarCambio(c, HOY, "ana");
};
const de = (id: string, dia = SABADO) => pago.filas.find((f) => f.grupo === `sueldo-${id}-${dia}`) as Fila;
const pedido = (f: Fila, monto: number, idLocal = "marca-uno") =>
  ({ id: f.id, version: f.version, idLocal, cuentaId: "c1", monto, dia: SABADO, detalle: "", iva: 0, cobro: null, partes: [] }) as never;

beforeEach(async () => {
  for (const t of [pago, mov, adj, conf]) t.filas.length = 0;
  await agregar("Persona Uno", 100, "uno");
});

test("al cargar a una persona quedan agendados sus sábados, una sola vez", async () => {
  assert.equal(pago.filas.length, 6);
  assert.equal(de("uno").rubro, "Sueldos");
  await SU.asegurarSueldos(HOY, true);
  assert.equal(pago.filas.length, 6);
  // Al mes siguiente se agregan los que faltan.
  await SU.asegurarSueldos("2027-01-01");
  assert.equal(pago.filas.length, 10);
});

test("el que se marcó «no se paga» no vuelve a aparecer, y se puede volver atrás", async () => {
  const f = de("uno");
  await PG.anularPago(String(f.id), 1, "ana", "No se paga.");
  await SU.asegurarSueldos(HOY, true);
  assert.equal(pago.filas.length, 6);
  assert.equal(f.estado, "anulado");
  assert.equal(await SU.volverAPendiente(String(f.id), 2), null);
  assert.equal(f.estado, "pendiente");
  assert.match(String(await SU.volverAPendiente(String(f.id), 2)), /lo cambió otro/);
});

test("un aumento va en lo que falta pagar; lo pagado y la semana con otro monto quedan", async () => {
  await PG.pagarPago(pedido(de("uno"), 100), caja, "ana", null, [], true);
  const otra = de("uno", "2027-01-02");
  assert.equal(await SU.cambiarMonto(String(otra.id), 1, 70), null);
  const c = R.cambiarPersona(await SU.leerPersonas(), { id: "uno", nombre: "Persona Una", monto: 130 }, HOY, "x");
  assert.ok(typeof c !== "string");
  await SU.guardarCambio(c, HOY, "ana");
  assert.deepEqual(pago.filas.map((f) => f.monto), [100, 70, 130, 130, 130, 130]);
  assert.deepEqual(pago.filas.map((f) => f.proveedor).slice(0, 2), ["Persona Uno", "Persona Una"]);
});

test("al sacarla, lo que le quedaba sale de la agenda y no vuelve; a las demás no las toca", async () => {
  await agregar("Persona Dos", 50, "dos");
  const c = R.sacarPersona(await SU.leerPersonas(), "uno", "2027-01-02", HOY);
  assert.ok(typeof c !== "string");
  await SU.guardarCambio(c, HOY, "ana");
  await SU.asegurarSueldos("2027-01-05");
  const queda = (id: string) => pago.filas.filter((f) => String(f.grupo).startsWith(`sueldo-${id}-`) && f.estado === "pendiente").map((f) => f.vence);
  assert.deepEqual(queda("uno"), [SABADO, "2027-01-02"]);
  assert.equal(queda("dos").length, 10);
});

test("pagar distinto esa semana: es el pago entero, sin resto; el mismo pedido no paga dos veces", async () => {
  const f = de("uno"), pp = pedido(f, 80);
  const r = await PG.pagarPago(pp, caja, "ana", { tipo: "application/pdf", nombre: "recibo.pdf", datos: Buffer.from("x") }, [], true);
  assert.ok(typeof r !== "string" && !r.yaEstaba && r.resto === null);
  assert.equal(pago.filas.length, 6);
  assert.deepEqual([f.estado, f.monto, f.montoPagado, f.cuentaId], ["pagado", 80, 80, "c1"]);
  assert.equal(mov.filas.length, 1);
  assert.deepEqual([mov.filas[0].tipo, mov.filas[0].rubro, mov.filas[0].monto], ["gasto", "Sueldos", -80]);
  const otra = await PG.pagarPago(pp, caja, "ana", null, [], true);
  assert.ok(typeof otra !== "string" && otra.yaEstaba);
  assert.equal(mov.filas.length, 1);
  const { planilla } = await SU.leerPlanilla("tsl", "2026-12", HOY);
  const celda = planilla.filas[0].celdas[3];
  assert.ok(celda && celda.estado === "pagado" && celda.recibo);
});

test("un pago común de la agenda, pagado de menos, sigue dejando el resto", async () => {
  await pago.create({ data: { grupo: "pg-luz", sucursal: "tsl", proveedor: "La Luz", concepto: "", monto: 100, vence: SABADO, avisar: 3, tipo: "gasto", rubro: "Luz", creadoPor: "ana" } });
  const f = pago.filas.find((x) => x.grupo === "pg-luz") as Fila;
  const r = await PG.pagarPago(pedido(f, 80), caja, "ana");
  assert.ok(typeof r !== "string" && r.resto?.monto === 20);
  assert.equal(f.monto, 100);
});

test("deshacer: vuelve a pendiente y anula solo ese movimiento", async () => {
  await agregar("Persona Dos", 50, "dos");
  await PG.pagarPago(pedido(de("uno"), 100, "marca-uno"), caja, "ana", null, [], true);
  await PG.pagarPago(pedido(de("dos"), 50, "marca-dos"), caja, "ana", null, [], true);
  const r = await PG.deshacerPago(String(de("uno").id), 2, "ana", "prueba");
  assert.ok(typeof r !== "string");
  assert.equal(de("uno").estado, "pendiente");
  assert.deepEqual(mov.filas.map((m) => !!m.anuladoEn), [true, false]);
});

test("el aviso general de la agenda no cambia el de los sueldos", async () => {
  await PG.guardarAvisarGeneral(7, true);
  assert.ok(pago.filas.every((f) => f.avisar === 1));
});

test("la planilla avisa lo que quedó sin pagar en otro mes", async () => {
  const r = await SU.leerPlanilla("tsl", "2027-01", "2027-01-04");
  assert.deepEqual(r.atrasado, { mes: "2026-12", vence: SABADO });
  assert.equal((await SU.leerPlanilla("tsl", "2026-12", HOY)).atrasado, null);
  assert.deepEqual((await SU.leerPlanilla("srl", "2026-12", HOY)).personas, []);
});

// V.0.12.154: el N° de cheque, contra la misma base de mentira.
test("agendar tres eCheq: cada cuota queda con su número; el resto y el mes que viene, sin número", async () => {
  const RP = await import("../../src/lib/punto-pagos-reglas.ts");
  const pedir = async (x: object) => {
    const p = RP.limpiarPedidoPago({ proveedor: "Proveedor Inventado", sucursal: "tsl", monto: 300, vence: SABADO, forma: "echeq", ...x });
    assert.ok(typeof p === "object", String(p));
    const r = await PG.cargarPagos(p, "ana");
    assert.ok(typeof r === "object", String(r));
    return r.pagos;
  };
  const tres = await pedir({ idLocal: "tres-echeq", cuotas: 3, cada: 30, nrosCheque: ["101", "102", ""] });
  assert.deepEqual(tres.map((p) => p.nroCheque), ["101", "102", ""]);
  // El que faltaba se carga después, con Editar.
  const c = RP.limpiarCambioPago({ ...tres[2], nroCheque: "103" });
  assert.ok(typeof c === "object", String(c));
  const r3 = await PG.cambiarPago(c);
  assert.ok(typeof r3 === "object" && r3.nroCheque === "103");
  // Se paga menos: lo que falta va con otro cheque.
  const f = pago.filas.find((x) => x.id === tres[0].id) as Fila;
  const r = await PG.pagarPago(pedido(f, 60, "marca-cheque"), caja, "ana");
  assert.ok(typeof r === "object" && r.pago.nroCheque === "101" && r.resto?.nroCheque === "");
  // Todos los meses: el que sigue es otro cheque.
  const [mes] = await pedir({ idLocal: "mensual-echeq", repetir: true, nroCheque: "900" });
  const fm = pago.filas.find((x) => x.id === mes.id) as Fila;
  const rm = await PG.pagarPago(pedido(fm, 300, "marca-mensual"), caja, "ana");
  assert.ok(typeof rm === "object" && rm.pago.nroCheque === "900" && rm.siguiente?.nroCheque === "");
});

// V.0.12.155: la luz viene con otro valor cada mes. Contra la misma base.
const boleta = async (x: Fila = {}) => {
  await pago.create({ data: { grupo: "pg-luz", sucursal: "tsl", proveedor: "La Luz", concepto: "Luz", monto: 100, vence: SABADO, avisar: 3, tipo: "gasto", rubro: "Luz", repetir: true, creadoPor: "ana", ...x } });
  return pago.filas.find((f) => f.grupo === "pg-luz") as Fila;
};
const vivos = () => mov.filas.filter((m) => !m.anuladoEn).map((m) => [m.monto, m.rubro, m.cuentaId, m.grupo]);
const corregir = (f: Fila, monto: number, iva: number | null = null) => PG.corregirPago({ id: String(f.id), version: Number(f.version), monto, iva }, "beto");

test("pagar la boleta por su valor: no queda resto y el mes que viene se agenda con ese valor", async () => {
  const f = await boleta();
  const r = await PG.pagarPago(pedido(f, 80), caja, "ana", null, [], true);
  assert.ok(typeof r === "object" && r.resto === null && r.siguiente?.monto === 80);
  assert.deepEqual([f.monto, f.montoPagado], [80, 80]);
});

test("corregir lo pagado: cambia el pago, la cuenta y el del mes que viene; el resto que sobraba se va", async () => {
  const f = await boleta();
  // Se pagó menos sin decir que era el valor de la boleta: dejó un resto.
  await PG.pagarPago(pedido(f, 80), caja, "ana");
  const r = await corregir(f, 91.5);
  assert.ok(typeof r === "object", String(r));
  assert.deepEqual([f.estado, f.monto, f.montoPagado, f.pagadoDia, f.pagadoPor], ["pagado", 91.5, 91.5, SABADO, "ana"]);
  // El saldo de la cuenta baja una sola vez, por el valor corregido.
  assert.deepEqual(vivos(), [[-91.5, "Luz", "c1", "marca-uno"]]);
  assert.equal(String(mov.filas[0].fecha), String(mov.filas[1].fecha));
  assert.equal(pago.filas.find((x) => x.grupo === "r-marca-uno")?.estado, "anulado");
  const sig = pago.filas.find((x) => x.grupo === "m-marca-uno") as Fila;
  assert.deepEqual([sig.estado, sig.monto], ["pendiente", 91.5]);
  // Otra vez, y después deshacer: no queda nada saliendo de la cuenta.
  assert.ok(typeof (await corregir(f, 95)) === "object");
  assert.deepEqual(vivos(), [[-95, "Luz", "c1", "marca-uno"]]);
  assert.equal(sig.monto, 95);
  assert.ok(typeof (await PG.deshacerPago(String(f.id), Number(f.version), "ana", "prueba")) === "object");
  assert.deepEqual(vivos(), []);
});

test("corregir: el del mes que viene que ya se cambió a mano no se toca", async () => {
  const f = await boleta();
  await PG.pagarPago(pedido(f, 100), caja, "ana");
  const sig = pago.filas.find((x) => x.grupo === "m-marca-uno") as Fila;
  sig.monto = 130;
  assert.ok(typeof (await corregir(f, 90)) === "object");
  assert.equal(sig.monto, 130);
});

test("corregir: el IVA queda como estaba, se puede cambiar, y no puede ser más que lo pagado", async () => {
  const f = await boleta({ repetir: false });
  await PG.pagarPago({ ...(pedido(f, 121) as object), iva: 21 } as never, caja, "ana", null, [], true);
  assert.ok(typeof (await corregir(f, 130)) === "object");
  assert.equal(mov.filas.at(-1)?.iva, 21);
  assert.match(String(await corregir(f, 20)), /IVA/);
  assert.deepEqual(vivos().map((m) => m[0]), [-130], "si no se pudo, no cambió nada");
  assert.ok(typeof (await corregir(f, 242, 42)) === "object");
  assert.equal(mov.filas.at(-1)?.iva, 42);
});

test("corregir: sin cuenta cambia solo el pago; lo que no se puede, lo dice", async () => {
  const f = await boleta({ repetir: false });
  assert.match(String(await corregir(f, 90)), /no figura pagado/);
  await PG.pagarPago({ ...(pedido(f, 100) as object), cuentaId: null } as never, null, "ana", null, [], true);
  assert.match(String(await corregir({ ...f, version: 1 }, 90)), /lo cambió otro/);
  assert.match(String(await corregir(f, 100)), /ya es/);
  assert.ok(typeof (await corregir(f, 90)) === "object");
  assert.deepEqual([f.montoPagado, mov.filas.length], [90, 0]);
  // Un sueldo se corrige en Sueldos; un pago a proveedor, con Deshacer.
  await PG.pagarPago(pedido(de("uno"), 100, "marca-sueldo"), caja, "ana", null, [], true);
  assert.match(String(await corregir(de("uno"), 90)), /Sueldos/);
  await pago.create({ data: { grupo: "pg-prv", sucursal: "tsl", proveedor: "Prov", concepto: "", monto: 100, vence: SABADO, avisar: 3, tipo: "pago-proveedor", rubro: "", creadoPor: "ana" } });
  const pv = pago.filas.find((x) => x.grupo === "pg-prv") as Fila;
  await PG.pagarPago(pedido(pv, 100, "marca-prv"), caja, "ana");
  assert.match(String(await corregir(pv, 90)), /Deshacer/);
});

test("corregir: si su movimiento ya se anuló en la cuenta, o fue con varios eCheq, no lo toca", async () => {
  const f = await boleta({ repetir: false });
  await PG.pagarPago(pedido(f, 100), caja, "ana", null, [], true);
  mov.filas[0].anuladoEn = new Date();
  assert.match(String(await corregir(f, 90)), /se anuló/);
  await pago.create({ data: { grupo: "pg-dos", sucursal: "tsl", proveedor: "La Luz", concepto: "", monto: 100, vence: SABADO, avisar: 3, tipo: "gasto", rubro: "Luz", creadoPor: "ana" } });
  const g = pago.filas.find((x) => x.grupo === "pg-dos") as Fila;
  const partes = [{ monto: 50, cobro: null, detalle: "" }, { monto: 50, cobro: null, detalle: "" }];
  await PG.pagarPago({ ...(pedido(g, 100, "marca-dos") as object), partes } as never, caja, "ana");
  assert.match(String(await corregir(g, 90)), /varios eCheq/);
});

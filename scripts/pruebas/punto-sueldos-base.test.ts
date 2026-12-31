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
      if (op === "contains") return String(a).toLowerCase().includes(String(x).toLowerCase());
      if (op === "mode") return true;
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
  { cuota: 1, cuotas: 1, proveedorId: null, forma: "", nroCheque: "", repetir: false, nota: "", estado: "pendiente", version: 1, pagadoDia: null, pagadoPor: null, montoPagado: null, moneda: "ARS", pesos: null, cuentaId: null, marcaPago: null, facturas: [], anuladoPor: null, motivo: null },
  (f) => `${f.grupo}/${f.cuota}`,
);
const mov = tabla({ anuladoEn: null, eliminadoEn: null, rubro: "", detalle: "" }, (f) => String(f.idLocal));
const adj = tabla({}, (f) => String(f.grupo));
const conf = tabla({}, (f) => String(f.key));
const prisma = {
  puntoPago: pago, puntoMovimiento: mov, puntoMovimientoAdjunto: adj, setting: conf, $queryRaw: async () => [],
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
const AD = await import("../../src/lib/punto-adelantos.ts");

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
  assert.deepEqual(r.atrasado, { mes: "2026-12", vence: SABADO, modo: "semanal" });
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
  const r3 = await PG.cambiarPago(c, "ana");
  assert.ok(typeof r3 === "object" && r3.pago.nroCheque === "103" && r3.otros === 0);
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

// ---- V.0.12.157: los pagos en dólares. La cuenta es en pesos.
const RD = await import("../../src/lib/punto-pagos-reglas.ts");
const banco = { id: "c2", tipo: "banco", nombre: "BANCO", sucursal: "srl", activa: true } as never;
const agendarUsd = async (x: object = {}) => {
  const p = RD.limpiarPedidoPago({ idLocal: "deuda-usd-1", proveedor: "Importador", sucursal: "srl", monto: 1000, moneda: "USD", vence: SABADO, ...x });
  assert.ok(typeof p === "object", String(p));
  const r = await PG.cargarPagos(p, "ana");
  assert.ok(typeof r === "object", String(r));
  return pago.filas.find((f) => f.grupo === p.idLocal) as Fila;
};
const pagarUsd = (f: Fila, x: object, cta = banco, final = false) => {
  const p = RD.limpiarPedidoPagar({ id: f.id, version: f.version, idLocal: "pago-usd-1", cuentaId: "c2", dia: SABADO, ...x }, SABADO);
  assert.ok(typeof p === "object", String(p));
  return PG.pagarPago(p, p.cuentaId ? cta : null, "ana", null, [], final);
};

test("dólares: la deuda queda en dólares; la misma carga en pesos no es la misma", async () => {
  const f = await agendarUsd();
  assert.deepEqual([f.monto, f.moneda], [1000, "USD"]);
  const otra = RD.limpiarPedidoPago({ idLocal: "deuda-usd-1", proveedor: "Importador", sucursal: "srl", monto: 1000, vence: SABADO });
  assert.match(String(await PG.cargarPagos(otra as never, "ana")), /otros datos/);
  const c = RD.limpiarCambioPago({ ...f, moneda: "ARS", monto: 1_500_000 });
  const r = await PG.cambiarPago(c as never, "ana");
  assert.ok(typeof r === "object" && r.pago.moneda === "ARS");
});

test("dólares: de la cuenta salen los pesos, y lo que falta queda en dólares", async () => {
  const f = await agendarUsd();
  const r = await pagarUsd(f, { monto: 400, pesos: 600_000 });
  assert.ok(typeof r === "object", String(r));
  assert.deepEqual([r.pago.montoPagado, r.pago.pesos, r.pago.moneda], [400, 600_000, "USD"]);
  assert.deepEqual([r.resto?.monto, r.resto?.moneda], [600, "USD"]);
  assert.match(String(r.resto?.nota), /de US\$ 1\.000,00 se pagaron US\$ 400,00/);
  assert.equal(mov.filas.length, 1);
  assert.equal(mov.filas[0].monto, -600_000);
  assert.match(String(mov.filas[0].detalle), /US\$ 400,00 a \$ 1\.500,00/);
  // Al deshacerlo no queda nada: ni el movimiento ni los pesos.
  const d = await PG.deshacerPago(String(f.id), Number(f.version), "ana", "prueba");
  assert.ok(typeof d === "object" && d.pesos === null && d.estado === "pendiente");
  assert.ok(mov.filas[0].anuladoEn);
});

test("dólares: sin decir cuántos pesos no se anota en la cuenta; con billetes, sin cuenta, sí se marca", async () => {
  const f = await agendarUsd();
  assert.match(String(await pagarUsd(f, { monto: 1000 })), /dólares/);
  assert.deepEqual([f.estado, mov.filas.length], ["pendiente", 0]);
  const r = await pagarUsd(f, { monto: 1000, cuentaId: null });
  assert.ok(typeof r === "object" && r.pago.estado === "pagado" && r.pago.pesos === null && r.resto === null);
  assert.equal(mov.filas.length, 0);
  // Pagado con pesos por alguien que no anota en las cuentas: queda a cuánto se tomó.
  const q = await agendarUsd({ idLocal: "deuda-usd-2" });
  const s = await pagarUsd(q, { monto: 1000, pesos: 1_500_000, cuentaId: null, idLocal: "pago-usd-2" });
  assert.ok(typeof s === "object" && s.pago.pesos === 1_500_000 && s.pago.cuentaId === null);
  assert.equal(mov.filas.length, 0);
  // Y uno en pesos no lleva cotización.
  const p = await agendarUsd({ idLocal: "deuda-ars-1", moneda: "ARS" });
  assert.match(String(await pagarUsd(p, { monto: 1000, pesos: 1_500_000, idLocal: "pago-ars-1" })), /es en pesos/);
});

test("dólares: con varios eCheq en pesos, cada uno sale por lo suyo", async () => {
  const f = await agendarUsd();
  const r = await pagarUsd(f, { monto: 1000, pesos: 1_500_000, partes: [{ monto: 900_000 }, { monto: 600_000 }] });
  assert.ok(typeof r === "object", String(r));
  assert.deepEqual(mov.filas.map((m) => m.monto), [-900_000, -600_000]);
  assert.match(String(mov.filas[1].detalle), /eCheq 2\/2.*US\$ 1\.000,00 a \$ 1\.500,00/);
  assert.deepEqual([r.pago.pesos, r.resto], [1_500_000, null]);
});

test("dólares: un gasto de todos los meses sigue en dólares, y se corrige con sus pesos", async () => {
  const f = await agendarUsd({ tipo: "gasto", rubro: "Alquiler", monto: 100, repetir: true });
  const r = await pagarUsd(f, { monto: 100, pesos: 150_000, iva: 20_000 }, banco, true);
  assert.ok(typeof r === "object", String(r));
  assert.deepEqual([r.siguiente?.monto, r.siguiente?.moneda], [100, "USD"]);
  const corr = (x: object) => PG.corregirPago(RD.limpiarCorreccion({ id: f.id, version: f.version, ...x }) as never, "ana");
  assert.match(String(await corr({ monto: 100, pesos: 150_000 })), /ya es/);
  // Los mismos dólares, tomados a otro valor.
  const c = await corr({ monto: 100, pesos: 152_000 });
  assert.ok(typeof c === "object", String(c));
  assert.deepEqual([c.pago.montoPagado, c.pago.pesos], [100, 152_000]);
  const vivo = mov.filas.filter((m) => !m.anuladoEn);
  assert.deepEqual(vivo.map((m) => [m.monto, m.iva]), [[-152_000, 20_000]]);
  assert.match(String(vivo[0].detalle), /US\$ 100,00 a \$ 1\.520,00/);
  assert.doesNotMatch(String(vivo[0].detalle), /1\.500,00/);
  // Si solo se corrigen los dólares, hay que decir los pesos.
  assert.match(String(await corr({ monto: 120 })), /pesos/);
});

// V.0.12.162 (Damián: "hacerlo en 4 cuotas o más y que sea semanal"): el total
// del mes repartido por semana, contra la misma base. Montos inventados.
const MES = { proveedor: "Gasto Inventado", sucursal: "tsl", monto: 80000, vence: "2027-01-30", tipo: "gasto", rubro: "Mantenimiento", forma: "efectivo", repetir: true };
const vivosDe = (grupo: unknown) => pago.filas.filter((f) => f.grupo === grupo && f.estado !== "anulado").sort((a, b) => String(a.vence).localeCompare(String(b.vence)));
const resumen = (l: Fila[]) => l.map((f) => `${f.vence} ${f.monto} ${f.cuota}/${f.cuotas}`);
const sumaDe = (l: Fila[]) => l.reduce((s, f) => s + Math.round((f.monto as number) * 100), 0) / 100;
const cambiarSem = async (f: Fila, x: object) => {
  const c = RD.limpiarCambioPago({ ...MES, id: f.id, version: f.version, avisar: 3, ...x });
  assert.ok(typeof c === "object", String(c));
  return PG.cambiarPago(c, "ana");
};
const semanal = async (x: object = {}) => {
  const p = RD.limpiarPedidoPago({ ...MES, idLocal: "por-semana", avisar: 3, vence: "2027-01-02", porSemana: true, ...x });
  assert.ok(typeof p === "object", String(p));
  await PG.cargarPagos(p, "ana");
  return vivosDe("por-semana");
};
let nroPago = 0;
const pagarSem = async (f: Fila) => {
  const r = await PG.pagarPago(pedido(f, f.monto as number, "marca-sem-" + ++nroPago), caja, "ana");
  assert.ok(typeof r === "object", String(r));
  return r;
};

test("por semana: uno mensual ya cargado se reparte en los sábados; al pagar el último sale el mes que viene, una sola vez", async () => {
  const p = RD.limpiarPedidoPago({ ...MES, idLocal: "mensual-uno", avisar: 3 });
  await PG.cargarPagos(p as never, "ana");
  const r = await cambiarSem(vivosDe("mensual-uno")[0], { vence: "2027-01-02", porSemana: true });
  assert.ok(typeof r === "object" && r.otros === 4, String(r));
  const enero = vivosDe("mensual-uno");
  assert.deepEqual(resumen(enero), ["02", "09", "16", "23", "30"].map((d, i) => `2027-01-${d} 16000 ${i + 1}/5`));
  // En desorden: el del 16 queda para después del último.
  for (const i of [0, 1, 3]) assert.equal((await pagarSem(enero[i])).siguiente, null);
  const u = await pagarSem(enero[4]);
  assert.equal(u.siguientes, 4);
  const febrero = u.siguiente?.grupo;
  assert.deepEqual(resumen(vivosDe(febrero)), ["06", "13", "20", "27"].map((d, i) => `2027-02-${d} 20000 ${i + 1}/4`));
  assert.equal((await pagarSem(enero[2])).siguiente, null, "febrero ya estaba");
  // Deshacer el último saca febrero; pagarlo de nuevo lo trae otra vez.
  await PG.deshacerPago(String(enero[4].id), Number(enero[4].version), "ana", "prueba");
  assert.equal(vivosDe(febrero).length, 0);
  assert.equal((await pagarSem(enero[4])).siguientes, 4);
  assert.equal(pago.filas.filter((f) => f.semanaMes === "2027-02" && f.estado !== "anulado").length, 4);
});

test("por semana: «solo este» no toca los demás; «este y los que siguen» reparte lo que falta", async () => {
  const l = await semanal();
  await pagarSem(l[0]);
  assert.ok(typeof (await cambiarSem(l[1], { vence: "2027-01-11", monto: 25000 })) === "object");
  assert.deepEqual(vivosDe("por-semana").map((f) => f.monto), [16000, 25000, 16000, 16000, 16000]);
  assert.ok(l.every((f) => f.semanaTotal === 80000 && f.repetir));
  assert.ok(typeof (await cambiarSem(l[1], { vence: "2027-01-15", monto: 106000, porSemana: true, siguen: true })) === "object");
  assert.deepEqual(resumen(vivosDe("por-semana")), ["2027-01-02 16000 1/4", "2027-01-15 30000 2/4", "2027-01-22 30000 3/4", "2027-01-29 30000 4/4"]);
  assert.match(String(await cambiarSem(l[1], { vence: "2027-01-15", monto: 10000, porSemana: true, siguen: true })), /ya hay/);
  // El mes que viene, con el día y el total nuevos.
  for (const f of vivosDe("por-semana").slice(1, 3)) await pagarSem(f);
  const r = await pagarSem(vivosDe("por-semana")[3]);
  assert.equal(r.siguiente?.vence, "2027-02-05");
  assert.equal(sumaDe(vivosDe(r.siguiente?.grupo)), 106000);
});

test("por semana: anular una sola no corta; «este y los que siguen» sí, y editar lo que quedó no lo revive", async () => {
  const l = await semanal();
  for (const f of l.slice(0, 4)) await pagarSem(f);
  const una = await PG.anularDelGrupo(String(l[4].id), Number(l[4].version), "ana", "esa no", false);
  assert.ok(typeof una === "object" && una.siguiente?.vence === "2027-02-06", String(una));
  const feb = vivosDe(una.siguiente.grupo);
  const corte = await PG.anularDelGrupo(String(feb[1].id), 1, "ana", "se terminó", true);
  assert.ok(typeof corte === "object" && corte.anulados === 3);
  assert.equal(vivosDe(feb[0].grupo).length, 1);
  assert.ok(typeof (await cambiarSem(feb[0], { vence: "2027-02-08", monto: 20000 })) === "object");
  assert.equal((await pagarSem(feb[0])).siguiente, null);
  assert.equal(pago.filas.filter((f) => f.semanaMes === "2027-03").length, 0);
});

test("por semana: volver a «todos los meses» deja uno solo, y las cuotas comunes no se mezclan", async () => {
  const l = await semanal();
  const r = await cambiarSem(l[0], { vence: "2027-01-02", siguen: true });
  assert.ok(typeof r === "object" && r.pago.semana === null && r.otros === 4);
  assert.equal(vivosDe("por-semana").length, 1);
  const s = await pagarSem(l[0]);
  assert.deepEqual([s.siguiente?.vence, s.siguiente?.monto, s.siguientes], ["2027-02-02", 80000, 0]);
  await PG.cargarPagos(RD.limpiarPedidoPago({ ...MES, idLocal: "cuatro-cuotas", repetir: false, cuotas: 4, cada: 7 }) as never, "ana");
  assert.match(String(await cambiarSem(vivosDe("cuatro-cuotas")[0], { porSemana: true })), /cuota de otra carga/);
});

// V.0.12.174: editar o eliminar una cuota y las que faltan.
const CUO = { ...MES, rubro: "Sueldos", forma: "", repetir: false, monto: 600.04, vence: "2027-06-30" };
const enCuotas = async (x: object = {}) => {
  const p = RD.limpiarPedidoPago({ ...CUO, idLocal: "en-cuotas", avisar: 3, cuotas: 6, cada: 30, ...x });
  assert.ok(typeof p === "object", String(p));
  await PG.cargarPagos(p, "ana");
  return pago.filas.filter((f) => f.grupo === "en-cuotas");
};
const cambiarCuo = async (f: Fila, x: object, puede?: (p: { rubro: string }) => boolean) => {
  const c = RD.limpiarCambioPago({ ...CUO, id: f.id, version: f.version, avisar: 3, monto: f.monto, vence: f.vence, ...x });
  assert.ok(typeof c === "object", String(c));
  return PG.cambiarPago(c, "ana", puede);
};

test("cuotas: «esta y las que faltan» les pone el rubro y una por mes, sin tocar lo pagado, lo eliminado ni los montos", async () => {
  const l = await enCuotas();
  await pagarSem(l[3]);
  await PG.anularPago(String(l[1].id), 1, "ana", "esa no");
  const pagada = { ...l[3] }, eliminada = { ...l[1] };
  // Primero sola, como hizo Daniel; después, con las que faltan.
  assert.ok(typeof (await cambiarCuo(l[0], { rubro: "Aguinaldo", vence: "2027-01-01" })) === "object");
  assert.deepEqual(l.map((f) => f.rubro), ["Aguinaldo", ...Array(5).fill("Sueldos")]);
  const r = await cambiarCuo(l[0], { rubro: "Aguinaldo", vence: "2027-01-01", siguen: true, fechas: "mes" });
  assert.ok(typeof r === "object" && r.otros === 3, String(r));
  assert.deepEqual([l[0], l[2], l[4], l[5]].map((f) => `${f.cuota} ${f.vence} ${f.rubro} ${f.monto}`),
    ["1 2027-01-01 Aguinaldo 100", "3 2027-02-01 Aguinaldo 100", "5 2027-03-01 Aguinaldo 100", "6 2027-04-01 Aguinaldo 100.04"]);
  assert.deepEqual(l[3], pagada);
  assert.deepEqual(l[1], eliminada);
  assert.deepEqual(l.map((f) => f.cuotas), Array(6).fill(6));
});

test("cuotas: desde una del medio no toca las de antes; con la versión vieja o sin permiso no cambia ninguna", async () => {
  const l = await enCuotas(), foto = () => l.map((f) => ({ ...f }));
  const vieja = foto();
  assert.match(String(await cambiarCuo({ ...l[2], version: 9 }, { rubro: "Aguinaldo", siguen: true })), /lo cambió otro/);
  assert.match(String(await cambiarCuo(l[2], { rubro: "Varios", siguen: true }, () => false)), /Gerencia/);
  l.forEach((f, i) => Object.assign(f, vieja[i])); // la base de mentira no vuelve atrás sola
  const r = await cambiarCuo(l[2], { rubro: "Aguinaldo", monto: 200, siguen: true, fechas: "dias", cada: 7 });
  assert.ok(typeof r === "object" && r.otros === 3);
  assert.deepEqual(l.slice(0, 2), vieja.slice(0, 2));
  assert.deepEqual(l.slice(2).map((f) => [f.vence, f.monto]), [["2027-08-29", 200], ["2027-09-05", 200], ["2027-09-12", 200], ["2027-09-19", 200]]);
});

test("cuotas: eliminar esta y las que faltan deja las de antes y lo pagado", async () => {
  const l = await enCuotas();
  await pagarSem(l[4]);
  assert.match(String(await PG.anularDelGrupo(String(l[2].id), 1, "ana", "no va", true, () => false)), /Gerencia/);
  l.forEach((f, i) => { if (i !== 4) Object.assign(f, { estado: "pendiente", version: 1, motivo: null }); });
  const r = await PG.anularDelGrupo(String(l[2].id), 1, "ana", "no va", true);
  assert.ok(typeof r === "object" && r.anulados === 3 && r.siguiente === null, String(r));
  assert.deepEqual(l.map((f) => f.estado), ["pendiente", "pendiente", "anulado", "anulado", "pagado", "anulado"]);
  assert.equal(l[5].motivo, "no va");
});

// V.0.12.174. Damián, 29/12/2026: "lo de gastos del negocio y personales solo en
// gerencia".
test("el que no tiene Cuentas y gastos recibe solo los pagos a proveedores", () => {
  const luz = { tipo: "gasto", rubro: "Luz" } as const, sueldo = { tipo: "gasto", rubro: "Sueldos" } as const;
  const casa = { tipo: "personal", rubro: "" } as const, prv = { tipo: "pago-proveedor", rubro: "" } as const;
  const ve = (permisos: string[] | null) => [prv, luz, sueldo, casa].map((p) => !PG.ocultoPara(permisos, p));
  assert.deepEqual(ve(["pagos", "proveedores"]), [true, false, false, false]);
  assert.deepEqual(ve(["pagos", "proveedores", "cuentas"]), [true, true, true, true]);
  assert.deepEqual(ve(null), [true, true, true, true]);
});

// V.0.12.205. Damián, 31/12/2026, por un retiro que decía «ADELANTO» y el nombre:
// "debería descontarse de lo que cobró hoy y tiene que avisar eso".
const adelanto = (detalle: string, monto: number, x: object = {}) =>
  mov.create({ data: { idLocal: "ret" + mov.filas.length, grupo: "ret" + mov.filas.length, fecha: new Date("2026-12-23T19:00:00Z"), sucursal: "tsl", cuentaId: "c1", tipo: "retiro", monto: -monto, detalle, ...x } });
const pendientes = async () => AD.leerAdelantos("tsl", await SU.leerPersonas(), HOY);
const elegir = async (ids: string[], sueldo: number) => {
  const r = await AD.elegirAdelantos(ids, sueldo, "tsl", await SU.leerPersonas(), HOY);
  assert.ok(typeof r !== "string", String(r));
  return r;
};
const pagarCon = async (f: Fila, sueldo: number, ids: string[], marca = "marca-ade") => {
  const e = await elegir(ids, sueldo);
  return PG.pagarPago(pedido(f, e.neto, marca), e.neto ? caja : null, "ana", null, [], true, e.usados);
};

test("el adelanto se avisa, se descuenta al pagar y no se descuenta dos veces", async () => {
  const a = await adelanto("ADELANTO UNO", 20);
  assert.deepEqual((await pendientes()).map((x) => [x.id, x.saldo, x.de, x.dia]), [[a.id, 20, ["uno"], "2026-12-23"]]);
  const r = await pagarCon(de("uno"), 100, [String(a.id)]);
  assert.ok(typeof r !== "string", String(r));
  const f = de("uno"), m = mov.filas.find((x) => x.idLocal === "marca-ade") as Fila;
  assert.deepEqual([f.estado, f.monto, f.montoPagado], ["pagado", 100, 80]);
  assert.equal(m.monto, -80, "de la caja sale lo que se le dio");
  assert.match(String(m.detalle), /menos lo adelantado el 23\/12/);
  assert.deepEqual([mov.filas[0].tipo, mov.filas[0].rubro, mov.filas[0].monto], ["gasto", "Sueldos", -20], "el adelanto ya es parte del sueldo");
  assert.deepEqual(await pendientes(), [], "ni el adelanto ni el pago del sueldo vuelven a salir como pendientes");
  assert.match(String(await AD.elegirAdelantos([String(a.id)], 100, "tsl", await SU.leerPersonas(), HOY)), /ya se descontó/);
});

test("en la planilla el sueldo queda pagado entero, con el adelanto a la vista", async () => {
  const a = await adelanto("Adelanto uno", 20);
  await pagarCon(de("uno"), 100, [String(a.id)]);
  const { planilla } = await SU.leerPlanilla("tsl", "2026-12", HOY);
  const c = planilla.filas[0].celdas.find((x) => x && x.estado === "pagado") as { monto: number; adelantos: unknown[] };
  assert.equal(c.monto, 100);
  assert.deepEqual(c.adelantos, [{ dia: "2026-12-23", monto: 20 }]);
  assert.equal(planilla.pagado, 100);
});

test("V.0.12.209: antes de pagar, el sueldo que viene ya figura con el adelanto restado", async () => {
  await agregar("Persona Dos", 50, "dos");
  await adelanto("ADELANTO UNO", 20);
  const r = await SU.leerPlanilla("tsl", "2026-12", HOY);
  assert.equal(r.adelantos?.length, 1);
  const c = r.planilla.filas.find((f) => f.id === "uno")?.celdas.find((x) => x && x.estado === "pendiente") as { monto: number; adelantado: number };
  assert.deepEqual([c.monto, c.adelantado], [100, 20]);
  assert.equal((await SU.leerPlanilla("tsl", "2027-01", HOY)).planilla.adelantado, 0, "se resta una sola vez: del primero que viene");
  const l = await SU.conAdelantos(await PG.pendientesParaAviso(["tsl"]) as never[], HOY) as unknown as Fila[];
  const sab = l.filter((p) => p.vence === SABADO).map((p) => [p.proveedor, p.monto, p.porDescontar]);
  assert.deepEqual(sab, [["Persona Uno", 80, 20], ["Persona Dos", 50, undefined]]);
  assert.equal(de("uno").monto, 100, "en la base el sueldo queda entero");
});

test("deshacer el pago deja el adelanto como estaba, para descontarlo de nuevo", async () => {
  const a = await adelanto("ADELANTO UNO", 20);
  await pagarCon(de("uno"), 100, [String(a.id)]);
  const f = de("uno"), r = await PG.deshacerPago(String(f.id), Number(f.version), "ana", "Se marcó por error");
  assert.ok(typeof r !== "string", String(r));
  assert.deepEqual([de("uno").estado, de("uno").monto, de("uno").notas], ["pendiente", 100, []]);
  assert.deepEqual([mov.filas[0].tipo, mov.filas[0].rubro, mov.filas[0].anuladoEn], ["retiro", "", null]);
  assert.equal((await pendientes())[0].saldo, 20);
});

test("un adelanto más grande que el sueldo: no sale plata y lo que sobra queda para el próximo", async () => {
  const a = await adelanto("Adelanto Persona Uno", 130);
  const r = await pagarCon(de("uno"), 100, [String(a.id)]);
  assert.ok(typeof r !== "string", String(r));
  assert.deepEqual([de("uno").estado, de("uno").monto, de("uno").montoPagado, de("uno").cuentaId], ["pagado", 100, 0, null]);
  assert.equal(mov.filas.length, 1, "no hay movimiento de la caja");
  assert.equal((await pendientes())[0].saldo, 30);
  const s = de("uno", "2027-01-02");
  await pagarCon(s, 100, [String(a.id)], "marca-dos");
  assert.equal(de("uno", "2027-01-02").montoPagado, 70);
  // Deshacer el segundo no suelta el movimiento: lo sigue usando el primero.
  await PG.deshacerPago(String(s.id), Number(de("uno", "2027-01-02").version), "ana", "prueba");
  assert.equal(mov.filas[0].tipo, "gasto");
  assert.equal((await pendientes())[0].saldo, 30);
});

test("dos pagos a la vez no descuentan el mismo adelanto", async () => {
  const a = await adelanto("ADELANTO UNO", 20);
  const e = await elegir([String(a.id)], 100);
  await PG.pagarPago(pedido(de("uno"), 80, "marca-a"), caja, "ana", null, [], true, e.usados);
  assert.match(String(await PG.pagarPago(pedido(de("uno", "2027-01-02"), 80, "marca-b"), caja, "ana", null, [], true, e.usados)), /lo descontó otro/);
});

test("lo de otra sucursal, lo anulado y un pago de la agenda no son adelantos por descontar", async () => {
  await adelanto("ADELANTO UNO", 20, { sucursal: "srl" });
  await adelanto("ADELANTO UNO", 20, { anuladoEn: new Date() });
  await adelanto("Casa · anticipo", 20, { idLocal: "de-agenda", grupo: "de-agenda" });
  pago.filas.push({ id: "px", grupo: "otro", cuota: 1, sucursal: "tsl", estado: "pagado", marcaPago: "de-agenda" });
  assert.deepEqual(await pendientes(), []);
});

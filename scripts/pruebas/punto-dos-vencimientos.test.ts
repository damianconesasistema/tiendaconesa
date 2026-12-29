import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  esServicio, limpiarCambioPago, limpiarPedidoPago, queCambia, quienesAviso, resumenAgenda, revisarExcelPagos, segundoDelMesQueViene, situacion, venceAhora,
} from "../../src/lib/punto-pagos-reglas.ts";

// V.0.12.170. Damián: "cuando un servicio tiene 1 o 2 vencimientos, ¿podés
// agregar los 2 para que sepas hasta cuándo podés pagar?".
const LUZ = { estado: "pendiente" as const, vence: "2027-01-10", vence2: "2027-01-20", avisar: 3, monto: 100, proveedor: "LUZ INVENTADA", sucursal: "tsl" };

test("hasta el primero es como siempre; pasado el primero avisa hasta el segundo, y recién ahí vence", () => {
  const s = (hoy: string) => situacion(LUZ, hoy);
  assert.deepEqual(["2027-01-01", "2027-01-08", "2027-01-10", "2027-01-11", "2027-01-19", "2027-01-20", "2027-01-21"].map(s),
    ["despues", "pronto", "hoy", "pronto", "pronto", "hoy", "vencido"]);
  assert.equal(situacion({ ...LUZ, vence2: "" }, "2027-01-11"), "vencido");
  assert.equal(venceAhora(LUZ, "2027-01-10"), "2027-01-10");
  assert.equal(venceAhora(LUZ, "2027-01-11"), "2027-01-20");
});

test("el aviso y las tarjetas no lo cuentan como vencido, y dicen la fecha que falta", () => {
  const r = resumenAgenda([LUZ], "2027-01-12");
  assert.equal(r.vencido.n, 0);
  assert.equal(r.pronto.n, 1);
  assert.equal(quienesAviso([LUZ], "2027-01-12").pronto.lista[0].vence, "2027-01-20");
});

const CARGA = { idLocal: "prueba-123", proveedor: "LUZ INVENTADA", sucursal: "tsl", monto: 100, vence: "2027-01-10", tipo: "gasto", rubro: "Luz" };
test("se carga en un gasto, y tiene que ser después del primero", () => {
  const con = (x: object) => limpiarPedidoPago({ ...CARGA, ...x });
  const ok = con({ vence2: "2027-01-20" });
  assert.ok(typeof ok !== "string"); assert.equal(ok.vence2, "2027-01-20");
  const sin = con({});
  assert.ok(typeof sin !== "string"); assert.equal(sin.vence2, "");
  assert.match(String(con({ vence2: "2027-01-10" })), /después del primero/);
  assert.match(String(con({ vence2: "2027-01-05" })), /después del primero/);
  assert.match(String(con({ vence2: "20/01" })), /2º vencimiento/);
  assert.match(String(con({ vence2: "2028-01-20" })), /fijate la fecha/);
  assert.match(String(con({ vence2: "2027-01-20", tipo: "pago-proveedor", rubro: "" })), /boletas de servicios/);
  assert.match(String(con({ vence2: "2027-01-20", cuotas: 3 })), /cuotas/);
  assert.match(String(con({ vence2: "2027-01-20", repetir: true, porSemana: true })), /semana/);
  const c = limpiarCambioPago({ ...CARGA, id: "abc", version: 1, vence2: "2027-01-25" });
  assert.ok(typeof c !== "string"); assert.equal(c.vence2, "2027-01-25");
});

// V.0.12.171. Damián: "eso sería en lo que es servicios de factura, así que no
// aplicaría a todos".
const SERVICIOS = ["Luz", "Gas", "Agua", "Internet y teléfono", "Celular", "Electricidad", "Cable", "Servicios", "GAS envasado"];
const OTROS = ["Alquiler", "Gastos bancarios", "Impuestos", "Sueldos", "Publicidad", "Matafuego", "Crédito financiero", "Obra social", "Tarjeta", "Varios", ""];
test("va solo en las boletas de servicios, del negocio o personales", () => {
  assert.deepEqual(SERVICIOS.filter((r) => !esServicio(r)), []);
  assert.deepEqual(OTROS.filter((r) => esServicio(r)), []);
  const con = (x: object) => limpiarPedidoPago({ ...CARGA, vence2: "2027-01-20", ...x });
  for (const rubro of ["Alquiler", "Impuestos"]) assert.match(String(con({ rubro })), /boletas de servicios/);
  assert.match(String(con({ tipo: "personal", rubro: "" })), /boletas de servicios/);
  assert.ok(typeof con({ tipo: "personal", rubro: "Gas" }) !== "string");
  assert.ok(typeof con({ rubro: "Alquiler", vence2: "" }) !== "string");
});

test("si se repite todos los meses, el del mes que viene lleva los dos", () => {
  assert.equal(segundoDelMesQueViene("2027-01-10", "2027-01-20"), "2027-02-20");
  assert.equal(segundoDelMesQueViene("2027-01-10", ""), "");
  assert.equal(segundoDelMesQueViene("2027-01-29", "2027-01-31"), "", "en febrero caerían el mismo día");
});

test("el Excel lo baja y lo sube; uno viejo, sin la columna, no lo borra", () => {
  const pago = {
    id: "p1", version: 2, grupo: "g", cuota: 1, cuotas: 1, proveedorId: null, concepto: "", moneda: "ARS", forma: "", nroCheque: "", tipo: "gasto", rubro: "Luz",
    repetir: false, semana: null, nota: "", creadoPor: "x", creadoEn: "", pagadoDia: null, pagadoPor: null, montoPagado: null, pesos: null, cuentaId: null, marcaPago: null,
    anuladoPor: null, motivo: null, facturas: [], ...LUZ,
  };
  const rev = (tit: string[], fila: unknown[]) => {
    const r = revisarExcelPagos([tit, fila], { pagos: [pago], rubros: ["Luz"], rubrosPersonales: [], avisar: 3, noPuede: () => null } as never);
    assert.ok(typeof r !== "string");
    return r;
  };
  const T = ["Vence", "2º vencimiento", "A quién", "Monto", "Código (no tocar)"];
  assert.equal(rev(T, ["10/01/2027", "20/01/2027", "LUZ INVENTADA", 100, "p1.2"]).iguales, 1);
  const x = rev(T, ["10/01/2027", "25/01/2027", "LUZ INVENTADA", 100, "p1.2"]).renglones[0];
  assert.deepEqual(x.cambios, [{ campo: "2º vencimiento", antes: "20/01/2027", ahora: "25/01/2027" }]);
  assert.equal(rev(T, ["10/01/2027", "", "LUZ INVENTADA", 100, "p1.2"]).renglones[0].datos!.vence2, "");
  assert.match(rev(T, ["10/01/2027", "cualquiera", "LUZ INVENTADA", 100, "p1.2"]).renglones[0].error!, /2º vencimiento/);
  assert.equal(rev(T.filter((t) => t[0] !== "2"), ["10/01/2027", "LUZ INVENTADA", 100, "p1.2"]).iguales, 1);
  assert.equal(queCambia(pago as never, { ...pago, vence2: "" } as never)[0].ahora, "");
});

const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\\\\/g, "\\");
test("la pantalla dice lo mismo que el servidor, y en palabras", () => {
  const m = /\/\* \[sitpg:ini\] \*\/([\s\S]*?)\/\* \[sitpg:fin\] \*\//.exec(fuente);
  assert.ok(m, "falta el bloque [sitpg]");
  const dias = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
  const p = new Function("pgDiasEntre", "pgDia", `${m[1]}; return { pgSituacion, pgSitPlano, pgVence, pgEsServicio };`)(dias, (d: string) => d) as {
    pgEsServicio: (r: string) => boolean; pgSituacion: (p: object, h: string) => string; pgSitPlano: (p: object, h: string) => string; pgVence: (p: object, h: string) => string;
  };
  for (let d = 1; d <= 28; d++) {
    const hoy = `2027-01-${String(d).padStart(2, "0")}`;
    assert.equal(p.pgSituacion(LUZ, hoy), situacion(LUZ, hoy), hoy);
    assert.equal(p.pgVence(LUZ, hoy), venceAhora(LUZ, hoy), hoy);
  }
  for (const r of [...SERVICIOS, ...OTROS]) assert.equal(p.pgEsServicio(r), esServicio(r), r);
  assert.deepEqual(["2027-01-09", "2027-01-10", "2027-01-15", "2027-01-19", "2027-01-20", "2027-01-22"].map((h) => p.pgSitPlano(LUZ, h)),
    ["En 1 día", "Vence hoy", "2º vencimiento en 5 días", "2º vencimiento en 1 día", "2º vencimiento hoy", "Vencido hace 2 días"]);
  assert.equal(p.pgSitPlano({ ...LUZ, vence2: "" }, "2027-01-11"), "Vencido hace 1 día");
});

test("se guarda con cada pago, y se copia en el resto y en el del mes que viene", () => {
  const lee = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");
  assert.match(lee("prisma/schema.prisma"), /vence2\s+String\s+@default\(""\)/);
  assert.match(lee("prisma/migrations/97_segundo_vencimiento/migration.sql"), /ADD COLUMN IF NOT EXISTS "vence2" TEXT NOT NULL DEFAULT ''/);
  const pagos = lee("src/lib/punto-pagos.ts");
  assert.match(pagos, /vence2: segundoDelMesQueViene\(antes\.vence, antes\.vence2\)/);
  assert.match(pagos, /vence2: antes\.vence2/);
  assert.match(pagos, /select: \{ estado: true, vence: true, vence2: true/);
});

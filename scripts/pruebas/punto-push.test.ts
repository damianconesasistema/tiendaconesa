// node --test scripts/pruebas/punto-push.test.ts
// El aviso de la mañana al celular (src/lib/punto-push.ts), el de verdad, con
// la base y el envío de mentira. Si algo falla justo a las 7, el aviso de ese
// día no se puede perder sin que nadie se entere. Datos inventados.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

type Sub = { id: string; endpoint: string; p256dh: string; auth: string; usuario: string };
const M = {
  dias: new Map<string, string>(),
  subs: [] as Sub[],
  rotas: 0,
  roto: "",
  mandados: [] as string[],
  temas: [] as string[],
  prisma: {
    setting: {
      findUnique: async (o: { where: { key: string } }) => {
        if (o.where.key === "punto.push.vapid") return { key: "v", value: '{"publica":"a","privada":"b"}' };
        const value = M.dias.get(o.where.key);
        return value === undefined ? null : { key: o.where.key, value };
      },
      create: async (o: { data: { key: string; value: string } }) => {
        if (M.dias.has(o.data.key)) throw new Error("ya está");
        M.dias.set(o.data.key, o.data.value);
      },
      updateMany: async (o: { where: { key: string; value: string | { lt: string } }; data: { value: string } }) => {
        const v = M.dias.get(o.where.key), w = o.where.value;
        if (v === undefined || !(typeof w === "string" ? v === w : v < w.lt)) return { count: 0 };
        M.dias.set(o.where.key, o.data.value);
        return { count: 1 };
      },
    },
    puntoPushSuscripcion: {
      findMany: async () => {
        if (M.rotas-- > 0) throw new Error("se cortó la base");
        return M.subs;
      },
      update: async () => ({}),
    },
  },
  pendientes: async () => [{ grupo: "pg-de-prueba" }],
  yo: async (usuario: string) => {
    if (usuario === M.roto) throw new Error("se cortó la base");
    return { usuario, permisos: null, sucursales: null, empleados: "gerencia" };
  },
  cumples: async () => [{}],
  mandar: async (f: Sub, _texto: string, _claves: object, _sujeto: string, tema: string) => {
    M.mandados.push(f.endpoint);
    M.temas.push(tema);
    return { ok: true, status: 201, vencida: false, detalle: "" };
  },
};
(globalThis as unknown as { __M: typeof M }).__M = M;

const FALSOS: Record<string, string> = {
  "@/lib/db": "export const prisma = M.prisma;",
  "@/lib/actividad": "export const registrar = async () => {};",
  "@/lib/dominio": "export const PUNTO_URL = 'https://ejemplo.invalid';",
  "@/lib/punto-clientes": "export const cumplesDeClientes = async () => [];",
  "@/lib/punto-empleados": "export const cumplesPara = M.cumples;",
  "@/lib/punto-empleados-reglas": "export const avisoCumples = () => ({ titulo: 'Cumpleaños', cuerpo: '' });",
  "@/lib/punto-pagos": "export const ocultoPara = () => false; export const pendientesParaAviso = M.pendientes;",
  "@/lib/punto-pagos-reglas": "export const avisoPush = () => ({ titulo: 'Pagos', cuerpo: '' });",
  "@/lib/punto-permisos": "export const puedePunto = () => true;",
  "@/lib/punto-sueldos": "export const sueldosAlDia = async () => {}, conAdelantos = async (l) => l;",
  "@/lib/punto-yo": "export const yoDeUsuario = M.yo;",
  "@/lib/usuarios": "export const sigueActivo = async () => true;",
  "@/lib/web-push": "export const clavesVapidNuevas = () => ({}), limpiarSuscripcion = (x) => x, mandarPush = M.mandar;",
};
registerHooks({
  resolve: (q, ctx, sigue) =>
    FALSOS[q]
      ? { url: "data:text/javascript," + encodeURIComponent("const M = globalThis.__M;" + FALSOS[q]), shortCircuit: true }
      : q.startsWith("@/")
        ? { url: new URL("../../src/" + q.slice(2) + ".ts", import.meta.url).href, shortCircuit: true }
        : sigue(q, ctx),
});
const { avisosDelDia, avisosCumplesDelDia, avisosClientesDelDia, enCompu } = await import("../../src/lib/punto-push.ts");

const A_LAS_7 = Date.parse("2026-12-14T10:05:00Z");
const sub = (usuario: string): Sub => ({ id: usuario, endpoint: "cel-" + usuario, p256dh: "", auth: "", usuario });
const limpiar = (...usuarios: string[]) => {
  M.dias.clear();
  M.subs = usuarios.map(sub);
  M.rotas = 0;
  M.roto = "";
  M.mandados = [];
  M.temas = [];
};

test("sale una vez por día, desde las 7", async () => {
  limpiar("ana");
  assert.equal(await avisosDelDia(Date.parse("2026-12-14T09:55:00Z")), null);
  assert.deepEqual(await avisosDelDia(A_LAS_7), { celulares: 1, enviados: 1, fallados: 0 });
  assert.equal(await avisosDelDia(A_LAS_7 + 6e5), null);
  assert.equal((await avisosDelDia(A_LAS_7 + 864e5))?.enviados, 1, "al otro día sale de nuevo");
});

test("si se corta antes de mandar, la vuelta que viene lo prueba otra vez", async () => {
  limpiar("ana");
  M.rotas = 1;
  await assert.rejects(avisosDelDia(A_LAS_7), /se cortó/);
  assert.deepEqual(await avisosDelDia(A_LAS_7 + 6e5), { celulares: 1, enviados: 1, fallados: 0 });
  assert.equal(await avisosDelDia(A_LAS_7 + 12e5), null);
});

test("si falla el de uno, los demás salen y ese queda contado", async () => {
  limpiar("ana", "beto", "caro");
  M.roto = "beto";
  assert.deepEqual(await avisosDelDia(A_LAS_7), { celulares: 3, enviados: 2, fallados: 1, motivo: "beto: se cortó la base" });
  assert.deepEqual(M.mandados, ["cel-ana", "cel-caro"]);
  assert.equal(await avisosDelDia(A_LAS_7 + 6e5), null, "no se repite a los que ya les llegó");
});

test("si no se pudo armar ninguno, no da el día por hecho", async () => {
  limpiar("beto");
  M.roto = "beto";
  await assert.rejects(avisosDelDia(A_LAS_7), /se cortó/);
  M.roto = "";
  assert.equal((await avisosDelDia(A_LAS_7 + 6e5))?.enviados, 1);
});

test("con dos procesos andando a la vez sale uno solo", async () => {
  limpiar("ana");
  const r = await Promise.all([avisosDelDia(A_LAS_7), avisosDelDia(A_LAS_7)]);
  assert.equal(r.filter(Boolean).length, 1);
  assert.deepEqual(M.mandados, ["cel-ana"]);
});

// Los tres salían con la misma etiqueta: con el celular apagado a las 7, al
// prenderlo llegaba solo el último y el de pagos se perdía.
test("cada aviso va con su etiqueta: uno no reemplaza al otro", async () => {
  limpiar("ana");
  for (const f of [avisosDelDia, avisosCumplesDelDia, avisosClientesDelDia]) assert.equal((await f(A_LAS_7))?.enviados, 1);
  assert.equal(M.temas.length, 3);
  assert.equal(new Set(M.temas).size, 3, M.temas.join());
  // Lo que acepta el servicio de avisos (RFC 8030): hasta 32, de base64url.
  for (const t of M.temas) assert.match(t, /^[A-Za-z0-9_-]{1,32}$/);
});

// V.0.12.176: en el Registro, si el aviso se prendió en una compu o en un celular.
test("distingue una compu de un celular", () => {
  assert.equal(enCompu("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/136.0 Safari/537.36"), true);
  assert.equal(enCompu("Mozilla/5.0 (Linux; Android 10; K) Chrome/136.0 Mobile Safari/537.36"), false);
  assert.equal(enCompu("Mozilla/5.0 (Linux; Android 14; SM-X200) Chrome/136.0 Safari/537.36"), false);
  assert.equal(enCompu("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1"), false);
  assert.equal(enCompu(""), false);
});

import { cookies } from "next/headers";
import { type AdminSession, firmarPara, inicioDeSesion } from "@/lib/admin-auth";
import { prisma } from "@/lib/db";
import {
  DURA_PASE_MS,
  PIDEN_PIN,
  type ResumenIntentos,
  frenoPin,
  leerPase,
  paseVale,
  resumenIntentos,
  textoPase,
} from "@/lib/punto-pin-reglas";
import { claveCorrecta, huella } from "@/lib/usuarios";

// El PIN para entrar a Gerencia (V.0.12.161; reglas en punto-pin-reglas.ts).
//
// El PIN se guarda como las contraseñas (la huella, AdminUser.pinGerencia).
// Al ponerlo bien, el navegador recibe un pase: una galleta firmada, de esa
// sesión y por 10 minutos, que la página renueva mientras se usa Gerencia y
// devuelve al salir. src/lib/punto-yo.ts la mira en cada pedido.

const COOKIE_PASE = "punto_pin";
const OPCIONES = {
  httpOnly: true,
  sameSite: "strict" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/sistema",
};
const DIA_MS = 24 * 60 * 60 * 1000;

const firma = (usuario: string, sesion: number, vence: number, guardado: string) =>
  firmarPara("pin-gerencia", [usuario, sesion, vence, guardado].join("|"));

async function pinDe(usuario: string): Promise<string | null> {
  if (!PIDEN_PIN.includes(usuario)) return null;
  return (await prisma.adminUser.findUnique({ where: { username: usuario }, select: { pinGerencia: true } }))?.pinGerencia ?? null;
}

/** null = a ese usuario no se le pide. Si no, si tiene el pase o no. */
export async function estadoPin(s: AdminSession): Promise<"abierta" | "cerrada" | null> {
  const guardado = await pinDe(s.username);
  if (!guardado) return null;
  const p = leerPase((await cookies()).get(COOKIE_PASE)?.value);
  const sesion = inicioDeSesion(s);
  return p && paseVale(p, sesion, Date.now(), firma(s.username, sesion, p.vence, guardado)) ? "abierta" : "cerrada";
}

async function darPase(s: AdminSession, guardado: string): Promise<void> {
  const sesion = inicioDeSesion(s), vence = Date.now() + DURA_PASE_MS;
  (await cookies()).set(COOKIE_PASE, textoPase(sesion, vence, firma(s.username, sesion, vence, guardado)), {
    ...OPCIONES,
    maxAge: DURA_PASE_MS / 1000,
  });
}

export async function cerrarPase(): Promise<void> {
  (await cookies()).set(COOKIE_PASE, "", { ...OPCIONES, maxAge: 0 });
}

/** Sigue adentro de Gerencia: otros 10 minutos. false = ya no tiene el pase. */
export async function renovarPase(s: AdminSession): Promise<boolean> {
  if ((await estadoPin(s)) !== "abierta") return false;
  const guardado = await pinDe(s.username);
  if (!guardado) return false;
  await darPase(s, guardado);
  return true;
}

export type Prueba =
  | { como: "bien" }
  | { como: "sin-pin" }
  /** fallas: cuántas lleva, con esta. hasta: si con esta quedó frenado. */
  | { como: "mal"; fallas: number; hasta: number }
  | { como: "frenado"; hasta: number };

/** Prueba el PIN. Se anota antes de mirarlo: si mandan muchos a la vez, cada
 *  uno ya cuenta a los otros y el freno anda igual. */
export async function probarPin(s: AdminSession, pin: unknown, sucursal: string): Promise<Prueba> {
  const guardado = await pinDe(s.username);
  if (!guardado) return { como: "sin-pin" };
  const usuario = s.username;
  const fila = await prisma.puntoPinIntento.create({ data: { usuario, resultado: "probando", sucursal }, select: { id: true, creadoEn: true } });
  const ahora = fila.creadoEn.getTime();
  const antes = (
    await prisma.puntoPinIntento.findMany({
      where: { usuario, id: { not: fila.id }, creadoEn: { gte: new Date(ahora - DIA_MS), lte: fila.creadoEn } },
      select: { resultado: true, creadoEn: true },
    })
  ).map((i) => ({ resultado: i.resultado, t: i.creadoEn.getTime() }));
  const anotar = (resultado: string) => prisma.puntoPinIntento.update({ where: { id: fila.id }, data: { resultado } });
  const f = frenoPin(antes, ahora);
  if (f.frenado) {
    await anotar("frenado");
    return { como: "frenado", hasta: f.hasta };
  }
  if (typeof pin !== "string" || !/^[0-9]{4}$/.test(pin) || !claveCorrecta(pin, guardado)) {
    await anotar("mal");
    const g = frenoPin([...antes, { resultado: "mal", t: ahora }], ahora);
    return { como: "mal", fallas: g.fallas, hasta: g.hasta };
  }
  await anotar("bien");
  await darPase(s, guardado);
  return { como: "bien" };
}

/** Abrieron la ventana del PIN y la cerraron sin ponerlo. Una cada 5 minutos,
 *  así abrir y cerrar varias veces no llena la lista. */
export async function anotarQueCerro(usuario: string, sucursal: string): Promise<void> {
  if (!(await pinDe(usuario))) return;
  const reciente = await prisma.puntoPinIntento.findFirst({
    where: { usuario, resultado: "cerro", creadoEn: { gte: new Date(Date.now() - 5 * 60_000) } },
    select: { id: true },
  });
  if (!reciente) await prisma.puntoPinIntento.create({ data: { usuario, resultado: "cerro", sucursal } });
}

/** pin null = sacarlo. El freno arranca de cero y los pases de antes no valen. */
export async function guardarPinDe(id: string, usuario: string, pin: string | null): Promise<void> {
  await prisma.$transaction([
    prisma.adminUser.update({ where: { id }, data: { pinGerencia: pin ? huella(pin) : null } }),
    prisma.puntoPinIntento.create({ data: { usuario, resultado: "cambio" } }),
  ]);
}

/** Lo que Damián todavía no vio, con el nombre de cada usuario. "hasta" es lo
 *  último que se le muestra: al tocar "Ya lo vi" no se tapa lo que entró
 *  después. */
export async function intentosSinVer(): Promise<{ intentos: (ResumenIntentos & { nombre: string })[]; hasta: string }> {
  const primero = await prisma.puntoPinIntento.findFirst({
    where: { vistoEn: null, resultado: { notIn: ["bien", "cambio"] } },
    orderBy: { creadoEn: "asc" },
    select: { creadoEn: true },
  });
  if (!primero) return { intentos: [], hasta: "" };
  const filas = await prisma.puntoPinIntento.findMany({
    where: { creadoEn: { gte: primero.creadoEn } },
    orderBy: { creadoEn: "asc" },
    take: 1000,
  });
  const r = resumenIntentos(
    filas.map((f) => ({ usuario: f.usuario, resultado: f.resultado, sucursal: f.sucursal, t: f.creadoEn.getTime(), visto: !!f.vistoEn })),
  );
  const nombres = await prisma.adminUser.findMany({ where: { username: { in: r.map((x) => x.usuario) } }, select: { username: true, nombre: true } });
  return {
    intentos: r.map((x) => ({ ...x, nombre: (nombres.find((n) => n.username === x.usuario)?.nombre ?? x.usuario).replace(/[<>]/g, "") })),
    hasta: filas[filas.length - 1].creadoEn.toISOString(),
  };
}

export async function marcarVistos(hasta: Date): Promise<void> {
  await prisma.puntoPinIntento.updateMany({ where: { vistoEn: null, creadoEn: { lte: hasta } }, data: { vistoEn: new Date() } });
}

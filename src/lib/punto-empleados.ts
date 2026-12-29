import { Prisma, type PuntoEmpleado, type PuntoEmpleadoNovedad } from "@prisma/client";
import { prisma } from "@/lib/db";
import {
  type Cumple,
  type Empleado,
  type EmpleadoVisto,
  type FichaPedida,
  NO_ESTA_FICHA,
  NO_ESTA_NOVEDAD,
  type Novedad,
  type NovedadPedida,
  type NovedadVista,
  type Quien,
  SANCIONES,
  type Sancion,
  type TipoNovedad,
  type Totales,
  type ParaRevisar,
  avisoRepetida,
  cumplesDe,
  empleadoPara,
  leerHorario,
  novedadPara,
  paraRevisar,
  problemaAnotar,
  problemaAnular,
  totalesDe,
  veFicha,
  yaGuardado,
} from "@/lib/punto-empleados-reglas";

// El fichero de empleados en la base (migración 79). Quién ve qué y qué es
// válido está en src/lib/punto-empleados-reglas.ts; el diseño, en
// docs/superpowers/specs/2026-12-14-empleados-design.md.
// - Todo lo que sale de acá para la pantalla ya está recortado para el que
//   mira (empleadoPara, novedadPara): la dirección no tiene que acordarse.
// - Lo que no se puede vuelve como texto. Nada se borra.

const ID = /^[A-Za-z0-9_-]{1,40}$/;
const iso = (d: Date | null) => (d ? d.toISOString() : null);
type Archivo = { tipo: string; nombre: string };

function empleadoDe(f: PuntoEmpleado): Empleado {
  return {
    id: f.id,
    version: f.version,
    nombre: f.nombre,
    sucursal: f.sucursal,
    puesto: f.puesto,
    usuario: f.usuario,
    documento: f.documento,
    telefono: f.telefono,
    emergencia: f.emergencia,
    ingreso: f.ingreso,
    cumpleDia: f.cumpleDia,
    cumpleMes: f.cumpleMes,
    nacAnio: f.nacAnio,
    notas: f.notas,
    vacacionesDias: f.vacacionesDias,
    sueldo: f.sueldo,
    horario: leerHorario(f.horario),
    bajaEn: f.bajaEn,
    bajaMotivo: f.bajaMotivo,
    tallePantalon: f.tallePantalon,
    talleRemera: f.talleRemera,
    talleCalzado: f.talleCalzado,
    revisada: f.actualizadoEn.toISOString().slice(0, 10),
  };
}

function novedadDe(f: PuntoEmpleadoNovedad, archivo: Archivo | null = null): Novedad {
  return {
    id: f.id,
    empleadoId: f.empleadoId,
    tipo: f.tipo as TipoNovedad,
    desde: f.desde,
    hasta: f.hasta,
    horaDesde: f.horaDesde,
    horaHasta: f.horaHasta,
    minutos: f.minutos,
    dias: f.dias,
    justificada: f.justificada,
    sancion: SANCIONES.includes(f.sancion as Sancion) ? (f.sancion as Sancion) : null,
    nota: f.nota,
    archivo,
    creadoEn: f.creadoEn.toISOString(),
    usuario: f.usuario,
    nombre: f.nombre,
    anuladaEn: iso(f.anuladaEn),
    anuladaPor: f.anuladaPor,
    motivoAnula: f.motivoAnula,
  };
}

const elEmpleado = async (id: unknown): Promise<Empleado | null> => {
  if (typeof id !== "string" || !ID.test(id)) return null;
  const f = await prisma.puntoEmpleado.findUnique({ where: { id } });
  return f ? empleadoDe(f) : null;
};

/** Las que ve el que mira, ya recortadas. */
async function visibles(yo: Quien): Promise<EmpleadoVisto[]> {
  if (!yo.acceso) return [];
  const filas = await prisma.puntoEmpleado.findMany({
    where: yo.acceso === "gerencia" ? {} : { bajaEn: null, ...(yo.sucursales ? { OR: yo.sucursales.map((s) => ({ sucursal: { contains: s } })) } : {}) },
    orderBy: { nombre: "asc" },
  });
  return filas.map((f) => empleadoPara(yo, empleadoDe(f))).filter((e): e is EmpleadoVisto => !!e);
}

// ------------------------------------------------------------------ leer

export async function listarEmpleados(
  yo: Quien,
  anio: number,
  hoy: string,
): Promise<{ empleados: (EmpleadoVisto & { totales: Totales })[]; cumples: Cumple[]; revisar: ParaRevisar[] }> {
  const empleados = await visibles(yo);
  const novedades = empleados.length
    ? await prisma.puntoEmpleadoNovedad.findMany({
        where: {
          empleadoId: { in: empleados.map((e) => e.id) },
          desde: { gte: `${anio}-01-01`, lte: `${anio}-12-31` },
          anuladaEn: null,
          ...(yo.acceso === "gerencia" ? {} : { tipo: { not: "sancion" } }),
        },
        // Sin la nota: acá solo se cuentan.
        select: { empleadoId: true, tipo: true, desde: true, dias: true, minutos: true, justificada: true },
      })
    : [];
  const por = new Map<string, Parameters<typeof totalesDe>[1][number][]>();
  for (const { empleadoId, ...n } of novedades)
    por.set(empleadoId, [...(por.get(empleadoId) ?? []), { ...n, tipo: n.tipo as TipoNovedad, anuladaEn: null }]);
  return {
    empleados: empleados.map((e) => ({ ...e, totales: totalesDe(yo, por.get(e.id) ?? [], anio) })),
    cumples: cumplesDe(empleados, hoy, 30),
    // Solo Gerencia, que es la que edita las fichas (y la que trae la fecha).
    revisar: yo.acceso === "gerencia" ? paraRevisar(empleados, hoy) : [],
  };
}

export type NovedadEnFicha = NovedadVista & { puedeAnular: boolean };
export type FichaVista = { empleado: EmpleadoVisto; novedades: NovedadEnFicha[]; totales: Totales; anios: number[] };

export async function verFicha(yo: Quien, id: unknown, anio: number): Promise<FichaVista | string> {
  const e = await elEmpleado(id);
  const empleado = e && empleadoPara(yo, e);
  if (!e || !empleado) return NO_ESTA_FICHA;
  const todas = { empleadoId: e.id, ...(yo.acceso === "gerencia" ? {} : { tipo: { not: "sancion" } }) };
  const [filas, primera, ultima] = await Promise.all([
    prisma.puntoEmpleadoNovedad.findMany({
      where: { ...todas, desde: { gte: `${anio}-01-01`, lte: `${anio}-12-31` } },
      orderBy: [{ desde: "desc" }, { creadoEn: "desc" }],
    }),
    prisma.puntoEmpleadoNovedad.findFirst({ where: todas, orderBy: { desde: "asc" }, select: { desde: true } }),
    prisma.puntoEmpleadoNovedad.findFirst({ where: todas, orderBy: { desde: "desc" }, select: { desde: true } }),
  ]);
  const archivos =
    yo.acceso === "gerencia" && filas.length
      ? await prisma.puntoEmpleadoArchivo.findMany({
          where: { novedadId: { in: filas.map((f) => f.id) } },
          select: { novedadId: true, tipo: true, nombre: true },
        })
      : [];
  const adj = new Map(archivos.map((a) => [a.novedadId, { tipo: a.tipo, nombre: a.nombre }]));
  const novedades = filas.map((f) => novedadDe(f, adj.get(f.id) ?? null));
  // Los años para elegir: del primero que tiene algo hasta el último, y el que se mira.
  const anioDe = (x: { desde: string } | null) => (x ? Number(x.desde.slice(0, 4)) : anio);
  const desde = Math.min(anio, anioDe(primera)), hasta = Math.max(anio, anioDe(ultima));
  return {
    empleado,
    novedades: novedades.flatMap((n) => {
      const v = novedadPara(yo, n);
      return v ? [{ ...v, puedeAnular: !problemaAnular(yo, e, n) }] : [];
    }),
    totales: totalesDe(yo, novedades, anio),
    anios: Array.from({ length: Math.min(60, hasta - desde + 1) }, (_, i) => hasta - i),
  };
}

/** Los que cumplen de acá a tantos días, de los que ve el que mira. */
export const cumplesPara = async (yo: Quien, hoy: string, dias: number): Promise<Cumple[]> => cumplesDe(await visibles(yo), hoy, dias);

/** Los usuarios de Punto, para unir la ficha con el suyo y para elegir a quién
 *  se le paga un sueldo (solo Gerencia). */
export async function usuariosParaUnir(): Promise<{ usuario: string; nombre: string; sucursal: string | null }[]> {
  const l = await prisma.adminUser.findMany({ where: { activo: true }, orderBy: { nombre: "asc" }, select: { username: true, nombre: true, sucursal: true } });
  return l.map((u) => ({ usuario: u.username, nombre: u.nombre.replace(/[<>]/g, "") || u.username, sucursal: u.sucursal }));
}

/** El archivo de una novedad. Solo se llama para Gerencia. */
export async function archivoDeNovedad(id: string): Promise<{ tipo: string; nombre: string; datos: Uint8Array } | null> {
  return ID.test(id) ? prisma.puntoEmpleadoArchivo.findUnique({ where: { novedadId: id }, select: { tipo: true, nombre: true, datos: true } }) : null;
}

// ------------------------------------------------------------------ las fichas (solo Gerencia)

const USUARIO_TOMADO = "Ese usuario de Punto ya está unido a otra ficha.";
const CAMBIO = "Otra persona cambió esta ficha mientras la tenías abierta: volvé a abrirla y cargá el cambio de nuevo. No se guardó nada.";
const repetido = (e: unknown, campo: string) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && JSON.stringify(e.meta?.target ?? "").includes(campo);

function datosDe(f: FichaPedida) {
  const { idLocal, horario, ...p } = f;
  void idLocal;
  return { ...p, horario: horario as unknown as Prisma.InputJsonValue };
}

export async function crearFicha(p: FichaPedida, quien: string): Promise<{ empleado: Empleado; yaEstaba: boolean } | string> {
  const ya = async () => {
    const f = await prisma.puntoEmpleado.findUnique({ where: { idLocal: p.idLocal } });
    return f ? { empleado: empleadoDe(f), yaEstaba: true } : null;
  };
  const antes = await ya();
  if (antes) return antes;
  try {
    const f = await prisma.puntoEmpleado.create({ data: { idLocal: p.idLocal, ...datosDe(p), creadoPor: quien } });
    return { empleado: empleadoDe(f), yaEstaba: false };
  } catch (e) {
    if (repetido(e, "usuario")) return USUARIO_TOMADO;
    // El mismo pedido dos veces a la vez: vale el que entró.
    if (repetido(e, "idLocal")) return (await ya()) ?? CAMBIO;
    throw e;
  }
}

/** El cambio, solo si nadie tocó la ficha desde que se abrió. */
async function cambiarFichaSi(id: unknown, version: unknown, data: Prisma.PuntoEmpleadoUpdateManyMutationInput): Promise<Empleado | string> {
  if (typeof id !== "string" || !ID.test(id)) return NO_ESTA_FICHA;
  if (typeof version !== "number" || !Number.isInteger(version)) return CAMBIO;
  try {
    // actualizadoEn a mano: guardarla, aunque no cambie nada, la da por revisada.
    const r = await prisma.puntoEmpleado.updateMany({ where: { id, version }, data: { ...data, version: { increment: 1 }, actualizadoEn: new Date() } });
    const e = await elEmpleado(id);
    if (!e) return NO_ESTA_FICHA;
    return r.count || yaGuardado(e, version, data) ? e : CAMBIO;
  } catch (e) {
    if (repetido(e, "usuario")) return USUARIO_TOMADO;
    throw e;
  }
}

export const cambiarFicha = (id: unknown, version: unknown, p: FichaPedida) => cambiarFichaSi(id, version, datosDe(p));
export const darDeBaja = (id: unknown, version: unknown, b: { fecha: string; motivo: string }) =>
  cambiarFichaSi(id, version, { bajaEn: b.fecha, bajaMotivo: b.motivo });
export const reincorporar = (id: unknown, version: unknown) => cambiarFichaSi(id, version, { bajaEn: null, bajaMotivo: "" });

// ------------------------------------------------------------------ las novedades

/** La ficha, si la ve. Con su horario se revisa lo que se anota. */
export async function fichaParaAnotar(yo: Quien, id: unknown): Promise<Empleado | null> {
  const e = await elEmpleado(id);
  return e && veFicha(yo, e) ? e : null;
}

export type Adjunto = { tipo: string; nombre: string; datos: Buffer };
export type Anotada = { novedad: NovedadVista; yaEstaba: boolean };

/** Anota la novedad. {aviso}: ya hay una igual para esos días; con
 *  `confirmar` se guarda lo mismo. */
export async function anotarNovedad(
  yo: Quien,
  e: Empleado,
  p: NovedadPedida,
  nombre: string,
  archivo: Adjunto | null,
  confirmar: boolean,
): Promise<Anotada | { aviso: string } | string> {
  const no = problemaAnotar(yo, e, p.tipo);
  if (no) return no;
  const ya = async (): Promise<Anotada | string | null> => {
    const f = await prisma.puntoEmpleadoNovedad.findUnique({ where: { idLocal: p.idLocal } });
    if (!f) return null;
    const v = f.empleadoId === e.id && f.usuario === yo.usuario ? novedadPara(yo, novedadDe(f)) : null;
    return v ? { novedad: v, yaEstaba: true } : NO_ESTA_NOVEDAD;
  };
  const antes = await ya();
  if (antes) return antes;
  if (!confirmar) {
    // Por el cumpleaños alcanza con las del año; por los días, las que los pisan.
    const anio = p.desde.slice(0, 4);
    const otras = await prisma.puntoEmpleadoNovedad.findMany({
      where: {
        empleadoId: e.id,
        tipo: p.tipo,
        anuladaEn: null,
        ...(p.tipo === "cumple" ? { desde: { gte: `${anio}-01-01`, lte: `${anio}-12-31` } } : { desde: { lte: p.hasta }, hasta: { gte: p.desde } }),
      },
      take: 20,
    });
    const aviso = avisoRepetida(yo, p, otras.map((f) => novedadDe(f)));
    if (aviso) return { aviso };
  }
  try {
    const f = await prisma.$transaction(async (tx) => {
      const n = await tx.puntoEmpleadoNovedad.create({ data: { ...p, usuario: yo.usuario, nombre } });
      if (archivo) await tx.puntoEmpleadoArchivo.create({ data: { novedadId: n.id, ...archivo, usuario: yo.usuario } });
      return n;
    });
    const v = novedadPara(yo, novedadDe(f, archivo && { tipo: archivo.tipo, nombre: archivo.nombre }));
    return v ? { novedad: v, yaEstaba: false } : NO_ESTA_NOVEDAD;
  } catch (err) {
    if (repetido(err, "idLocal")) return (await ya()) ?? NO_ESTA_NOVEDAD;
    throw err;
  }
}

const laNovedad = async (id: unknown) => {
  const f = typeof id === "string" && ID.test(id) ? await prisma.puntoEmpleadoNovedad.findUnique({ where: { id } }) : null;
  return f ? { n: novedadDe(f), e: await elEmpleado(f.empleadoId) } : { n: null, e: null };
};

/** El certificado que llega después (solo Gerencia). No pisa uno que ya está. */
export async function adjuntarANovedad(id: unknown, a: Adjunto, quien: string): Promise<{ empleado: string; tipo: TipoNovedad } | string> {
  const { n, e } = await laNovedad(id);
  if (!n || !e) return NO_ESTA_NOVEDAD;
  if (n.anuladaEn) return "Esa novedad está anulada.";
  try {
    await prisma.puntoEmpleadoArchivo.create({ data: { novedadId: n.id, ...a, usuario: quien } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")
      return "Esa novedad ya tiene un archivo: para cambiarlo, anulala y anotala de nuevo.";
    throw err;
  }
  return { empleado: e.nombre, tipo: n.tipo };
}

export async function anularNovedad(yo: Quien, id: unknown, motivo: string): Promise<{ empleado: string; tipo: TipoNovedad } | string> {
  const { n, e } = await laNovedad(id);
  const no = problemaAnular(yo, e, n);
  if (no || !n || !e) return no ?? NO_ESTA_NOVEDAD;
  if (!motivo) return "Poné por qué se anula.";
  const r = await prisma.puntoEmpleadoNovedad.updateMany({
    where: { id: n.id, anuladaEn: null },
    data: { anuladaEn: new Date(), anuladaPor: yo.usuario, motivoAnula: motivo },
  });
  return r.count ? { empleado: e.nombre, tipo: n.tipo } : "Esa novedad ya estaba anulada.";
}

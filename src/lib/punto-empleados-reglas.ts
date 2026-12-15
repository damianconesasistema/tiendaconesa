// Fichero de empleados (docs/superpowers/specs/2026-12-14-empleados-design.md).
// Lo pidió Daniel, 14/12/2026: "Hacer fichero de empleados", "que tenga fecha
// de cumpleaños con alertas", "Tener faltas / Salidas médicas / salidas de
// cumpleaños / Salidas por acto de colegio", "Tener horarios de ingreso y
// salida", "Tener sanciones". Damián eligió que los horarios los anote
// Gerencia y que también entren los encargados, y sumó las vacaciones y el
// sueldo, opcionales.
//
// Las reglas, sin base (la base está en src/lib/punto-empleados.ts):
// - Quién ve qué. Gerencia, todo. El encargado, la gente de sus sucursales:
//   anota faltas, tardanzas y salidas, y NO ve sanciones, ni el motivo ni el
//   certificado de una salida médica, ni lo personal de la ficha (tampoco el
//   sueldo). Las vacaciones las ve, pero las carga Gerencia. Lo que no
//   puede ver no sale del servidor: acá se arma un objeto nuevo con lo que sí,
//   en vez de borrar lo que no (un campo nuevo queda afuera hasta que alguien
//   decida mostrarlo).
// - Lo que un encargado no puede ver contesta igual que lo que no existe.
// - Nada se borra: las novedades se anulan y las fichas se dan de baja.
//
// Sin imports a propósito: lo cargan las pruebas con node solo.

// ------------------------------------------------------------------ tipos

/** "" = no entra (así arrancan todos). Va en AdminUser.empleados y no en los
 *  permisos de Punto: ahí null quiere decir "todo", y los que hoy tienen todo
 *  verían el fichero sin que nadie lo decida. */
export type Acceso = "" | "encargado" | "gerencia";
export type Quien = { usuario: string; acceso: Acceso; sucursales: readonly string[] | null };

/** ["09:00", "13:00"] */
export type Tramo = [string, string];
/** Siete días, de lunes a domingo. Sin tramos = franco (o sin cargar). */
export type Horario = Tramo[][];

export const TIPOS_NOVEDAD = ["falta", "tarde", "antes", "medica", "cumple", "colegio", "otra", "vacaciones", "sancion"] as const;
export type TipoNovedad = (typeof TIPOS_NOVEDAD)[number];
export const SANCIONES = ["llamado", "apercibimiento", "suspension"] as const;
export type Sancion = (typeof SANCIONES)[number];

export type Empleado = {
  id: string;
  version: number;
  nombre: string;
  /** Una o más, separadas por coma ("srl,cnc"), como en los usuarios. */
  sucursal: string;
  puesto: string;
  /** El usuario de Punto, si está unido. */
  usuario: string | null;
  documento: string;
  telefono: string;
  emergencia: string;
  ingreso: string | null;
  cumpleDia: number | null;
  cumpleMes: number | null;
  nacAnio: number | null;
  notas: string;
  /** Cuántos le tocan por año, si se cargó. */
  vacacionesDias: number | null;
  /** Un dato de la ficha, si se cargó: Punto no liquida nada con esto. */
  sueldo: number | null;
  horario: Horario;
  bajaEn: string | null;
  bajaMotivo: string;
  /** V.0.12.107: los talles, para la indumentaria que se renueva en su
   *  cumpleaños. Texto corto, como se diga ("42", "XL", "40/41"). */
  tallePantalon: string;
  talleRemera: string;
  talleCalzado: string;
  /** La última vez que se guardó la ficha (aaaa-mm-dd). Al año, se pide
   *  revisarla (paraRevisar). */
  revisada: string | null;
};
type Reservado =
  | "version"
  | "usuario"
  | "documento"
  | "telefono"
  | "emergencia"
  | "ingreso"
  | "nacAnio"
  | "notas"
  | "vacacionesDias"
  | "sueldo"
  | "bajaEn"
  | "bajaMotivo"
  | "revisada";
/** propia: es la ficha del que mira (el encargado no se anota a sí mismo). */
export type EmpleadoVisto = Omit<Empleado, Reservado> & Partial<Pick<Empleado, Reservado>> & { propia: boolean };

export type Novedad = {
  id: string;
  empleadoId: string;
  tipo: TipoNovedad;
  desde: string;
  hasta: string;
  /** Tardanza: a la que llegó. Se fue antes: a la que se fue. Salida: desde. */
  horaDesde: string | null;
  horaHasta: string | null;
  /** Minutos de tardanza, con el horario que tenía ese día. */
  minutos: number | null;
  /** Faltas y salidas de día entero: los días que le tocaba trabajar.
   *  Vacaciones: los corridos. Suspensión: los días. */
  dias: number | null;
  justificada: boolean | null;
  sancion: Sancion | null;
  nota: string;
  archivo: { tipo: string; nombre: string } | null;
  creadoEn: string;
  usuario: string;
  nombre: string;
  anuladaEn: string | null;
  anuladaPor: string | null;
  motivoAnula: string | null;
};
type NovedadReservado = "nota" | "archivo" | "motivoAnula";
export type NovedadVista = Omit<Novedad, NovedadReservado> & Partial<Pick<Novedad, NovedadReservado>>;

export type FichaPedida = Omit<Empleado, "id" | "version" | "bajaEn" | "bajaMotivo" | "revisada"> & { idLocal: string };
export type NovedadPedida = Pick<
  Novedad,
  "empleadoId" | "tipo" | "desde" | "hasta" | "horaDesde" | "horaHasta" | "minutos" | "dias" | "justificada" | "sancion" | "nota"
> & { idLocal: string };

export type Totales = { faltas: number; sinJustificar: number; tardanzas: number; minutosTarde: number; salidas: number; /** Días. */ vacaciones: number; sanciones?: number };
export type Cumple = {
  id: string;
  nombre: string;
  fecha: string;
  faltan: number;
  /** Cuántos cumple, si se sabe. */
  cumple: number | null;
  /** Solo los empleados: sus talles, para la indumentaria nueva (tallesTxt). */
  talles?: string;
};

// ------------------------------------------------------------------ acceso

const ORDEN: readonly Acceso[] = ["", "encargado", "gerencia"];
/** Lo que no se conoce es ninguno: ante la duda, no entra. */
export const leerAcceso = (x: unknown): Acceso => (x === "encargado" || x === "gerencia" ? x : "");
export const menorAcceso = (a: Acceso, b: Acceso): Acceso => (ORDEN.indexOf(a) <= ORDEN.indexOf(b) ? a : b);

export const SIN_ACCESO = "Tu usuario no tiene el fichero de empleados (se elige en Usuarios).";
export const NO_ESTA_FICHA = "Esa ficha no está: recargá la lista.";
export const NO_ESTA_NOVEDAD = "Esa novedad no está: recargá la ficha.";
const PROPIA = "En tu propia ficha no podés anotar ni anular: eso lo hace Gerencia.";

const esSuya = (yo: Quien, e: Pick<Empleado, "usuario">) => !!e.usuario && e.usuario === yo.usuario;

export function veFicha(yo: Quien, e: Pick<Empleado, "sucursal" | "bajaEn">): boolean {
  if (yo.acceso === "gerencia") return true;
  if (yo.acceso !== "encargado") return false;
  return !e.bajaEn && (!yo.sucursales || e.sucursal.split(",").some((s) => yo.sucursales?.includes(s)));
}

export function empleadoPara(yo: Quien, e: Empleado): EmpleadoVisto | null {
  if (!veFicha(yo, e)) return null;
  const propia = esSuya(yo, e);
  if (yo.acceso === "gerencia") return { ...e, propia };
  return {
    id: e.id,
    nombre: e.nombre,
    sucursal: e.sucursal,
    puesto: e.puesto,
    cumpleDia: e.cumpleDia,
    cumpleMes: e.cumpleMes,
    horario: e.horario,
    // La indumentaria la puede entregar el encargado: los talles los ve.
    tallePantalon: e.tallePantalon,
    talleRemera: e.talleRemera,
    talleCalzado: e.talleCalzado,
    propia,
  };
}

/** Si la ve, y lo que ve de ella. La ficha se mira aparte (veFicha). */
export function novedadPara(yo: Quien, n: Novedad): NovedadVista | null {
  if (yo.acceso === "gerencia") return { ...n };
  if (yo.acceso !== "encargado" || n.tipo === "sancion") return null;
  const v: NovedadVista = {
    id: n.id,
    empleadoId: n.empleadoId,
    tipo: n.tipo,
    desde: n.desde,
    hasta: n.hasta,
    horaDesde: n.horaDesde,
    horaHasta: n.horaHasta,
    minutos: n.minutos,
    dias: n.dias,
    justificada: n.justificada,
    sancion: null,
    creadoEn: n.creadoEn,
    usuario: n.usuario,
    nombre: n.nombre,
    anuladaEn: n.anuladaEn,
    anuladaPor: n.anuladaPor,
  };
  if (n.tipo !== "medica") {
    v.nota = n.nota;
    v.motivoAnula = n.motivoAnula;
  }
  return v;
}

export function problemaAnotar(yo: Quien, e: Pick<Empleado, "sucursal" | "bajaEn" | "usuario" | "nombre"> | null, tipo: TipoNovedad): string | null {
  if (!yo.acceso) return SIN_ACCESO;
  if (!e || !veFicha(yo, e)) return NO_ESTA_FICHA;
  if (yo.acceso !== "gerencia") {
    if (tipo === "sancion") return "Eso lo carga Gerencia.";
    if (tipo === "vacaciones") return "Las vacaciones las carga Gerencia.";
    if (esSuya(yo, e)) return PROPIA;
  }
  if (e.bajaEn) return `${e.nombre} figura de baja: para anotarle algo, primero hay que reincorporar su ficha.`;
  return null;
}

export function problemaAnular(yo: Quien, e: Pick<Empleado, "sucursal" | "bajaEn" | "usuario"> | null, n: Novedad | null): string | null {
  if (!yo.acceso) return SIN_ACCESO;
  if (!e || !n || !veFicha(yo, e) || !novedadPara(yo, n)) return NO_ESTA_NOVEDAD;
  if (yo.acceso !== "gerencia") {
    if (esSuya(yo, e)) return PROPIA;
    if (n.usuario !== yo.usuario) return "Solo podés anular lo que anotaste vos: pedíselo a Gerencia.";
  }
  if (n.anuladaEn) return "Esa novedad ya estaba anulada.";
  return null;
}

// ------------------------------------------------------------------ fechas y horas

const FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const DIA_MS = 86_400_000;
const enMs = (f: string) => Date.parse(f + "T00:00:00Z");
const sumar = (f: string, dias: number) => new Date(enMs(f) + dias * DIA_MS).toISOString().slice(0, 10);
const entre = (a: string, b: string) => Math.round((enMs(b) - enMs(a)) / DIA_MS);
/** Una fecha que existe (el 31 de febrero, no). */
export const fechaValida = (x: unknown): x is string => {
  if (typeof x !== "string" || !FECHA.test(x)) return false;
  const ms = enMs(x);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === x;
};
const horaValida = (x: unknown): x is string => typeof x === "string" && HORA.test(x);
const minutosDe = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
/** 0 = lunes … 6 = domingo. */
const diaSemana = (f: string) => (new Date(enMs(f)).getUTCDay() + 6) % 7;

export const DIAS_SEMANA = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"] as const;
export const horarioVacio = (): Horario => [[], [], [], [], [], [], []];
const sinHorario = (h: Horario) => !h.some((d) => d.length);

/** Cuánto tarde llegó, según el turno que estaba corriendo a esa hora. null =
 *  no se puede decir (franco, entre turnos, antes de entrar): se anota sin
 *  minutos. */
export function minutosTarde(h: Horario, fecha: string, hora: string): number | null {
  for (const [desde, hasta] of h[diaSemana(fecha)] ?? []) if (hora > desde && hora < hasta) return minutosDe(hora) - minutosDe(desde);
  return null;
}

/** Los días de ese rango que le tocaba trabajar. Sin horario cargado, los
 *  corridos. Nunca cero: si se anotó, algo faltó. */
export function diasDeFalta(h: Horario, desde: string, hasta: string): number {
  const n = entre(desde, hasta) + 1;
  if (sinHorario(h)) return n;
  let dias = 0;
  for (let i = 0; i < n; i++) if ((h[diaSemana(sumar(desde, i))] ?? []).length) dias++;
  return Math.max(1, dias);
}

// ------------------------------------------------------------------ totales y repetidas

const SALIDAS: readonly TipoNovedad[] = ["antes", "medica", "cumple", "colegio", "otra"];

/** Los números del año (por la fecha en que empieza cada una). */
export function totalesDe(
  yo: Quien,
  novedades: readonly Pick<Novedad, "tipo" | "desde" | "dias" | "minutos" | "justificada" | "anuladaEn">[],
  anio: number,
): Totales {
  const t: Totales = { faltas: 0, sinJustificar: 0, tardanzas: 0, minutosTarde: 0, salidas: 0, vacaciones: 0 };
  let sanciones = 0;
  for (const n of novedades) {
    if (n.anuladaEn || !n.desde.startsWith(anio + "-")) continue;
    if (n.tipo === "falta") {
      t.faltas += n.dias ?? 1;
      if (!n.justificada) t.sinJustificar += n.dias ?? 1;
    } else if (n.tipo === "tarde") {
      t.tardanzas++;
      t.minutosTarde += n.minutos ?? 0;
    } else if (n.tipo === "vacaciones") t.vacaciones += n.dias ?? 1;
    else if (SALIDAS.includes(n.tipo)) t.salidas++;
    else sanciones++;
  }
  if (yo.acceso === "gerencia") t.sanciones = sanciones;
  return t;
}

const UNA: Record<TipoNovedad, string> = {
  falta: "una falta",
  tarde: "una llegada tarde",
  antes: "una salida antes de hora",
  medica: "una salida médica",
  cumple: "una salida por cumpleaños",
  colegio: "una salida por acto de colegio",
  otra: "otra salida",
  vacaciones: "unas vacaciones",
  sancion: "una sanción",
};
export const corta = (f: string) => f.slice(8, 10) + "/" + f.slice(5, 7);

/** Si ya hay una igual para esos días (la pudo anotar otro). No impide: la
 *  pantalla pregunta y, si dicen que sí, se guarda. */
export function avisoRepetida(yo: Quien, p: NovedadPedida, otras: readonly Novedad[]): string | null {
  const vivas = otras.filter((n) => !n.anuladaEn && n.tipo === p.tipo && novedadPara(yo, n));
  if (p.tipo === "cumple") {
    const ya = vivas.find((n) => n.desde.slice(0, 4) === p.desde.slice(0, 4));
    return ya ? `Este año ya usó la salida por cumpleaños: el ${corta(ya.desde)}.` : null;
  }
  const ya = vivas.find((n) => n.desde <= p.hasta && n.hasta >= p.desde);
  if (!ya) return null;
  const cuando = ya.desde === ya.hasta ? `el ${corta(ya.desde)}` : `del ${corta(ya.desde)} al ${corta(ya.hasta)}`;
  return `Ya hay ${UNA[p.tipo]} ${cuando}${ya.nombre ? `, que anotó ${ya.nombre}` : ""}.`;
}

// ------------------------------------------------------------------ lo que manda la página

const SUCURSALES: readonly string[] = ["srl", "cnc", "tsl"];
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const MAX_DIAS = 366;
const MAX_VACACIONES = 60;
const texto = (x: unknown, max: number) =>
  typeof x === "string" ? x.replace(/[<>\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
/** Como texto, pero con los renglones (las notas de la ficha). */
const parrafo = (x: unknown, max: number) =>
  typeof x === "string"
    ? x.replace(/\r\n?/g, "\n").replace(/[<>\u0000-\u0009\u000b-\u001f]/g, " ").replace(/ {2,}/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max)
    : "";
const vacio = (x: unknown) => x === undefined || x === null || x === "";
const entero = (x: unknown): number => (typeof x === "number" ? x : typeof x === "string" && /^\d{1,4}$/.test(x.trim()) ? Number(x) : NaN);
const objeto = (x: unknown): Record<string, unknown> | null =>
  x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : null;

function limpiarHorario(x: unknown): Horario | string {
  if (vacio(x)) return horarioVacio();
  if (!Array.isArray(x) || x.length !== 7) return "No entendí el horario: recargá la página.";
  const h: Horario = [];
  for (let i = 0; i < 7; i++) {
    const dia = x[i] as unknown;
    if (!Array.isArray(dia) || dia.length > 2) return "No entendí el horario: recargá la página.";
    const tramos: Tramo[] = [];
    for (const t of dia as unknown[]) {
      if (!Array.isArray(t) || !horaValida(t[0]) || !horaValida(t[1])) return `El ${DIAS_SEMANA[i]}: completá la hora de entrada y la de salida.`;
      if (t[0] >= t[1]) return `El ${DIAS_SEMANA[i]}: la salida tiene que ser después de la entrada.`;
      tramos.push([t[0], t[1]]);
    }
    tramos.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    if (tramos.length === 2 && tramos[1][0] < tramos[0][1]) return `El ${DIAS_SEMANA[i]}: los dos turnos se pisan.`;
    h.push(tramos);
  }
  return h;
}

/** El horario como quedó en la base; si algo no cierra, vacío. */
export function leerHorario(x: unknown): Horario {
  const h = limpiarHorario(x);
  return typeof h === "string" ? horarioVacio() : h;
}

/** Día y mes, o nada; el año de nacimiento, si se sabe. También la de los
 *  clientes (src/lib/punto-clientes.ts). */
export type FechaCumple = { cumpleDia: number | null; cumpleMes: number | null; nacAnio: number | null };

export function leerCumple(dia: unknown, mes: unknown, anio: unknown): FechaCumple | string {
  if (vacio(dia) && vacio(mes) && vacio(anio)) return { cumpleDia: null, cumpleMes: null, nacAnio: null };
  const cumpleDia = entero(dia), cumpleMes = entero(mes);
  let nacAnio: number | null = null;
  if (!vacio(anio)) {
    nacAnio = entero(anio);
    if (!(nacAnio >= 1920 && nacAnio <= new Date().getUTCFullYear())) return "El año de nacimiento no parece bien: ponelo con cuatro números o dejalo vacío.";
  }
  // Sin el año vale el 29 de febrero: se prueba con uno bisiesto.
  const p2 = (n: number) => String(n).padStart(2, "0");
  if (!fechaValida(`${nacAnio ?? 2000}-${p2(cumpleMes)}-${p2(cumpleDia)}`)) return "El cumpleaños no es una fecha que exista: elegí el día y el mes.";
  return { cumpleDia, cumpleMes, nacAnio };
}

/** La ficha de un cliente para quien no tiene Clientes: en la venta no hace falta. */
export function sinCumple<T extends FechaCumple>(c: T): Omit<T, keyof FechaCumple> {
  const { cumpleDia, cumpleMes, nacAnio, ...resto } = c;
  void [cumpleDia, cumpleMes, nacAnio];
  return resto;
}

export function limpiarFicha(x: unknown): FichaPedida | string {
  const o = objeto(x);
  if (!o) return "No entendí la ficha: recargá la página.";
  if (typeof o.idLocal !== "string" || !ID.test(o.idLocal)) return "No entendí la ficha: recargá la página.";
  const nombre = texto(o.nombre, 80);
  if (nombre.length < 2) return "Poné el nombre y apellido.";
  // Llega la lista; de una página abierta de antes, una sola como texto. Esa
  // página no muestra las demás: al guardar un cambio las borraba sin avisar.
  if (typeof o.sucursal === "string" && o.sucursal && o.id) return "Hay una versión nueva de Punto: recargá la página y volvé a hacer el cambio.";
  const sucs: unknown[] = Array.isArray(o.sucursal) ? o.sucursal : typeof o.sucursal === "string" && o.sucursal ? o.sucursal.split(",") : [];
  if (!sucs.length || !sucs.every((s) => SUCURSALES.includes(s as string))) return "Elegí la sucursal: una o más.";

  const cumple = leerCumple(o.cumpleDia, o.cumpleMes, o.nacAnio);
  if (typeof cumple === "string") return cumple;
  let ingreso: string | null = null;
  if (!vacio(o.ingreso)) {
    if (!fechaValida(o.ingreso) || o.ingreso < "1950-01-01" || o.ingreso > "2100-12-31") return "La fecha de ingreso no está bien.";
    ingreso = o.ingreso;
  }
  let usuario: string | null = null;
  if (!vacio(o.usuario)) {
    if (typeof o.usuario !== "string" || !/^[^\s<>]{3,40}$/.test(o.usuario)) return "No entendí con qué usuario de Punto se une.";
    usuario = o.usuario;
  }
  let vacacionesDias: number | null = null;
  if (!vacio(o.vacacionesDias)) {
    vacacionesDias = entero(o.vacacionesDias);
    if (!(Number.isInteger(vacacionesDias) && vacacionesDias >= 0 && vacacionesDias <= MAX_VACACIONES))
      return `Los días de vacaciones van de 0 a ${MAX_VACACIONES}, o dejalo vacío.`;
  }
  let sueldo: number | null = null;
  if (!vacio(o.sueldo)) {
    if (typeof o.sueldo !== "number" || !(o.sueldo > 0 && o.sueldo < 1e10)) return "El sueldo no está bien: poné el importe o dejalo vacío.";
    sueldo = Math.round(o.sueldo * 100) / 100;
  }
  const horario = limpiarHorario(o.horario);
  if (typeof horario === "string") return horario;
  return {
    idLocal: o.idLocal,
    nombre,
    sucursal: SUCURSALES.filter((s) => sucs.includes(s)).join(","),
    puesto: texto(o.puesto, 60),
    usuario,
    documento: texto(o.documento, 20),
    telefono: texto(o.telefono, 40),
    emergencia: texto(o.emergencia, 120),
    ingreso,
    ...cumple,
    notas: parrafo(o.notas, 2000),
    tallePantalon: texto(o.tallePantalon, MAX_TALLE),
    talleRemera: texto(o.talleRemera, MAX_TALLE),
    talleCalzado: texto(o.talleCalzado, MAX_TALLE),
    vacacionesDias,
    sueldo,
    horario,
  };
}

/** Los que pueden durar varios días, y los que pueden llevar un rato. */
const VARIOS_DIAS: readonly TipoNovedad[] = ["falta", "medica", "otra", "vacaciones"];
const CON_HORAS: readonly TipoNovedad[] = ["medica", "cumple", "colegio", "otra"];

export function limpiarNovedad(x: unknown, hoy: string, horario: Horario): NovedadPedida | string {
  const o = objeto(x);
  if (!o || typeof o.idLocal !== "string" || !ID.test(o.idLocal) || typeof o.empleadoId !== "string" || !ID.test(o.empleadoId))
    return "No entendí qué anotar: recargá la página.";
  const tipo = TIPOS_NOVEDAD.find((t) => t === o.tipo);
  if (!tipo) return "Elegí qué pasó.";
  const desde = o.desde;
  if (!fechaValida(desde) || desde < "2000-01-01" || desde > sumar(hoy, MAX_DIAS)) return "Revisá la fecha.";
  let hasta = desde;
  if (tipo === "vacaciones" && vacio(o.hasta)) return "Poné hasta qué día son las vacaciones.";
  if (VARIOS_DIAS.includes(tipo) && !vacio(o.hasta)) {
    if (!fechaValida(o.hasta)) return "Revisá la fecha de «hasta».";
    if (o.hasta < desde) return "La fecha de «hasta» es antes que la de «desde».";
    if (entre(desde, o.hasta) > MAX_DIAS) return "Son más de un año: revisá las fechas.";
    if (tipo === "vacaciones" && entre(desde, o.hasta) >= MAX_VACACIONES) return `Son más de ${MAX_VACACIONES} días: revisá las fechas.`;
    hasta = o.hasta;
  }

  let horaDesde: string | null = null, horaHasta: string | null = null;
  if (tipo === "tarde" || tipo === "antes") {
    if (desde > hoy) return "Ese día todavía no llegó.";
    if (!horaValida(o.horaDesde)) return tipo === "tarde" ? "Poné a qué hora llegó." : "Poné a qué hora se fue.";
    horaDesde = o.horaDesde;
  } else if (CON_HORAS.includes(tipo) && desde === hasta && (!vacio(o.horaDesde) || !vacio(o.horaHasta))) {
    if (!horaValida(o.horaDesde)) return "Poné desde qué hora, o marcá el día entero.";
    horaDesde = o.horaDesde;
    if (!vacio(o.horaHasta)) {
      if (!horaValida(o.horaHasta)) return "Revisá la hora de «hasta».";
      if (o.horaHasta <= horaDesde) return "La hora de «hasta» es antes que la de «desde».";
      horaHasta = o.horaHasta;
    }
  }

  const nota = texto(o.nota, 500);
  let sancion: Sancion | null = null;
  let dias: number | null = VARIOS_DIAS.includes(tipo) && !horaDesde ? diasDeFalta(horario, desde, hasta) : null;
  // Las vacaciones se cuentan corridas, con los francos adentro.
  if (tipo === "vacaciones") dias = entre(desde, hasta) + 1;
  if (tipo === "otra" && !nota) return "Poné el motivo.";
  if (tipo === "sancion") {
    sancion = SANCIONES.find((s) => s === o.sancion) ?? null;
    if (!sancion) return "Elegí qué sanción es.";
    if (!nota) return "Poné el motivo.";
    if (sancion === "suspension") {
      dias = entero(o.dias);
      if (!(Number.isInteger(dias) && dias >= 1 && dias <= 90)) return "Poné cuántos días de suspensión.";
    }
  }
  return {
    idLocal: o.idLocal,
    empleadoId: o.empleadoId,
    tipo,
    desde,
    hasta,
    horaDesde,
    horaHasta,
    minutos: tipo === "tarde" && horaDesde ? minutosTarde(horario, desde, horaDesde) : null,
    dias,
    justificada: tipo === "falta" ? o.justificada === true : null,
    sancion,
    nota,
  };
}

export function limpiarBaja(x: unknown, hoy: string): { fecha: string; motivo: string } | string {
  const o = objeto(x);
  if (!o || !fechaValida(o.fecha) || o.fecha < "1950-01-01") return "Poné la fecha de la baja.";
  if (o.fecha > hoy) return "Esa fecha todavía no llegó: la baja se carga ese día.";
  return { fecha: o.fecha, motivo: texto(o.motivo, 200) };
}

export const limpiarMotivo = (x: unknown): string => texto(x, 200);

// ------------------------------------------------------------------ cumpleaños

/** Un empleado o un cliente (los de baja se le pasan ya sacados, o con bajaEn). */
type ConCumple = Partial<FechaCumple> & Partial<Talles> & { id: string; nombre: string; bajaEn?: string | null };

const MAX_TALLE = 10;
type Talles = Pick<Empleado, "tallePantalon" | "talleRemera" | "talleCalzado">;
/** "pantalón 42 · remera L · calzado 41", solo con los que están cargados. */
export function tallesTxt(e: Partial<Talles>): string {
  return ([["pantalón", e.tallePantalon], ["remera", e.talleRemera], ["calzado", e.talleCalzado]] as const)
    .filter(([, t]) => t)
    .map(([n, t]) => `${n} ${t}`)
    .join(" · ");
}
/** Es un empleado (los clientes no traen los talles). */
const esEmpleado = (e: ConCumple) => "tallePantalon" in e;

/** Al año de guardada, la ficha se pide revisar: si cambió algún dato. */
export const REVISAR_DIAS = 365;
export type ParaRevisar = { id: string; nombre: string; desde: string };
/** Las fichas (de los que siguen) que no se guardan hace un año o más, de la
 *  más vieja a la más nueva. */
export function paraRevisar(gente: readonly { id: string; nombre: string; bajaEn?: string | null; revisada?: string | null }[], hoy: string): ParaRevisar[] {
  return gente
    .filter((e) => !e.bajaEn && e.revisada && entre(e.revisada, hoy) >= REVISAR_DIAS)
    .map((e) => ({ id: e.id, nombre: e.nombre, desde: e.revisada as string }))
    .sort((a, b) => a.desde.localeCompare(b.desde) || a.nombre.localeCompare(b.nombre, "es"));
}

/** Cuándo se festeja ese año: el 29 de febrero, el 28 si no es bisiesto. */
function festejo(anio: number, mes: number, dia: number): string {
  const f = `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
  return fechaValida(f) ? f : `${anio}-02-28`;
}

/** Los que cumplen desde hoy hasta dentro de `dias`, del más cercano al más
 *  lejano. Se le pasan las fichas ya recortadas para el que mira. */
export function cumplesDe(gente: readonly ConCumple[], hoy: string, dias: number): Cumple[] {
  const l: Cumple[] = [];
  const anio = Number(hoy.slice(0, 4));
  for (const e of gente) {
    if (e.bajaEn || !e.cumpleDia || !e.cumpleMes) continue;
    let fecha = festejo(anio, e.cumpleMes, e.cumpleDia);
    if (fecha < hoy) fecha = festejo(anio + 1, e.cumpleMes, e.cumpleDia);
    const faltan = entre(hoy, fecha);
    if (faltan > dias) continue;
    l.push({
      id: e.id,
      nombre: e.nombre,
      fecha,
      faltan,
      cumple: e.nacAnio ? Number(fecha.slice(0, 4)) - e.nacAnio : null,
      ...(esEmpleado(e) ? { talles: tallesTxt(e) } : {}),
    });
  }
  return l.sort((a, b) => a.faltan - b.faltan || a.nombre.localeCompare(b.nombre, "es"));
}

/** Cuántos se nombran en un aviso; el resto, "y N más". */
const MAX_NOMBRES = 4;
function nombres(l: readonly Cumple[]): string {
  const n = l.slice(0, MAX_NOMBRES).map((c) => c.nombre);
  if (l.length > MAX_NOMBRES) n.push(`${l.length - MAX_NOMBRES} más`);
  return n.length < 2 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} y ${n[n.length - 1]}`;
}
const cumplen = (l: readonly Cumple[]) => `${l.length === 1 ? "cumple" : "cumplen"} años ${nombres(l)}`;

/** Lo que llega al celular: los de hoy y los de mañana. Sin la edad, que se
 *  ve con el teléfono bloqueado. El de los clientes lo dice: llega aparte del
 *  de los empleados. */
export function avisoCumples(cumples: readonly Cumple[], deClientes = false): { titulo: string; cuerpo: string } | null {
  const hoy = cumples.filter((c) => c.faltan === 0), maniana = cumples.filter((c) => c.faltan === 1);
  const titulo = (cuando: string, l: readonly Cumple[]) => `🎂 ${deClientes ? `Clientes: ${cuando.toLowerCase()}` : cuando} ${cumplen(l)}`;
  // La indumentaria se renueva en el cumpleaños, y con ella se revisa la
  // ficha. Va para los del título (los de hoy, o si no los de mañana).
  const ropa = (l: readonly Cumple[]) =>
    deClientes ? "" : `${l.length === 1 ? "Le" : "Les"} toca la indumentaria nueva: revisá sus talles y si cambió algún dato de la ficha.`;
  const juntos = (...t: string[]) => t.filter(Boolean).join(" ");
  if (hoy.length) return { titulo: titulo("Hoy", hoy), cuerpo: juntos(maniana.length ? `Mañana ${cumplen(maniana)}.` : "", ropa(hoy)) };
  if (maniana.length) return { titulo: titulo("Mañana", maniana), cuerpo: ropa(maniana) };
  return null;
}

// ------------------------------------------------------------------ al guardar

/** Lo que queda en el Registro de actividad, que lo lee más gente que el
 *  fichero. Va sin el tipo, y una sanción se anota como un cambio de la ficha:
 *  el encargado ve todo lo demás, así que una novedad que no le aparece solo
 *  podría ser eso. */
export function textoRegistro(que: "anotar" | "anular" | "adjuntar", tipo: TipoNovedad): string {
  if (tipo === "sancion") return "Punto: cambió la ficha de un empleado";
  if (que === "anotar") return "Punto: anotó una novedad de un empleado";
  return que === "anular" ? "Punto: anuló una novedad de un empleado" : "Punto: adjuntó un archivo a un empleado";
}

/** ¿Este mismo cambio ya había entrado? Se guardó, se cortó la respuesta y se
 *  tocó Guardar otra vez: la ficha quedó una versión más adelante y con estos
 *  mismos datos. */
export function yaGuardado(fila: object & { version: number }, version: number, data: object): boolean {
  const f = fila as Record<string, unknown>;
  return fila.version === version + 1 && Object.entries(data).every(([k, v]) => JSON.stringify(f[k]) === JSON.stringify(v));
}

# Fichero de empleados — plan de implementación

> **Para quien lo ejecute:** skill superpowers:executing-plans (en la misma sesión). Pasos con casilla (`- [ ]`).

**Objetivo:** fichas de empleados en Punto con horario, novedades (faltas, tardanzas, salidas, sanciones) y aviso de cumpleaños, con accesos distintos para Gerencia y encargados.

**Arquitectura:** reglas puras sin imports (`punto-empleados-reglas.ts`), base (`punto-empleados.ts`), dirección `/sistema/empleados` y pantalla dentro de `punto.ts`. El acceso es una columna propia del usuario (`AdminUser.empleados`), no un permiso de `punto`. El servidor recorta antes de contestar.

**Stack:** Next.js, Prisma, Postgres, `node --test`.

**Diseño:** `docs/superpowers/specs/2026-12-14-empleados-design.md` (aprobado por Damián el 14/12/2026: "Sí, armalo").

## Reglas para todo el trabajo

- Todo en castellano rioplatense. Versión **V.0.12.100** (o la próxima libre).
- Ningún dato real de empleados en el repo, las pruebas ni las capturas.
- `punto.ts` es un template literal con CRLF: sin backticks, sin `${`, barras dobles.
- Errores con 200 y `{error}`; `Cache-Control: private, no-store`. Nunca devolver el mensaje crudo de Prisma.
- El Registro dice "anotó una novedad de …", sin el tipo.
- 390 px sin correrse de costado.
- No se toca `crearDocumento`, `crearNota`, ARCA, caja ni cobros. No borrar `punto.push.vapid`.
- Se trabaja en `main`; `git add` solo de los archivos propios.

## Para mirar en la revisión

1. Un encargado que pide por id una sanción, un certificado o una ficha de otra sucursal: contesta igual que si no existiera.
2. Un encargado que mira los totales, los repetidos o el aviso de "ya hay una": no se trasluce una sanción.
3. El mismo envío dos veces (doble toque, corte): una sola novedad, y la respuesta también va recortada.
4. Una página vieja abierta que guarda un usuario sin mandar `empleados`: no le cambia el acceso.
5. Ver como otro perfil: nunca queda con más acceso que el suyo ni que el del perfil.

## Tarea 1: Las reglas

**Archivos:** crear `src/lib/punto-empleados-reglas.ts` y `scripts/pruebas/punto-empleados.test.ts`.

**Produce:**

```ts
export type Acceso = "" | "encargado" | "gerencia";
export const leerAcceso: (x: unknown) => Acceso;               // lo que no conoce = ""
export const menorAcceso: (a: Acceso, b: Acceso) => Acceso;
export type Quien = { usuario: string; acceso: Acceso; sucursales: string[] | null };
export type Tramo = [string, string];                           // ["09:00","13:00"]
export type Horario = Tramo[][];                                // 7: lunes..domingo; [] = franco
export type TipoNovedad = "falta"|"tarde"|"antes"|"medica"|"cumple"|"colegio"|"otra"|"sancion";
export type Empleado; export type Novedad;                      // como salen de la base
export function limpiarFicha(x: unknown): FichaPedida | string;
export function limpiarNovedad(x: unknown, hoy: string, horario: Horario): NovedadPedida | string;
export function limpiarBaja(x: unknown, hoy: string): { fecha: string; motivo: string } | string;
export function veFicha(yo: Quien, e): boolean;
export function empleadoPara(yo: Quien, e: Empleado): EmpleadoVisto | null;
export function novedadPara(yo: Quien, n: Novedad): NovedadVista | null;
export function problemaAnotar(yo: Quien, e, tipo: TipoNovedad): string | null;
export function problemaAnular(yo: Quien, e, n: Novedad): string | null;
export function minutosTarde(h: Horario, fecha: string, hora: string): number | null;
export function diasDeFalta(h: Horario, desde: string, hasta: string): number;
export function totalesDe(yo: Quien, novedades: Novedad[], anio: number): Totales;
export function avisoRepetida(yo: Quien, p: NovedadPedida, otras: Novedad[]): string | null;
export function cumplesDe(empleados, hoy: string, dias: number): Cumple[];
export function avisoCumples(cumples: Cumple[]): { titulo: string; cuerpo: string } | null;
```

- [ ] Pruebas primero, con estas afirmaciones:
  - acceso: `leerAcceso("todo") === ""`; `menorAcceso("gerencia","encargado") === "encargado"`; `menorAcceso("encargado","") === ""`.
  - encargado de `cnc` no ve una ficha de `tsl` ni una de `cnc` dada de baja; Gerencia ve las dos.
  - `empleadoPara(encargado)` no tiene las claves `documento, telefono, emergencia, ingreso, notas, nacAnio, usuario, bajaEn, bajaMotivo` (se mira con `in`, no con `undefined`).
  - `novedadPara(encargado, sancion) === null`; una `medica` sale sin `nota`, `archivo` ni `motivoAnula`; una `falta` sale con su nota.
  - `totalesDe(encargado)` no tiene la clave `sanciones`; lo anulado no cuenta; una falta de lunes a miércoles suma 3.
  - `problemaAnotar`: encargado + sanción, otra sucursal o su propia ficha → texto; ficha dada de baja → texto para los dos.
  - `problemaAnular`: encargado solo lo que anotó él y no en su ficha; lo ya anulado → texto.
  - `minutosTarde`: 09:00–13:00 / 16:00–20:00, 09:20 → 20; 16:05 → 5; 14:00 → null; franco → null; 08:50 → null.
  - `diasDeFalta` saltea francos; sin horario cargado cuenta corridos; mínimo 1.
  - `limpiarNovedad`: hora mal, fecha que no existe (31/02), hasta < desde, tarde sin hora o en el futuro, suspensión sin días, sanción sin motivo, "otra" sin motivo → texto.
  - `limpiarFicha`: sin nombre, sucursal que no existe, tramo con fin antes del inicio, tramos pisados, 30 de febrero → texto; cumpleaños sin año vale; saca `<` y `>`.
  - `avisoRepetida`: misma clase que pisa las fechas → texto; cumple ya usado ese año → texto; anulada no cuenta.
  - `cumplesDe`: 29/02 con año no bisiesto → 28/02; diciembre → enero cruza el año; los de baja no; orden por cercanía; `cumple` (años) solo si hay año.
  - `avisoCumples`: hoy y mañana; nada → null; nunca dice la edad.
- [ ] Correr y ver que fallan. Escribir las reglas. Correr y ver que pasan.
- [ ] Commit.

## Tarea 2: El acceso del usuario

**Archivos:** `prisma/schema.prisma`, `prisma/migrations/79_empleados/migration.sql`, `src/lib/punto-yo.ts`, `src/lib/punto-ver-como.ts`, `src/app/sistema/usuarios/route.ts`, `scripts/pruebas/punto-ver-como.test.ts`.

**Produce:** `YoPunto.empleados: Acceso` (administra usuarios → `"gerencia"`); `VerComo.empleados`; en `/sistema/usuarios`, `empleados` y `duenio` por usuario, y `permisos` acepta `empleados` opcional.

- [ ] Pruebas de "ver como": un perfil sin `empleados` deja `""`; mirar como un encargado deja `"encargado"`; el que tiene `"encargado"` de verdad no sube a `"gerencia"`; una galleta vieja (sin el campo) da `""`.
- [ ] Verlas fallar, escribir, verlas pasar.
- [ ] Migración: `ALTER TABLE "AdminUser" ADD COLUMN IF NOT EXISTS "empleados" TEXT NOT NULL DEFAULT ''` y las tres tablas. `npx prisma generate`, `npx tsc --noEmit`.
- [ ] Usuarios: si `empleados` no viene, no se toca; si viene y no es una de las tres, error. El Registro anota el acceso.
- [ ] Commit.

## Tarea 3: Base y dirección

**Archivos:** crear `src/lib/punto-empleados.ts` y `src/app/sistema/empleados/route.ts`.

**Dirección:** GET `?anio=` (lista, totales, cumpleaños de 30 días y, para Gerencia, los usuarios para unir), `?ficha=ID`, `?aviso=1`, `?archivo=ID`, `?push=1`. POST `ficha`, `baja`, `volver`, `novedad` (con `archivo` y `confirmar`), `adjuntar`, `anular`, `push-prender`, `push-probar`, `push-apagar`.

- [ ] `novedad` repetida por `idLocal` devuelve lo guardado, recortado. `avisoRepetida` contesta `{aviso}` y no guarda hasta que llega `confirmar: true`.
- [ ] `ficha` cambia con `version`: si otro la cambió, avisa y no pisa.
- [ ] `adjuntar`: solo Gerencia, para el certificado que llega después; si ya tiene, no lo pisa.
- [ ] El archivo sale solo para Gerencia, con `no-store`, `nosniff` e `inline`.
- [ ] `npx tsc --noEmit` y `npx eslint` de los archivos nuevos. Commit.

## Tarea 4: La pantalla

**Archivos:** `src/app/sistema/punto.ts`, `scripts/pruebas/punto-empleados-pantalla.test.ts`.

- [ ] Vista `empleados` adentro de Gerencia (`vistas`, `GERENCIA_ADENTRO`, `vistaPermitida`, `avisarVista`, `#subGer`, ícono).
- [ ] Lista con buscador, sucursal, año y próximos cumpleaños; ficha con datos, horario e historial; ventana de ficha y ventana de novedad.
- [ ] Anotar una falta de hoy: tres toques (Anotar → Falta → Guardar).
- [ ] Bajo la nota dice quién la ve.
- [ ] Usuarios: selector "Fichero de empleados"; "ver como" manda el acceso del usuario elegido.
- [ ] Pruebas de lo que calcula la página (entre marcas `[empleados:ini]`/`[empleados:fin]`) contra las reglas: minutos, texto del horario, armado del pedido.
- [ ] Commit.

## Tarea 5: Aviso de cumpleaños

**Archivos:** `src/lib/punto-push.ts`, `src/instrumentation.ts`, `public/punto-sw.js`, `punto.ts`.

- [ ] `avisosCumplesDelDia()` con su propia clave de día (`punto.push.dia.cumples`), en su propio `try` de `instrumentation.ts`.
- [ ] `probarCumples(endpoint, usuario)`. El aviso lleva `ir: "empleados"`; el de pagos sigue igual.
- [ ] Franja `#emAviso` el día anterior y el mismo día; se oculta con la X hasta que cambie algo o sea otro día.
- [ ] El botón del celular en Empleados; si apaga, avisa que también se apaga el de pagos (es el mismo permiso del navegador).
- [ ] Commit.

## Tarea 6: Ayuda, versión, prueba y revisión

- [ ] Tema "Fichero de empleados" en la ayuda (solo para quien lo ve) y entrada V.0.12.100.
- [ ] Toda la batería, `tsc`, `eslint`, chequeo de `punto.ts`.
- [ ] Prueba en el navegador con datos inventados: Gerencia, encargado y sin acceso; 390 px.
- [ ] Revisión aparte de todo el cambio. Arreglos con su prueba.
- [ ] Publicar y mirar la versión en vivo.

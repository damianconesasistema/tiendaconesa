# Envíos a Córdoba (transferencia entre depósitos) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mandar mercadería del depósito de Buenos Aires al de Córdoba con un remito interno al costo con IVA, en dos pasos (envía / recibe), con los faltantes a la vista.

**Architecture:** Tabla propia `PuntoTransferencia` (un renglón por envío, los artículos y lo que pasó en JSON), reglas puras sin base en `punto-transferencia-reglas.ts`, la base en `punto-transferencia.ts` (candado + transacción + `moverStockEnTx`) y una ruta `/sistema/transferencias`. La página (`punto.ts`) suma una vista en Comprobantes, dos ventanas, un aviso y la marca en Artículos.

**Tech Stack:** Next.js, Prisma 5, Postgres, pdfkit, `node --test`.

**Spec:** docs/superpowers/specs/2026-12-12-transferencia-design.md

## Global Constraints

- Se trabaja en el worktree `tiendaconesa-envios`, rama `envios-cordoba`; se publica en main con rebase previo. Otra sesión publica la V.0.12.96: acá va la siguiente libre.
- Castellano rioplatense en todo, también los errores. Los errores del servidor van con 200 y `{error}`.
- `punto.ts`: CRLF, sin backticks ni `${`, barras invertidas dobles, se parchea con scripts que exigen una sola coincidencia. Nada real en la página ni en las pruebas (repo público).
- No se tocan `crearDocumento`, `crearNota`, ARCA, caja, acopio ni scrap.
- Permiso nuevo `envios` ("Envíos entre depósitos"). Los perfiles no cambian. Anular lo recibido: solo `adminUsuarios`.
- Número `TR-00000001`, clave `transferencia` del numerador. Leyenda: "Movimiento interno. No válido como factura."
- A 390 px sin scroll horizontal de la página.

## Review Focus

1. Se corta internet justo al confirmar y se toca de nuevo (o se cambia algo y se reenvía): un solo envío, el stock baja una sola vez, y se avisa si lo guardado no es lo último que se escribió. (Tarea 2)
2. Buenos Aires anula mientras Córdoba recibe: gana el primero y el otro se entera; el stock no queda de más. (Tarea 2)
3. Un combo que cambia de piezas, o se elimina, entre el envío y la llegada: se suman en Córdoba las mismas piezas que bajaron en Buenos Aires. (Tarea 1)
4. Se cierra sin querer la ventana con 30 artículos cargados: al volver a abrir siguen ahí. (Tarea 4)
5. Un envío en el que no llegó nada, o con cantidades con coma en algo fraccionable. (Tarea 1)

---

### Task 1: Las reglas, sin base

**Files:**
- Create: `src/lib/punto-transferencia-reglas.ts`
- Test: `scripts/pruebas/punto-transferencia.test.ts`

**Interfaces (Produces):**
- `type Pieza = { cod: string; cant: number }`, `type Mov = { cod: string; cant: number }`
- `type RenglonEnvio = { cod; fab; tit: string; cant; costo: number; fr?: true; piezas?: Pieza[] }` (`fr`: se fracciona)
- `type Que = "llego" | "vuelve" | "perdido"`; `type Resolucion = { idLocal; i; cod; cant; que: Que; motivo; por; nombre; en }`
- `type EstadoEnvio = "camino" | "recibido" | "faltante" | "anulado"`
- `type Movido = { renglones: RenglonEnvio[]; recibido: number[] | null; resoluciones: Resolucion[]; anulado: boolean }`
- `limpiarEnvio(x: unknown): { idLocal; lleva; patente; nota: string; renglones: { cod; cant; costo }[] } | string`
- `armarRenglones(pedido, art: (cod) => { tit; fab: string; fracciona: boolean } | null, piezas: (cod) => Pieza[] | undefined): RenglonEnvio[] | string`
- `unidadesDe(rs)`, `totalDe(rs)`: number; `movimientos(rs, cants: readonly number[], signo?: 1 | -1): Mov[]`
- `limpiarLlegada(x): { id: string; todo: boolean; llego: { i; cant }[] } | string`; `recibir(rs, p): number[] | string`
- `faltaDe(e: Movido, i): number`, `faltaTotal(e)`, `estadoDe(e): EstadoEnvio`
- `limpiarResolucion(x)`; `resolver(e, p, quien: {usuario; nombre}, ahora): { resolucion; dep: "BA" | "TS" | null; movs: Mov[]; repetido: boolean } | string`
- `alAnular(e): { BA: Mov[]; TS: Mov[] }`
- `enCaminoPorArticulo(envios): Record<string, { n: number; de: { numero; en; cant }[] }>`
- `mismoPedido(rs: RenglonEnvio[], pedido): boolean`; `permisosEnvio(puede, admin): { envia; anulaRecibido: boolean }`
- `sucursalEmisora(sucursales: readonly string[] | null): "srl" | "cnc"`; `numeroTR(n): string`

- [ ] **Step 1: las pruebas que fallan.** Casos y valores:
  - `limpiarEnvio`: sin `lleva` → error que nombra "quién lo lleva"; patente `" ab 123 cd "` → `"AB 123 CD"`; el mismo código dos veces se suma; costo negativo o no numérico → 0; más de 200 renglones → error (no se corta callado).
  - `armarRenglones`: código que no está → error con el código; 1,5 de algo que no se fracciona → error; 1,5 con `fracciona` → `fr: true`.
  - `movimientos`: combo `[{A,2},{B,1}]` × 3 → A 6, B 3, aunque el combo después cambie (salen de `piezas`).
  - `recibir`: `todo` → lo enviado; más de lo enviado → error; falta un renglón → error; todo en 0 → vale y queda "faltante".
  - `resolver`: 3 que faltan, llega 1 y 2 se rompen → "recibido"; pasarse → error; `perdido` sin motivo → error; mismo `idLocal` → `repetido` sin movimientos; sobre un envío en camino o anulado → error.
  - `alAnular`: para camino, recibido, con faltante y resuelto, la suma de todo lo movido en BA y en TS da 0 en cada código.
  - `enCaminoPorArticulo`: solo los "camino", por piezas.
  - `sucursalEmisora(["cnc"])` → `cnc`; `null`, `["srl","cnc"]`, `["tsl"]` → `srl`. `numeroTR(7)` → `TR-00000007`.
- [ ] **Step 2:** `node --test scripts/pruebas/punto-transferencia.test.ts` → FAIL (no existe el módulo).
- [ ] **Step 3:** implementar; sin imports de valores; mismas ayudas de texto y números que `punto-acopio-reglas.ts`.
- [ ] **Step 4:** la misma prueba → todas pasan.
- [ ] **Step 5:** commit "Envíos a Córdoba: diseño, plan y reglas" (spec, plan, reglas, prueba).

### Task 2: Tabla, permiso, base y ruta

**Files:**
- Create: `prisma/migrations/78_transferencia/migration.sql`, `src/lib/punto-transferencia.ts`, `src/app/sistema/transferencias/route.ts`
- Modify: `prisma/schema.prisma` (modelo `PuntoTransferencia`), `src/lib/punto-documentos.ts` (solo sumar `siguienteTransferencia(tx)` al lado de `siguienteAcopio`), `src/lib/punto-articulos.ts` (sumar `articulosEnTx(tx, cods): Promise<Map<string, ArticuloPunto>>`, sin los eliminados), `src/lib/punto-permisos.ts` (acción `envios`)
- Test: `scripts/pruebas/punto-transferencia.test.ts` (permiso) y un script en el scratchpad contra un Postgres local (no va al repo)

**Interfaces:**
- Consumes: todo lo de la Tarea 1, `piezasEnTx`, `moverStockEnTx`, `emisorDe`.
- Produces: `type Envio` (fila con fechas ISO, más `falta: number`); `enviar(p, quien, sucursales)`, `recibirEnvio(p, quien)`, `resolverFaltante(p, quien)`, `anularEnvio({id, motivo, estaba}, quien, admin)` → `{ envio; yaEstaba; stock } | string` (`enviar` suma `distinto`); `listarEnvios()`, `envioPorId(id)`, `resumenEnvios()` → `{ enCamino, abiertos }`.
- Ruta `/sistema/transferencias`:
  - `GET ?resumen=1` → `{ enCamino, abiertos, puede }` (cualquiera de Punto; `abiertos` vacío sin el permiso). `enCamino` no lleva costos.
  - `GET` → `{ envios, enCamino, puede }`; `GET ?id=` → `{ envio, puede }`; `GET ?pdf=` → PDF. Con el permiso.
  - `POST {yo, accion: "enviar" | "recibir" | "resolver" | "anular", ...}` → `{ ok, envio, yaEstaba, stock }`.

- [ ] **Step 1:** prueba del permiso: `puedePunto(null, "envios")` sí, `puedePunto(["despachar"], "envios")` no, y está en `ACCIONES_PUNTO`. FAIL.
- [ ] **Step 2:** permiso, esquema, migración (`CREATE TABLE IF NOT EXISTS`, únicos en `idLocal` y `numero`, índices en `estado` y `creadoEn`), numerador.
- [ ] **Step 3:** `punto-transferencia.ts`. Todo lo que escribe: `pg_advisory_xact_lock(hashtext('punto.transferencia'))`, lee el envío adentro de la transacción, aplica la regla, mueve el stock y guarda. Reintento de recibir o anular: `yaEstaba` sin mover nada. `anular` compara `estaba` con el estado real y, si cambió, contesta "Cambió mientras tanto".
- [ ] **Step 4:** la ruta, con el molde de `acopios/route.ts` y `registrar(...)` en cada acción.
- [ ] **Step 5:** contra un Postgres local de prueba: migración, enviar (dos veces el mismo `idLocal`, y dos a la vez), recibir a la vez que anular, faltantes, anular; el stock de los dos depósitos contra lo esperado en cada paso.
- [ ] **Step 6:** `npx tsc --noEmit -p .`, eslint y todas las pruebas. Commit.

### Task 3: El remito en PDF

**Files:**
- Create: `src/lib/punto-transferencia-pdf.ts`
- Test: `scripts/pruebas/punto-transferencia-pdf.test.ts`

**Interfaces (Produces):** `generarEnvioPdf(d: DatosEnvioPdf, emisor: Emisor): Promise<Buffer>`, `nombreArchivoEnvio(numero)` → `Remito-interno-TR-00000001.pdf`. `DatosEnvioPdf = { numero, creadoEn, armo, lleva, patente, nota, renglones: (RenglonEnvio & { llego: number | null; falta: number })[], unidades, total, recibidoEn, recibio, anulado }`.

- [ ] **Step 1:** prueba: arranca con `%PDF`, 5 renglones = 1 hoja, 80 renglones > 1 hoja, y no explota sin costo, anulado ni recibido. FAIL.
- [ ] **Step 2:** implementar con el estilo de `punto-acopio-pdf.ts`: letra X, título "REMITO INTERNO" / "Envío entre depósitos", De/A, Lo lleva, Patente, columnas cant., código, fab., artículo, costo c/IVA, subtotal; total; firmas "Entregó (Buenos Aires)" y "Recibió (Córdoba)"; banda ANULADO; si se recibió, columnas Llegó y Falta.
- [ ] **Step 3:** la prueba pasa; mirar el PDF a ojo (corto, largo, recibido con faltante, anulado). Commit.

### Task 4: La pantalla

**Files:**
- Modify: `src/app/sistema/punto.ts`
- Test: `scripts/pruebas/punto-transferencia-pantalla.test.ts`

**Interfaces:** Consumes la ruta de la Tarea 2. Estado `TF`; funciones con prefijo `tf`. Lo puro va entre `/* [envios:ini] */` y `/* [envios:fin] */`: `tfFalta(e, i)`, `tfFaltaTotal(e)`, `tfTotal(ren)`, `tfAvisoStock(hay, cant)`.

- [ ] **Step 1:** prueba de lo puro: `tfFalta` y `tfFaltaTotal` dan lo mismo que `faltaDe` / `faltaTotal` en los casos de la Tarea 1. FAIL.
- [ ] **Step 2:** la vista: opción `envios` en `#cpTipo` y en `CP_ACC` (oculta sin el permiso), cabecera propia en `ponerCabCp`, filtro En camino / Con faltante / Todos, el buscador de siempre.
- [ ] **Step 3:** Armar envío: buscar por código, nombre o código de barras (Enter); por renglón stock de Buenos Aires, aviso si no alcanza, "N ya en camino", costo y subtotal; total; lleva *, patente, nota. Borrador en el navegador (`punto.envio.borrador`: códigos y cantidades, sin costos) hasta que se confirma. Al confirmar, imprime el remito.
- [ ] **Step 4:** Ver / recibir: "Llegó todo", "Llegó distinto", resolver faltantes por renglón, remito, anular con motivo.
- [ ] **Step 5:** aviso arriba (`#tfAviso`): en camino para quien puede Traslasierra, con un botón por envío; faltantes para Gerencia. La X lo oculta por hoy.
- [ ] **Step 6:** Artículos: "+N en camino" en el depósito de Córdoba y la caja en la ficha. Aviso en la revisión del Excel y en la importación de GBP.
- [ ] **Step 7:** pruebas, `chequear-punto.mjs`, y recorrer todo en un servidor local con datos inventados, también a 390 px. Commit.

### Task 5: Ayuda, versión y cierre

**Files:** Modify: `src/lib/punto-ayuda.ts`, `scripts/pruebas/punto-ayuda.test.ts`, `src/lib/version.ts`

- [ ] **Step 1:** prueba "la ayuda explica los envíos a Córdoba" (tema `envios`, grupo Comprobantes; dice Armar envío, Llegó todo, faltante, remito, costo, permiso). FAIL → escribir el tema → pasa.
- [ ] **Step 2:** versión siguiente libre con sus líneas. Todas las pruebas, tsc, eslint. Commit.
- [ ] **Step 3:** revisión final por un revisor nuevo, arreglos con prueba, rebase sobre main, push, y `curl -s https://conesa.com.ar/sistema/version`.

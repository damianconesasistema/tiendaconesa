# Scrap y remito de devolución al proveedor — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apartar en scrap unidades rotas o falladas de cada depósito (dejan de estar para vender pero siguen contando), devolverlas al proveedor con un remito de devolución numerado y anotarle después la nota de crédito.

**Architecture:** Dos tablas nuevas (`PuntoScrap`: un renglón por pase a scrap; `PuntoDevolucion`: el remito RD-) son la fuente de verdad. El stock del artículo (`stockBA`/`stockTS`) sigue siendo el total físico: pasar a scrap no lo toca, armar el remito lo baja con `moverStockEnTx` en la misma transacción, anularlo lo vuelve a subir. La página trae "en scrap" por artículo aparte (`GET /sistema/scrap?enScrap=1`) y `p.stock` pasa a ser **para vender** (total − en scrap); `p.dep` sigue siendo el total.

**Tech Stack:** Next.js 16, Prisma 5.22 + Postgres, pdfkit, la página Punto (`src/app/sistema/punto.ts`, plantilla TS: barras dobles adentro del JS, sin backticks ni `${`), `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-03-scrap-devolucion-proveedor-design.md`

## Global Constraints

- Textos en castellano rioplatense. Nada de datos reales en `punto.ts` ni en la migración.
- Migración nueva `prisma/migrations/70_punto_scrap/migration.sql`, solo `CREATE TABLE IF NOT EXISTS` / índices: no toca nada de lo que hay.
- Remito: letra X, "REMITO DE DEVOLUCIÓN", serie única `RD-00000001`, sin precios, "Recibí conforme"; pie "Remito de devolución de mercadería. Documento no válido como factura."; anulado lleva la banda ANULADO.
- Para vender = total − en scrap, nunca negativo en pantalla.
- Permisos en el servidor: pasar/sacar de scrap y cambiar el renglón = `productos` (Artículos); armar/anular remito y anotar la nota de crédito = `proveedores`. Depósitos: solo los de las sucursales del usuario (srl/cnc → BA, tsl → TS; sin sucursales fijas, los dos).
- Vender más de lo que hay para vender: **avisa y deja** (toast en la venta), no se frena en ningún lado.
- Versión `V.0.12.39` con su entrada en `src/lib/version.ts`; se publica con push a `main`.
- Los errores de las rutas van con 200 y `{error}` (Cloudflare tapa los 5xx).

## Review Focus

1. Doble clic / reintento al armar el remito → un solo remito, el stock baja una vez (idLocal único + renglones que ya no están pendientes no entran).
2. Dos puestos pasando a scrap el mismo artículo a la vez → nunca más que lo que hay para vender (candado `pg_advisory_xact_lock` en la transacción).
3. Total por debajo del scrap (import de GBP o una venta) → para vender 0, sin negativos; Revisar lo marca en el chip "stock".
4. `articuloServidorDe` sigue mandando el total (de `p.dep`), nunca "para vender", así guardar una ficha no le resta el scrap al stock.
5. Anular un remito ya anulado, o anotar la nota de crédito en un remito anulado → error claro, sin mover stock.

---

### Task 1: Reglas puras del scrap

**Files:**
- Create: `src/lib/punto-scrap-reglas.ts`
- Test: `scripts/pruebas/punto-scrap.test.ts`

**Interfaces:**
- Produces:
  - `type Dep = "BA" | "TS"`; `depDeSucursal(s: string): Dep | null`; `sucursalesDeDep(d: Dep): string[]`; `depsDelUsuario(sucursales: readonly string[] | null): Dep[]`
  - `paraVender(total: number, enScrap: number): number` — `max(0, total − enScrap)`, redondeado a 3 decimales.
  - `type PedidoScrap = { idLocal; cod; dep: Dep; cant: number; proveedorId: string | null; proveedor: string; motivo: string }`; `limpiarPedidoScrap(x: unknown): PedidoScrap | string`
  - `revisarPase(p: PedidoScrap, art: { stockBA: number; stockTS: number; combo?: unknown; fracciona?: boolean | null } | null, enScrapDep: number): string` ("" = se puede)
  - `type RenglonScrap = { id; cod; tit; fab; dep: Dep; cant; proveedorId: string | null; proveedor; motivo; estado: "pendiente" | "devuelto" | "sacado"; usuario; creadoEn; devolucionId: string | null; resueltoEn: string | null; resueltoPor: string | null }`
  - `enScrapPorArticulo(r: readonly Pick<RenglonScrap,"cod"|"dep"|"cant"|"estado">[]): Record<string, { BA: number; TS: number }>`
  - `armarRemito(pend: readonly RenglonScrap[], ids: readonly string[], sucursal: string): { dep: Dep; proveedorId: string | null; proveedor: string; renglones: RenglonScrap[] } | string`
  - `type PedidoNC = { id; resolucion: "nc" | "sin-nc"; numero: string; fecha: string; importe: number | null; nota: string }`; `limpiarNC(x: unknown): PedidoNC | string`
  - `estadoDevolucion(d: { anuladoEn: string | null; resolucion: string }): "anulado" | "esperando" | "con-nc" | "sin-nc"`
  - `nroDevolucion(n: number): string` → `"RD-00000001"`; `MOTIVOS_SCRAP: readonly string[]`

- [ ] **Step 1: Escribir las pruebas** (`node --test scripts/pruebas/punto-scrap.test.ts`):
  - `paraVender(10, 2) === 8`, `paraVender(1, 3) === 0`, `paraVender(2.5, 0.5) === 2`.
  - `depsDelUsuario(null)` → `["BA","TS"]`; `["tsl"]` → `["TS"]`; `["srl","cnc"]` → `["BA"]`.
  - `limpiarPedidoScrap`: acepta `{idLocal:"sc-abc12345", cod:" 3480 ", dep:"TS", cant:"2", proveedor:"FV", motivo:" Vino  roto "}` (cod `"3480"`, cant 2, motivo `"Vino roto"`); rechaza (string) dep `"XX"`, cant 0, cant −1, cod vacío, idLocal corto, motivo vacío.
  - `revisarPase`: total BA 5, en scrap 3, pide 2 → `""`; pide 3 → error que nombra "2 para vender"; artículo null → error; combo → error; cant 0,5 sin `fracciona` → error; con `fracciona: true` → `""`.
  - `enScrapPorArticulo`: suma solo `pendiente`, por depósito.
  - `armarRemito`: mismo proveedor y depósito → ok; dos proveedores → error; dos depósitos → error; un id que no está pendiente → error; proveedor vacío → error "a definir"; sucursal `tsl` con depósito BA → error; ids vacíos → error.
  - `limpiarNC`: "nc" sin número → error; "sin-nc" sin nota → error; importe "12.345,67" → 12345.67; fecha no AAAA-MM-DD → error.
  - `estadoDevolucion` y `nroDevolucion(12) === "RD-00000012"`.
- [ ] **Step 2: Correr y ver que fallan** — Expected: FAIL (no existe el módulo).
- [ ] **Step 3: Implementar `src/lib/punto-scrap-reglas.ts`** sin imports de valores (lo carga node solo).
- [ ] **Step 4: Correr y ver que pasan** — Expected: PASS.
- [ ] **Step 5: Commit** `Scrap: reglas puras`.

### Task 2: Tablas, numerador y capa de base

**Files:**
- Modify: `prisma/schema.prisma` (modelos `PuntoScrap`, `PuntoDevolucion`)
- Create: `prisma/migrations/70_punto_scrap/migration.sql`
- Modify: `src/lib/punto-documentos.ts` (`siguienteDevolucion`)
- Modify: `src/lib/punto-articulos.ts` (`articuloEnTx`)
- Create: `src/lib/punto-scrap.ts`

**Interfaces:**
- Consumes: todo lo de Task 1; `moverStockEnTx` (punto-articulos).
- Produces:
  - `siguienteDevolucion(tx): Promise<number>` (serie `n2:devolucion`, arranca en 1).
  - `articuloEnTx(tx, cod): Promise<ArticuloPunto | null>`.
  - `pasarAScrap(p: PedidoScrap, quien): Promise<{ renglon: RenglonScrap; yaEstaba: boolean } | string>`
  - `listarScrap(deps: Dep[]): Promise<{ pendientes: RenglonScrap[]; devoluciones: Devolucion[] }>` (pendientes todos; remitos: esperando todos + el resto de los últimos 180 días).
  - `enScrap(): Promise<Record<string, { BA: number; TS: number }>>`
  - `sacarDeScrap(id, quien): Promise<RenglonScrap | string>`; `cambiarRenglon(id, cambios: { proveedorId; proveedor; motivo }): Promise<RenglonScrap | string>`; `renglonPorId(id)`
  - `armarDevolucion(p: { idLocal; ids: string[]; sucursal; nota }, emisorProveedor: { cuit; domicilio }, quien): Promise<{ devolucion: Devolucion; yaEstaba: boolean; stock: StockArticulo[] } | string>`
  - `anularDevolucion(id, quien, motivo): Promise<{ devolucion: Devolucion; stock: StockArticulo[] } | string>`
  - `anotarNC(p: PedidoNC, quien): Promise<Devolucion | string>`; `devolucionPorId(id): Promise<Devolucion | null>`
  - `type Devolucion = { id; numero; sucursal; dep: Dep; proveedorId; proveedor; proveedorCuit; proveedorDomicilio; renglones: {scrapId; cod; fab; tit; cant; motivo}[]; unidades; nota; usuario; creadoEn; resolucion: "" | "nc" | "sin-nc"; ncNumero; ncFecha; ncImporte: number | null; ncNota; ncPor: string | null; ncEn: string | null; anuladoEn: string | null; anuladoPor: string | null; motivoAnula: string | null }`

- [ ] **Step 1:** Modelos en `schema.prisma` y la migración 70 (solo crea, con `idLocal` único en las dos, `numero` único en `PuntoDevolucion`, índices `PuntoScrap(estado, dep)`, `PuntoScrap(devolucionId)`, `PuntoDevolucion(creadoEn)`).
- [ ] **Step 2:** `npx prisma generate` — Expected: genera sin error.
- [ ] **Step 3:** `siguienteDevolucion`, `articuloEnTx` y `src/lib/punto-scrap.ts`. Toda escritura en una transacción con `pg_advisory_xact_lock(hashtext('punto.scrap'))`; `pasarAScrap` relee el artículo y lo pendiente adentro del candado y usa `revisarPase`; `armarDevolucion` usa `armarRemito`, `updateMany` con `estado: "pendiente"` y exige que cambien todos, y `moverStockEnTx(tx, dep, −cant)`; idempotencia por `idLocal` (P2002 → devuelve el que ya está). Tiempos `{ maxWait: 15_000, timeout: 60_000 }`.
- [ ] **Step 4:** `timeout 550 npx tsc --noEmit -p tsconfig.json` — Expected: sin errores.
- [ ] **Step 5: Commit** `Scrap: tablas y capa de base`.

### Task 3: El PDF del remito de devolución

**Files:**
- Create: `src/lib/punto-scrap-pdf.ts`

**Interfaces:**
- Consumes: `Devolucion` (Task 2), `Emisor` (punto-pdf), `nroDevolucion`.
- Produces: `generarDevolucionPdf(d: DatosDevolucionPdf, emisor: Emisor): Promise<Buffer>`; `nombreArchivoDevolucion(numero: number): string` → `"Remito-de-devolucion-RD-00000001.pdf"`.

- [ ] **Step 1:** Escribirlo con el estilo de `punto-recibo-pdf.ts` (sin imports de valores): cabecera con logo, emisor (nombre, razón social y CUIT si los tiene), recuadro letra X, título, número, fecha; destinatario el proveedor (razón social, CUIT, domicilio); tabla Cant. · Código · Cód. fabricante · Descripción · Motivo; total de unidades; nota; si tiene nota de crédito, una línea con ella; "Recibí conforme" con firma, aclaración, DNI y fecha; pie con "Hoja N de M".
- [ ] **Step 2:** Generar uno de prueba con datos inventados (script en el scratchpad) y mirarlo: normal, con 40 renglones (salta de hoja) y anulado.
- [ ] **Step 3: Commit** `Scrap: PDF del remito de devolución`.

### Task 4: La ruta `/sistema/scrap`

**Files:**
- Create: `src/app/sistema/scrap/route.ts`

**Interfaces:**
- Consumes: Tasks 1–3; `quienEntra`, `yoPunto`, `puedePunto`, `registrar`, `emisorDe`, `prisma.puntoProveedor`.
- Produces (lo usa la página):
  - `GET ?enScrap=1` → `{ enScrap: {cod: {BA, TS}} }` (cualquiera de Punto).
  - `GET` → `{ pendientes, devoluciones, deps, puedeArticulos, puedeProveedores, hoy }` (con `productos` o `proveedores`; filtra por depósitos del usuario).
  - `GET ?pdf=ID` → el PDF (`attachment`).
  - `POST {yo, accion}`: `"pasar"` {idLocal, cod, dep, cant, proveedorId, proveedor, motivo}; `"sacar"` {id}; `"cambiar"` {id, proveedorId, proveedor, motivo}; `"remito"` {idLocal, ids, sucursal, nota}; `"nc"` {id, resolucion, numero, fecha, importe, nota}; `"anular"` {id, motivo}. Cada una contesta `{ok, ...}` o `{error}`; las que mueven stock devuelven `stock: [{cod, BA, TS}]`.

- [ ] **Step 1:** Escribirla como `/sistema/cobranzas` (mismo `json`, `quienSoy`, control de `yo`, `registrar` en cada acción que cambia algo). El proveedor del remito: si tiene `proveedorId`, de `PuntoProveedor` (razón social, CUIT, domicilio + localidad); si no, solo el nombre.
- [ ] **Step 2:** `npx tsc --noEmit` — Expected: sin errores.
- [ ] **Step 3: Commit** `Scrap: la ruta del servidor`.

### Task 5: Para vender en la página

**Files:**
- Modify: `src/app/sistema/punto.ts`

**Interfaces:**
- Consumes: `GET /sistema/scrap?enScrap=1`.
- Produces (página): `SCRAP = { por: {}, listo: false }`; `scrapDe(p, dep)`; `paraVenderDe(p, dep)`; `traerScrap()`; `avisoScrapVta(p, cant)` ("" o el aviso).

- [ ] **Step 1:** `STOCK_DESC.get` → `paraVenderDe(this, depAct())`; `stockPill`/`stockOtro` → para vender del otro depósito; `faltaParaCombo` y `combosDePunto` con `paraVenderDe` de las piezas; el stock del combo en la ficha igual. `articuloServidorDe` no se toca (usa `p.dep`, el total).
- [ ] **Step 2:** Artículos: la columna Stock muestra el total y, si hay scrap, debajo "N en scrap · M para vender". Ficha: debajo de los stocks, "en scrap" por depósito. Revisar, chip "stock": "En scrap N pero el stock dice M en …".
- [ ] **Step 3:** Venta: `avisoScrapVta` en `sumar`, `aplicarCantRenglon` y el + del renglón: si la cantidad pasa lo que hay para vender y ese artículo tiene scrap en el depósito de la venta, toast "Ojo: quedan N para vender; S están en scrap." y deja.
- [ ] **Step 4:** `traerScrap()` después de cargar los artículos y cada 10 minutos; repinta combos, buscador, ticket y Artículos.
- [ ] **Step 5:** Harness en el scratchpad (extrae las funciones de `PUNTO_HTML`): `paraVenderDe` con scrap, sin scrap y con total menor; `avisoScrapVta`. Compila (`compilar.mjs`). Commit `Scrap: para vender en la página`.

### Task 6: Pantalla Scrap, pasar a scrap y remitos

**Files:**
- Modify: `src/app/sistema/punto.ts`

**Interfaces:**
- Consumes: Task 4 (todas las acciones), Task 5 (`traerScrap`, `paraVenderDe`), `PRV.lista`, `proveedorDeArt`, `cargarPrvSiFalta`.

- [ ] **Step 1:** Tarjeta `#scCard` en Proveedores (antes de "Pedidos a proveedores"), visible con `productos` o `proveedores`: resumen arriba (unidades en scrap por depósito, remitos esperando nota de crédito), selector Pendiente / Esperando nota de crédito / Todos los remitos, botón "Pasar a scrap". Pendiente agrupado por proveedor y depósito, con tilde por renglón, "Cambiar" y "Sacar de scrap"; por grupo, "Armar remito con lo tildado". Acceso arriba en `PRV_ACC` (`["scAgregar", "Pasar a scrap", "packageCheck"]`).
- [ ] **Step 2:** Ventana "Pasar a scrap" (`abrirPaseScrap(p?)`): buscador de artículo si no viene de la ficha; depósito (los del usuario, arranca en `depAct()`), cantidad (muestra "Para vender en ese depósito: N"), proveedor (lista de proveedores; arranca en `proveedorDeArt(p)`; opción "A definir"), motivo con sugerencias (`datalist`). Botón "Pasar a scrap" en la ficha del artículo (si `puede("productos")`, el artículo ya está guardado y no es combo).
- [ ] **Step 3:** Ventana "Remito de devolución": los renglones tildados, la razón social (las del depósito que puede el usuario; arranca en `S.suc` si usa ese depósito), nota opcional; al confirmar, baja el PDF y repinta (stock con `ponerStockServidor`).
- [ ] **Step 4:** Remitos: número, fecha, proveedor, depósito, unidades, estado; "PDF", "Nota de crédito" (ventana: con número o resuelto sin nota de crédito, fecha, importe, nota), "Anular" (motivo y confirmación).
- [ ] **Step 5:** Vista estática con datos inventados (servir-vista) y captura; compila. Commit `Scrap: pantalla, pase y remitos`.

### Task 7: Versión, revisión y publicar

- [ ] **Step 1:** `V.0.12.39` en `src/lib/version.ts` con lo que cambia, en palabras de Damián.
- [ ] **Step 2:** Pruebas completas `node --test scripts/pruebas/*.test.ts`, `tsc`, `compilar.mjs`.
- [ ] **Step 3:** Revisión de todo el cambio por un revisor nuevo; arreglar lo Crítico/Importante con su prueba.
- [ ] **Step 4:** Commit y `git push origin main`; seguir la publicación (respaldo + versión en línea).

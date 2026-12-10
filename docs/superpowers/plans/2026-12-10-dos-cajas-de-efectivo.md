# Dos cajas de efectivo (ARCA / Recibo X) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** En cada razón social, el efectivo de las facturas (y sus notas) va a una caja y el del Recibo X (y pedidos internos) a otra, cada una con su apertura y cierre con conteo propio.

**Architecture:** Una marca `comprobantes` ("" | "arca" | "x") en la cuenta de efectivo; una razón social con una caja "arca" y otra "x" activas está "partida". Las reglas (qué caja le toca a un comprobante, cuánto suma cada caja, cómo se reparte un recibo) son funciones puras con pruebas; el servidor las usa al emitir, al cobrar un recibo y al cerrar. `PuntoCierre` pasa a ser por caja (`cuentaId`). Sin partir, todo sigue exactamente como hoy (mismo SQL).

**Tech Stack:** Next.js 16, Prisma 5.22 / Postgres, node --test, la página Punto (`src/app/sistema/punto.ts`, PUNTO_HTML).

**Spec:** `docs/superpowers/specs/2026-12-10-dos-cajas-de-efectivo-design.md`

## Global Constraints

- Todo en castellano (textos, comentarios, mensajes).
- Factura (con CAE o interna), nota de débito y nota de crédito → caja "arca"; Recibo X (`sin-comprobante`) y pedido interno → caja "x". Una nota va a la caja de su factura.
- Sin partir (no hay "arca" y "x" activas en esa razón social) = comportamiento de hoy, sin cambios.
- Los cierres existentes quedan con la cuenta de efectivo más vieja de su sucursal (migración 76).
- PUNTO_HTML: en el código insertado nada de backticks, `${` ni barras invertidas; parchear con Python `limpio()/cambiar()` (una sola aparición); chequear con `node <scratchpad>/chequear-punto.mjs src/app/sistema/punto.ts`.
- Reglas puras sin imports locales (se prueban con `node --test`).
- Antes de cada commit: `npx tsc --noEmit -p .`, eslint de lo tocado, `node --test scripts/pruebas/*.test.ts` (hoy 227 pasan).
- Versión: `src/lib/version.ts` (hoy V.0.12.73) con su entrada en VERSION_HISTORY. Commits terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No agregar los borrados de `.claude/skills/frontend-design/*`.
- Nunca datos reales (clientes, montos de verdad) en punto.ts ni en pruebas.
- Publicar = push a main. Armar las cajas en producción (marcar EFECTIVO y crear EFECTIVO 2) solo con el OK de Damián, después de publicar.

## Review Focus

- Partir una razón social con la caja abierta: lo cobrado antes de partir (con `datos.caja` = la caja vieja) tiene que seguir contando en esa caja, no saltar a la otra.
- Comprobante en efectivo sin `datos.caja` (viejo, o sin cajas cargadas): tiene que caer en la caja de su clase, nunca quedar afuera de todo cierre.
- Eliminar un Recibo X cobrado antes del cierre anterior ("se devolvió"): resta en la caja X, no en la de facturas.
- Recibo de cuenta corriente con más plata que lo imputado (queda a favor): el sobrante va a la caja elegida, y anular el recibo anula todos sus movimientos.
- Pantalla vieja (sin recargar) que manda la caja de facturas para un Recibo X: el servidor pone la caja correcta, no rechaza.

---

### Task 1: Reglas puras de las cajas

**Files:**
- Create: `src/lib/punto-cajas-reglas.ts`
- Test: `scripts/pruebas/punto-cajas.test.ts`

**Interfaces:**
- Produces:
  - `type ClaseCaja = "arca" | "x"`; `type ParaComprobantes = "" | "arca" | "x"`
  - `type CajaEfe = { id: string; sucursal: string; tipo: string; activa: boolean; nombre: string; comprobantes: ParaComprobantes }`
  - `limpiarComprobantes(x: unknown): ParaComprobantes`
  - `cajasPartidas(cuentas: readonly CajaEfe[], sucursal: string): { arca: CajaEfe; x: CajaEfe } | null` — la primera activa de tipo efectivo de esa sucursal con "arca" y la primera con "x" (en el orden dado); null si falta alguna.
  - `cajaPrincipal(cuentas: readonly CajaEfe[], sucursal: string): CajaEfe | null` — la primera activa de efectivo de la sucursal.
  - `claseDeDoc(tipo: string, tipoDeSuFactura?: string | null): ClaseCaja`
  - `type CajaDeCierre = { cuentaId: string | null; clase: "todo" | ClaseCaja; nombre: string }`
  - `cajasDeCierre(cuentas: readonly CajaEfe[], sucursal: string): CajaDeCierre[]` — partida: `[{arca.id,"arca",arca.nombre},{x.id,"x",x.nombre}]`; si no: `[{principal?.id ?? null, "todo", principal?.nombre ?? "Efectivo"}]`.
  - `type DocPlata = { tipo: string; total: number; cajaId: string | null; facturaTipo: string | null; facturaCajaId: string | null; dolares: { pesos?: number; vuelto?: number; usd?: number } | null }`
  - `cajaDelDoc(d: DocPlata, p: { arca: { id: string }; x: { id: string } }): string` — notas usan `facturaCajaId`, el resto `cajaId`; si ese id es `p.arca.id` o `p.x.id` va ahí; si no (null u otra cuenta), a `p[claseDeDoc(d.tipo, d.facturaTipo)].id`.
  - `plataDeCaja(docs: readonly DocPlata[], cajaId: string, p): { pesos: number; usd: number }` — de los docs cuya `cajaDelDoc` es `cajaId`: con `dolares`, pesos = pesos − vuelto y usd = usd; sin dólares, nota de crédito resta `total`, el resto suma. Al centavo.
  - `repartirCobranza(imputs: readonly { monto: number; tipo: string }[], total: number, p, elegidaId: string): { cuentaId: string; monto: number }[]` — lo imputado a cada clase va a su caja; `total − imputado` a `elegidaId`; junta los del mismo id; sin montos ≤ 0; al centavo; orden: arca, x, después la elegida si es otra.

- [ ] **Step 1: Escribir las pruebas que fallan** (`scripts/pruebas/punto-cajas.test.ts`), con cuentas inventadas `A` (arca), `X` (x), `V` (vieja, comprobantes ""):
  - `claseDeDoc("factura") === "arca"`, `("sin-comprobante") === "x"`, `("pedido-interno") === "x"`, `("nota-credito","factura") === "arca"`, `("nota-credito","sin-comprobante") === "x"`, `("nota-debito", null) === "arca"`.
  - `cajasPartidas` null con solo "arca"; null si la "x" está dada de baja; null si la "x" es de otra sucursal; con las dos, `{arca:A, x:X}`.
  - `cajasDeCierre` sin partir → un elemento `clase "todo"` con la principal; partida → dos (`"arca"`, `"x"`) en ese orden; sin cuentas → `[{cuentaId:null, clase:"todo", nombre:"Efectivo"}]`.
  - `cajaDelDoc`: factura con `cajaId:"A"` → "A"; Recibo X con `cajaId:"A"` (cobrado antes de partir, cuando A era la única) → "A"; Recibo X con `cajaId:null` → "X"; Recibo X con `cajaId:"V"` (otra cuenta) → "X"; nota de crédito con `facturaCajaId:"X"` → "X"; nota sin `facturaCajaId` y `facturaTipo:"factura"` → "A".
  - `plataDeCaja` con [factura 1000 `cajaId:"A"`; Recibo X 500 `cajaId:"X"`; nota de crédito 200 `facturaTipo:"factura"`, `facturaCajaId:"A"`; Recibo X 10000 `cajaId:"X"` con `dolares:{pesos:10000, vuelto:500, usd:10}`] → A `{pesos:800, usd:0}`; X `{pesos:10000, usd:10}` (500 + 9500).
  - `repartirCobranza([{monto:300,tipo:"factura"},{monto:200,tipo:"sin-comprobante"}], 600, p, "A")` → `[{cuentaId:"A",monto:400},{cuentaId:"X",monto:200}]`; todo a Recibo X con total igual → `[{cuentaId:"X",monto:200}]`; sin imputaciones (pago a cuenta) 150 elegida "X" → `[{cuentaId:"X",monto:150}]`; `0.1+0.2` al centavo → 0.3.
  - `limpiarComprobantes("arca")==="arca"`, `("X")===""`, `(undefined)===""`.
- [ ] **Step 2:** `node --test scripts/pruebas/punto-cajas.test.ts` → FALLA (no existe el módulo).
- [ ] **Step 3:** Escribir `src/lib/punto-cajas-reglas.ts` con esas firmas (sin imports).
- [ ] **Step 4:** `node --test scripts/pruebas/punto-cajas.test.ts` → PASA; la suite entera pasa.
- [ ] **Step 5:** Commit "Cajas: reglas de las dos cajas de efectivo (con pruebas)".

### Task 2: La marca en la cuenta y la migración

**Files:**
- Modify: `prisma/schema.prisma` (PuntoCuenta, PuntoCierre)
- Create: `prisma/migrations/76_dos_cajas_efectivo/migration.sql`
- Modify: `src/lib/punto-cuentas-reglas.ts` (`Cuenta`, `limpiarCuenta`), `src/lib/punto-cuentas.ts` (`cuentaDe`, `guardarCuenta`)
- Test: `scripts/pruebas/punto-cuentas.test.ts`

**Interfaces:**
- Consumes: `limpiarComprobantes`, `ParaComprobantes` (Task 1).
- Produces: `Cuenta.comprobantes: ParaComprobantes`; `PuntoCierre.cuentaId String?`; `guardarCuenta` rechaza una segunda caja activa de efectivo con la misma marca no vacía en la misma razón social: "Ya hay una caja de efectivo para <facturas|Recibo X> en esa razón social: dala de baja o cambiale la marca."

- [ ] **Step 1:** Pruebas en `punto-cuentas.test.ts`: `limpiarCuenta({...efectivo válido, comprobantes:"x"}).comprobantes === "x"`; con `tipo:"banco"` y `comprobantes:"x"` → `""`; sin el campo → `""`.
- [ ] **Step 2:** Correr → FALLA.
- [ ] **Step 3:** Schema: `PuntoCuenta.comprobantes String @default("")` (comentario: "" todo, arca facturas y notas, x Recibo X); `PuntoCierre.cuentaId String?` + `@@index([cuentaId])`. Migración 76: los dos `ALTER TABLE ... ADD COLUMN`, el índice y `UPDATE "PuntoCierre" c SET "cuentaId" = (SELECT k."id" FROM "PuntoCuenta" k WHERE k."sucursal" = c."sucursal" AND k."tipo" = 'efectivo' ORDER BY k."creadoEn" LIMIT 1) WHERE c."cuentaId" IS NULL;`. `npx prisma generate`. `limpiarCuenta` y `cuentaDe`/`guardarCuenta` llevan el campo; el control de duplicado en `guardarCuenta`.
- [ ] **Step 4:** Pruebas pasan; `npx tsc --noEmit -p .` limpio.
- [ ] **Step 5:** Commit.

### Task 3: El cierre por caja (servidor)

**Files:**
- Modify: `src/lib/punto-cierres.ts`, `src/app/sistema/cierres/route.ts`, `src/app/sistema/documentos/route.ts`

**Interfaces:**
- Consumes: Task 1 (`cajasDeCierre`, `cajasPartidas`, `plataDeCaja`, `claseDeDoc`, `CajaEfe`, `DocPlata`), Task 2 (`cuentaId`, `comprobantes`).
- Produces:
  - `cajasEfeDe(db: Db, sucursal: string): Promise<CajaEfe[]>` (cuentas de efectivo de la sucursal por `creadoEn` asc).
  - `CierreGuardado.cuentaId: string | null`; `EstadoCaja.caja: CajaDeCierre`.
  - `estadoCaja(sucursal: string, cuentaId?: string | null): Promise<EstadoCaja>` (sin `cuentaId`: la primera de `cajasDeCierre`).
  - `estadosDeCajas(sucursal: string): Promise<(CajaDeCierre & { abierta: boolean; vieja: boolean })[]>`.
  - `porQueNoCobra(sucursal: string, nombre: string, tipoDoc: string): Promise<string | null>` — partida: mira la caja de `claseDeDoc(tipoDoc)` y nombra la caja en el mensaje; sin partir, como hoy.
  - `cerrarCaja(p & { cuentaId?: unknown })`, `eliminarCierre` (la última de esa misma caja), `resetearCaja(sucursal, cuentaId: string | null)` (null = todas las de la sucursal).
- Reglas: `ultimoDe(db, sucursal, cuentaId)` filtra por `cuentaId` (con `null` = `cuentaId IS NULL`). `efectivoEntre(db, sucursal, caja, desde, hasta)`: `clase "todo"` → el SQL de hoy sin cambios; si no, trae los comprobantes en efectivo del rango y los eliminados en el rango (con `LEFT JOIN` a su factura para `facturaTipo`/`facturaCajaId`), arma `DocPlata[]` y usa `plataDeCaja` (los eliminados restan); movimientos solo de `cuentaId`. Lock `"punto-cierre:" + sucursal + ":" + (cuentaId ?? "")`. Al crear el cierre guarda `cuentaId`. `detalleCierre` filtra igual (los renglones por `cajaDelDoc`) y el PDF lleva el nombre de la caja junto a la sucursal cuando está partida.
- Ruta: GET `?suc=` devuelve además `cajas` (de `estadosDeCajas`) y acepta `&caja=ID`; POST abrir/cerrar/resetear aceptan `caja`; `registrar` nombra la caja. `documentos/route.ts` pasa `limpio.doc.tipo` a `porQueNoCobra`.

- [ ] **Step 1:** Implementar (lo que tiene lógica propia ya está probado en Task 1).
- [ ] **Step 2:** `npx tsc --noEmit -p .`, eslint, suite → limpio.
- [ ] **Step 3:** Commit.

### Task 4: La venta va sola a su caja (servidor)

**Files:**
- Modify: `src/lib/punto-documentos.ts` (`crear`, ~549)

**Interfaces:**
- Consumes: `cajasEfeDe` (Task 3), `cajasPartidas`, `claseDeDoc` (Task 1).
- Produces: en una sucursal partida, si la forma es efectivo (`/^\s*01\s*[-.]/` o "efectivo"), `datos.caja` = la caja de `claseDeDoc(d.tipo)`, venga lo que venga de la pantalla (si vino una caja de efectivo de esa sucursal o ninguna). Lo demás (Mercado Pago, banco, sin partir) igual que hoy.

- [ ] **Step 1:** Implementar; tsc/eslint/suite limpios.
- [ ] **Step 2:** Commit.

### Task 5: El recibo se reparte entre las cajas (servidor)

**Files:**
- Modify: `src/lib/punto-cobranzas.ts` (`cobrar`, ~181-245)

**Interfaces:**
- Consumes: `repartirCobranza`, `cajasPartidas` (Task 1), `cajasEfeDe` (Task 3).
- Produces: con `cuenta` de efectivo y su sucursal partida, un movimiento por cada parte de `repartirCobranza(a.imputaciones con el tipo de su Pendiente, a.monto, partidas, cuenta.id)`, todos con el mismo `idLocal` y `grupo` (`@@unique([idLocal, cuentaId])` lo permite; `anularCobranza` anula por `grupo`). La cobranza guarda `cuentaId`/`cuentaNombre` de la elegida. El pago a cuenta y la devolución, como hoy.

- [ ] **Step 1:** Implementar; tsc/eslint/suite limpios.
- [ ] **Step 2:** Commit.

### Task 6: La pantalla (punto.ts)

**Files:**
- Modify: `src/app/sistema/punto.ts`

**Interfaces:**
- Consumes: GET `/sistema/cuentas` (cuentas con `comprobantes`), GET/POST `/sistema/cierres` con `caja` y `cajas` (Task 3).
- Produces:
  - Gerencia → Cuentas (formulario ~12612): select `ctaPara` ("Todos los comprobantes" / "Solo facturas y sus notas (ARCA)" / "Solo Recibo X"), visible solo con tipo efectivo; se manda como `comprobantes`; en la lista, la marca al lado del nombre.
  - Venta (`cajasPara`/`cajaVta`/`pintarCajaVta` ~7056-7090, `cerrar` ~7003-7018): en efectivo con la sucursal partida, el selector muestra deshabilitado "Va sola: factura → <arca>, Recibo X → <x>"; `cerrar` pone `doc.cuentaId` = la de su clase (`conComp` → arca, si no → x) y `cajaNoCobra(S.suc, clase)` mira esa caja (de `cajas` del GET).
  - Caja (`EFE`, `pintarEfectivo`/`dibujarEfectivo` ~11660-11830): `EFE.caja`; con `d.cajas.length > 1`, botones arriba de la tarjeta para elegir la caja ("EFECTIVO · facturas" / "EFECTIVO 2 · Recibo X", con abierta/cerrada); el GET y el POST abrir/cerrar llevan `caja`; el subtítulo y los avisos nombran la caja; el reset de Gerencia (~11869) por caja; en las listas de cierres, el nombre de la caja.
  - Cobranza (modal de cobro de cuenta corriente, ~23940): con efectivo y la sucursal partida, una nota "La plata se reparte sola: lo de facturas a <arca>, lo de Recibo X y pedidos a <x>; lo que quede a favor, a la caja elegida."
- Ruling ya tomado: el diseño dice "una tarjeta por caja"; se hace con un selector de caja dentro de la misma tarjeta (mismo resultado, menos código duplicado).

- [ ] **Step 1:** Parchear con Python; `chequear-punto.mjs` sin errores.
- [ ] **Step 2:** Probar en el simulador local (scratchpad `servir-gasto.mjs`, launch "punto-gasto", puerto 8932): selector de caja en Caja con dos cajas inventadas, el formulario de cuentas, el selector de la venta.
- [ ] **Step 3:** tsc/eslint/suite; commit.

### Task 7: Versión, memoria, publicar

- [ ] **Step 1:** V.0.12.76 con su entrada (qué cambia y que hasta marcar las cajas todo sigue igual).
- [ ] **Step 2:** Memoria: nueva `conesa_dos_cajas_efectivo.md` + línea en MEMORY.md.
- [ ] **Step 3:** Push a main; esperar `/sistema/version` = V.0.12.76.
- [ ] **Step 4:** Pedir a Damián el OK para armar las cajas (marcar EFECTIVO/CAJA MOSTRADOR "Solo facturas" y crear "EFECTIVO 2" "Solo Recibo X" en las tres, con la caja cerrada).

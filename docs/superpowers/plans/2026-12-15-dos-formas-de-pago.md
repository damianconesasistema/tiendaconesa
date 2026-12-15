# Dos formas de pago en una venta — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el que cobra en Punto pueda partir una venta en dos formas de pago sin recargo, cada una con su monto y su caja, y que cierres, saldos, informes y PDF lo cuenten por parte.

**Architecture:** Las reglas puras van en un archivo nuevo sin imports (`src/lib/punto-pago-mixto.ts`). El comprobante guarda `datos.pagos` (las dos partes, la principal primero) además de `forma` y `caja` de siempre: sin `pagos`, nada cambia. El servidor valida y resuelve la caja de cada parte al emitir; el cierre de efectivo toma solo la parte en efectivo; los saldos de cuentas suman cada parte en su caja; la pantalla arma las partes y las muestra.

**Tech Stack:** Next.js + TypeScript, Prisma `$queryRaw` sobre Postgres 18 (JSONB), página de Punto como string en `src/app/sistema/punto.ts`, pruebas `node --test` en `scripts/pruebas/`.

**Spec:** `docs/superpowers/specs/2026-12-15-dos-formas-de-pago-design.md`

## Global Constraints

- Dos partes exactamente; las dos formas sin recargo: prefijos `01`–`05` (Efectivo, Transferencia, QR o billetera, Débito, Crédito 1 pago). Nada de cuotas (`06`, `07`) ni cuenta corriente (`08`).
- Solo en un cobro: comprobante `factura` o `sin-comprobante`. Nunca en presupuesto ni pedido interno.
- La suma de las partes es el total al centavo.
- Con dos formas no hay pago en dólares.
- Un comprobante sin `datos.pagos` se cuenta exactamente como hoy.
- Nada de `src/lib/afip` ni de lo que se manda a ARCA cambia.
- Montos de ejemplo en pruebas: inventados (repo público). El caso: $100.000 efectivo + $700 transferencia = $100.700.
- Versión **V.0.12.107** con entrada en `src/lib/version.ts`. Commits terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No se publica (push) sin el OK de Damián.

## Review Focus

1. Se pone el monto de la otra forma y después se cambian artículos: si el total queda en o por debajo de ese monto, no emite y lo dice (prueba en Task 4: `partesVta` con monto ≥ total).
2. Venta de una sola forma: cierres, saldos, informes y PDF idénticos a hoy (pruebas en Task 1 y 4: sin `pagos` devuelve lo de siempre).
3. Comprobante con dos formas eliminado: el cierre de efectivo devuelve solo la parte en efectivo (Task 1: `conParteEfectivo` se usa igual para cobrados y devueltos).
4. Razón social con dos cajas de efectivo: la parte en efectivo de una factura va a la caja de facturas, la de un Recibo X a la de Recibo X (Task 2: mismo `cajaDeVentaEfectivo` que la principal; se revisa en la revisión final).
5. Centavos: `100000.5 + 699.5` suma `100700` sin error de coma flotante (Task 1).

---

### Task 1: Reglas puras de la venta con dos formas

**Files:**
- Create: `src/lib/punto-pago-mixto.ts` (sin imports)
- Test: `scripts/pruebas/punto-pago-mixto.test.ts`

**Interfaces:**
- Produces:
  - `type ParteNueva = { forma: string; monto: number; cuentaId: string | null }`
  - `type ParteGuardada = { forma: string; monto: number; caja?: { id: string; nombre: string; tipo: string } }`
  - `esEfectivoForma(f: unknown): boolean` — `/^\s*01\s*[-.]/` o `/efectivo/i` (lo mismo que `cajaParaCobro`).
  - `formaSinRecargo(f: unknown): boolean` — `/^\s*0[1-5]\s*[-.]/`.
  - `limpiarPagos(x: unknown, total: number, forma: string): { pagos: ParteNueva[] } | { error: string } | null` — `null` si `x == null`.
  - `parteEfectivo(pagos: unknown): { monto: number; cajaId: string | null } | null` — suma las partes en efectivo; caja de la primera; `null` si no es arreglo o no hay efectivo.
  - `conParteEfectivo<T extends { total: number; cajaId: string | null; pagos?: unknown }>(fila: T): T` — con `pagos` arreglo: `total` = parte en efectivo (0 si no hay), `cajaId` = su caja; sin `pagos`: la misma fila.
  - `cambioEnVentaPartida(prev: Record<string, unknown>, nuevo: { forma: string; total: number }, totalAntes: number): string | null`
  - `textoFormasPago(datos: { forma?: unknown; pagos?: unknown }, pesos: (n: number) => string): string`

- [ ] **Step 1: Write the failing tests** — `scripts/pruebas/punto-pago-mixto.test.ts`:
  - `limpiarPagos(null, 100700, "01-Efectivo")` → `null`.
  - Caso Daniel: `limpiarPagos([{forma:"01-Efectivo",monto:100000,cuentaId:"caja1"},{forma:"02-Transferencia",monto:700,cuentaId:"banco1"}], 100700, "01-Efectivo")` → `{ pagos: [ {forma:"01-Efectivo",monto:100000,cuentaId:"caja1"}, {forma:"02-Transferencia",monto:700,cuentaId:"banco1"} ] }`.
  - Centavos: partes `100000.5` y `699.5`, total `100700` → ok.
  - Errores, con estos textos exactos:
    - no arreglo, o largo ≠ 2 → `"Las formas de pago no llegaron bien. No se emitió nada."`
    - la primera no es `forma` → `"La primera forma de pago tiene que ser la de la venta. No se emitió nada."`
    - alguna con `06-`, `07-` u `08-` → `"Con dos formas de pago, las dos tienen que ser sin recargo (efectivo, transferencia, QR, débito o crédito en 1 pago). No se emitió nada."`
    - las dos iguales → `"Las dos formas de pago son la misma: elegí otra. No se emitió nada."`
    - monto ≤ 0 o no número → `"Cada forma de pago tiene que tener un monto. No se emitió nada."`
    - suma ≠ total (100000 + 600 con total 100700) → `"Las dos formas de pago no suman el total de la venta. No se emitió nada."`
  - `cuentaId` que no es string `/^[\w-]{1,40}$/` → `null`.
  - `parteEfectivo([{forma:"01-Efectivo",monto:100000,caja:{id:"caja1",nombre:"Efectivo",tipo:"efectivo"}},{forma:"02-Transferencia",monto:700}])` → `{ monto: 100000, cajaId: "caja1" }`; sin efectivo → `null`; `undefined` → `null`.
  - `conParteEfectivo({ tipo:"factura", total:100700, cajaId:"banco1", pagos:[…las de arriba…] })` → `total: 100000, cajaId: "caja1"`; la misma fila sin `pagos` → idéntica (`deepEqual`).
  - `cambioEnVentaPartida({ forma:"01-Efectivo", pagos:[…] }, { forma:"01-Efectivo", total:100700 }, 100700)` → `null`; con total 101000 o forma `"02-Transferencia"` → `"Esa venta se cobró con dos formas de pago: para cambiarle el total o la forma, eliminala y cobrala de nuevo."`; `prev` sin `pagos` → `null` siempre.
  - `textoFormasPago({ forma:"01-Efectivo", pagos:[…] }, n => "$ " + n)` → `"Efectivo $ 100000 + Transferencia $ 700"`; sin pagos `{ forma:"02-Transferencia" }` → `"Transferencia"` (sin el prefijo `NN-`).

- [ ] **Step 2: Run** `node --test scripts/pruebas/punto-pago-mixto.test.ts` — Expected: FAIL (no existe el módulo).
- [ ] **Step 3: Implement** `src/lib/punto-pago-mixto.ts` con las firmas de arriba. Comparar montos en centavos (`Math.round(n * 100)`); los montos guardados, redondeados a 2 decimales.
- [ ] **Step 4: Run** el mismo comando — Expected: PASS.
- [ ] **Step 5: Commit** `git add src/lib/punto-pago-mixto.ts scripts/pruebas/punto-pago-mixto.test.ts` — "Punto: reglas de la venta cobrada con dos formas de pago".

### Task 2: Emitir y editar con dos formas, y el PDF

**Files:**
- Modify: `src/lib/punto-documentos.ts` (`DocumentoNuevo`, `limpiarDocumento` ~l.250, `crear` ~l.565-620, `editar` ~l.860-905)
- Modify: `src/lib/punto-pdf.ts:388,398`

**Interfaces:**
- Consumes: `limpiarPagos`, `cambioEnVentaPartida`, `textoFormasPago`, `esEfectivoForma` (Task 1).
- Produces: el comprobante guarda `datos.pagos: ParteGuardada[]` (principal primero). El cuerpo del POST trae `pagos: { forma, monto, cuentaId }[] | null`.

- [ ] **Step 1:** `DocumentoNuevo.pagos: unknown`; en `limpiarDocumento`, `pagos = letra === "X" ? null : o.pagos ?? null`.
- [ ] **Step 2:** En `crear`, pasar la resolución de caja de hoy (`sola` / `cuentaId` + `cajaParaCobro`) a un helper local `cajaDeParte(forma: string, cuentaId: string | null): Promise<{ caja: {id,nombre,tipo} | null } | { error: string }>`, y usarlo para la principal como hoy.
- [ ] **Step 3:** Si `d.pagos != null`: tipo distinto de `factura`/`sin-comprobante` → `"Dos formas de pago, solo en una factura o un Recibo X. No se emitió nada."`; con `d.dolares` → `"En una venta con dos formas de pago no se cobra en dólares. No se emitió nada."`; `limpiarPagos(d.pagos, d.total, d.forma)` con error → ese error. La primera parte usa la caja ya resuelta de la principal; la segunda, `cajaDeParte(parte.forma, parte.cuentaId)`. Guardar `datos.pagos` con `{ forma, monto, ...(caja ? { caja } : {}) }`.
- [ ] **Step 4:** En `editar`, antes de armar `datos`: `const no = cambioEnVentaPartida(prev, { forma: d.forma, total: d.total }, Number(actual.total)); if (no) return { error: no };` y conservar `...(Array.isArray(prev.pagos) ? { pagos: prev.pagos } : {})`.
- [ ] **Step 5:** `punto-pdf.ts`: la línea `Forma de pago:` (388) y la `Condición de venta:` (398) usan `textoFormasPago(dt, pesos)` cuando hay `pagos`; sin `pagos`, igual que hoy.
- [ ] **Step 6: Run** `npx tsc --noEmit -p .` — Expected: exit 0. `node --test scripts/pruebas/*.test.ts` — Expected: todo PASS.
- [ ] **Step 7: Commit** — "Punto: el comprobante guarda y valida las dos formas de pago".

### Task 3: Cierre de efectivo y saldos de las cuentas

**Files:**
- Modify: `src/lib/punto-cierres.ts` (`PESOS_DE` l.144, `docsEfectivo` l.186, `efectivoEntre` l.262-271, detalle l.545-550)
- Modify: `src/lib/punto-cuentas.ts` (`ventasCobradasPorCuenta` l.197)

**Interfaces:**
- Consumes: `conParteEfectivo` (Task 1).

- [ ] **Step 1:** Fragmento `EFECTIVO_EN(datos: Prisma.Sql)` = `(COALESCE(datos->>'forma','') LIKE '01-Efectivo%' OR jsonb_path_exists(COALESCE(datos->'pagos','[]'::jsonb), '$[*] ? (@.forma starts with "01-Efectivo")'))`; reemplaza los cuatro `LIKE '01-Efectivo%'` (con `d."datos"` o `"datos"` según la consulta).
- [ ] **Step 2:** `PESOS_DE` suma una primera rama: con `pagos` arreglo, `(SELECT COALESCE(SUM((p->>'monto')::float8),0) FROM jsonb_array_elements("datos"->'pagos') p WHERE p->>'forma' LIKE '01-Efectivo%')`. `USD_DE` no cambia (con dos formas no hay dólares).
- [ ] **Step 3:** `docsEfectivo` y la consulta del detalle traen `d."datos"->'pagos' AS "pagos"` y pasan cada fila por `conParteEfectivo` antes de usarla (`FilaPlata` y `Doc` suman `pagos?: unknown`).
- [ ] **Step 4:** `ventasCobradasPorCuenta`: `LEFT JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(d."datos"->'pagos')='array' THEN d."datos"->'pagos' ELSE '[]'::jsonb END) AS p("v") ON TRUE`; cuenta = `CASE WHEN p."v" IS NOT NULL THEN p."v"->'caja'->>'id' ELSE COALESCE(d…caja, f…caja) END`; monto = `CASE WHEN p."v" IS NOT NULL THEN COALESCE((p."v"->>'monto')::float8,0) ELSE <lo de hoy> END`.
- [ ] **Step 5: Run** `npx tsc --noEmit -p .` y `node --test scripts/pruebas/*.test.ts` — Expected: exit 0 / PASS. Si hay Postgres local, correr las dos consultas contra datos inventados; si no, queda para la revisión final (anotarlo).
- [ ] **Step 6: Commit** — "Punto: el cierre de efectivo y los saldos cuentan cada forma de pago por su lado".

### Task 4: La pantalla de Punto

**Files:**
- Modify: `src/app/sistema/punto.ts`
- Test: `scripts/pruebas/punto-pago-mixto-pantalla.test.ts` (saca el bloque entre `/* [pagoMixto:ini]` y `/* [pagoMixto:fin]`, como `punto-acopio-pantalla.test.ts`)

**Interfaces:**
- Consumes: el cuerpo `pagos` de Task 2.
- Produces (en el bloque marcado, sin globales):
  - `partesVta(forma, total, otra)` → `null` si `!otra`; `{ partes: [{forma, monto}, {forma, monto}] }` o `{ error }`.
  - `repartoPorForma(forma, cobrado, pagos)` → `[[forma, monto], …]`.
  - `formasTxtVta(forma, pagos, corta)` → `"Efectivo + Transferencia"` o `corta(forma)`.

- [ ] **Step 1: Write the failing tests:**
  - `partesVta("01-Efectivo", 100700, { forma:"02-Transferencia", monto:700 })` → `{ partes: [{forma:"01-Efectivo",monto:100000},{forma:"02-Transferencia",monto:700}] }`.
  - monto `100700` o `120000` (≥ total) → `{ error: "La otra forma de pago es igual o más que el total: corregí el monto." }`; monto `0` → `{ error: "Poné cuánto paga con la otra forma de pago." }`; misma forma → `{ error: "Elegí otra forma de pago distinta de la de arriba." }`; forma `"06-Tarjeta de crédito 3 cuotas"` → `{ error: "Con dos formas de pago, las dos tienen que ser sin recargo." }`.
  - `repartoPorForma("01-Efectivo", 5000, null)` → `[["01-Efectivo", 5000]]`; con las dos partes → `[["01-Efectivo",100000],["02-Transferencia",700]]`.
  - `formasTxtVta("01-Efectivo", partes, f => f.replace(/^\d+-/, ""))` → `"Efectivo + Transferencia"`; sin partes → `"Efectivo"`.
- [ ] **Step 2: Run** `node --test scripts/pruebas/punto-pago-mixto-pantalla.test.ts` — Expected: FAIL (falta la marca).
- [ ] **Step 3:** El bloque marcado con las tres funciones.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: La venta.** `S.otra = null | { forma, monto, caja }`. Debajo del campo Caja, `<div id="vtaOtra">` que pinta `pintarOtraVta()`: botón «+ Otra forma de pago» si `puede("cobrar")` y `formaSinRecargo(S.forma)`; abierto: select de formas sin recargo distintas de `S.forma`, monto, select de caja (`cajasPara(S.suc, forma)`, el efectivo va solo como en `pintarCajaVta`), botón ×, y el renglón «Efectivo $100.000 · Transferencia $700» (se actualiza sin repintar el formulario: trampa del foco). Si `S.forma` pasa a cuotas o cuenta corriente, `S.otra = null`. `S.otra = null` también al terminar de emitir y en los cinco lugares que cargan un comprobante en la venta (l.16205, 16256, 16377, 16418, 16451).
- [ ] **Step 6: Emitir** (~l.7425-7450). En un cobro con `S.otra`: `partesVta` con error → toast y no emite; caja de la otra parte (efectivo con cajas partidas → `pvta[claseVta].id`; si no, la elegida o la única) y si falta → `"Elegí en qué caja entra la otra forma de pago."`; `doc.pagos = [{forma:S.forma, monto, cuentaId: doc.cuentaId || null}, {forma, monto, cuentaId}]`. La ventana «Cobro en efectivo» pide solo la parte en efectivo: `pedirEfectivo(monto, true)` con el segundo parámetro que esconde «Paga en dólares». En un presupuesto o pedido interno, `S.otra` no se manda.
- [ ] **Step 7: Mostrar.** `ventaDeDocumento` suma `pagos` (lista `{forma, monto}` o `null`); lista de Caja (l.12716) y Excel de ventas (l.15044) usan `formasTxtVta`; «Por forma de pago» (l.12722) y la tabla de tarjetas (l.14466) suman con `repartoPorForma`; el detalle del comprobante (l.15730) dice «Forma de pago: Efectivo $ 100.000,00 (entró en …) + Transferencia $ 700,00 (entró en …)».
- [ ] **Step 8: Run** `node --test scripts/pruebas/*.test.ts` y `npx tsc --noEmit -p .` — Expected: PASS / exit 0. Probar la página con Punto sin login (memoria `reference_punto_probar_sin_login`): el botón aparece, arma las partes, la ventana de efectivo pide la parte.
- [ ] **Step 9: Commit** — "Punto: «+ Otra forma de pago» al cobrar".

### Task 5: Versión y ayuda

**Files:**
- Modify: `src/lib/version.ts` (`APP_VERSION = "V.0.12.107"` y entrada nueva arriba de la V.0.12.106)
- Modify: `src/lib/punto-ayuda.ts` (una línea en la ayuda de la venta/cobro sobre «+ Otra forma de pago»)

- [ ] **Step 1:** Entrada de versión con la cita de Damián ("tenemos que poner 2 modalidades de pago para cuando se hace un venta") y qué hace, en el tono de las anteriores.
- [ ] **Step 2: Run** `node --test scripts/pruebas/*.test.ts` (incluye `punto-ayuda.test.ts`) y `npx tsc --noEmit -p .` — Expected: PASS / exit 0.
- [ ] **Step 3: Commit** — "V.0.12.107: cobrar una venta con dos formas de pago".

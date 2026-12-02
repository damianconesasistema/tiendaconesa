# Cuenta corriente con saldo a favor — plan de trabajo

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que un cliente habilitado deje plata a cuenta y compre contra ese saldo, que solo
alguien con el permiso "Habilitar cuenta corriente" habilite clientes, y que el servidor no
deje vender en cuenta corriente fuera de esas reglas.

**Architecture:** Se extiende la cuenta corriente que ya existe (V.0.11.289). El saldo se
**calcula** (no se guarda): una función pura nueva, `cuentaCorriente`, en
`src/lib/punto-cobranzas-reglas.ts`, aplica los pagos a cuenta a las ventas que se deben, de la
más vieja a la más nueva, por cliente y razón social. El pago a cuenta y la devolución son filas
de `PuntoCobranza` con una columna `tipo`. El control al vender vive en un archivo nuevo,
`src/lib/punto-cc.ts`, que llama `crear()`/`editar()` de `punto-documentos.ts` antes del CAE.

**Tech Stack:** Next.js 16 (rutas en `src/app/sistema/*/route.ts`), Prisma + Postgres 18,
TypeScript, `node --test` sobre módulos puros, la página de Punto como un string gigante en
`src/app/sistema/punto.ts` (las barras invertidas van dobles adentro).

**Spec:** `docs/superpowers/specs/2026-12-02-cuenta-corriente-saldo-a-favor-design.md`

## Global Constraints

- Repo público: **nada de datos reales** (clientes, montos, usuarios) en código, pruebas ni docs.
- La plata se suma en **centavos enteros** (`cent()`/`pesos()` como en `punto-cobranzas-reglas.ts`).
- Los módulos de reglas (`punto-cobranzas-reglas.ts`) **no importan nada**: los prueba `node --test`.
- Rutas de `/sistema`: los errores van con **200 y `{error}`** (Cloudflare tapa los 5xx).
- Razones sociales: `srl`, `cnc`, `tsl`. La plata de una no paga deudas de otra.
- El **límite es uno solo** para las tres razones sociales; el **saldo a favor es por razón social**.
- Permiso nuevo: id **`habilitarcc`**, nombre **"Habilitar cuenta corriente"**. No da ninguna área.
- `PuntoCobranza.tipo`: **`"cobranza"`** (por defecto), **`"a-cuenta"`**, **`"devolucion"`**.
- Movimiento de la devolución en Cuentas y gastos: tipo **`"devolucion"`**, monto **negativo**;
  no entra en `TIPOS_MOVIMIENTO` (no se anota a mano) ni en `resumenGastos`.
- La forma de pago de cuenta corriente sigue siendo `08-Cuenta corriente 30 días` (`esCuentaCorriente`).
- No se toca nada de ARCA: el control corre **antes** de `caeParaPunto`.
- Toca cobros: **no se publica sin el OK de Damián**. Versión nueva en `src/lib/version.ts`
  (formato `V.0.12.NN`, la siguiente libre) con la entrada en castellano.
- Pruebas: `node --test scripts/pruebas/*.test.ts` (hoy 110, todas pasan). Tipos:
  `timeout 550 npx tsc --noEmit -p tsconfig.json`.

## Review Focus

1. **Dos cobros a la vez del mismo cliente** (dos cajas, doble clic): el segundo tiene que ver
   el saldo ya gastado por el primero → lock por cliente dentro de la transacción (Task 3).
2. **Venta con CAE pedida y el control falla después**: nunca; el control va antes del CAE y en
   la misma transacción (Task 4).
3. **Editar una venta en cuenta corriente que ya está pagada con saldo** y subirle el total: el
   control se hace sin contar esa misma venta (Task 4).
4. **Anular un pago a cuenta que ya se usó**: avisa cuánto vuelve a deberse y pide confirmar
   (Task 6).
5. **Cliente con el mismo CUIT/DNI en dos fichas**: sus ventas escritas a mano no se juntan con
   ninguna (Task 2).

Los puntos 1 a 3 dependen de la base (no hay Postgres local): los prueba el Task 9, Step 1.
El 4 y el 5 tienen prueba pura (Task 2).

---

### Task 1: Base y permiso

**Files:**
- Create: `prisma/migrations/65_punto_cc_saldo_a_favor/migration.sql`
- Modify: `prisma/schema.prisma` (`model PuntoCliente`, `model PuntoCobranza`)
- Modify: `src/lib/punto-permisos.ts` (`ACCIONES_PUNTO`)
- Test: `scripts/pruebas/punto-sucursales.test.ts`

**Interfaces:**
- Produces: columnas `PuntoCliente.ccHabilitada Boolean @default(false)`,
  `PuntoCobranza.tipo String @default("cobranza")`, `PuntoCobranza.saldoDespues Float?`
  (saldo del cliente en esa razón social después de esa fila; positivo = debe, negativo = a favor).
  Permiso `habilitarcc`.

- [ ] **Step 1: Prueba que falla**

```ts
test("permiso Habilitar cuenta corriente: suelto, lo tienen los de todo", () => {
  assert.ok(ACCIONES_PUNTO.some((a) => a.id === "habilitarcc" && a.nombre === "Habilitar cuenta corriente"));
  assert.ok(permisosEfectivos(null).includes("habilitarcc"));
  assert.equal(permisosEfectivos(["venta", "caja", "cobrar"]).includes("habilitarcc"), false);
  assert.ok(puedePunto(["venta", "habilitarcc"], "habilitarcc"));
});
```

- [ ] **Step 2:** `node --test scripts/pruebas/punto-sucursales.test.ts` → FAIL (no existe).
- [ ] **Step 3:** Agregar a `ACCIONES_PUNTO`
  `{ id: "habilitarcc", nombre: "Habilitar cuenta corriente", ayuda: "Habilita la cuenta corriente de un cliente y le pone el límite. No da acceso a Gerencia." }`
  con un comentario que cite a Damián. Migración (idempotente, como las otras):

```sql
ALTER TABLE "PuntoCliente" ADD COLUMN IF NOT EXISTS "ccHabilitada" BOOLEAN NOT NULL DEFAULT false;
UPDATE "PuntoCliente" SET "ccHabilitada" = true WHERE "limite" > 0;
ALTER TABLE "PuntoCobranza" ADD COLUMN IF NOT EXISTS "tipo" TEXT NOT NULL DEFAULT 'cobranza';
ALTER TABLE "PuntoCobranza" ADD COLUMN IF NOT EXISTS "saldoDespues" DOUBLE PRECISION;
```

  El `UPDATE` corre una sola vez (Prisma no repite una migración aplicada). Con comentario
  arriba explicando qué y por qué, como `64_punto_cobranzas_adjunto`.
- [ ] **Step 4:** `npx prisma generate` y la prueba → PASS; todas las pruebas → PASS.
- [ ] **Step 5:** Commit `"Cuenta corriente: migración 65 y permiso Habilitar cuenta corriente"`.

---

### Task 2: Reglas puras del saldo

**Files:**
- Modify: `src/lib/punto-cobranzas-reglas.ts`
- Create: `scripts/pruebas/punto-cc.test.ts`

**Interfaces:**
- Produces (todo exportado desde `punto-cobranzas-reglas.ts`):
  - `type TipoCobranza = "cobranza" | "a-cuenta" | "devolucion"`; `TIPOS_COBRANZA`.
  - `CobranzaCC` suma opcionales `tipo?: TipoCobranza; monto?: number; sucursal?: string; clienteId?: string`
    (sin `tipo` = `"cobranza"`: las llamadas de hoy no cambian).
  - `Pendiente` suma `aCuenta: number` (lo que cubrió el saldo a cuenta); `debe` ya lo descuenta.
  - `type SaldoCC = { clave: string; clienteId: string; sucursal: string; debe: number; aFavor: number }`
  - `cuentaCorriente(docs: readonly DocCC[], notas: readonly DocCC[], cobranzas: readonly CobranzaCC[], docsRepetidos?: ReadonlySet<string>): { pendientes: Pendiente[]; saldos: SaldoCC[] }`
  - `calcularDeudas(...)` = `cuentaCorriente(...).pendientes`, misma firma + `docsRepetidos?`.
  - `saldoCCDe(saldos: readonly SaldoCC[], clienteId: string, sucursal: string): SaldoCC` (ceros si no hay).
  - `type ClienteCC = { id: string; nombre: string; ccHabilitada: boolean; limite: number }`
  - `revisarVentaCC(c: ClienteCC | null, sucursal: string, total: number, saldos: readonly SaldoCC[]): string | null`
  - `type PedidoACuenta = { idLocal: string; clienteId: string; forma: FormaCobro; cuentaId: string | null; dia: string | null; operacion: string; nota: string; monto: number }`
  - `limpiarPedidoACuenta(x: unknown, hoy: string): PedidoACuenta | string`
  - `type PedidoDevolucion = { idLocal: string; clienteId: string; cuentaId: string; dia: string | null; nota: string; monto: number }`
  - `limpiarPedidoDevolucion(x: unknown, hoy: string): PedidoDevolucion | string`
  - `revisarDevolucion(monto: number, s: SaldoCC): string | null`
  - `detalleACuenta(cliente: string, numero: number, forma: FormaCobro, operacion: string): string` y
    `detalleDevolucion(cliente: string, numero: number): string` (≤ 200, sin `< >`).
  - `avisoAnularACuenta(monto: number, aFavor: number): string | null` — si `aFavor < monto`:
    `` `Ya se usaron ${pesosTxt(usado)} de este pago: al anularlo, ${pesosTxt(usado)} vuelven a deberse.` ``
    (`usado = monto − aFavor`); si no, `null`.
  - `camposCCDelImport(viejo: { limite: number; ccHabilitada: boolean } | null, limiteExcel: number, puedeHabilitar: boolean): { limite: number; ccHabilitada: boolean }`
    — cliente que ya está: lo suyo, sin cambios; nuevo: con permiso `{ limiteExcel, limiteExcel > 0 }`,
    sin permiso `{ 0, false }`. (Vive acá porque este módulo es el que prueba `node --test`.)

**Reglas que fija este task** (las demás funciones de hoy no cambian de comportamiento):
- Pozo de cada (clienteId, sucursal) = Σ `a-cuenta` − Σ `devolucion`, sin anuladas.
- El pozo se aplica a los `Pendiente` de **esa misma clave (= clienteId) y sucursal**, en orden
  de fecha (ya vienen ordenadas), hasta cubrir su resto. Una venta cuya clave no es un id
  (`doc:`/`n:`) nunca recibe saldo. Lo que sobra es `aFavor` (nunca negativo).
- **CUIT/DNI repetidos:** un documento que está en `docsRepetidos`, o que aparece con dos
  clienteId distintos en las ventas, no se junta con ningún id (queda `"doc:" + doc`).
- `revisarVentaCC`: deuda total = Σ `debe` del cliente en las otras razones sociales +
  `max(0, debe − aFavor + total)` en la de esta venta. Error si supera `limite` (en centavos).
  Textos exactos (`pesosTxt` da `"$ 640.000,00"`):
  - sin cliente: `"Para vender en cuenta corriente elegí un cliente guardado."`
  - no habilitado: `` `${nombre} no tiene la cuenta corriente habilitada. La habilita el que tiene el permiso "Habilitar cuenta corriente".` ``
  - límite 0: `` `Le quedan ${pesosTxt(aFavor)} a favor y la venta es de ${pesosTxt(total)}. Anotá antes un pago a cuenta por ${pesosTxt(falta)}, o cobrala con otra forma.` ``
  - límite > 0: `` `Con esta venta debería ${pesosTxt(deuda)} y su límite es ${pesosTxt(limite)}. Anotá antes un pago a cuenta por ${pesosTxt(falta)}, o cobrala con otra forma.` ``
- `revisarDevolucion`: `monto > aFavor` → `` `Tiene ${pesosTxt(aFavor)} a favor en esta razón social: no se puede devolver más.` ``
- `limpiarPedidoACuenta` reusa las reglas de `limpiarPedidoCobranza` (idLocal, forma, cuenta,
  día) sin imputaciones; `clienteId` tiene que ser un id válido (`"Elegí el cliente."`);
  `monto` > 0 y ≤ `MONTO_MAXIMO`. `limpiarPedidoDevolucion`: igual, `cuentaId` obligatoria.

- [ ] **Step 1: Pruebas que fallan** en `scripts/pruebas/punto-cc.test.ts`, con un ayudante
  `venta(id, fecha, total, sucursal = "srl", cliente = "clienteAAAA1")` que arma un `DocCC`:

```ts
test("el pago a cuenta salda primero la venta más vieja", () => {
  const r = cuentaCorriente([venta("v1aaaaaa", "2026-12-01", 300), venta("v2aaaaaa", "2026-12-02", 500)], [],
    [aCuenta(600)]);
  assert.deepEqual(r.pendientes.map((p) => [p.aCuenta, p.debe]), [[300, 0], [300, 200]]);
  assert.deepEqual(pick(saldoCCDe(r.saldos, "clienteAAAA1", "srl")), { debe: 200, aFavor: 0 });
});
test("lo que sobra queda a favor", ...)            // a-cuenta 1_000_000, venta 360_000 → debe 0, aFavor 640_000
test("no se cruza entre razones sociales", ...)    // a-cuenta srl 1000, venta cnc 400 → cnc debe 400, srl aFavor 1000
test("la devolución baja el saldo a favor", ...)   // a-cuenta 1000, devolucion 300 → aFavor 700
test("lo anulado no cuenta", ...)                  // a-cuenta anulado → la venta debe todo
test("nota de crédito sobre una venta cubierta", ...) // venta 500, NC 100, a-cuenta 500 → debe 0, aFavor 100
test("la venta sin cliente guardado no recibe saldo", ...)
test("CUIT repetido: la venta a mano no se junta", ...) // docsRepetidos = {doc} → clave "doc:..."
test("revisarVentaCC: sin cliente y no habilitado", ...) // textos exactos de arriba
test("revisarVentaCC: límite 0", ...)   // aFavor 640_000: total 700_000 → texto con "$ 60.000,00"; total 640_000 → null
test("revisarVentaCC: límite y deuda en otra razón social", ...) // límite 500_000, debe cnc 300_000, venta srl 300_000 → error
test("revisarVentaCC: el saldo de una razón social no paga la otra", ...) // aFavor srl 1M, debe cnc 450_000, venta cnc 100_000, límite 500_000 → error
test("revisarDevolucion", ...)          // 701 con aFavor 700 → error; 700 → null
test("limpiarPedidoACuenta", ...)       // sin cliente, monto 0, sin cuenta (no cheque) → errores; uno bueno → objeto
test("avisoAnularACuenta", ...)         // (1000, 700) → "Ya se usaron $ 300,00 de este pago: al anularlo, $ 300,00 vuelven a deberse."; (1000, 1000) → null
test("camposCCDelImport", ...)          // viejo {500_000, true} → igual; nuevo con permiso 50_000 → {50_000, true}; nuevo sin permiso → {0, false}
```

- [ ] **Step 2:** `node --test scripts/pruebas/punto-cc.test.ts` → FAIL.
- [ ] **Step 3:** Implementar en `punto-cobranzas-reglas.ts` (con el comentario de cabecera
  actualizado: qué cambió en V.0.12.NN y por qué).
- [ ] **Step 4:** Todas las pruebas → PASS (las de `punto-cobranzas.test.ts` siguen pasando sin tocarlas).
- [ ] **Step 5:** Commit `"Cuenta corriente: reglas del saldo a favor"`.

---

### Task 3: Leer la cuenta y controlar al vender (base)

**Files:**
- Create: `src/lib/punto-cc.ts`
- Modify: `src/lib/punto-cobranzas.ts` (el cuerpo de `deudasCC` se muda a `punto-cc.ts`)

**Interfaces:**
- Consumes: Task 2.
- Produces (en `punto-cc.ts`, que **no importa** `punto-documentos.ts`: así `punto-documentos`
  lo puede importar sin ciclo):
  - `leerCuentaCC(db?: Prisma.TransactionClient | typeof prisma, opc?: { sinDoc?: string }): Promise<{ pendientes: Pendiente[]; saldos: SaldoCC[] }>`
    — la consulta de `deudasCC` de hoy, más las cobranzas con `tipo`, `monto`, `sucursal`,
    `clienteId`, más `docsRepetidos` (CUIT y DNI que están en más de un `PuntoCliente`).
    `sinDoc` saca un comprobante (para editar).
  - `bloquearCliente(tx: Prisma.TransactionClient, clienteId: string): Promise<void>` —
    `pg_advisory_xact_lock(hashtext('punto-cc:' || clienteId))`, como `bloquearArca`.
  - `controlarVentaCC(tx: Prisma.TransactionClient, v: { clienteId: string; sucursal: string; total: number; sinDoc?: string }): Promise<string | null>`
    — bloquea, lee el cliente (`nombre`, `ccHabilitada`, `limite`, `inactivo` → inactivo
    cuenta como no habilitado), lee la cuenta con `tx`, y devuelve `revisarVentaCC(...)`.
  - `punto-cobranzas.ts` sigue exportando `deudasCC(db)` (= `(await leerCuentaCC(db)).pendientes`)
    para no tocar a quien ya lo usa.

- [ ] **Step 1:** Mudar y extender. Sin prueba nueva de base (no hay Postgres local): lo
  cubren las reglas del Task 2 y los tipos.
- [ ] **Step 2:** `timeout 550 npx tsc --noEmit -p tsconfig.json` → sin errores; todas las pruebas → PASS.
- [ ] **Step 3:** Commit `"Cuenta corriente: leer la cuenta y controlar la venta"`.

---

### Task 4: El servidor no deja vender fuera de las reglas

**Files:**
- Modify: `src/lib/punto-documentos.ts` (`crear()` ~l.494, `editar()` ~l.678)

**Interfaces:**
- Consumes: `controlarVentaCC` (Task 3), `esCuentaCorriente`, `TIPOS_DEUDA` (reglas).

- [ ] **Step 1:** En `crear()`, adentro de la transacción, **después** de `ventaParaEmitir` y
  de armar `dePedido`, y **antes** de pedir número o `caeParaPunto`: si
  `TIPOS_DEUDA.includes(d.tipo) && esCuentaCorriente(d.forma) && !dePedido`, llamar
  `controlarVentaCC(tx, { clienteId: d.cliente.id, sucursal: d.sucursal, total: d.total })`;
  con error, `return { error }` (no se gasta número). El presupuesto no se controla.
- [ ] **Step 2:** En `editar()`, igual con `sinDoc: ed.id`, si el comprobante editado queda en
  cuenta corriente y es de `TIPOS_DEUDA`.
- [ ] **Step 3:** tsc y pruebas → PASS.
- [ ] **Step 4:** Commit `"Cuenta corriente: el servidor controla la venta antes del CAE"`.

---

### Task 5: Habilitar clientes

**Files:**
- Modify: `src/lib/punto-clientes.ts` (`ClienteGuardado` + `ccHabilitada`; alta, cambio e importación)
- Modify: `src/app/sistema/clientes/route.ts` (POST, PUT y un **PATCH** nuevo)

**Interfaces:**
- Produces: `PATCH /sistema/clientes` `{ yo, id, ccHabilitada: boolean, limite: number }` →
  `{ ok, cliente }`. Solo con `habilitarcc` (no pide la solapa Clientes). Registra en la
  actividad `"Punto: habilitó la cuenta corriente"` / `"…deshabilitó…"` con nombre y límite.
  El GET de clientes devuelve `ccHabilitada`.
- Reglas: POST y PUT rechazan un `limite` distinto del guardado sin `habilitarcc`
  (`"El límite lo cambia el que tiene Habilitar cuenta corriente."`) y nunca tocan
  `ccHabilitada`. El import de GBP no cambia `limite` ni `ccHabilitada` de un cliente que ya
  está; uno nuevo entra con `limite` del Excel y `ccHabilitada = limite > 0` solo si el que
  importa tiene `habilitarcc`, si no con 0 y `false`.

- [ ] **Step 1:** Implementar; el import usa `camposCCDelImport` (Task 2) para cada cliente.
- [ ] **Step 2:** tsc y pruebas → PASS.
- [ ] **Step 3:** Commit `"Cuenta corriente: habilitar clientes con su permiso"`.

---

### Task 6: Pago a cuenta, devolución y recibos

**Files:**
- Modify: `src/lib/punto-cobranzas.ts` (`pagarACuenta`, `devolverSaldo`, `anularCobranza`, `Cobranza.tipo/saldoDespues`)
- Modify: `src/app/sistema/cobranzas/route.ts`
- Modify: `src/lib/punto-cuentas-reglas.ts` (`TipoMovimiento` suma `"devolucion"`)
- Modify: `src/app/sistema/cuentas/route.ts` (`NOMBRE_TIPO.devolucion = "una devolución a un cliente"`)
- Modify: `src/lib/punto-recibo-pdf.ts`

**Interfaces:**
- Consumes: Tasks 2 y 3.
- Produces:
  - `pagarACuenta(p: PedidoACuenta, cliente: { id: string; nombre: string; doc: string }, sucursal: string, cuenta: Cuenta | null, quien: string, hoy: string): Promise<{ cobranza: Cobranza; yaEstaba: boolean } | string>`
    — una transacción: `bloquearCliente`, número con `siguienteRecibo`, fila `tipo "a-cuenta"`
    con `imputaciones: []` y `saldoDespues`, y el movimiento `"cobranza"` (+monto,
    `detalleACuenta`). Mismo idLocal repetido = devuelve lo guardado, como `cobrar`.
  - `devolverSaldo(p: PedidoDevolucion, cliente: {...}, sucursal: string, cuenta: Cuenta, quien: string, hoy: string): Promise<{ cobranza: Cobranza; yaEstaba: boolean } | string>`
    — bloquea, relee el saldo, `revisarDevolucion`, fila `tipo "devolucion"`, movimiento
    `tipo "devolucion"` con **monto negativo** (`detalleDevolucion`).
  - `anularCobranza(id: string, quien: string, motivo: string, confirmado: boolean): Promise<Cobranza | string | { aviso: string }>`:
    en un `a-cuenta` no confirmado, si `avisoAnularACuenta(monto, aFavor actual)` da texto,
    devuelve `{ aviso }` sin anular.
  - Ruta POST: `accion "a-cuenta"` (mismas reglas que `cobrar`: `puedeCobrar`, cuenta con
    `revisarCuenta`/`puedeMover`; el cliente tiene que estar **habilitado** y no inactivo;
    `cuerpo.sucursal` es la razón social de la caja en la que está, revisada con
    `esSucursalPunto` y con las sucursales del usuario), `accion "devolver"` (solo
    `puedeTodo` = permiso "cuentas"; misma `cuerpo.sucursal`), `accion "anular"` con
    `confirmado` (si vuelve `{aviso}`, la ruta contesta `{ aviso }`).
  - Ruta GET `?saldos=1`: cada saldo suma `porSuc: { [sucursal]: { debe, aFavor } }` y
    `aFavor` total; `docs[docId]` suma `aCuenta`. GET `?aFavor=1`: la lista "Con saldo a favor"
    `[{ clienteId, cliente, sucursal, aFavor }]`. GET de un cliente suma `saldos` (sus `SaldoCC`).
  - Recibo PDF: por `tipo` el título es "Recibo de cobranza" / "Recibo de pago a cuenta" /
    "Constancia de devolución" (con renglón para la firma del cliente), y una línea
    "Saldo después: a favor $ X" o "debe $ X" con `saldoDespues`. `nombreArchivoRecibo`
    según tipo.

- [ ] **Step 1: Prueba que falla** en `scripts/pruebas/punto-cuentas.test.ts`:
  `resumenGastos` con un movimiento `tipo "devolucion"` de −100 no suma gasto (total 0), y
  `saldoDe` de esa cuenta sí lo resta.
- [ ] **Step 2:** Implementar.
- [ ] **Step 3:** Un script en el scratchpad (como `scripts/preview-factura.mts`) que llama
  `generarReciboPdf` con un recibo de cada tipo inventado, guarda los tres PDF y se miran: título,
  "Saldo después" y la firma en la devolución.
- [ ] **Step 4:** tsc y pruebas → PASS.
- [ ] **Step 5:** Commit `"Cuenta corriente: pago a cuenta, devolución y recibos"`.

---

### Task 7: Pantalla — Venta

**Files:**
- Modify: `src/app/sistema/punto.ts`

**Interfaces:**
- Consumes: `ccHabilitada` del GET de clientes; `porSuc`/`aFavor` de `?saldos=1`; `PATCH /sistema/clientes`;
  `POST /sistema/cobranzas {accion:"a-cuenta"}`.

- [ ] **Step 1:** El cliente de la venta (mapeo ~l.16919) suma `cc: !!c.ccHabilitada`.
  `saldoSucCC(cliente, suc)` en la página devuelve `{ debe, aFavor }` de la razón social de la
  sucursal actual (de `SALDOS_CC`).
- [ ] **Step 2:** `condVtaDe` (~l.4550), `condDe` (~l.11113), `listaDe`, `entregaPorDe` miran
  `c.cc` en vez de `c.lim > 0`. La opción `08-Cuenta corriente 30 días` no se ofrece si
  `!c.cc`.
- [ ] **Step 3:** El cartel del cliente (~l.4633 y ~l.10574) dice "A favor $ X" o
  "Debe $ X de $ límite" en esa razón social (lo ven todos los que venden).
- [ ] **Step 4:** Con permiso `habilitarcc`: botón "Habilitar cuenta corriente" / "Cambiar
  límite" en el cliente elegido, que abre un cuadro chico (habilitada sí/no, límite) y manda el PATCH.
- [ ] **Step 5:** Al cobrar en cuenta corriente sin saldo suficiente (o si el servidor
  contesta el error de `revisarVentaCC`): botón "Anotar pago a cuenta por la diferencia" con el
  monto puesto, que abre el pago a cuenta (Task 8) y al terminar refresca `SALDOS_CC`.
- [ ] **Step 6:** Revisar la sintaxis del script de la página (cargar el string de `punto.ts`,
  sacar el `<script>` y pasarlo por `new Function`) y tsc → OK.
- [ ] **Step 7:** Commit `"Cuenta corriente: la venta muestra el saldo y habilita"`.

---

### Task 8: Pantalla — Clientes, Cobranzas y Comprobantes

**Files:**
- Modify: `src/app/sistema/punto.ts`

- [ ] **Step 1:** Ficha del cliente: "Cuenta corriente habilitada" y límite (editables solo
  con `habilitarcc`; si no, el campo `csLim` no se manda), el saldo en cada razón social, el
  estado de cuenta (ventas en cuenta corriente, notas, cobranzas, pagos a cuenta,
  devoluciones, con el saldo que va quedando), y los botones "Pago a cuenta" (el que cobra) y
  "Devolver saldo" (permiso "cuentas").
- [ ] **Step 2:** Cuadro "Pago a cuenta" (cliente, monto, forma, cuenta, día, operación, nota,
  adjunto), igual al de cobrar sin tildar ventas; al guardar baja el recibo. Cuadro "Devolver
  saldo" (monto, cuenta, día, nota) con la constancia.
- [ ] **Step 3:** Cobranzas: botón "Pago a cuenta", lista "Con saldo a favor" (de `?aFavor=1`),
  y en el historial el tipo de cada fila. Anular: si viene `{aviso}`, `confirm()` y reenvía con
  `confirmado: true`.
- [ ] **Step 4:** Comprobantes: una venta en cuenta corriente con `aCuenta > 0` y `debe 0`
  dice "Pagada con saldo a cuenta".
- [ ] **Step 5:** Sintaxis de la página y tsc → OK.
- [ ] **Step 6:** Commit `"Cuenta corriente: ficha, cobranzas y comprobantes"`.

---

### Task 9: Prueba completa, versión y publicación

**Files:**
- Modify: `src/lib/version.ts`

- [ ] **Step 1:** Prueba de punta a punta contra una base de verdad, si se puede levantar un
  Postgres local o en memoria (por ejemplo PGlite con su servidor de sockets) con las
  migraciones: crear cliente, habilitarlo con límite 0, pago a cuenta de 1.000.000, venta de
  360.000 (pasa), venta de 700.000 (rechazada con el texto), devolución de 100.000, anular el
  pago a cuenta (aviso). Si no se puede, decirlo y dejarlo para la prueba guiada del Step 4.
- [ ] **Step 2:** Versión `V.0.12.NN` con la entrada en castellano (qué cambia para el
  mostrador, el cajero y el encargado). Todas las pruebas y tsc → OK. Commit sin push.
- [ ] **Step 3:** **Preguntarle a Damián si se publica** (toca cobros). Con su OK: push,
  esperar Publicar, ver `/sistema/version`.
- [ ] **Step 4:** Tildarle "Habilitar cuenta corriente" al encargado que nombró Damián
  (Usuarios), y hacer con Damián una prueba chica con un cliente real antes de usarlo en serio.
- [ ] **Step 5:** Actualizar la memoria de Conesa (qué quedó y dónde).

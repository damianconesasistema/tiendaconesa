# Facturas de proveedor subidas y asociadas a pagos — plan de trabajo

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** En la ficha del proveedor se sube la factura (PDF o foto), la IA la lee, queda con su archivo; desde ahí se ingresa la mercadería por Adjuntar sin volver a subirla; en la agenda se asocia a los pagos y cada factura muestra cuánto está pagada.

**Architecture:** Las facturas siguen en el `Setting` `punto.proveedores.facturas` con campos nuevos; el archivo va en una tabla aparte (`PuntoFacturaPrvArchivo`). Los pagos guardan los números de factura en `PuntoPago.facturas`. El reparto pagado / falta es una función pura en las reglas, que el servidor aplica al listar.

**Tech Stack:** Next.js 16 (rutas en `src/app/sistema/*/route.ts`), Prisma 5.22 + Postgres, página entera en `src/app/sistema/punto.ts` (`PUNTO_HTML`), pruebas `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-10-facturas-de-proveedor-design.md`

## Global Constraints

- Todo texto en castellano.
- `PUNTO_HTML` (punto.ts): en el código insertado **sin backticks, sin `${` y sin barras invertidas**. Se parchea con scripts de Python con `limpio()`/`cambiar()` que exigen una sola coincidencia, y se chequea con `node <scratchpad>/chequear-punto.mjs src/app/sistema/punto.ts`.
- Las libs que prueba `node --test` **no importan archivos locales** (las reglas van sin imports).
- Nada real en `punto.ts` ni en las pruebas (repo público): CUIT, nombres y montos inventados.
- Los errores de las rutas van con 200 y `{error}` (Cloudflare tapa los 5xx).
- Sin scroll de costado en ninguna tabla.
- Antes de cada commit: `npx tsc --noEmit -p .`, `npx eslint <archivos tocados>`, `node --test scripts/pruebas/*.test.ts` (hoy 227 pasan).
- Commits terminan con `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No agregar los borrados de `.claude/skills/frontend-design/*`.
- Versión: subir `APP_VERSION` en `src/lib/version.ts` en 1 sobre la que haya al commitear (hoy V.0.12.73; otra sesión puede haberla subido) y su entrada en `VERSION_HISTORY`. Publicar = `git push origin main`.

## Review Focus

1. Una factura con total 0 (la IA no lo leyó y nadie lo completó): no tiene que dar "pagada" ni romper el reparto; muestra "sin total".
2. Un pago con más plata que sus facturas: el sobrante queda "a favor" y no se suma a otra factura que no eligió.
3. Montos que la IA devuelve con formato argentino ("1.234.567,89") o con signo `$`: se entienden bien.
4. Subir una factura cuyo número ya estaba (cargada a mano o por Adjuntar): no se duplica; queda una con el archivo.
5. "Ingresar la mercadería" con Adjuntar ya abierto con otro archivo: no lo cierra a mitad ni mezcla renglones.

---

### Task 1: La IA lee la cabecera completa de la factura

**Files:**
- Modify: `src/lib/punto-factura-ia.ts` (tipo `FacturaIA`, `facturaDeIA`)
- Modify: `src/lib/leer-comprobante.ts` (texto `INSTRUCCIONES`, ejemplo y regla de `"factura"`)
- Test: `scripts/pruebas/punto-factura-ia.test.ts`

**Interfaces:**
- Produces: `FacturaIA` suma `tipo?: string; fecha?: string; vence?: string; neto?: number; iva?: number; total?: number; dtoPago?: number`. Exporta `montoDeIA(s: unknown): number` (NaN si no se entiende) y `diaDeIA(s: unknown): string` ("" si no es una fecha válida).

- [ ] **Step 1: Pruebas que fallan**

```ts
test("montos de la IA: con punto o con coma, con $ o sin", () => {
  assert.equal(montoDeIA("1234.56"), 1234.56);
  assert.equal(montoDeIA("1.234.567,89"), 1234567.89);
  assert.equal(montoDeIA("$ 1,234,567.89"), 1234567.89);
  assert.equal(montoDeIA("15000"), 15000);
  assert.equal(montoDeIA(321.5), 321.5);
  assert.ok(Number.isNaN(montoDeIA("")));
  assert.ok(Number.isNaN(montoDeIA("abc")));
});
test("fechas de la IA: AAAA-MM-DD o DD/MM/AAAA, si existen", () => {
  assert.equal(diaDeIA("2026-12-05"), "2026-12-05");
  assert.equal(diaDeIA("05/12/2026"), "2026-12-05");
  assert.equal(diaDeIA("5-12-26"), "2026-12-05");
  assert.equal(diaDeIA("31/02/2026"), "");
  assert.equal(diaDeIA("mañana"), "");
});
test("la cabecera completa: tipo, fechas, neto, IVA, total y descuento por pago", () => {
  const f = facturaDeIA({ numero: "4-9427", tipo: "a", fecha: "05/12/2026", vence: "2026-12-20",
    neto: "100.000,00", iva: "21000", total: "121.000,00", dto_pago: "5" });
  assert.deepEqual(f, { numero: "0004-00009427", tipo: "A", fecha: "2026-12-05", vence: "2026-12-20",
    neto: 100000, iva: 21000, total: 121000, dtoPago: 5, descuentos: [] });
});
test("lo que no cierra no está: tipo raro, montos negativos, descuento de 100", () => {
  const f = facturaDeIA({ numero: "1-1", tipo: "Z", total: "-5", neto: "x", dto_pago: "100" });
  assert.deepEqual(f, { numero: "0001-00000001", descuentos: [] });
});
test("solo con el total ya es una factura", () => {
  assert.deepEqual(facturaDeIA({ total: "50000" }), { total: 50000, descuentos: [] });
});
```

- [ ] **Step 2:** `node --test scripts/pruebas/punto-factura-ia.test.ts` → FAIL (`montoDeIA` no existe).
- [ ] **Step 3:** Implementar en `punto-factura-ia.ts`. `montoDeIA`: número tal cual si es finito; texto sin `$` ni espacios; si tiene `.` y `,`, el que aparece último es el decimal y el otro se borra; si solo tiene `,`, es decimal, salvo varias comas (miles); si solo tiene varios `.`, son de miles. `diaDeIA`: `AAAA-MM-DD`, o `D/M/AA(AA)` con `/` o `-`, y la fecha tiene que existir (año de 2 cifras → 20AA). En `facturaDeIA`: `tipo` en A, B, C, M, E o X (mayúscula); `fecha`/`vence` con `diaDeIA`; `neto`, `iva` y `total` ≥ 0 y < 1e12, redondeados al centavo; `dtoPago` de `dto_pago ?? dtoPago` con `porcentaje` entre 0 y 100 exclusivos. Devuelve el objeto si hay al menos uno de todos los campos.
- [ ] **Step 4:** En `INSTRUCCIONES`, el ejemplo de `"factura"` suma `"tipo":"A","fecha":"2026-12-05","vence":"2026-12-20","neto":"100000.00","iva":"21000.00","total":"121000.00","dto_pago":"0"`. La regla de `"factura"` suma: tipo es la letra; fecha la de emisión; vence el vencimiento del pago si está; neto, IVA (la suma de todos los IVA) y total, como están en el papel, el número solo; `"dto_pago"` solo si la factura ofrece un descuento por pagar antes de una fecha que **no** está restado en el total. Los descuentos ya restados siguen yendo a `descuentos`.
- [ ] **Step 5:** `node --test scripts/pruebas/punto-factura-ia.test.ts` → PASS. `npx tsc --noEmit -p .` sin errores.
- [ ] **Step 6:** Commit `Facturas de proveedor 1/6: la IA lee la cabecera completa`.

### Task 2: Reglas — factura con más datos, unión con los pagos y reparto

**Files:**
- Modify: `src/lib/punto-facturas-prv-reglas.ts`
- Test: `scripts/pruebas/punto-facturas-prv.test.ts`

**Interfaces:**
- Produces:
  - `FacturaPrv` suma `neto: number; iva: number; cuitEmisor: string; cuitCliente: string; archivo: string` (archivo = nombre del archivo o ""). Las guardadas antes no los tienen: quien lee usa `?? 0` / `?? ""`.
  - `limpiarFactura(x)` acepta y limpia esos campos: montos como `monto`; CUIT = solo dígitos y 11, si no ""; `archivo` no se toma de la página.
  - `limpiarNros(x: unknown): string[] | string`: lista de números de factura → `nroFactura` de cada uno, sin vacíos ni repetidos, hasta 20 (más → error "Son demasiadas facturas para un pago.").
  - `limpiarLectura(x: unknown): { filas: string[][]; factura: Record<string, unknown> | null } | null`: hasta 2000 filas de hasta 12 celdas de texto (300 caracteres cada una); `factura` solo si es un objeto. Si no hay filas ni factura, null.
  - `type PagoParaReparto = { id: string; version: number; estado: string; monto: number; montoPagado: number | null; pagadoDia: string | null; vence: string; forma: string; concepto: string; facturas: string[]; sucursal: string }`
  - `facturasDelPago(p: Pick<PagoParaReparto, "concepto" | "facturas">): string[]`: los `nroFactura` de `p.facturas` más `nroEnTexto(p.concepto)`, sin repetidos.
  - `type PagoDeFactura = { id: string; estado: "pendiente" | "pagado"; dia: string; forma: string; monto: number }`
  - `type EstadoFactura = { aPagar: number; pagado: number; agendado: number; falta: number | null; pagos: PagoDeFactura[] }` (`falta` null si la factura no tiene total).
  - `repartirPagos(facturas: Pick<FacturaPrv, "nro" | "fecha" | "creado" | "monto" | "dtoPago">[], pagos: PagoParaReparto[]): { porNro: Record<string, EstadoFactura>; aFavor: Record<string, number>; sinFactura: string[] }`

- [ ] **Step 1: Pruebas que fallan** (agregar al archivo; `F(nro, fecha, monto, dto=0)` y `P(id, estado, monto, facturas, extra={})` son ayudas locales de la prueba que arman los objetos con el resto de los campos vacíos):

```ts
test("un pago cubre sus facturas de la más vieja a la más nueva y lo que sobra queda a favor", () => {
  const r = repartirPagos([F("0001-00000002", "2026-12-05", 100000), F("0001-00000001", "2026-12-01", 50000)],
    [P("e1", "pagado", 180000, ["1-2", "1-1"], { pagadoDia: "2026-12-06" })]);
  assert.equal(r.porNro["0001-00000001"].pagado, 50000);
  assert.equal(r.porNro["0001-00000002"].pagado, 100000);
  assert.equal(r.porNro["0001-00000002"].falta, 0);
  assert.equal(r.aFavor.e1, 30000);
});
test("lo pendiente es agendado, no pagado; el pagado cuenta lo que se pagó", () => {
  const r = repartirPagos([F("0001-00000001", "2026-12-01", 100000)], [
    P("a", "pagado", 60000, ["0001-00000001"], { montoPagado: 40000, pagadoDia: "2026-12-02" }),
    P("b", "pendiente", 60000, [], { concepto: "Factura A 0001-00000001 saldo", vence: "2026-12-20" }),
  ]);
  assert.deepEqual([r.porNro["0001-00000001"].pagado, r.porNro["0001-00000001"].agendado, r.porNro["0001-00000001"].falta], [40000, 60000, 60000]);
});
test("con descuento por pago en término alcanza el total con descuento; $ 1 de diferencia es pagada", () => {
  const r = repartirPagos([F("0001-00000001", "2026-12-01", 100000, 5)], [P("a", "pagado", 94999.5, ["1-1"], { pagadoDia: "2026-12-03" })]);
  assert.equal(r.porNro["0001-00000001"].aPagar, 95000);
  assert.equal(r.porNro["0001-00000001"].falta, 0);
});
test("factura sin total: recibe lo que queda del pago y no figura pagada", () => {
  const r = repartirPagos([F("0001-00000001", "2026-12-01", 0), F("0001-00000002", "2026-12-02", 30000)],
    [P("a", "pagado", 50000, ["1-1", "1-2"], { pagadoDia: "2026-12-03" })]);
  assert.equal(r.porNro["0001-00000002"].pagado, 30000);
  assert.equal(r.porNro["0001-00000001"].pagado, 20000);
  assert.equal(r.porNro["0001-00000001"].falta, null);
  assert.equal(r.aFavor.a, undefined);
});
test("dos pagos con la misma factura: el primero cubre, el segundo completa y sobra a favor", () => {
  const r = repartirPagos([F("0001-00000001", "2026-12-01", 100000)], [
    P("y", "pagado", 70000, ["1-1"], { pagadoDia: "2026-12-09" }),
    P("x", "pagado", 70000, ["1-1"], { pagadoDia: "2026-12-02" }),
  ]);
  assert.deepEqual(r.porNro["0001-00000001"].pagos.map((p) => [p.id, p.monto]), [["x", 70000], ["y", 30000]]);
  assert.equal(r.aFavor.y, 40000);
});
test("pagos sin factura: los pagados sin ningún número; los anulados no cuentan", () => {
  const r = repartirPagos([F("0001-00000001", "2026-12-01", 100000)], [
    P("s", "pagado", 500000, [], { pagadoDia: "2026-12-05", forma: "echeq" }),
    P("n", "anulado", 100000, ["1-1"]),
    P("p", "pendiente", 10000, []),
  ]);
  assert.deepEqual(r.sinFactura, ["s"]);
  assert.equal(r.porNro["0001-00000001"].pagos.length, 0);
});
test("facturasDelPago junta las elegidas y la del concepto, sin repetir", () => {
  assert.deepEqual(facturasDelPago({ concepto: "Factura A 0001-00000001", facturas: ["1-1", "2-7"] }), ["0001-00000001", "0002-00000007"]);
});
test("limpiarNros y limpiarLectura", () => {
  assert.deepEqual(limpiarNros(["1-1", "", "0001-00000001", "2-2"]), ["0001-00000001", "0002-00000002"]);
  assert.equal(typeof limpiarNros(Array.from({ length: 21 }, (_, i) => "1-" + i)), "string");
  assert.equal(limpiarLectura({ filas: [] }), null);
  assert.deepEqual(limpiarLectura({ filas: [["A", 2, null]], factura: { numero: "1" } }), { filas: [["A", "2", ""]], factura: { numero: "1" } });
});
test("limpiarFactura toma neto, IVA y CUIT (inventados)", () => {
  const f = limpiarFactura({ proveedor: "PROVEEDOR DE PRUEBA", nro: "1-1", neto: 100, iva: 21, cuitEmisor: "30-12345678-1", cuitCliente: "123" });
  assert.ok(typeof f !== "string");
  assert.deepEqual([f.neto, f.iva, f.cuitEmisor, f.cuitCliente], [100, 21, "30123456781", ""]);
});
```

- [ ] **Step 2:** `node --test scripts/pruebas/punto-facturas-prv.test.ts` → FAIL.
- [ ] **Step 3:** Implementar en `punto-facturas-prv-reglas.ts` (sin imports). Reparto, en centavos:

```
aPagar = dtoPago > 0 ? conDescuentoPago(monto, dtoPago) : monto        // 0 = sin total
orden de pagos: pagados por pagadoDia (y id); después pendientes por vence (y id); anulados afuera
por cada pago: resto = pagado ? (montoPagado ?? monto) : monto
  sus facturas = facturasDelPago(p) que estén en la lista, por (fecha || creado), nro;
  primero las que tienen total: toma = min(resto, aPagar - pagado - agendado de esa factura, ≥ 0);
  después las sin total: se llevan todo el resto que quede
  cada toma > 0 suma a pagado o agendado y agrega {id, estado, dia: pagadoDia || vence, forma, monto: toma}
  si es pagado y no tenía ningún número (facturasDelPago vacío) → sinFactura
  si es pagado y sobra resto > 0 → aFavor[id] = resto
falta = sin total ? null : (aPagar - pagado <= 1 peso ? 0 : aPagar - pagado)
```

- [ ] **Step 4:** `node --test scripts/pruebas/punto-facturas-prv.test.ts` → PASS (también las pruebas viejas del archivo).
- [ ] **Step 5:** Commit `Facturas de proveedor 2/6: reglas de la unión con los pagos y el reparto`.

### Task 3: Servidor — archivo, lectura, listar con reparto y asociar en la agenda

**Files:**
- Create: `prisma/migrations/75_facturas_proveedor/migration.sql`
- Modify: `prisma/schema.prisma` (modelo nuevo y campo en `PuntoPago`)
- Modify: `src/lib/punto-facturas-prv.ts`, `src/app/sistema/proveedores/facturas/route.ts`
- Modify: `src/lib/punto-pagos-reglas.ts` (`Pago.facturas`), `src/lib/punto-pagos.ts`, `src/app/sistema/pagos/route.ts`

**Interfaces:**
- Consumes: Task 1 (`leerComprobante` ya devuelve la cabecera nueva), Task 2 (todas sus funciones).
- Produces:
  - Tabla `PuntoFacturaPrvArchivo { facturaId String @id; tipo String; nombre String; datos Bytes; lectura Json?; creadoEn DateTime @default(now()); usuario String }`; `PuntoPago.facturas String[] @default([])`.
  - `GET /sistema/proveedores/facturas?proveedor=N` → `{ facturas: FacturaVista[], sinFactura: PagoSinFactura[], aFavor: { id, monto, dia, forma }[] }`. `FacturaVista` = `FacturaPrv` + `origen?: "compra"`, `agenda` (como hoy, sacado del reparto), `mercaderia: boolean`, `reparto: EstadoFactura`. `PagoSinFactura = { id, version, dia, forma, monto, sucursal, concepto }`.
  - `GET ?archivo=ID` → el archivo (inline, como `/sistema/cuentas?adjunto=`). `GET ?lectura=ID` → `{ lectura }`.
  - `POST {accion:"leer", base64, mime}` → `{ ok, factura: FacturaIA | null, filas }` (permiso de facturas; mimes y tope de `limpiarAdjunto`, 6 MB).
  - `POST {accion:"subir", ...factura, adjunto:{tipo,nombre,datos}, lectura}` → `{ ok, factura, yaEstaba }`. Pisa con lo revisado los campos que vienen con dato; el archivo reemplaza al anterior.
  - `POST /sistema/pagos {accion:"facturas", id, version, facturas}` → `{ ok, pago }`. Solo `pago-proveedor`, pendiente o pagado; mismas reglas de sucursal y Gerencia que `anular`.
  - `cargarFacturaPrv(p, por, extra?: { pisar: boolean; archivo?: { tipo: string; nombre: string; datos: Buffer; lectura: unknown } })`.

- [ ] **Step 1:** Migración 75 (comentario arriba con el porqué, como la 74): `ALTER TABLE "PuntoPago" ADD COLUMN IF NOT EXISTS "facturas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];` y `CREATE TABLE IF NOT EXISTS "PuntoFacturaPrvArchivo" (...)` con PK `facturaId`, `lectura JSONB`. Modelo en `schema.prisma` con su comentario. `npx prisma generate` → sin errores.
- [ ] **Step 2:** `punto-facturas-prv.ts`:
  - `listarFacturasPrv(proveedor)` devuelve `{facturas, sinFactura, aFavor}`. Trae los pagos `tipo: "pago-proveedor"`, `estado` distinto de anulado, y los filtra por `clavePrv`. `mercaderia` = hay un ingreso de `CLAVE_INGRESOS` con la misma `clavePrv` y el mismo `nroFactura`. `agenda` = sin pagos `""`; todos pagados `"pagado"`; si no, `"pendiente"`.
  - `cargarFacturaPrv` con `extra`: con `pisar`, los campos con dato reemplazan. Si llega archivo, en la misma transacción hace upsert de `PuntoFacturaPrvArchivo` y `factura.archivo = nombre`.
  - `borrarFacturaPrv` borra también el archivo (`deleteMany`).
  - Nuevas: `archivoDeFactura(id)` y `lecturaDeFactura(id)`.
- [ ] **Step 3:** Ruta de facturas: GET `archivo`/`lectura` y POST `leer`/`subir`, como dice Interfaces. `subir` valida con `limpiarFactura` + `limpiarAdjunto` (de `punto-cobranzas-reglas`) + `limpiarLectura`, y deja anotado con `registrar` ("Punto: subió una factura de proveedor").
- [ ] **Step 4:** Pagos:
  - `Pago.facturas: string[]` y `pagoDe` lo copia.
  - `asociarFacturas(id, version, nros)` con `updateMany` por `id`, `version`, `tipo: "pago-proveedor"` y `estado` en pendiente o pagado. Sube la versión; si no actualiza, `porQueNo`.
  - En `pagarPago`, el resto pendiente lleva las mismas `facturas`; el del mes siguiente, no.
  - Ruta: `accion "facturas"` con `limpiarNros`; deja anotado "Punto: asoció facturas a un pago".
- [ ] **Step 5:** `npx tsc --noEmit -p .` y `npx eslint` de los archivos tocados → sin errores; `node --test scripts/pruebas/*.test.ts` → todo PASS.
- [ ] **Step 6:** Commit `Facturas de proveedor 3/6: archivo, lectura, reparto y asociar en la agenda (migración 75)`.

### Task 4: Pantalla — subir la factura en la ficha y ver cuánto está pagada

**Files:**
- Modify: `src/app/sistema/punto.ts` (caja "Facturas del proveedor": `pintarFactsPrv`, `pintarFactsPrvLista`, su manejador de clics; CSS cerca de `.pf-facts`)

**Interfaces:**
- Consumes: Task 3 (GET y POST de facturas, `accion "facturas"` de pagos), `encogerParaLaIA(file)` → `{base64, mime}`.
- Produces: `FP.sinFactura` (los pagos sin factura del último GET), `ingresarMercaderia(f)` (llamada desde el botón; la define el Task 5).

- [ ] **Step 1:** En la caja, botón **"📎 Subir factura"** (PDF o foto) con su `<input type=file hidden accept=".pdf,image/*">`. Al elegir: aviso "Leyendo la factura…", `encogerParaLaIA`, POST `leer`. Si hay error, toast con el error y no se abre nada.
- [ ] **Step 2:** Ventana de revisión (`#fpRev`, misma clase `envio` que los otros formularios):
  - La vista del archivo (imagen, o un enlace "Ver el PDF" a la URL del blob) y los campos tipo, número *, fecha, vence, neto, IVA, total, desc. por pago en término.
  - Los avisos: CUIT emisor distinto del CUIT del proveedor; CUIT cliente que no está en `SUC_DE_CUIT`; neto + IVA ≠ total por más de $ 1.
  - "¿Es de alguno de estos pagos?" con una casilla por cada uno de `FP.sinFactura` (forma, monto y día).
  - "Guardar la factura": POST `subir` y, por cada pago tildado, POST pagos `facturas` con sus facturas más este número. Después toast y repintar la caja.
- [ ] **Step 3:** Tabla (mismas 7 columnas, sin scroll de costado):
  - **Factura**: concepto, más "📎 Ver" (`FPRV_URL?archivo=`) y "✓ mercadería ingresada" o "subida en Adjuntar" abajo.
  - **Fecha** y **Total** sin cambios.
  - **Vence**: con el desc. por pago abajo.
  - **Pagos**: "pagada"; "falta $ X" (más "agendado $ Y"); "sin pagos"; o "sin total, pagado $ X".
  - Acciones: "Ingresar la mercadería" si tiene archivo, no tiene mercadería y `puede("productos") || puede("listas")`; "Sacar" como hoy.
  - Arriba de la tabla, si hay: "Pagos sin factura: …" y "A favor: …".
- [ ] **Step 4:** `node <scratchpad>/chequear-punto.mjs src/app/sistema/punto.ts` → scripts sin error de sintaxis; `npx tsc --noEmit -p .` → sin errores.
- [ ] **Step 5:** Commit `Facturas de proveedor 4/6: subir la factura en la ficha y ver cuánto está pagada`.

### Task 5: Pantalla — "Ingresar la mercadería" pasa la factura a Adjuntar

**Files:**
- Modify: `src/app/sistema/punto.ts` (cerca de `ofrecerIA` y de `cerrarAdj`, y la caja de facturas)

**Interfaces:**
- Consumes: `GET ?archivo=` y `?lectura=` (Task 3), `tomarAdjunto(file)`, `armarAdjunto()`, `irA("productos")`, `#btnAdj` / `#adjCuerpo`.
- Produces: `async function ingresarMercaderia(f)`, `ADJ.leidoPrevio = { nombre, filas, factura } | null`.

- [ ] **Step 1:** `ingresarMercaderia(f)`:
  - Trae el archivo (blob) y la lectura, y arma `new File([blob], f.archivo, { type })`.
  - Si Adjuntar está abierto con renglones (`ADJ.filas.length`), pregunta con `confirm` "Adjuntar tiene otro archivo a medio cargar: ¿lo reemplazo?"; si dice que no, no hace nada.
  - `irA("productos")`; si `#adjCuerpo` está oculto, click en `#btnAdj`.
  - Guarda `ADJ.leidoPrevio` si la lectura trae filas y llama `tomarAdjunto(file)`.
- [ ] **Step 2:** En `ofrecerIA(file, aviso)`, al empezar: si `ADJ.leidoPrevio` es de ese nombre y tiene filas, las usa como `leerConIA` cuando termina bien (`ADJ.filas`, `ADJ.nombre`, `ADJ.ia = true`, `ADJ.facIA = factura`, `ADJ.es = {}`, `ADJ.flete = {}`, `ADJ.fuera = {}`, `armarAdjunto()`), la borra y vuelve. En `cerrarAdj` y al final de `tomarAdjunto`, `ADJ.leidoPrevio = null`.
- [ ] **Step 3:** Chequeo de punto.ts y `tsc` como en el Task 4.
- [ ] **Step 4:** Commit `Facturas de proveedor 5/6: ingresar la mercadería desde la factura subida`.

### Task 6: Pantalla — "Facturas" en la agenda, simulador, versión y publicar

**Files:**
- Modify: `src/app/sistema/punto.ts` (renglón de la agenda `fila`, manejador cerca de `[data-pg-pagar]`), `src/lib/version.ts`
- Create: `<scratchpad>/servir-facturas.mjs` (simulador, fuera del repo) y su entrada `punto-facturas` (puerto 8933) en `C:/Users/damic/CLAUDE/.claude/launch.json`

**Interfaces:**
- Consumes: Task 3 (`Pago.facturas`, `accion "facturas"`, GET de facturas con `reparto`), `traerFactsPrv(nombre)`, `pintarPagos()`.

- [ ] **Step 1:** En el renglón de cada pago a proveedor pendiente o pagado:
  - Botón "Facturas" (`data-pg-fact`).
  - Abajo del concepto, las facturas elegidas que no están ya en el concepto ("Fact. 0004-00009427").
- [ ] **Step 2:** Ventana `#pgFact` con las facturas del proveedor (`traerFactsPrv`):
  - Cada una con su casilla, fecha, total y estado (pagada / falta), y "hecha a …" si su CUIT cliente es de otra razón social que la del pago.
  - La del concepto va tildada y bloqueada ("está en el concepto").
  - "Guardar" hace POST `facturas` y llama `pintarPagos()`.
  - Si el proveedor no tiene facturas: "Este proveedor no tiene facturas cargadas: subila en Proveedores → la ficha".
- [ ] **Step 3:** Simulador `servir-facturas.mjs`:
  - Copia de `servir-gasto.mjs` más `/sistema/proveedores` (dos proveedores inventados con CUIT de prueba) y `/sistema/proveedores/facturas`.
  - Ese GET corre `repartirPagos` de las reglas reales; POST `leer` devuelve una cabecera inventada pasada por `facturaDeIA`; `subir`, `archivo` y `lectura` se guardan en memoria.
  - `/sistema/pagos` con un eCheq pagado sin factura y `accion "facturas"`.
- [ ] **Step 4:** Probar en el navegador con `preview_start {name:"punto-facturas"}`:
  1. Subir una foto: se ven los datos leídos y se guarda.
  2. Ofrece el eCheq sin factura; tildarlo y guardar.
  3. La factura queda "pagada" o "falta" según el monto, y "A favor" si sobra.
  4. 📎 Ver abre el archivo.
  5. "Ingresar la mercadería" abre Adjuntar con los renglones sin el botón de la IA.
  6. En la agenda, "Facturas" muestra la factura tildada.
  7. Sin errores en la consola. Captura de la ficha.
- [ ] **Step 5:** Versión: siguiente a la que haya en `src/lib/version.ts`, con entrada en `VERSION_HISTORY` que cuente las cuatro cosas en el idioma de Damián. Todos los chequeos de Global Constraints.
- [ ] **Step 6:** Commit `V.0.12.NN: facturas de proveedor — subirlas en la ficha, ingresar la mercadería y asociarlas a los pagos`. `git push origin main`; esperar `curl -s https://conesa.com.ar/sistema/version` con la versión nueva.
- [ ] **Step 7:** Memoria: en `conesa_agenda_pagos.md` (carpeta de memoria del usuario), una nota con lo hecho, la migración 75 y la regla del reparto.

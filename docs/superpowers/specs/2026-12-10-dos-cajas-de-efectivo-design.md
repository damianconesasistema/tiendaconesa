# Dos cajas de efectivo: una para lo de ARCA y otra para el Recibo X (Punto)

Fecha: 10/12/2026. Pedido de Damián (dueño de Sanitarios Conesa), en el sistema Punto
(`/sistema`). Razones sociales / sucursales: `srl`, `cnc`, `tsl`.

## Para qué

Damián: *"con respecto a las cajas necesito que la de efectivo una sea para comprobantes de
ARCA y la otra cuenta Efectivo 2 para los comprobantes"*, y enseguida: *"el recibo que se
emite, uno que cuente una y otra lo otro"*. A la pregunta de si se cuentan por separado al
cerrar eligió **"Sí, conteo separado"**.

O sea: en cada razón social, el efectivo de lo facturado por ARCA y el del Recibo X van a dos
cajas distintas, cada una con su saldo, su apertura y su cierre con conteo de billetes.

- **Objetivo:** que la plata vaya sola a su caja según el comprobante, sin que el que cobra
  elija; que cada caja se abra y se cierre con su propio conteo y su propia diferencia.
- **No es objetivo:** cambiar Mercado Pago ni los bancos; cambiar cómo se emite en ARCA (el
  facturador de ARCA no se toca); tocar GBP.
- **Anti-objetivo:** que una venta de ARCA termine en la caja del Recibo X o al revés, o que
  un cobro quede sin caja y no lo cuente ningún cierre.

## Lo que hay hoy (V.0.12.73)

- **Cuentas** (`PuntoCuenta`, `src/lib/punto-cuentas*.ts`): por razón social, tipo
  `efectivo | mercadopago | banco`, únicas por (sucursal, nombre). Hoy hay **una** de efectivo
  por razón social: SRL y CNC "EFECTIVO", Traslasierra "CAJA MOSTRADOR".
- **Al cobrar una venta** (`punto.ts`, `cajasPara`/`cajaVta`/`pintarCajaVta`, ~7040): en
  efectivo se ofrecen las cuentas de efectivo de la sucursal; si hay una sola va sola, si hay
  más hay que elegirla. El servidor la revisa con `cajaParaCobro`
  (`punto-cuentas-reglas.ts`) en `crearDocumento` (`punto-documentos.ts` ~549) y la guarda en
  el comprobante como `datos.caja = {id, nombre, tipo}`. La caja es opcional (si no viene, no
  hay `datos.caja`).
- **Comprobantes que mueven plata** (`PuntoDocumento.tipo`): `factura` (ARCA, con CAE),
  `nota-credito` y `nota-debito` (ARCA, van a la caja de su factura), `sin-comprobante`
  (el **Recibo X**).
- **Cierre de caja** (`src/lib/punto-cierres.ts`, `PuntoCierre`, ruta `/sistema/cierres`):
  **uno por sucursal**. `efectivoEntre(sucursal)` suma los comprobantes de la sucursal con
  forma `01-Efectivo` (sin mirar `datos.caja`) y los movimientos de **todas** las cuentas de
  efectivo de la sucursal. Abrir y cerrar se turnan; `porQueNoCobra(sucursal)` no deja cobrar
  con la caja cerrada o abierta de otro día. Lock por sucursal. Dólares aparte (`usd*`).
- **Recibos de cuenta corriente** (`src/lib/punto-cobranzas.ts`): una cobranza = un recibo,
  una cuenta (la elige el que cobra; por defecto la primera de efectivo, `punto.ts` ~23940) y
  un movimiento en esa cuenta. Trae `imputaciones [{docId, monto}]` (qué comprobantes
  cancela); el "pago a cuenta" no tiene imputaciones.
- **Gastos y retiros de la caja** ("Anotar movimiento de plata"): el cajero mueve solo el
  efectivo de su sucursal; se elige la cuenta (por defecto la de efectivo, `punto.ts` ~12149).

## Cómo va a funcionar

### 1. Cada caja de efectivo dice para qué es

Campo nuevo en `PuntoCuenta`: **`comprobantes`** = `""` (todo, como hoy) | `"arca"` |
`"x"`. Solo tiene sentido en las de efectivo. En Gerencia → Cuentas y gastos, al crear o
editar una cuenta de efectivo: "Para qué comprobantes: Todos / Solo ARCA (factura y notas) /
Solo Recibo X".

Una razón social queda **"partida"** cuando tiene una caja de efectivo activa `"arca"` y otra
`"x"`. Mientras no esté partida, todo funciona como hoy (una sola caja, un solo cierre).
Así el cambio se publica sin cambiar nada hasta que se arman las cajas.

**Armado (con el OK de Damián, después de publicar):** en cada razón social, la caja de
efectivo actual pasa a "Solo ARCA" (conserva su historia y sus cierres) y se crea
"EFECTIVO 2" con "Solo Recibo X". La primera apertura de EFECTIVO 2 se hace contando lo que
se separa para ella.

### 2. La venta va sola a su caja

**Se decide por el tipo de comprobante, no por el CAE.** Hoy facturan por ARCA desde Punto
Traslasierra (pv 6) y Sanitarios CNC (pv 12, en producción desde el 1/12/2026); la S.R.L. no
(sus facturas en Punto son internas, sin CAE: `src/lib/punto-arca-sucursales.ts`). Damián,
preguntado por la S.R.L.: **"No, partila igual"**. Entonces en las tres la factura (con CAE o
interna) y sus notas van a la caja `"arca"` y el Recibo X a la `"x"`. En Traslasierra y CNC
toda factura tiene CAE, así que es lo mismo.

En una razón social partida, cobrando en efectivo:
- `factura`, `nota-debito` → la caja `"arca"`.
- `sin-comprobante` (Recibo X) → la caja `"x"`.
- `nota-credito` → la caja de su factura. Las notas salen por `crearNota`, que no guarda
  `datos.caja` ni llama a `cajaParaCobro`: la caja de una nota se decide en la consulta del
  cierre (JOIN con su factura, como ya hace `ventasCobradasPorCuenta`), no al emitirla.

En la pantalla, el selector de caja muestra la que corresponde y no se puede cambiar
("Efectivo: EFECTIVO 2 · Recibo X"). El servidor lo hace cumplir: `cajaParaCobro` recibe
también el tipo de comprobante y rechaza una caja que no corresponde ("Lo del Recibo X entra en
EFECTIVO 2. No se emitió nada."). Si en una venta partida no viene caja, el servidor pone la
que corresponde (nunca queda sin caja).

Pagado en dólares: van a la misma caja que los pesos de ese comprobante.

### 3. Cada caja se abre y se cierra con su conteo

`PuntoCierre` pasa a ser **por caja**: campo nuevo `cuentaId` (la caja de efectivo). Los
cierres viejos se quedan con la caja de efectivo que tenía cada sucursal (la migración se lo
pone a todos los existentes).

- `efectivoEntre(caja)` en una razón social partida cuenta:
  - los comprobantes en efectivo cuyo `datos.caja.id` es esa caja (el comprobante en efectivo
    sin `datos.caja` cuenta en la caja `"arca"` si es factura o nota, y en la `"x"` si es
    Recibo X: así nada queda afuera);
  - los movimientos de esa cuenta sola;
  - lo eliminado en ese tiempo (la factura interna y el Recibo X se pueden eliminar: "se
    devolvió la plata") resta en la caja donde había entrado, con la misma regla.
- En una razón social sin partir, igual que hoy (todo a su única caja).
- Lock por caja (no por sucursal). Abrir, cerrar, eliminar el último y resetear, por caja.
- `porQueNoCobra` mira la caja a la que va la plata de ese cobro.
- **Pantalla Caja:** una tarjeta por caja de efectivo de la razón social ("EFECTIVO · ARCA" y
  "EFECTIVO 2 · Recibo X"), cada una con su "Abrir caja"/"Cerrar caja", su conteo de billetes,
  dólares, retiro, diferencia e historial. El aviso de la venta ("La caja de … está cerrada")
  nombra la caja.
- El PDF/la vista del cierre dice qué caja es.

### 4. Recibos de cuenta corriente

En una razón social partida, el efectivo de un recibo va a la caja de lo que cancela. Las
imputaciones apuntan a `factura`, `pedido-interno` o `sin-comprobante` (`TIPOS_DEUDA`; nunca a
una nota):
- factura → la caja `"arca"`;
- Recibo X y **pedido interno** → la caja `"x"` (decisión mía: al cobrarlo
  no tiene CAE; si después se factura, la plata no se mueve sola: Gerencia puede hacer un
  pase entre las cajas);
- **si cancela de las dos clases**, el mismo recibo genera **dos movimientos** (uno en cada
  caja), por lo imputado a cada clase. Anular el recibo anula los dos.
- **Pago a cuenta** (sin imputaciones): lo elige el que cobra entre las dos (decisión mía:
  no hay de dónde sacarlo).

Fuera del efectivo (Mercado Pago, banco), como hoy.

### 5. Gastos, retiros y pases

Como hoy: el que anota elige de qué caja sale. En una razón social partida, el selector
muestra las dos cajas de efectivo con su nombre y para qué son; por defecto la `"arca"`.

## Enfoques considerados

1. **Una marca en la cuenta + cierre por caja (elegido).** El campo `comprobantes` dice qué
   va a cada caja y el cierre pasa a ser por cuenta. Respeta lo que hay (las cuentas ya son
   por razón social con nombre libre), es reversible (sacar la marca vuelve a como hoy) y
   deja todo el historial en su lugar.
2. **Dos tipos de cuenta nuevos** (`efectivo-arca`, `efectivo-x`). Obliga a tocar cada lugar
   que hoy pregunta `tipo === "efectivo"` (cajero, pagos, cobranzas, cierres): más cambios y
   más riesgo, sin ganar nada.
3. **Una sola caja con dos "bolsillos"** (un solo cierre que separa lo de ARCA y lo X). Damián
   eligió conteo separado: descartado.

## Decisiones mías (a revisar)

- La caja actual de cada razón social queda como la de ARCA (conserva saldo e historial).
- Pago a cuenta sin imputar: lo elige el que cobra.
- Gastos y retiros: por defecto salen de la caja de ARCA; se puede elegir la otra.
- Comprobante viejo en efectivo sin caja: cuenta según su tipo (factura/notas o Recibo X).
- Pedido interno cobrado por recibo: a la caja X; si después se factura, no se mueve solo.

## Decidido por Damián

- Conteo separado: cada caja se abre y se cierra con su conteo.
- La S.R.L. se parte igual: su factura interna va a EFECTIVO y el Recibo X a EFECTIVO 2.

## Qué queda para el que lo construye

- Migración 76: `PuntoCuenta.comprobantes String @default("")`,
  `PuntoCierre.cuentaId String?` + índice; poner `cuentaId` a los cierres existentes (la
  cuenta de efectivo de su sucursal; si hay más de una, la más vieja).
- Reglas puras con pruebas (sin imports locales): qué caja corresponde a un comprobante
  (`cajaDeComprobante`), si una razón social está partida, cómo se reparte un recibo entre
  las dos cajas.
- Tocar: `punto-cuentas-reglas.ts` (`cajaParaCobro`), `punto-documentos.ts` (caja
  obligatoria/automática en partida), `punto-cierres.ts` + `/sistema/cierres` (por caja),
  `punto-cobranzas.ts` (dos movimientos), `punto.ts` (selector de caja en la venta, Caja con
  una tarjeta por caja, Cuentas con el campo, cobranzas).
- Versión y memoria (`conesa_cuenta_corriente.md` / una memoria nueva de cajas).

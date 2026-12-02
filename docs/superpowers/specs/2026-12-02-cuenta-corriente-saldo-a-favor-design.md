# Cuenta corriente con saldo a favor, solo para clientes habilitados (Punto)

Fecha: 02/12/2026. Pedido de Damián (dueño de Sanitarios Conesa), en el sistema Punto
(`/sistema`). Razones sociales / sucursales: `srl` (CONESA SRL), `cnc` (SANITARIOS CNC),
`tsl` (TRASLASIERRA). Cada una factura con su propio CUIT.

## Para qué

Damián: *"los clientes pueden tener cuenta corriente, por ejemplo un cliente viene y me deja
1.000.000 de pesos a cuenta, y se puede ir descontando de ahí [...] y no todos los clientes
pueden tener cuenta corriente, deberían autorizarse".*

Dos cosas:

1. Un cliente **deja plata adelantada** y después **compra contra ese saldo**; Punto la va
   descontando y muestra cuánto le queda.
2. La cuenta corriente **no es para cualquiera**: alguien con permiso la **habilita** por
   cliente. Hoy cualquiera puede vender "en cuenta corriente" a cualquier cliente.

## Lo que hay hoy (V.0.12.07)

- **Cuenta corriente solo como fiado** (V.0.11.289, `src/lib/punto-cobranzas-reglas.ts`,
  `src/lib/punto-cobranzas.ts`, `src/app/sistema/cobranzas/route.ts`). Una venta (factura,
  pedido interno o Recibo) con la forma `08-Cuenta corriente 30 días` queda debiéndose. En
  Cobranzas se registra el pago tildando ventas; la plata entra a una cuenta (caja, banco,
  Mercado Pago) **de la misma razón social**; sale un recibo (`src/lib/punto-recibo-pdf.ts`)
  y un movimiento "cobranza" en Cuentas y gastos. **Nunca se cobra más de lo que se debe.**
  Lo que debe cada venta se **calcula** (ventas − notas de crédito + notas de débito −
  imputaciones), no se guarda.
- **El cliente** (`PuntoCliente`, `src/lib/punto-clientes.ts`) tiene `limite` (pesos; 0 =
  "sin cuenta"). Ese límite **solo sugiere** la forma de pago en la pantalla de venta
  (`condVtaDe`/`condDe` en `src/app/sistema/punto.ts`); **el servidor no controla nada** al
  emitir (`src/lib/punto-documentos.ts`). El límite lo cambia cualquiera con el permiso
  "Clientes".
- **Pedido interno de un cliente en cuenta corriente** (V.0.11.302): retira sin pagar, firma el
  recibo de retiro, baja el stock; cuando paga se cobra y, si lleva factura, se factura ese
  pedido (la factura de un pedido no suma deuda).

## Lo que decidió Damián

1. **El saldo a favor son pesos.** Cada compra se cobra **al precio del día** de la compra.
   No congela precios.
2. **Una sola cuenta por cliente** (enfoque A, abajo): un solo saldo que puede estar **a
   favor** (dejó plata) o **en contra** (debe).
3. **No todos los clientes**: la cuenta corriente **se habilita**.
4. **La habilita el encargado desde su usuario**: *"lo que necesito que [el encargado] en su
   usuario tenga esa opción de habilitar la cuenta corriente"*. Es
   un permiso que se le da a cada usuario en Usuarios, no algo fijo de los dueños. Y es **un
   permiso suelto**: *"es una decisión de Gerencia pero no tiene que ver el resto de las
   cosas de Gerencia"*. Tenerlo no da acceso a Gerencia (cuentas, gastos, rentabilidad...).

## Objetivos

- Anotar que un cliente **deja plata a cuenta**, con su recibo, y que la plata entre a la
  cuenta de la razón social como cualquier cobranza.
- Que sus compras en cuenta corriente **se descuenten solas** de ese saldo.
- Que **solo un cliente habilitado** pueda comprar en cuenta corriente, **controlado en el
  servidor**, y que solo alguien con permiso lo habilite y le ponga el límite.
- Que el saldo se vea donde hace falta: la venta, la ficha del cliente y Cobranzas.
- Poder **devolverle** la plata que le quedó a favor.

## No objetivos

- Congelar precios o facturar el anticipo al recibirlo (si el contador dijera que hay que
  facturarlo, es otro cambio).
- **Usar el saldo de una razón social en otra.** La plata que dejó en CONESA SRL es de CONESA
  SRL: paga solo compras de CONESA SRL. Compensar entre empresas es cosa del contador.
- Intereses, vencimientos, avisos de mora, estado de cuenta por mail.
- La tienda web: no usa la cuenta corriente.

## Anti-objetivos (sería un fracaso aunque ande)

- Que se pueda vender en cuenta corriente a un cliente no habilitado, aunque sea llamando al
  servidor sin pasar por la pantalla.
- Que una venta figure pagada con un saldo que no existe, o que la plata de un cliente pague
  la compra de otro, o la de una razón social pague a otra.
- Tocar la facturación con ARCA: la factura sale igual que hoy, con su CAE.
- Que anular algo (un pago a cuenta, una venta, una nota) deje el saldo mal.

## Enfoques considerados

- **A. Una sola cuenta por cliente (elegido).** La cuenta corriente que ya existe, con un
  saldo que puede quedar a favor. El "pago a cuenta" es una cobranza sin ventas tildadas; las
  ventas en cuenta corriente se cubren solas con lo que dejó. Reusa Cobranzas, el recibo, las
  cuentas y el cálculo de deudas. Un solo número por cliente.
- **B. Un saldo a favor aparte** ("monedero") con una forma de pago nueva "Saldo a favor".
  Fácil en el mostrador, pero el cliente queda con dos números (lo que dejó y lo que debe) y
  duplica pantallas y reglas. Descartado.
- **C. Facturar el anticipo al recibirlo** (y después aplicar). Es para cuando se congelan
  precios; Damián eligió precio del día. Descartado.

## Diseño

### 1. Habilitar la cuenta corriente

- `PuntoCliente` suma **`ccHabilitada Boolean @default(false)`** (migración nueva). El
  `limite` que ya existe pasa a ser **hasta cuánto puede deber**; con `limite = 0` y
  habilitada, **solo gasta lo que dejó**.
- **Al migrar:** los clientes con `limite > 0` quedan con `ccHabilitada = true` y el mismo
  límite. Nadie pierde la cuenta que ya tiene.
- **Permiso nuevo de Punto**, una acción en `ACCIONES_PUNTO` (`src/lib/punto-permisos.ts`):
  **"Habilitar cuenta corriente"** (id `habilitarcc`). Lo tienen los que tienen todo (`null`);
  a los demás se les tilda en Usuarios. **Al publicar se le tilda al encargado que nombró
  Damián**; los perfiles Encargado y Cajero no lo traen solos.
  Es independiente de las áreas: no da Gerencia ni Cuentas y gastos. El botón
  **"Habilitar cuenta corriente"** (con el límite) aparece donde el usuario ve al cliente:
  en la **ficha del cliente** (Clientes) y en el **cliente elegido en la Venta**, así el que
  tiene el permiso lo puede usar aunque no tenga la solapa Clientes. Solo con ese permiso se cambian `ccHabilitada` y
  `limite`; el servidor (`/sistema/clientes`) rechaza a los demás, también al importar
  clientes de GBP (el import no toca esos dos campos de un cliente que ya existe). Queda en
  la actividad: quién habilitó o deshabilitó y con qué límite.
- **Deshabilitar** no borra nada: lo que debe se sigue debiendo y lo que tiene a favor sigue
  a favor; solo no puede comprar más en cuenta corriente.

### 2. El saldo

- Es **por cliente guardado** (por su id; el consumidor final y el cliente escrito a mano no
  tienen cuenta corriente) y **por razón social**.
- **Saldo = lo que compró en cuenta corriente (con sus notas) − lo que pagó (cobranzas y
  pagos a cuenta) + lo que se le devolvió.** Positivo: debe. Negativo: tiene a favor.
- **De quién es cada venta** (decisión del que diseña): la misma clave que usa hoy
  `calcularDeudas`. Las ventas nuevas en cuenta corriente siempre llevan el id del cliente
  (el servidor lo exige). Las viejas escritas a mano siguen juntándose con el cliente guardado
  por CUIT o DNI, como hoy, **salvo que ese CUIT o DNI esté en más de un cliente guardado**:
  ahí no se junta con ninguno (quedan aparte y se cobran tildándolas), para que la plata de un
  cliente nunca pague la compra de otro.
- Se **calcula**, como hoy lo que debe cada venta. En `calcularDeudas` (reglas puras, sin
  imports, probadas con `node --test`) entran también los **pagos a cuenta** y las
  **devoluciones**: lo que un pago a cuenta no tiene imputado se aplica **solo**, a las ventas
  en cuenta corriente del mismo cliente y razón social que todavía se deben, **de la más vieja
  a la más nueva** (si debía de antes, primero salda eso). Lo que sobra es el saldo a favor.
  No se guarda la aplicación: si se anula un pago a cuenta, lo que cubría vuelve a deberse
  solo.
- Cada venta sabe con qué se pagó: "Pagada con saldo a cuenta (recibo 00000012)", "Debe
  $ X".

### 3. Pago a cuenta (el cliente deja plata)

- En **Cobranzas** y en la **ficha del cliente**: botón **"Pago a cuenta"**. Se elige el
  cliente (tiene que estar habilitado), el monto, la forma (transferencia, efectivo, Mercado
  Pago, cheque), la cuenta, el día, la operación, una nota y el comprobante adjunto, igual
  que una cobranza, **sin tildar ventas**. La razón social es la de la sucursal en la que
  estás.
- Se guarda en **`PuntoCobranza`** con una columna nueva **`tipo`**: `"cobranza"` (la de
  hoy, por defecto), `"a-cuenta"` o `"devolucion"`. El pago a cuenta va con
  `imputaciones = []`. Numeración de recibos: la misma de las cobranzas.
- La plata entra a la cuenta como hoy (movimiento "cobranza" en Cuentas y gastos, con el
  detalle "pago a cuenta").
- **Recibo** (`punto-recibo-pdf.ts`): "Recibo · pago a cuenta", el monto, cómo pagó, y el
  **saldo después**: "a favor $ 1.000.000" (o "debe $ X" si no alcanzó a cubrir lo que
  debía).
- Quién puede: las mismas reglas que cobrar hoy (el cajero, en el efectivo de su sucursal y
  con fecha de hoy; Gerencia, cualquier cuenta y fecha).
- **Anular** un pago a cuenta: las mismas reglas que anular una cobranza. Si ya se usó, Punto
  avisa qué ventas vuelven a deberse antes de confirmar.

### 4. Vender en cuenta corriente

- La venta sigue siendo la misma (factura con CAE, pedido interno o Recibo) con la forma
  `08-Cuenta corriente 30 días`, **al precio del día**. No cambia nada de ARCA.
- **El servidor controla** (en `punto-documentos.ts`, al emitir y al editar una venta, y al
  cambiarle la forma a cuenta corriente):
  - que tenga **cliente guardado** y **habilitado**;
  - que **lo que debe después de esta venta no pase su límite**. El límite es **uno solo
    para las tres razones sociales**, como hoy (decisión del que diseña: así está en el código
    y SRL y CNC venden desde el mismo mostrador). Se suma lo que debe en cada razón social; en
    la de esta venta, lo que debe hoy − lo que tiene a favor ahí + esta venta. Lo que tiene a
    favor en otra razón social **no** descuenta (la plata no se cruza entre empresas). Con
    límite 0: la venta tiene que entrar en el saldo a favor de esa razón social.
  - Si no se cumple, no emite y dice por qué, en castellano: *"Le quedan $ 640.000 a favor y
    la venta es de $ 700.000. Anotá antes un pago a cuenta por $ 60.000, o cobrala con otra
    forma."*
- **En la pantalla de venta**, al elegir el cliente, el cartel dice su saldo en la razón
  social de la sucursal en la que estás: "A favor $ 640.000" o "Debe $ 120.000 de
  $ 500.000". La forma `08-Cuenta corriente` **no se ofrece** a un cliente no habilitado; si
  no le alcanza, aparece el botón **"Anotar pago a cuenta por la diferencia"**, con el monto
  ya puesto.
- El recibo de retiro (V.0.11.302) sigue saliendo igual en una venta en cuenta corriente.

### 5. Devolver el saldo a favor

- Con el permiso "Cuentas y gastos" (Gerencia): **"Devolver saldo"** en la ficha del cliente.
  Monto (no más que lo que tiene a favor en esa razón social), de qué cuenta sale la plata,
  el día y una nota.
- Se guarda en `PuntoCobranza` con `tipo = "devolucion"` y sale de la cuenta como un
  movimiento de salida en Cuentas y gastos. Sale una constancia de devolución en PDF, para
  que la firme el cliente.
- Se anula con las mismas reglas que una cobranza.

### 6. Dónde se ve

- **Ficha del cliente:** si está habilitado y su límite; el saldo en cada razón social; el
  **estado de cuenta** (ventas en cuenta corriente, notas, pagos a cuenta, cobranzas,
  devoluciones, con el saldo que va quedando).
- **Cobranzas:** además de "los que deben", la lista **"Con saldo a favor"**.
- **Comprobantes:** en cada venta en cuenta corriente, si está pagada (y con qué) o cuánto
  debe, como hoy.
- **Venta:** el cartel del cliente (punto 4).

- **Las otras sugerencias de la venta que hoy miran `limite > 0`** (Lista 3 corralón,
  Reparto propio en Pedidos) pasan a mirar **`ccHabilitada`** (decisión del que diseña: "tiene
  cuenta" es estar habilitado). Son sugerencias: se pueden cambiar en la venta.
- **Un pago a cuenta salda también las ventas con Recibo** de ese cliente (es su plata y su
  deuda), aunque lo anote alguien sin el permiso "Ver Recibos".

### 7. Quién ve el saldo

Damián: *"igual el que cobra siempre es el cajero, no el vendedor"* y después *"que el
vendedor también vea el saldo que le queda"*. Entonces:

- **Todos los que venden o cobran ven el saldo real** del cliente: el vendedor al armar la
  venta ("Le quedan $ 640.000 a favor", "Debe $ 120.000 de $ 500.000"), el cajero al cobrar,
  y los dos en la ficha y el estado de cuenta. Es el mismo número con el que el servidor deja
  o no vender, y el que sale en el recibo del cliente. Nunca un número distinto según quién
  mira.
- **"Ver Recibos" sigue escondiendo el detalle:** el que no tiene ese permiso (el vendedor)
  ve el saldo real, pero en el estado de cuenta lo vendido con Recibo va **en un solo
  renglón sin detalle** ("Otras compras: $ X"), así la cuenta cierra sin mostrar qué se vendió
  con Recibo.

### 8. Lo que no cambia

- Las ventas en cuenta corriente que ya existen siguen debiéndose como hoy, aunque el cliente
  quede sin habilitar.
- La cobranza que tilda ventas sigue igual (y sigue sin dejar cobrar de más).
- El permiso "Ver Recibos": lo vendido con Recibo sigue sin verse para el que no lo tiene,
  también en el estado de cuenta.

## Lo que queda a criterio del que lo programa

- Los textos exactos, cómo se ven el cartel, la lista "Con saldo a favor" y el estado de
  cuenta, y en qué orden van las columnas.
- Cómo se nombra la migración y en qué orden se hacen las partes.
- El formato de la constancia de devolución.

## Pruebas

- Reglas puras con `node --test` (`scripts/pruebas/punto-cobranzas.test.ts` y una nueva):
  pago a cuenta que cubre ventas viejas primero; saldo a favor que sobra; venta que entra en
  el saldo y venta que no; límite 0 y límite mayor; dos razones sociales que no se mezclan;
  nota de crédito sobre una venta cubierta con saldo; anular un pago a cuenta ya usado;
  devolución que no puede pasar lo que tiene a favor; cliente no habilitado.
- El control del servidor al emitir, con un cliente no habilitado y uno sin saldo.

## Publicación

Toca cobros: antes de publicar se le pregunta a Damián (sus reglas de siempre). Se publica de
una vez (habilitación, saldo, pago a cuenta, control al vender, devolución), porque el control
al vender sin el pago a cuenta dejaría a los clientes con límite 0 sin poder comprar.

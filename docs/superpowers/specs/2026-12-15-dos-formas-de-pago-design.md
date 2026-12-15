# Cobrar una venta con dos formas de pago

Fecha: 15/12/2026. Sistema: Punto (`src/app/sistema/punto.ts`, `src/lib/punto-*`).
Estado: lo pidió Damián el 15/12/2026 ("tenemos que poner 2 modalidades de pago
para cuando se hace un venta hay posibilidad?"). El caso real: Daniel cobró una
venta con $100.000 en efectivo y 700 por transferencia. Damián eligió el camino
A («Sí, armalo»).

## Para qué

Hoy cada venta se cobra con una sola forma de pago (lo único combinado es
dólares + pesos). Cuando el cliente paga una parte en efectivo y el resto de
otra manera, el cajero tiene que cobrar todo con una forma y después mover la
diferencia en Caja a mano. Es fácil olvidarse, y el informe «Por forma de pago»
queda mal.

Que esté bien hecho es:
- la caja de efectivo cuenta solo lo que entró en efectivo, y el banco o
  Mercado Pago, lo suyo;
- los informes muestran cada parte con su forma;
- la factura sale igual que hoy: un solo comprobante por el total.

No tiene que pasar:
- que cambie algo de lo que se manda a ARCA (CAE);
- que una venta de una sola forma de pago cambie en algo.

## Caminos que se miraron

- **A. Dos formas en la misma venta (el elegido).** Al cobrar, «+ Otra forma
  de pago» agrega la segunda con su monto y su caja. Una sola factura.
- **B. Cobrar con una y mover la diferencia en Caja.** Ya se puede hoy, sin
  programar. Se descarta como solución porque depende de acordarse del segundo
  paso y los informes por forma de pago mienten.
- **C. Dos comprobantes, uno por forma.** Descartado: el cliente se lleva dos
  facturas por una compra.

## Cómo queda

### En la venta (el que cobra)

- Debajo de «Condición de venta» y «Caja», un botón **«+ Otra forma de pago»**.
  Lo ve solo el que puede cobrar, y solo en un cobro de verdad (factura o
  Recibo X; no en presupuesto, pedido interno ni cuenta corriente).
- Al tocarlo aparece un renglón: **forma** (lista), **monto** ($) y **caja**
  (como la de arriba: el efectivo va solo a su caja). Una × lo saca.
- La forma de arriba («Condición de venta») se queda con **el resto**. Debajo
  se ve: «Efectivo $100.000 · Transferencia $700».
- Son **dos partes**, no más (lo que se pidió).
- Las dos tienen que ser formas **sin recargo**: Efectivo, Transferencia, QR o
  billetera, Débito, Crédito 1 pago. Con 3 o 6 cuotas, o cuenta corriente, el
  botón no aparece y la otra forma no se puede elegir. Así el precio de la
  venta no cambia (todas valen Lista) y no hay que repartir un recargo entre
  los renglones de la factura.
- Las dos formas tienen que ser distintas, y el monto de la otra, más de $0 y
  menos que el total. Si después de poner el monto se cambian artículos y el
  total queda por debajo, no deja emitir y lo dice.
- Si una de las dos es **efectivo**, la ventana «Cobro en efectivo» (con
  cuánto paga y el vuelto) pide **solo la parte en efectivo**. En una venta
  con dos formas no se ofrece «Paga en dólares».

### Lo que se guarda

En el comprobante (`datos`), además de lo de siempre:
- `forma` sigue siendo la de arriba (la principal), y `caja`, su caja;
- `pagos`: la lista de las dos partes, la principal primero:
  `{ forma, monto, caja?: { id, nombre, tipo } }`. La suma da el total al
  centavo.

Sin `pagos` es una venta de una forma, como todas las de antes. El servidor
revisa todo de nuevo al emitir (formas, montos, que sumen el total, cada caja
con `cajaParaCobro` y, en efectivo con dos cajas, la caja va sola según el
comprobante) y si algo no cierra no emite nada.

### Dónde se cuenta la plata

- **Cierre de caja de efectivo** (`punto-cierres.ts`): entra el comprobante si
  su forma es efectivo **o** si tiene una parte en efectivo, y cuenta **solo
  esa parte** en la caja de esa parte. Lo mismo al eliminar un comprobante (se
  devuelve esa parte).
- **Saldos de bancos y Mercado Pago** (`ventasCobradasPorCuenta` en
  `punto-cuentas.ts`): cada parte suma en su caja.
- **Informes de la pantalla** («Por forma de pago», tarjetas, lista de Caja,
  Excel de ventas): cada parte suma en su forma. En las listas, la forma se
  muestra «Efectivo + Transferencia».
- **Detalle del comprobante y PDF**: «Forma de pago: Efectivo $100.000 (entró
  en …) + Transferencia $700 (entró en …)».

### Decisiones tomadas (se pueden cambiar)

- **Nota de crédito** de una venta con dos formas: devuelve por la forma y la
  caja principales, como hoy. Repartir la devolución entre las dos formas
  queda para más adelante si hace falta.
- **Editar** una venta con dos formas (las que se pueden editar): si cambia el
  total o la forma principal, no se deja: «Esa venta se cobró con dos formas de
  pago: para cambiarle el total, eliminala y cobrala de nuevo». Sin cambiar el
  total, se guarda y las dos partes quedan como estaban.
- **Cuenta corriente** combinada con otra forma («deja una parte y el resto a
  cuenta») queda afuera: toca los saldos de los clientes. Si pasa seguido, se
  suma.
- La venta de Daniel de hoy ya está cobrada: esto no la cambia. Si quieren que
  la caja dé, se pasa la diferencia en Caja con «Depositar en el banco / pasar a
  otra cuenta».

## Lo que queda para el que lo arma

- Las reglas (validar las partes, la parte en efectivo de un comprobante, lo
  que va a cada caja) en un archivo nuevo sin imports,
  `src/lib/punto-pago-mixto.ts`, con pruebas con `node --test` como las demás.
- Los textos de la pantalla, en el tono de Punto.
- Versión **V.0.12.107** con su entrada en `src/lib/version.ts`.

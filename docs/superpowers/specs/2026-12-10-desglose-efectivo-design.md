# Desglose del efectivo en cada cierre (facturas / Recibo X)

Damián, 10/12/2026, después de publicar las dos cajas (V.0.12.76): "Vos unificas todo y en
gerencia desglosas no?". Eligió "Una caja, Gerencia desglosa" (dos veces), el desglose "En cada
cierre" y los cobros de cuenta corriente "Sí, según lo que cancela".

## Qué se quiere

- En el mostrador, **una sola caja de efectivo con un solo conteo**, como siempre. No se arma
  EFECTIVO 2: las cuentas quedan sin marcar y lo de las dos cajas (V.0.12.76) queda sin usar.
- En Gerencia, **en cada cierre**, cuánto del efectivo vino de facturas y cuánto de Recibo X.

## Cómo

- **Facturas y sus notas** (con CAE o internas): la factura suma y la nota de crédito resta. Una
  nota va con la clase de su factura.
- **Recibo X y pedidos internos**: el Recibo X ("sin-comprobante"); una nota de un Recibo X resta.
- **Lo devuelto** (comprobante cobrado antes y eliminado en este cierre) resta en su clase.
- **Cobro de cuenta corriente en efectivo**: se reparte por lo que cancela (las imputaciones de la
  cobranza). Si el movimiento trae menos de lo imputado, se toma en el orden de las imputaciones. Lo
  que no cancela nada (pago a cuenta, el resto a favor) y la devolución van en su propia línea:
  "A cuenta".
- **Dólares**: los pesos que dio menos el vuelto, como en la caja; los US$ aparte, por clase.
- Gastos, retiros y pases no van al desglose: no son plata que entró.

Se calcula con lo que ya está en la base (no hay migración): los mismos comprobantes que el
detalle del cierre (el PDF), y las cobranzas unidas a su movimiento por `grupo = idLocal`.

## Dónde se ve

- **Gerencia → Cierres**: una columna "Facturas / Recibo X" en cada cierre de la caja única. Solo
  la pide Gerencia; la pantalla de Caja (el cajero) no cambia.
- **PDF del cierre** (Imprimir), solo si lo pide Gerencia: en el resumen, "De dónde vino el
  efectivo" con las tres líneas; y las ventas en efectivo en dos bloques (facturas y sus notas /
  Recibo X), cada uno con su subtotal. El que no es Gerencia imprime el PDF de siempre.
- Las aperturas y los cierres de una caja partida (si algún día se marcan las dos cajas) no llevan
  desglose: cada caja ya es de una clase.

## Enfoques

1. **Calcular al mostrar (elegido)**: sin migración, sirve también para los cierres de antes y
   cuadra con el PDF, que ya recalcula. Para la lista, una consulta por sucursal para todo el
   rango y se reparte por cierre en memoria.
2. Guardar el desglose al cerrar: hay que agregar columnas y los cierres viejos quedan sin
   desglose.

# Mercadería de Buenos Aires por pagar

Fecha: 29/12/2026. Sistema: Punto. Amplía
`2026-12-12-transferencia-design.md` (Envíos a Córdoba).

## Para qué

Damián, 29/12/2026: "yo voy a la SRL y retiro X mercadería, después voy a CNC y
retiro mercadería, y necesito, cuando sacás, que me diga el costo de esa
mercadería para que yo cuando vuelvo el próximo mes hago el pago, siempre del
costo más IVA". Aprobó la propuesta con "Sí, armalo".

## Qué hace

- Al armar un retiro se elige **de quién sale**: CONESA SRL o SANITARIOS CNC. El
  remito sale con ese membrete. Al que tiene una sola de las dos no se le
  pregunta.
- **La deuda** de Traslasierra con cada una se calcula de los retiros: lo que
  salió al costo con IVA de ese día, menos lo que volvió a Buenos Aires. Lo que
  se perdió en el viaje se debe. Un retiro anulado no debe nada.
- **El pago** es un pase entre cuentas (una caja de Traslasierra → una de la SRL
  o de CNC), con la marca `tfpago-<sucursal>-`. Se puede pagar una parte: cubre
  primero los remitos más viejos. Si el pase se anula en Cuentas y gastos, la
  deuda vuelve sola: no hay otro registro que emparejar.
- Se ve en Gerencia → Cuentas y gastos: en Traslasierra, las dos; en la SRL o en
  CNC, lo que le deben a esa. Solo con el permiso «cuentas» (y su PIN).

## Lo que se consideró

1. Una tabla propia de pagos: habría que emparejarla con los pases al anular.
2. **Los pases marcados (elegido):** un solo registro, sin migración.
3. Costo del día del pago: Damián eligió el del día en que se retira.

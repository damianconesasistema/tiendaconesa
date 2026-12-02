-- Cuenta corriente con saldo a favor, solo para clientes habilitados (V.0.12.10).
--
-- Damian, 2/12/2026: "los clientes pueden tener cuenta corriente, por ejemplo
-- un cliente viene y me deja 1.000.000 de pesos a cuenta, y se puede ir
-- descontando de ahi [...] no todos los clientes pueden tener cuenta
-- corriente, deberian autorizarse". Ver
-- docs/superpowers/specs/2026-12-02-cuenta-corriente-saldo-a-favor-design.md.
--
-- - PuntoCliente.ccHabilitada: los que hoy tienen limite quedan habilitados
--   con ese mismo limite (nadie pierde la cuenta que ya tiene). El UPDATE
--   corre una sola vez: Prisma no repite una migracion aplicada.
-- - PuntoCobranza.tipo: las de hoy son "cobranza". El pago a cuenta y la
--   devolucion son filas de la misma tabla (mismo recibo, misma numeracion).
-- - PuntoCobranza.saldoDespues: el saldo despues de esa fila, para el recibo.
-- Solo agrega columnas con valor por defecto: no cambia nada de lo que hay.

ALTER TABLE "PuntoCliente" ADD COLUMN IF NOT EXISTS "ccHabilitada" BOOLEAN NOT NULL DEFAULT false;
UPDATE "PuntoCliente" SET "ccHabilitada" = true WHERE "limite" > 0;
ALTER TABLE "PuntoCobranza" ADD COLUMN IF NOT EXISTS "tipo" TEXT NOT NULL DEFAULT 'cobranza';
ALTER TABLE "PuntoCobranza" ADD COLUMN IF NOT EXISTS "saldoDespues" DOUBLE PRECISION;

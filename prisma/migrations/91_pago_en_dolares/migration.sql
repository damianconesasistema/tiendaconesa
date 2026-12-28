-- Los pagos agendados en dolares (V.0.12.157).
--
-- Damian, 28/12/2026: "se puede agendar pagos en dolares si hay deuda en
-- dolares, dejame que pueda seleccionar el tipo de moneda tambien en la agenda
-- de pago". "monto" y "montoPagado" van en la moneda del pago. Las cuentas son
-- todas en pesos: "pesos" es lo que salio de la cuenta al pagar uno en dolares
-- (null = es en pesos, o se pago sin anotarlo en una cuenta). Los que ya hay
-- quedan en pesos.
ALTER TABLE "PuntoPago" ADD COLUMN IF NOT EXISTS "moneda" TEXT NOT NULL DEFAULT 'ARS';
ALTER TABLE "PuntoPago" ADD COLUMN IF NOT EXISTS "pesos" DOUBLE PRECISION;

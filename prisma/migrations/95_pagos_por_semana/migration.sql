-- La agenda de pagos: un gasto de todos los meses repartido por semana
-- (V.0.12.162, src/lib/punto-pagos.ts).
--
-- Damian, 28/12/2026: "daniel ... tiene ese gasto que el quiere hacerlo en 4
-- cuotas o mas y que sea semanal". El total del mes es fijo y se reparte en
-- las semanas que tenga (4 o 5). null en las tres = no va por semana.
ALTER TABLE "PuntoPago" ADD COLUMN IF NOT EXISTS "semanaMes" TEXT;
ALTER TABLE "PuntoPago" ADD COLUMN IF NOT EXISTS "semanaDia" INTEGER;
ALTER TABLE "PuntoPago" ADD COLUMN IF NOT EXISTS "semanaTotal" DOUBLE PRECISION;

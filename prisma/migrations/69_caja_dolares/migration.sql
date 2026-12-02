-- Dolares en la caja de efectivo (V.0.12.25).
--
-- Damian, 2/12/2026: cobrar en dolares al BNA venta del momento, con el vuelto
-- en pesos, "y que quede asentado"; eligio que la caja cuente los dolares
-- aparte. La caja en pesos solo baja el vuelto; los dolares se cuentan al
-- abrir y al cerrar. Solo agrega columnas en 0: no cambia nada de lo que hay.
ALTER TABLE "PuntoCierre" ADD COLUMN IF NOT EXISTS "usdApertura" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "PuntoCierre" ADD COLUMN IF NOT EXISTS "usdVentas" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "PuntoCierre" ADD COLUMN IF NOT EXISTS "usdEsperado" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "PuntoCierre" ADD COLUMN IF NOT EXISTS "usdContado" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "PuntoCierre" ADD COLUMN IF NOT EXISTS "usdDiferencia" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "PuntoCierre" ADD COLUMN IF NOT EXISTS "usdRetiro" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "PuntoCierre" ADD COLUMN IF NOT EXISTS "usdQueda" DOUBLE PRECISION NOT NULL DEFAULT 0;

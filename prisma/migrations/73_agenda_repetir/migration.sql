-- V.0.12.68: un pago agendado que se repite todos los meses (servicios,
-- alquiler...). Al pagarlo se agenda solo el del mes siguiente.
ALTER TABLE "PuntoPago" ADD COLUMN IF NOT EXISTS "repetir" BOOLEAN NOT NULL DEFAULT false;

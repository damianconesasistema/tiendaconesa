-- La agenda de pagos: el segundo vencimiento de un servicio (V.0.12.170,
-- src/lib/punto-pagos.ts).
--
-- Damian, 28/12/2026: "cuando un servicio tiene 1 o 2 vencimientos podes
-- agregar los 2 para que sepas hasta cuando podes pagar". '' = tiene uno solo.
ALTER TABLE "PuntoPago" ADD COLUMN IF NOT EXISTS "vence2" TEXT NOT NULL DEFAULT '';

-- Los retiros de mercaderia, entre las tres sucursales (V.0.12.190,
-- src/lib/punto-transferencia.ts).
--
-- Damian, 29/12/2026: "el movimiento de mercaderia tiene que ser entre las
-- tres sucursales", "se pone la sucursal que se lleva la mercaderia". Los de
-- antes iban todos a Traslasierra.
ALTER TABLE "PuntoTransferencia" ADD COLUMN IF NOT EXISTS "para" TEXT NOT NULL DEFAULT 'tsl';

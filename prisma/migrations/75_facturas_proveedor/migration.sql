-- V.0.12.74: las facturas de proveedor subidas con su archivo y unidas a los pagos.
--
-- Damián, 10/12/2026: "en proveedor se puedan subir las facturas que me emitió
-- el proveedor y ya dejarlas cargadas con todos sus datos para después en pagos
-- a proveedor asociarlos". Agrega una tabla (el archivo de cada factura, aparte
-- para que la lista no lo lea) y una columna en la agenda (los números de las
-- facturas de cada pago). No toca nada de lo que ya hay.

ALTER TABLE "PuntoPago" ADD COLUMN IF NOT EXISTS "facturas" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE TABLE IF NOT EXISTS "PuntoFacturaPrvArchivo" (
    "facturaId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "datos" BYTEA NOT NULL,
    "lectura" JSONB,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuario" TEXT NOT NULL,

    CONSTRAINT "PuntoFacturaPrvArchivo_pkey" PRIMARY KEY ("facturaId")
);

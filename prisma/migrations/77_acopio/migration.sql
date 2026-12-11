-- V.0.12.95: acopio, lo que el cliente pagó y deja para retirar después.
--
-- Damián, 11/12/2026: "tenemos un tema cuando tenemos una venta que pagan y
-- no retiran la mercadería ... que quede descontando del stock pero en el
-- artículo que diga tengo 1 artículo vendido de tal sku y que quede como a
-- cuenta". Una tabla nueva, un renglón por acopio; no cambia nada de lo que
-- ya está (docs/superpowers/specs/2026-12-11-acopio-design.md).

CREATE TABLE IF NOT EXISTS "PuntoAcopio" (
    "id" TEXT NOT NULL,
    "idLocal" TEXT,
    "numero" INTEGER NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "version" INTEGER NOT NULL DEFAULT 1,
    "sucursal" TEXT NOT NULL,
    "dep" TEXT NOT NULL,
    "clienteId" TEXT,
    "cliente" TEXT NOT NULL,
    "documentoId" TEXT,
    "origen" TEXT NOT NULL,
    "renglones" JSONB NOT NULL,
    "pendiente" DOUBLE PRECISION NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'abierto',
    "retiros" JSONB NOT NULL DEFAULT '[]',
    "ajustes" JSONB NOT NULL DEFAULT '[]',
    "descontoStock" BOOLEAN NOT NULL DEFAULT false,
    "nota" TEXT NOT NULL DEFAULT '',
    "usuario" TEXT NOT NULL,
    "anuladoEn" TIMESTAMP(3),
    "anuladoPor" TEXT,
    "motivoAnula" TEXT,

    CONSTRAINT "PuntoAcopio_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PuntoAcopio_idLocal_key" ON "PuntoAcopio"("idLocal");
CREATE UNIQUE INDEX IF NOT EXISTS "PuntoAcopio_numero_key" ON "PuntoAcopio"("numero");
CREATE UNIQUE INDEX IF NOT EXISTS "PuntoAcopio_documentoId_key" ON "PuntoAcopio"("documentoId");
CREATE INDEX IF NOT EXISTS "PuntoAcopio_sucursal_estado_idx" ON "PuntoAcopio"("sucursal", "estado");
CREATE INDEX IF NOT EXISTS "PuntoAcopio_clienteId_idx" ON "PuntoAcopio"("clienteId");

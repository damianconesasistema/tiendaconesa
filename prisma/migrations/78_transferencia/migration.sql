-- Envíos de mercadería del depósito de Buenos Aires al de Córdoba.
--
-- Damián, 12/12/2026: "necesito armar una tranferencia de depositos de
-- mercaderia", "es cuando se pasa mercaderia de buenos aires a cordoba",
-- "internamente al valor de costo mas iva". Una tabla nueva, un renglón por
-- envío; no cambia nada de lo que ya está
-- (docs/superpowers/specs/2026-12-12-transferencia-design.md).

CREATE TABLE IF NOT EXISTS "PuntoTransferencia" (
    "id" TEXT NOT NULL,
    "idLocal" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sucursal" TEXT NOT NULL,
    "usuario" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "lleva" TEXT NOT NULL,
    "patente" TEXT NOT NULL DEFAULT '',
    "nota" TEXT NOT NULL DEFAULT '',
    "renglones" JSONB NOT NULL,
    "unidades" DOUBLE PRECISION NOT NULL,
    "total" DOUBLE PRECISION NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'camino',
    "recibido" JSONB,
    "recibidoEn" TIMESTAMP(3),
    "recibidoPor" TEXT,
    "recibidoNombre" TEXT,
    "resoluciones" JSONB NOT NULL DEFAULT '[]',
    "anuladoEn" TIMESTAMP(3),
    "anuladoPor" TEXT,
    "motivoAnula" TEXT,

    CONSTRAINT "PuntoTransferencia_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PuntoTransferencia_idLocal_key" ON "PuntoTransferencia"("idLocal");
CREATE UNIQUE INDEX IF NOT EXISTS "PuntoTransferencia_numero_key" ON "PuntoTransferencia"("numero");
CREATE INDEX IF NOT EXISTS "PuntoTransferencia_estado_idx" ON "PuntoTransferencia"("estado");
CREATE INDEX IF NOT EXISTS "PuntoTransferencia_creadoEn_idx" ON "PuntoTransferencia"("creadoEn");

-- Scrap y remito de devolucion al proveedor (V.0.12.39).
--
-- Damian, 3/12/2026: "agregame el deposito tanto en Buenos Aires y Cordoba
-- que tenga scrap y se pueda pasar una unidad o stock a ese deposito para
-- devolucion o nota de credito con el proveedor", "y se descuente del stock
-- de venta pero siga contando". Solo agrega dos tablas: no toca nada de lo
-- que ya hay. Lo escribe src/lib/punto-scrap.ts.

CREATE TABLE IF NOT EXISTS "PuntoScrap" (
    "id" TEXT NOT NULL,
    "idLocal" TEXT NOT NULL,
    "cod" TEXT NOT NULL,
    "tit" TEXT NOT NULL,
    "fab" TEXT NOT NULL DEFAULT '',
    "dep" TEXT NOT NULL,
    "cant" DOUBLE PRECISION NOT NULL,
    "proveedorId" TEXT,
    "proveedor" TEXT NOT NULL DEFAULT '',
    "motivo" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'pendiente',
    "usuario" TEXT NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "devolucionId" TEXT,
    "resueltoEn" TIMESTAMP(3),
    "resueltoPor" TEXT,

    CONSTRAINT "PuntoScrap_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PuntoScrap_idLocal_key" ON "PuntoScrap"("idLocal");
CREATE INDEX IF NOT EXISTS "PuntoScrap_estado_dep_idx" ON "PuntoScrap"("estado", "dep");
CREATE INDEX IF NOT EXISTS "PuntoScrap_devolucionId_idx" ON "PuntoScrap"("devolucionId");

CREATE TABLE IF NOT EXISTS "PuntoDevolucion" (
    "id" TEXT NOT NULL,
    "idLocal" TEXT NOT NULL,
    "numero" INTEGER NOT NULL,
    "sucursal" TEXT NOT NULL,
    "dep" TEXT NOT NULL,
    "proveedorId" TEXT,
    "proveedor" TEXT NOT NULL,
    "proveedorCuit" TEXT NOT NULL DEFAULT '',
    "proveedorDomicilio" TEXT NOT NULL DEFAULT '',
    "renglones" JSONB NOT NULL,
    "unidades" DOUBLE PRECISION NOT NULL,
    "nota" TEXT NOT NULL DEFAULT '',
    "usuario" TEXT NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolucion" TEXT NOT NULL DEFAULT '',
    "ncNumero" TEXT NOT NULL DEFAULT '',
    "ncFecha" TEXT NOT NULL DEFAULT '',
    "ncImporte" DOUBLE PRECISION,
    "ncNota" TEXT NOT NULL DEFAULT '',
    "ncPor" TEXT,
    "ncEn" TIMESTAMP(3),
    "anuladoEn" TIMESTAMP(3),
    "anuladoPor" TEXT,
    "motivoAnula" TEXT,

    CONSTRAINT "PuntoDevolucion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PuntoDevolucion_idLocal_key" ON "PuntoDevolucion"("idLocal");
CREATE UNIQUE INDEX IF NOT EXISTS "PuntoDevolucion_numero_key" ON "PuntoDevolucion"("numero");
CREATE INDEX IF NOT EXISTS "PuntoDevolucion_creadoEn_idx" ON "PuntoDevolucion"("creadoEn");

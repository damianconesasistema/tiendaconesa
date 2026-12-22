-- La factura hecha en GBP, adjunta a un pedido de la tienda (V.0.12.140).
--
-- Damián, 22/12/2026: "necesito que me dejes adjuntar una factura porque en
-- este caso se va a facturar con el sistema gbp". Una tabla nueva, una fila
-- por pedido; no cambia nada de lo que ya está.

CREATE TABLE IF NOT EXISTS "FacturaAdjunta" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "numero" TEXT,
    "nombre" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "datos" BYTEA NOT NULL,
    "por" TEXT NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FacturaAdjunta_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "FacturaAdjunta_orderId_key" ON "FacturaAdjunta"("orderId");

DO $$ BEGIN
  ALTER TABLE "FacturaAdjunta" ADD CONSTRAINT "FacturaAdjunta_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- El IVA de cada producto de la tienda (V.0.12.158).
--
-- Damian, 28/12/2026: "Facturas y tienda" (Ley 27.743 y Res. 4/2025: junto al
-- precio final va el "PRECIO SIN IMPUESTOS NACIONALES"). Lo trae solo de Punto
-- la actualizacion de precios (src/lib/tienda-sync-punto.ts); lo que no esta
-- en Punto queda con el general.
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "iva" DOUBLE PRECISION NOT NULL DEFAULT 21;

-- Con que IVA se facturo cada pedido de la tienda (V.0.12.159).
--
-- Damian, 28/12/2026: "Si, corregila". La factura propia de la tienda declaraba
-- todo al 21 %; ahora cada articulo va con el suyo. Se guarda lo que autorizo
-- ARCA, por alicuota (JSON), porque la nota de credito tiene que anular con el
-- mismo IVA aunque el articulo cambie despues. Las facturas de antes no lo
-- tienen: fueron todas al 21 %.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "facturaAlicuotas" TEXT;

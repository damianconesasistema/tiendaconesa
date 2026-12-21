-- El SKU de los dos combos Onix, con los codigos que existen en Punto.
--
-- Damian, 21/12/2026: "el combo onix porque no tiene bien puestos los sku?",
-- "el precio no lo toques pero fijate los sku". Se armaron con 9297, 7243 y
-- 3429, que no estan ni en GBP ni en Punto. Segun la ficha del combo son:
--   9297  asiento Neo-Plax       P06-004
--   7243  bidet Onix 3 agujeros  P06-034
--   3429  bidet Onix 1 agujero   P06-033
--
-- Cambia SOLO el SKU, que es lo que muestran los pedidos, la hoja de
-- preparacion y Productos (piezasParaBuscar, en src/lib/sku.ts). El itemId
-- queda igual a proposito: de el salen el link, los carritos guardados y el
-- precio del combo, que asi no se mueve.
UPDATE "Product"
SET "sku" = '8030+11180+P06-004+P06-034'
WHERE "itemId" = '8030+11180+9297+7243'
  AND NOT EXISTS (SELECT 1 FROM "Product" o WHERE o."sku" = '8030+11180+P06-004+P06-034');

UPDATE "Product"
SET "sku" = '8030+11180+P06-004+P06-033'
WHERE "itemId" = '8030+11180+9297+3429'
  AND NOT EXISTS (SELECT 1 FROM "Product" o WHERE o."sku" = '8030+11180+P06-004+P06-033');

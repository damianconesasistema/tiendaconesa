-- Lo que se le sumo al stock al dejar en scrap una unidad que no figuraba
-- (V.0.12.144).
--
-- Damian, 24/12/2026: "me tira que no hay en stock el articulo esta bien por
-- que se saco de la venta pero ese que queda o quedaba era el roto". Se anota
-- para poder devolverlo si despues se corrige el articulo. 0 = no se sumo nada.
-- No cambia ningun renglon.
ALTER TABLE "PuntoScrap" ADD COLUMN IF NOT EXISTS "sumado" DOUBLE PRECISION NOT NULL DEFAULT 0;

-- El articulo de un renglon de scrap, corregido por Gerencia (V.0.12.143).
--
-- Damian, 24/12/2026: "como hago para cambiar el articulo esta mal hace que se
-- pueda desde gerencia modificar el articulo". Queda anotado cual era antes,
-- quien lo cambio y cuando. Vacio = nunca se cambio. No cambia ningun renglon.
ALTER TABLE "PuntoScrap" ADD COLUMN IF NOT EXISTS "antes" TEXT NOT NULL DEFAULT '';
ALTER TABLE "PuntoScrap" ADD COLUMN IF NOT EXISTS "cambioPor" TEXT;
ALTER TABLE "PuntoScrap" ADD COLUMN IF NOT EXISTS "cambioEn" TIMESTAMP(3);

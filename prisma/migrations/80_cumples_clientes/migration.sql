-- El cumpleaños de los clientes de Punto (V.0.12.101).
--
-- Daniel: "En fichero de clientes tener alerta de cumpleaños". Damián,
-- 14/12/2026: "en la parte de clientes agregar un campo con la fecha de
-- cumpleaños de los clientes". Tres columnas nuevas y vacías: no cambia nada
-- de lo que ya está. El año va aparte porque casi nunca se sabe
-- (docs/superpowers/specs/2026-12-14-cumples-clientes-design.md).

ALTER TABLE "PuntoCliente" ADD COLUMN IF NOT EXISTS "cumpleDia" INTEGER;
ALTER TABLE "PuntoCliente" ADD COLUMN IF NOT EXISTS "cumpleMes" INTEGER;
ALTER TABLE "PuntoCliente" ADD COLUMN IF NOT EXISTS "nacAnio" INTEGER;

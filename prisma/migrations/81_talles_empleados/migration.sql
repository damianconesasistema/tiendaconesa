-- Los talles de cada empleado, para la indumentaria (V.0.12.107).
--
-- Damián, 15/12/2026: "talles de la ropa y calzado también para reposición
-- de indumentaria, pantalón remera y calzado" y "la indumentaria se renueva
-- una vez por año por cada cumpleaños". Tres columnas nuevas y vacías: no
-- cambia nada de lo que ya está.

ALTER TABLE "PuntoEmpleado" ADD COLUMN IF NOT EXISTS "tallePantalon" TEXT NOT NULL DEFAULT '';
ALTER TABLE "PuntoEmpleado" ADD COLUMN IF NOT EXISTS "talleRemera" TEXT NOT NULL DEFAULT '';
ALTER TABLE "PuntoEmpleado" ADD COLUMN IF NOT EXISTS "talleCalzado" TEXT NOT NULL DEFAULT '';

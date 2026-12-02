-- Cuenta corriente por sucursal (V.0.12.19).
--
-- Damian, 2/12/2026: "tiene que haber un boton que se pueda habilitar por
-- sucursal, es decir puedo hacerlo para CONESA SRL o SANITARIOS CNC o
-- TRASLASIERRA; eso deberia setearse y no cambiarse, salvo gerencia".
--
-- - PuntoCliente.ccSucursales: en que sucursales vale su cuenta corriente.
-- - Los que hoy estan habilitados quedan habilitados en las tres (como venian:
--   nadie pierde la cuenta que ya tiene). Gerencia despues las acota.
-- Solo agrega una columna con valor por defecto: no cambia nada de lo que hay.

ALTER TABLE "PuntoCliente" ADD COLUMN IF NOT EXISTS "ccSucursales" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
UPDATE "PuntoCliente" SET "ccSucursales" = ARRAY['srl', 'cnc', 'tsl']::TEXT[]
 WHERE "ccHabilitada" = true AND cardinality("ccSucursales") = 0;

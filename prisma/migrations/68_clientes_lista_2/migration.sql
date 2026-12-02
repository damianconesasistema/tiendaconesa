-- Todos los clientes con Lista 2 (V.0.12.22).
--
-- Damian, 2/12/2026: "todos los clientes tienen que tener seteada lista 2".
-- La venta ya arranca siempre en Lista 2 (V.0.12.11): esto deja igual el dato
-- del cliente que se ve en Clientes y en su ficha. No cambia ningun precio.
UPDATE "PuntoCliente" SET "lista" = '02.Lista 2' WHERE "lista" IS DISTINCT FROM '02.Lista 2';

-- Los cambios de articulo de un renglon de un pedido de la tienda.
--
-- Damian, 22/12/2026: "hay un producto que no hay en stock y se cambio por
-- otro. ¿Eso se puede editar para cambiarlo? Para que quede bien todo
-- asentado". Una columna nueva y vacia: que habia antes, quien lo cambio y
-- cuando (JSON, src/lib/cambiar-articulo.ts). No cambia ningun pedido.
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "cambios" TEXT;

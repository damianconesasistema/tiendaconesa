-- Quien recibe el pedido, o lo retira, cuando no es quien compra.
--
-- Damian, 21/12/2026: "pone quien recibe el mismo con dni y nombre completo y
-- telefono". Tres columnas nuevas y vacias: vacio quiere decir que recibe
-- quien compra (src/lib/quien-recibe.ts). No cambia ningun pedido de antes.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "recibeNombre" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "recibeDni" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "recibeTelefono" TEXT;

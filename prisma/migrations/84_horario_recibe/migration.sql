-- En que horario pueden recibir el envio.
--
-- Damian, 22/12/2026: "pone mas datos para los envios cuando compran en la
-- tienda necesito que diga quien recibe, nombre completo DNI y horario". Una
-- columna nueva y vacia (src/lib/quien-recibe.ts): los pedidos de antes no la
-- tienen y no cambia ninguno.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "recibeHorario" TEXT;

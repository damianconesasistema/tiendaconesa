-- El codigo de un articulo escrito a mano al cambiarlo en un pedido.
--
-- Damian, 22/12/2026: "que se pueda elegir de los articulos publicados o yo
-- editarlo a mano". Si el articulo se escribe a mano, el renglon sigue
-- apuntando a la ficha de antes (no hay otra) y el codigo que se ve es este.
-- Vacio = no se escribio a mano. No cambia ningun pedido.
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "skuManual" TEXT;

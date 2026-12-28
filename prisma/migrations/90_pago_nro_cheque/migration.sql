-- El numero de cheque o eCheq de un pago agendado (V.0.12.154).
--
-- Damian, 28/12/2026: "faltaria ahi cuando es por echeq agregar el numero de
-- cheque o echeq". "" = no va con cheque, o todavia no se cargo. En cuotas,
-- cada una lleva el suyo. No cambia ningun renglon de los que ya hay.
ALTER TABLE "PuntoPago" ADD COLUMN IF NOT EXISTS "nroCheque" TEXT NOT NULL DEFAULT '';

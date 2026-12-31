-- Las notas de credito y debito de un proveedor en la agenda de pagos
-- (V.0.12.203, src/lib/punto-facturas-prv-reglas.ts).
--
-- Damian, 31/12/2026: "cuando el proveedor le hace la factura y despues le
-- manda la nota de credito, no puede cargarla, no esta restando"; "la de debito
-- suma, la de credito resta". El monto del pago ya queda con las notas; aca va
-- cuales son y cuanto resta o suma cada una. Los de antes no tienen ninguna.
ALTER TABLE "PuntoPago" ADD COLUMN IF NOT EXISTS "notas" JSONB NOT NULL DEFAULT '[]';

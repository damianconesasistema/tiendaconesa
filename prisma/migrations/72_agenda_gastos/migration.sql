-- La agenda de pagos también con gastos (V.0.12.66).
--
-- Damian, 10/12/2026: "en gerencia cuentas y gastos también necesitamos hacer
-- una agenda de pagos y vencimientos"; "los proveedores también deberían estar
-- ahí donde están los gastos". La misma agenda: además de los pagos a
-- proveedores, gastos con vencimiento (alquiler, luz, impuestos, sueldos) con
-- su rubro. Al pagarlo, el movimiento de la cuenta va con ese tipo.
--
-- Solo agrega dos columnas con valor por defecto: lo que ya está agendado
-- queda como pago a proveedor, igual que hasta ahora.

ALTER TABLE "PuntoPago" ADD COLUMN IF NOT EXISTS "tipo" TEXT NOT NULL DEFAULT 'pago-proveedor';
ALTER TABLE "PuntoPago" ADD COLUMN IF NOT EXISTS "rubro" TEXT NOT NULL DEFAULT '';

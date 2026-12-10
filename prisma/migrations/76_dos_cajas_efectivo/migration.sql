-- V.0.12.74: dos cajas de efectivo por razón social.
--
-- Damián, 10/12/2026: "la de efectivo una sea para comprobantes de ARCA y la
-- otra cuenta Efectivo 2 para los comprobantes", con conteo separado. Solo
-- agrega columnas: hasta que en Gerencia → Cuentas se marque una caja "arca"
-- y otra "x", todo sigue igual que antes.

-- Para qué comprobantes es una caja de efectivo: "" todos | arca | x.
ALTER TABLE "PuntoCuenta" ADD COLUMN IF NOT EXISTS "comprobantes" TEXT NOT NULL DEFAULT '';

-- De qué caja es cada apertura o cierre.
ALTER TABLE "PuntoCierre" ADD COLUMN IF NOT EXISTS "cuentaId" TEXT;
CREATE INDEX IF NOT EXISTS "PuntoCierre_cuentaId_hasta_idx" ON "PuntoCierre"("cuentaId", "hasta");

-- Los cierres que ya están son de la caja de efectivo que tenía cada razón
-- social (la primera que se cargó). Sin cuenta de efectivo, quedan en null.
UPDATE "PuntoCierre" c
SET "cuentaId" = (
  SELECT k."id" FROM "PuntoCuenta" k
  WHERE k."sucursal" = c."sucursal" AND k."tipo" = 'efectivo'
  ORDER BY k."creadoEn" ASC
  LIMIT 1
)
WHERE c."cuentaId" IS NULL;

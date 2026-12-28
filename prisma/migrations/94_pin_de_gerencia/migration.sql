-- El PIN para entrar a Gerencia (V.0.12.161, src/lib/punto-pin.ts).
--
-- Damian, 28/12/2026: "cuando ingreso en gerencia podes ponerle que tenga un
-- codigo de acceso porque daniel deja la maquina a veces en el negocio y queda
-- el usuario logueado". Se guarda la huella (como las contrasenas), nunca el
-- PIN. null = sin PIN: entra como hasta hoy.
ALTER TABLE "AdminUser" ADD COLUMN IF NOT EXISTS "pinGerencia" TEXT;

-- Cada vez que se puso (bien o mal), para frenar al que prueba y avisar.
CREATE TABLE IF NOT EXISTS "PuntoPinIntento" (
    "id" TEXT NOT NULL,
    "usuario" TEXT NOT NULL,
    "resultado" TEXT NOT NULL,
    "sucursal" TEXT NOT NULL DEFAULT '',
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vistoEn" TIMESTAMP(3),
    CONSTRAINT "PuntoPinIntento_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "PuntoPinIntento_usuario_creadoEn_idx" ON "PuntoPinIntento"("usuario", "creadoEn");

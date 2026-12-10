-- V.0.12.72: los avisos de la agenda de pagos al celular (Web Push).
--
-- Damián, 10/12/2026, entre WhatsApp y una notificación de Punto: eligió la
-- notificación. Cada fila es un navegador (celular o compu) donde un usuario
-- prendió los avisos. Solo agrega una tabla: no toca nada de lo que ya hay.

CREATE TABLE IF NOT EXISTS "PuntoPushSuscripcion" (
    "id" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "usuario" TEXT NOT NULL,
    "aparato" TEXT NOT NULL DEFAULT '',
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimoAviso" TIMESTAMP(3),
    "ultimoError" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "PuntoPushSuscripcion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PuntoPushSuscripcion_endpoint_key" ON "PuntoPushSuscripcion"("endpoint");
CREATE INDEX IF NOT EXISTS "PuntoPushSuscripcion_usuario_idx" ON "PuntoPushSuscripcion"("usuario");

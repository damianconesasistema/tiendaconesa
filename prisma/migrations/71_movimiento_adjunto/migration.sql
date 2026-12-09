-- El comprobante adjunto a un movimiento de plata (V.0.12.62).
--
-- Damian, 9/12/2026: "cuando se carga un gasto, que yo adjunte una foto y me
-- lea los datos del comprobante"; "que se adjunte un comprobante o una foto o
-- los datos de la transferencia". Uno por movimiento (las dos patas de un
-- pase comparten el grupo), guardado en la base como el de las cobranzas.
--
-- En una tabla aparte y no como columna de PuntoMovimiento: los saldos leen
-- todos los movimientos de cada cuenta, y con el archivo adentro cada lectura
-- arrastraria todas las fotos. Solo agrega una tabla: no toca nada de lo que
-- ya hay.

CREATE TABLE IF NOT EXISTS "PuntoMovimientoAdjunto" (
    "grupo" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "datos" BYTEA NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuario" TEXT NOT NULL,

    CONSTRAINT "PuntoMovimientoAdjunto_pkey" PRIMARY KEY ("grupo")
);

-- El fichero de empleados de Punto (V.0.12.100).
--
-- Daniel, 14/12/2026: "Hacer fichero de empleados", "que tenga fecha de
-- cumpleaños con alertas", "Tener faltas / Salidas médicas / salidas de
-- cumpleaños / Salidas por acto de colegio", "Tener horarios de ingreso y
-- salida", "Tener sanciones"; Damián sumó vacaciones y sueldo, opcionales. Una columna nueva en los usuarios (arranca
-- vacía: nadie lo ve hasta que se lo den) y tres tablas nuevas; no cambia
-- nada de lo que ya está
-- (docs/superpowers/specs/2026-12-14-empleados-design.md).

ALTER TABLE "AdminUser" ADD COLUMN IF NOT EXISTS "empleados" TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS "PuntoEmpleado" (
    "id" TEXT NOT NULL,
    "idLocal" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "nombre" TEXT NOT NULL,
    "sucursal" TEXT NOT NULL,
    "puesto" TEXT NOT NULL DEFAULT '',
    "usuario" TEXT,
    "documento" TEXT NOT NULL DEFAULT '',
    "telefono" TEXT NOT NULL DEFAULT '',
    "emergencia" TEXT NOT NULL DEFAULT '',
    "ingreso" TEXT,
    "cumpleDia" INTEGER,
    "cumpleMes" INTEGER,
    "nacAnio" INTEGER,
    "notas" TEXT NOT NULL DEFAULT '',
    "vacacionesDias" INTEGER,
    "sueldo" DOUBLE PRECISION,
    "horario" JSONB NOT NULL DEFAULT '[]',
    "bajaEn" TEXT,
    "bajaMotivo" TEXT NOT NULL DEFAULT '',
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "creadoPor" TEXT NOT NULL,
    "actualizadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PuntoEmpleado_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PuntoEmpleado_idLocal_key" ON "PuntoEmpleado"("idLocal");
CREATE UNIQUE INDEX IF NOT EXISTS "PuntoEmpleado_usuario_key" ON "PuntoEmpleado"("usuario");

CREATE TABLE IF NOT EXISTS "PuntoEmpleadoNovedad" (
    "id" TEXT NOT NULL,
    "idLocal" TEXT NOT NULL,
    "empleadoId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "desde" TEXT NOT NULL,
    "hasta" TEXT NOT NULL,
    "horaDesde" TEXT,
    "horaHasta" TEXT,
    "minutos" INTEGER,
    "dias" INTEGER,
    "justificada" BOOLEAN,
    "sancion" TEXT,
    "nota" TEXT NOT NULL DEFAULT '',
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuario" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "anuladaEn" TIMESTAMP(3),
    "anuladaPor" TEXT,
    "motivoAnula" TEXT,

    CONSTRAINT "PuntoEmpleadoNovedad_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "PuntoEmpleadoNovedad_idLocal_key" ON "PuntoEmpleadoNovedad"("idLocal");
CREATE INDEX IF NOT EXISTS "PuntoEmpleadoNovedad_empleadoId_desde_idx" ON "PuntoEmpleadoNovedad"("empleadoId", "desde");
CREATE INDEX IF NOT EXISTS "PuntoEmpleadoNovedad_desde_idx" ON "PuntoEmpleadoNovedad"("desde");

CREATE TABLE IF NOT EXISTS "PuntoEmpleadoArchivo" (
    "novedadId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "datos" BYTEA NOT NULL,
    "creadoEn" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "usuario" TEXT NOT NULL,

    CONSTRAINT "PuntoEmpleadoArchivo_pkey" PRIMARY KEY ("novedadId")
);

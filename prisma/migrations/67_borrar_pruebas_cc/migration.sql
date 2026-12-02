-- Borrar las pruebas de cuenta corriente del 2/12/2026 (V.0.12.22).
--
-- Damian, 2/12/2026, sobre un pago a cuenta de $ 1.000.000 (recibo 1, CONESA
-- SRL) y su devolucion de $ 1.000.000 (constancia 2) que hizo para probar:
-- "eso tambien borrame, que no quede nada, porque hice unas pruebas". Eligio
-- "borrarlos del todo" (no anularlos): se borran de la base y la numeracion de
-- recibos de esa razon social vuelve a donde estaba.
--
-- Corre una sola vez (Prisma no repite una migracion aplicada) y despues del
-- respaldo que hace cada publicacion. Sin datos personales (el repositorio es
-- publico): las pruebas se reconocen por sucursal, numero, tipo, monto y dia.
-- - Si no estan esas dos, no hace nada.
-- - Si ese cliente tiene comprobantes (ventas), no es de prueba: no toca nada.
-- - Borra las cobranzas de ese cliente y sus movimientos en las cuentas
--   (PuntoMovimiento.grupo = idLocal de la cobranza).
-- - La numeracion de recibos de cada razon social tocada queda en el ultimo
--   que sigue existiendo (0 si no queda ninguno: el proximo sale 00000001).
-- - El cliente queda sin cuenta corriente, sin sucursales y con limite 0.
-- Nunca corta la publicacion: si algo no cuadra, avisa y sigue.

DO $$
DECLARE
  cli TEXT;
  sucs TEXT[];
  s TEXT;
  n_cob INT := 0;
  n_mov INT := 0;
BEGIN
  SELECT a."clienteId" INTO cli
    FROM "PuntoCobranza" a
    JOIN "PuntoCobranza" d ON d."clienteId" = a."clienteId"
   WHERE a."clienteId" <> ''
     AND a."sucursal" = 'srl' AND a."numero" = 1 AND a."tipo" = 'a-cuenta' AND a."monto" = 1000000 AND a."dia" = '2026-12-02'
     AND d."sucursal" = 'srl' AND d."numero" = 2 AND d."tipo" = 'devolucion' AND d."monto" = 1000000 AND d."dia" = '2026-12-02'
   LIMIT 1;
  IF cli IS NULL THEN
    RAISE NOTICE 'pruebas de cuenta corriente: no estan, no se borra nada';
    RETURN;
  END IF;
  IF EXISTS (SELECT 1 FROM "PuntoDocumento" WHERE "datos"->'cliente'->>'id' = cli) THEN
    RAISE NOTICE 'pruebas de cuenta corriente: el cliente tiene comprobantes, no se borra nada';
    RETURN;
  END IF;
  SELECT array_agg(DISTINCT "sucursal") INTO sucs FROM "PuntoCobranza" WHERE "clienteId" = cli;
  DELETE FROM "PuntoMovimiento"
   WHERE "grupo" IN (SELECT "idLocal" FROM "PuntoCobranza" WHERE "clienteId" = cli);
  GET DIAGNOSTICS n_mov = ROW_COUNT;
  DELETE FROM "PuntoCobranza" WHERE "clienteId" = cli;
  GET DIAGNOSTICS n_cob = ROW_COUNT;
  FOREACH s IN ARRAY COALESCE(sucs, ARRAY[]::TEXT[]) LOOP
    UPDATE "PuntoNumerador"
       SET "ultimo" = COALESCE((SELECT MAX("numero") FROM "PuntoCobranza" WHERE "sucursal" = s), 0)
     WHERE "clave" = 'n2:' || s || ':recibo';
  END LOOP;
  UPDATE "PuntoCliente" SET "ccHabilitada" = false, "limite" = 0, "ccSucursales" = ARRAY[]::TEXT[] WHERE "id" = cli;
  RAISE NOTICE 'pruebas de cuenta corriente: % cobranzas y % movimientos borrados', n_cob, n_mov;
END $$;

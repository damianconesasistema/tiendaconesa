-- V.0.12.167: los rubros de gasto, en minuscula y sin errores de ortografia.
--
-- Damian, 28/12/2026, con la lista de rubros abierta: "fijate de poner todo en
-- minuscula siempre y si hay un error ortografico arreglalo como credito".
-- Los nuevos ya entran corregidos (nombreRubro, en punto-cuentas-reglas.ts).
-- Esto acomoda los que estaban guardados. Cambia SOLO el nombre del rubro.
UPDATE "PuntoPago" SET "rubro" = 'Crédito financiero' WHERE "rubro" = 'CREDIDTO FINANCIERO';
UPDATE "PuntoMovimiento" SET "rubro" = 'Crédito financiero' WHERE "rubro" = 'CREDIDTO FINANCIERO';

-- Los demas escritos todo en mayusculas ("MATAFUEGO", "SEGUROS"), menos las siglas.
UPDATE "PuntoPago" SET "rubro" = left("rubro", 1) || lower(substr("rubro", 2))
WHERE "rubro" = upper("rubro") AND "rubro" <> lower("rubro") AND "rubro" NOT IN ('IVA', 'IIBB', 'ABL', 'ART', 'ARCA', 'AFIP', 'OSDE');
UPDATE "PuntoMovimiento" SET "rubro" = left("rubro", 1) || lower(substr("rubro", 2))
WHERE "rubro" = upper("rubro") AND "rubro" <> lower("rubro") AND "rubro" NOT IN ('IVA', 'IIBB', 'ABL', 'ART', 'ARCA', 'AFIP', 'OSDE');

-- La lista para elegir, y el rubro que se recuerda de cada uno al que se le paga.
UPDATE "Setting" SET "value" = replace(replace("value", '"CREDIDTO FINANCIERO"', '"Crédito financiero"'), '"MATAFUEGO"', '"Matafuego"')
WHERE "key" IN ('punto.gastos.rubros', 'punto.rubros.personales');
UPDATE "Setting" SET "value" = replace(replace("value", '"rubro":"CREDIDTO FINANCIERO"', '"rubro":"Crédito financiero"'), '"rubro":"MATAFUEGO"', '"rubro":"Matafuego"')
WHERE "key" = 'punto.pagos.destinos';

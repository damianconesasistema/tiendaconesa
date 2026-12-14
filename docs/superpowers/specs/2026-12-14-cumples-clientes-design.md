# Cumpleaños de clientes, novedades a la vista y varias sucursales

Fecha: 14/12/2026. Sistema: Punto (`src/app/sistema/punto.ts` y `/sistema/...`).
Estado: pedido por Damián el 14/12/2026 ("y en la parte de clientes agregar un
campo con la fecha de cumpleaños de los clientes con recordario, lo mismo los
empleados pidio", "fijate tambien de poner lo de las sanciones, etc", "en
sucursal dame la posibilidad de elejir mas de una" y "acordate lo del screenshot
que son tipo de pedido para salir antes"). Se le contestó cómo queda y se arma
así.

## Para qué

- Daniel: "En fichero de clientes tener alerta de cumpleaños". Es para
  saludarlos.
- Las sanciones, faltas, salidas y vacaciones ya estaban, pero recién aparecían
  después de tocar «Anotar» en una ficha creada: Damián no las encontró.
- Las salidas médicas, de cumpleaños y por acto de colegio de la lista de Daniel
  son pedidos para salir antes: van juntas.
- No se sabe en qué sucursal está dado de alta cada uno: puede ser más de una.

## Cómo queda

### Empleados

- En la ficha, arriba de las novedades, un botón por cada cosa que se puede
  anotar (Falta, Llegó tarde, Salida médica, Vacaciones, Sanción…). Tocar uno
  abre la ventana con eso ya elegido. Reemplaza al «Anotar» de la ficha; el de
  la lista queda.
- Los botones van en tres grupos, iguales en la ventana de anotar: «Faltas y
  horario» (falta, llegó tarde, se fue antes), «Pidió salir» (médica,
  cumpleaños, acto de colegio, otra) y «Lo carga Gerencia» (vacaciones,
  sanción). Las de «Pidió salir» pueden ser de unas horas o del día entero.
- La sucursal son tildes: una o más. Se guarda en la misma columna, separadas por
  coma ("srl,cnc"), y las fichas de antes siguen valiendo. La ve el encargado de
  cualquiera de ellas.
- «Nueva ficha» y la lista vacía dicen dónde se anotan.
- El encargado ve solo los suyos: no se le nombran sanciones ni vacaciones.

### Clientes

- En la ficha, **Cumpleaños**: día, mes y, si se sabe, el año. Opcional.
- Arriba de la lista, **Próximos cumpleaños** (30 días, los 12 más cercanos y
  el resto con un toque). Tocar uno abre su ficha, con el teléfono.
- Una franja arriba, el día antes y el mismo día, para el que tiene Clientes.
- Al celular a las 7, en un aviso aparte del de empleados y del de pagos: cada
  uno toma su día, así si uno falla los otros salen igual.
- Los dados de baja no cuentan. El Excel de clientes suma la columna.

## Reglas

- Las mismas cuentas que los empleados (`src/lib/punto-empleados-reglas.ts`): el
  29 de febrero se festeja el 28 si el año no es bisiesto; la edad no va ni en
  la franja ni en el celular.
- Si son muchos en un día, se nombran cuatro y "y N más".
- Empleados y clientes no se mezclan en un mismo aviso: quien tiene Clientes
  puede no tener el fichero de empleados.
- La búsqueda de la venta no pide el permiso de Clientes: contesta la ficha sin
  el cumpleaños (`sinCumple`).
- Una página abierta de la V.0.12.100 ve una sola sucursal: si quiere cambiar una
  ficha, se le pide que recargue, para que no borre las otras.
- Tres columnas nuevas y vacías (`cumpleDia`, `cumpleMes`, `nacAnio`). La
  página manda solo lo que cambió, así que una pantalla abierta de antes no
  borra un cumpleaños. Lo que se importa de GBP llega sin fecha.

## Enfoques que se consideraron

- **Una columna de fecha completa**: descartado, obliga a saber el año.
- **Sumar los clientes al aviso de empleados**: descartado, mezcla permisos.
- **Día, mes y año opcional, como en Empleados** (elegido).

## No entra

- Mandarle el saludo solo al cliente, ni puntos o descuentos por cumpleaños.
- El cumpleaños en el «cliente nuevo» de la venta: ahí se carga lo justo para
  cobrar. Se completa en Clientes.

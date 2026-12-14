# Fichero de empleados en Punto

Fecha: 14/12/2026. Sistema: Punto (`src/app/sistema/punto.ts` y `/sistema/...`).
Estado: aprobado por Damián el 14/12/2026 ("Sí, armalo"). Mientras se armaba
sumó las vacaciones y el sueldo: "OK AGREGALO TAMBIEN ESO COMO OPCIONAL EN LA
FICHA".

## Para qué

Lo pidió Daniel por WhatsApp (dos capturas que pasó Damián el 14/12/2026):

- "Hacer fichero de empleados" / "Y que tenga fecha de cumpleaños con alertas"
- "Tener faltas / Salidas médicas / salidas de cumpleaños / Salidas por acto de
  colegio"
- "Tener horarios de ingreso y salida"
- "Tener sanciones" (la palabra sale cortada en la captura)

En la misma lista pide la alerta de cumpleaños de clientes y "ver el tema de
puntos a los clientes". Eso va aparte, después de esto.

Damián, 14/12/2026: "Sí, empleados". Y eligió:

- **Horarios: los anota Gerencia.** Cada ficha tiene el horario que le toca y se
  anota solo lo que se sale de eso.
- **Lo ven también los encargados**: "Gerencia ve todo. Además, el encargado de
  cada sucursal puede anotar faltas, tardanzas y salidas de su gente, pero no ve
  las sanciones ni los certificados médicos."

## Objetivos

- Una ficha por empleado, con su horario y su cumpleaños.
- Un historial de novedades por empleado, con el total del año.
- Aviso de cumpleaños: en Punto y en el celular.
- Que lo delicado (salud, sanciones) lo vea solo quien corresponde, y que eso lo
  garantice el servidor.

## No objetivos

- Que el empleado marque entrada y salida (se puede sumar después).
- Liquidar sueldos, horas extra, descuentos o recibos. El sueldo es un dato
  opcional de la ficha: Punto no calcula nada con él ni lo pasa a los gastos.
- Cumpleaños y puntos de clientes.

## Enfoques que se consideraron

1. **Los anota Gerencia** (elegido por Damián): ficha, horario y novedades. Simple
   y sirve desde el primer día. Depende de que alguien lo anote.
2. **Cada uno marca en Punto**: mide solo las tardanzas y las horas, pero todos
   necesitan usuario, hay que limitar desde dónde marcan y prever los olvidos.

Y para el acceso:

- **Un permiso común de Punto** (`AdminUser.punto`): descartado. Ahí `null` quiere
  decir "todo", así que los que hoy tienen todos los permisos verían el fichero
  sin que nadie lo decida.
- **Una columna propia en el usuario** (elegido): arranca vacía para todos.

## Cómo queda

### Quién ve qué

En Usuarios, cada uno tiene un selector nuevo, "Fichero de empleados":

| | No (así arrancan) | Encargado | Gerencia |
|---|---|---|---|
| Ver la lista | no | los activos de sus sucursales | todos, también los que se fueron |
| Nombre, puesto, horario, día y mes del cumpleaños | no | sí | sí |
| Teléfono, DNI, año de nacimiento, ingreso, contacto de emergencia, notas, sueldo | no | no | sí |
| Faltas, tardanzas y salidas | no | ve y anota | ve y anota |
| Vacaciones | no | ve las fechas | ve y anota |
| Motivo y certificado de una salida médica | no | no los ve | sí |
| Sanciones | no | no las ve, ni sabe que existen | ve y carga |
| Crear, editar o dar de baja fichas | no | no | sí |
| Anular una novedad | no | solo las que anotó él | cualquiera |

- Los que administran los usuarios (hoy, entre otros, Daniel y Damián) entran
  siempre como Gerencia. Es lo que les permite empezar sin tildar nada.
- Un encargado no anota novedades en su propia ficha (si está unida a su
  usuario): esa la lleva Gerencia.
- El recorte lo hace el servidor: lo que un encargado no puede ver **no viaja** a
  su pantalla, tampoco en los totales.
- Con "ver como" otro perfil, vale el acceso de ese perfil.

### La ficha

Nombre, sucursal, puesto, usuario de Punto (opcional), DNI o CUIL, teléfono,
contacto de emergencia, fecha de ingreso, cumpleaños (el año es opcional),
notas, días de vacaciones por año (opcional), sueldo (opcional) y el horario por
día de la semana. El horario admite turno cortado (dos
tramos) y días francos.

No se borra: se da de baja con su fecha y queda en "Los que se fueron".

### Las novedades

| Tipo | Lleva |
|---|---|
| Falta | desde / hasta, justificada o no |
| Llegó tarde | fecha, hora a la que llegó (Punto calcula los minutos con su horario) |
| Se fue antes | fecha y hora |
| Salida médica | fecha, horas o día entero, certificado (foto o PDF) |
| Salida por cumpleaños | fecha; avisa si ese año ya la usó |
| Acto de colegio | fecha, horas o día entero |
| Otra salida | fecha, horas o día entero, motivo |
| Vacaciones | desde / hasta; cuenta los días corridos del año en que empiezan y, si la ficha dice cuántos le tocan, los que quedan |
| Sanción | fecha, llamado de atención / apercibimiento / suspensión (con días), motivo, archivo |

Todas llevan una nota opcional, quién la anotó y cuándo. Se anulan con motivo y
quedan tachadas; no se borran. La misma novedad enviada dos veces (doble toque,
corte de internet) se guarda una sola vez.

### La pantalla

En **Gerencia → Empleados**. El encargado que no tiene nada más de Gerencia entra
directo ahí.

- La lista: nombre, sucursal, puesto y los totales del año (faltas, tardanzas,
  salidas, vacaciones y, para Gerencia, sanciones), con filtro de sucursal y buscador.
- Arriba, "Próximos cumpleaños" (los de los 30 días que vienen).
- Cada ficha: los datos, el horario y el historial por año, con el botón
  **Anotar novedad**.

Entra en 390 px sin correrse de costado.

### El aviso de cumpleaños

- **En Punto**: una franja arriba el día anterior y el mismo día.
- **En el celular**: a las 7, por los avisos que ya usa la agenda de pagos. Se
  prende en cada celular con "Avisarme en este celular", que pasa a estar también
  en Empleados.
- Lo recibe quien ve el fichero; el encargado, solo los de sus sucursales.
- El que nació un 29 de febrero se avisa el 28 cuando el año no es bisiesto.
- Es un aviso aparte del de pagos: si uno falla, el otro sale igual.

## Cómo se guarda

Migración 79 (solo agrega):

- `AdminUser.empleados`: "" | "encargado" | "gerencia"; arranca en "".
- `PuntoEmpleado`, `PuntoEmpleadoNovedad` y `PuntoEmpleadoArchivo` (los archivos
  aparte, para que las listas no los lean).

Las reglas van en `src/lib/punto-empleados-reglas.ts`, sin base y con pruebas: el
recorte por acceso, la validación, los minutos de tardanza, los totales del año y
los cumpleaños. La dirección es `/sistema/empleados`.

## Cuidados

- **Ningún dato real de empleados en el repo** (es público), ni en las pruebas ni
  en las capturas: todo inventado.
- El Registro de actividad dice "anotó una novedad de …" sin el tipo, porque lo lee
  más gente que el fichero. Una sanción queda como "cambió la ficha": el encargado
  ve todo lo demás, y una novedad que no le aparece la delataría.
- Los archivos se sirven solo a Gerencia, sin guardarse en la memoria del navegador.
- No se toca nada de comprobantes, ARCA, caja ni cobros.

## Lo que lo haría un fracaso aunque funcione

- Que un encargado llegue a ver una sanción o un certificado.
- Que alguien vea el fichero sin que se lo hayan dado.
- Que cargar una falta lleve más de unos segundos.

## Versión

V.0.12.100, o la próxima libre.

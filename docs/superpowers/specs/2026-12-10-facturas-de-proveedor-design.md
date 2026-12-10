# Facturas de proveedor: subirlas en Proveedores y asociarlas a los pagos (Punto)

Fecha: 10/12/2026. Pedido de Damián (dueño de Sanitarios Conesa), en el sistema Punto (`/sistema`).
Razones sociales / sucursales: `srl`, `cnc`, `tsl`. Depósitos: `BA` y `TS`.

## Para qué

Damián: *"cuando tengo un eCheq luego tengo que asociarla a la factura que voy a subir cuando me la
manden, en Proveedores"* y *"la idea es que en proveedor se puedan subir las facturas que me emitió el
proveedor y ya dejarlas cargadas con todos sus datos, para después en pagos a proveedor asociarlos"*.

Hoy pasa esto: se paga al proveedor (muchas veces con eCheq) **antes** de que llegue la factura. Cuando
la factura llega, no hay dónde dejarla con su archivo, y el pago que ya se hizo no tiene cómo quedar unido a
ella. Nadie puede ver de un vistazo qué facturas de un proveedor están pagadas, cuánto falta o qué pagos
quedaron sin factura.

Lo que se busca:

1. **Subir la factura** que emitió el proveedor (PDF o foto) en su ficha. Punto la lee y queda cargada con
   todos sus datos y con el archivo, para verla cuando haga falta.
2. **Una sola subida** (Damián eligió *"Sí, una sola subida"*): desde esa misma factura se ingresa la
   mercadería (stock y costos) por Adjuntar, sin volver a subir el archivo.
3. **Asociar** en la agenda de pagos cada pago a proveedor (pendiente o ya pagado, también el pagado con
   varios eCheq) con una o varias facturas de ese proveedor.
4. **Ver en cada factura con qué se pagó y cuánto falta**, y qué pagos quedaron sin factura.

No es para: anotar la factura en la contabilidad ni en ARCA (no se toca nada fiscal), ni cambiar cómo se
paga (las cuentas y los movimientos quedan como están).

## Lo que hay hoy (V.0.12.73)

- **Facturas del proveedor** (V.0.11.285): en la ficha del proveedor, la caja "Facturas del proveedor"
  carga a mano tipo, número, fecha, total, descuento por pago en término y vencimiento. **Sin archivo.**
  Se guardan en un `Setting` (`punto.proveedores.facturas`, `src/lib/punto-facturas-prv.ts`, reglas en
  `punto-facturas-prv-reglas.ts`, ruta `src/app/sistema/proveedores/facturas/route.ts`). Se ve con el
  permiso Proveedores o Agenda de pagos.
- Las facturas que entraron por **Artículos → Adjuntar** aparecen en esa lista como "subida en Adjuntar"
  (salen de `punto.articulos.ingresos`), sin total ni archivo.
- **La unión pago ↔ factura es solo por texto**: una factura figura "agendada" o "pagada" si el concepto de
  algún pago tiene su número. Un eCheq pagado antes de que llegue la factura no lo tiene, y después no hay
  forma de unirlo.
- **Adjuntar** (`punto.ts`, `tomarAdjunto(file)`) recibe un archivo. Un Excel o un PDF con texto lo lee
  en la página; una foto o un escaneo lo manda a la IA (`/sistema/leer`, `leerComprobante` →
  renglones + número, CUIT emisor, CUIT cliente y descuentos). Del CUIT emisor saca el proveedor, del CUIT
  cliente el depósito y del número evita sumar el stock dos veces.
- La lectura con IA de hoy **no trae** el tipo, la fecha, el vencimiento, el neto, el IVA ni el total.
- Los archivos adjuntos ya tienen un patrón: `PuntoMovimientoAdjunto` (bytes en una tabla aparte, para que
  las listas no carguen los archivos).

## Caminos que se miraron

| Camino | Qué es | Por qué sí / por qué no |
|---|---|---|
| **A. Subir en Proveedores, y de ahí a Adjuntar** (elegido) | La factura se sube en la ficha del proveedor; queda con su archivo y su lectura. Un botón "Ingresar la mercadería" se la pasa a Adjuntar. | Es lo que pidió Damián. El que paga (Agenda) y el que ingresa la mercadería (Artículos) pueden ser personas distintas: la factura queda en un solo lugar y cada uno hace lo suyo. |
| B. Subir en Adjuntar y que Adjuntar la guarde en el proveedor | No se toca la ficha; Adjuntar guarda el archivo. | El que paga muchas veces no tiene permiso de Artículos. Y Damián dijo "en Proveedores". |
| C. Solo para pagos (dos subidas) | Proveedores guarda la factura; la mercadería sigue entrando aparte. | Damián eligió "una sola subida". |

## El diseño

### 1. Subir la factura (ficha del proveedor → Facturas del proveedor)

- Botón **"📎 Subir factura"** arriba de la carga a mano (que sigue estando, para el que no tiene el
  archivo). Acepta **PDF o foto**.
- Punto la manda a la IA (la misma de Adjuntar, ampliada) y vuelve con: **tipo** (A, B, C, M, E, X),
  **número**, **fecha**, **vencimiento**, **neto**, **IVA**, **total**, **CUIT del que la hizo**, **CUIT a quién
  está hecha** y **descuento por pago en término**. También vuelven los renglones de artículos (para el
  paso 2), pero no se muestran acá.
- Se abre una ventana para **revisar** esos datos (se pueden corregir) al lado de la vista del archivo, y
  **"Guardar la factura"**. Lo que la IA no leyó queda vacío; no se inventa nada.
- Avisos, sin frenar: si el CUIT del que la hizo **no es el del proveedor** ("Esta factura es de otro CUIT:
  ¿seguro que es de este proveedor?"); si está hecha a una razón social que no es de Conesa; si
  neto + IVA no da el total (diferencia de más de $1).
- Si ya había una factura con **el mismo número** (cargada a mano o por Adjuntar), se **completa esa**: no
  se repite.
- Queda guardado el **archivo** (tabla nueva, como `PuntoMovimientoAdjunto`) y en la lista aparece
  **📎 Ver** para abrirlo.
- Quién: el que hoy ve las facturas del proveedor (Proveedores o Agenda de pagos). Leer con la IA también
  lo puede hacer ese usuario, solo desde acá.

### 2. Ingresar la mercadería ("una sola subida")

- En cada factura que tiene archivo y que **todavía no entró por Adjuntar**: botón **"Ingresar la
  mercadería"**. Lo ve solo quien tiene el permiso de Artículos o de Listas (el de Adjuntar).
- Lo que hace: va a **Artículos**, abre **Adjuntar** y le pasa el archivo guardado. Si es una foto o un
  escaneo, le pasa también los renglones que ya leyó la IA al subirla: **no se vuelve a leer ni a pagar la
  IA**. Si es un PDF con texto, Adjuntar lo lee como siempre. De ahí en más es el Adjuntar de siempre
  (proveedor, depósito, stock, costos, flete).
- Cuando Adjuntar la carga, la factura queda **"✓ Mercadería ingresada"** (se cruza por proveedor y número
  con lo que Adjuntar ya anota). No hay un estado nuevo que se pueda desincronizar.

### 3. Asociar facturas a los pagos (Agenda de pagos)

- En cada **pago a proveedor**, pendiente o pagado (también el de varios eCheq), botón **"Facturas"**.
  Abre la lista de facturas de ese proveedor, cada una con su total, lo que ya tiene pagado y lo que falta,
  con una casilla. Se tildan **una o varias** y **"Guardar"**. Se puede destildar.
- Al **agendar** un pago eligiendo una factura en Concepto (como hoy), queda asociada sola.
- Los pagos viejos que tienen el número de la factura en el concepto **siguen contando** como asociados.
- En el renglón del pago se ve a qué facturas está asociado (por ejemplo "Fact. A 0004-00009427").
- Asociar **no mueve plata**: no toca la cuenta, el movimiento, el monto ni el estado del pago.
- Al guardar una factura nueva (paso 1), si ese proveedor tiene **pagos sin factura**, Punto los ofrece en
  la misma ventana ("¿Es de alguno de estos pagos? eCheq $ 500.000 del 05/12 · Asociar"): el caso del
  eCheq pagado antes de que llegue la factura se resuelve ahí mismo.

### 4. Cuánto está pagado cada factura

- En la lista de facturas del proveedor, cada una muestra: **pagada**, **falta $ X** (y, si hay algo agendado
  que todavía no se pagó, "agendado $ Y") o **sin pagos**. Al tocarla, con qué pagos (fecha, forma, monto).
- Arriba de la lista: **pagos sin factura** de ese proveedor (pagados, sin ninguna factura asociada) y lo
  que queda **a favor** si un pago cubrió de más.
- Cómo se reparte (regla fija, para que siempre dé lo mismo): cada pago se reparte entre **sus** facturas
  de la más vieja a la más nueva (por fecha de la factura), hasta cubrir lo que falta de cada una; lo que
  sobra del pago queda **a favor**. Los pagos se toman en el orden en que se pagaron (los pendientes
  después, como "agendado").
- Cuánto hay que pagar de una factura: el total, o el total menos el **descuento por pago en término** si
  la factura lo tiene (es lo que se agenda hoy). Una diferencia de hasta $ 1 cuenta como pagada.
- Lo pagado es el monto que realmente se pagó (si se pagó otro monto que el agendado, cuenta el pagado).

## Lo que cambia por dentro (para el que lo construye)

- **IA**: la lectura de factura (`punto-factura-ia.ts`, `facturaDeIA`) suma tipo, fecha, vencimiento,
  neto, IVA, total y descuento por pago en término, con la misma regla de no creer sin mirar (fechas
  válidas, montos ≥ 0, tipo de la lista, descuento entre 0 y 100). Las instrucciones de la IA en
  `leer-comprobante.ts` piden esos campos. Adjuntar no los usa y no cambia.
- **Factura** (`FacturaPrv`): suma `neto`, `iva`, `cuitEmisor`, `cuitCliente` y `archivo` (nombre del
  archivo, o vacío). Siguen en el mismo `Setting`.
- **Archivo**: tabla nueva `PuntoFacturaPrvArchivo` (id de la factura, tipo, nombre, bytes, la lectura de la
  IA en JSON, quién y cuándo), migración 75. `GET ?archivo=ID` lo sirve; `GET ?lectura=ID` da los renglones
  para Adjuntar. Tope: el mismo de la IA (12 MB).
- **Pago**: `PuntoPago.facturas String[]` (los números de factura, como `0004-00009427`), migración 75.
  Nueva acción de la ruta de pagos `facturas` {id, version, facturas}. `cargar` llena `facturas` con el
  número que haya en el concepto.
- **Reparto**: función pura en las reglas (sin base) que recibe facturas y pagos y devuelve, por factura,
  pagado / agendado / falta y sus pagos, y por pago lo que quedó a favor. Con pruebas.
- **Pantalla** (`punto.ts`): botón y ventana de subir, 📎 Ver, "Ingresar la mercadería", columna de
  pagado / falta, pagos sin factura, botón "Facturas" en la agenda y su ventana.

## Lo que decide el que lo construye (y queda anotado)

Decisiones tomadas después de la revisión del diseño (preguntas de un "constructor" que no conocía Punto):

- **Qué identifica a una factura**: proveedor (por nombre, con `clavePrv`, como hoy), tipo y número
  normalizado con `nroFactura` ("1-1234" = "0001-00001234"), igual que `mismaFactura`. El archivo va con el
  **id guardado** de la factura. Una factura que solo existía como "subida en Adjuntar" (id `compra:…`, que no
  se guarda) pasa a ser una factura guardada al subirle el archivo; la lista ya las junta por número.
- **Cómo se une un pago con una factura**: por proveedor (nombre, `clavePrv`) y número normalizado. Así
  funcionan los pagos viejos sin `proveedorId` y las facturas de Adjuntar. Los pagos que ya tienen el número
  en el concepto siguen contando: **no hace falta rellenar nada** en los pagos viejos.
- **Varios eCheq y cuotas**: un pago pagado con varios eCheq es **un solo pago** (V.0.12.71: un renglón con
  sus partes), y se asocia entero. Las cuotas son pagos distintos (un renglón cada una): cada cuota se
  asocia por su lado. Al agendar en cuotas eligiendo la factura, todas las cuotas quedan con esa factura.
- **Razón social**: en "Facturas" se ven todas las facturas del proveedor. Las que están hechas a otra
  razón social que la que paga se marcan ("hecha a CONESA SRL") pero se pueden elegir: no se frena.
- **Reparto**: los anulados no cuentan. Un pago marcado pagado cuenta como pagado aunque el eCheq todavía no
  se haya debitado (es lo que ya hace la agenda). Los pagados se toman por día de pago y después los
  pendientes por vencimiento. Si dos pagos tienen la misma factura, el primero cubre lo que puede y el
  segundo lo que falta; lo que sobra queda a favor.
- **Sacar una factura**: se borra también su archivo. Los pagos quedan como están (con el número
  anotado): si la factura se vuelve a subir, vuelven a quedar unidos solos.
- **Permisos**: ver, subir y ver el archivo, el que hoy ve las facturas del proveedor (Proveedores o
  Agenda de pagos). Asociar en la agenda, el que tiene la Agenda de pagos. "Ingresar la mercadería", el que
  tiene Artículos o Listas.
- **Migración**: la 75 (la última es la 74). Agrega la tabla del archivo y `PuntoPago.facturas` con
  valor vacío por defecto.
- El texto exacto de botones y avisos (en castellano, como el resto de Punto).
- Si el archivo de una foto se guarda achicado (como se manda a la IA) o tal cual: se guarda **como se
  mandó a la IA**, que ya alcanza para leerlo en pantalla y pesa menos.
- Dónde exactamente va la columna de pagos en la tabla de facturas, sin scroll de costado.

## Fuera de esto

- Notas de crédito del proveedor (ya tienen su lugar en Scrap / devoluciones).
- Cargar la factura en la contabilidad o en el libro IVA compras.
- Que la IA reconozca sola a qué pago corresponde una factura (se ofrece, pero lo elige la persona).

# Envío de mercadería de Buenos Aires a Córdoba (transferencia entre depósitos)

Fecha: 12/12/2026. Sistema: Punto (`src/app/sistema/punto.ts` y `/sistema/...`).

## Para qué

Damián, 12/12/2026:

- "necesito armar una tranferencia de depositos de mercaderia"
- "es cuando se pasa mercaderia de buenos aires a cordoba"
- "internamente al valor de costo" / "mas iva" / "movimiento interno"
- "si no pasa por arca, es movimiento interno"
- "se lleva personalmente me refiero a que no es por transporte sino con
  vehiculo propio la mayoria de la veces"
- "si se saca mercaderia de buenos aires a cordoba"
- "si sale con remito obviamente la mercaderia que se pase por el transporte
  interno que se hace"

Hoy, cuando se carga mercadería en Buenos Aires y se lleva a Traslasierra
(Córdoba), Punto no tiene cómo anotarlo. Se corrige el stock a mano en
Artículos o con el Excel, y no queda ni un papel para el viaje ni un registro
de qué se llevó y cuánto vale. Se quiere:

1. un **remito interno** que acompañe la mercadería en el vehículo, valorizado
   al **costo con IVA**;
2. que el stock pase de un depósito al otro sin tocarlo a mano;
3. que quede registrado qué se mandó, cuándo, quién lo llevó y qué llegó.

## Qué es y qué no es

- Es un **movimiento interno**. No pasa por ARCA, no es factura ni remito
  fiscal, no mueve plata, caja ni cuenta corriente.
- El valor al costo con IVA es **informativo**: figura en el remito y en la
  lista de envíos con su total. No se arma un saldo entre sucursales
  (Damián no lo pidió; si después lo quieren, se agrega).
- Va **solo de Buenos Aires a Córdoba** ("se saca mercaderia de buenos aires
  a cordoba"). Al revés no se arma.
- Lo lleva casi siempre gente de la casa en vehículo propio. El remito dice
  quién lo lleva y, si se carga, la patente. No hay datos de transportista.

### Objetivos

- Armar un envío con artículos y cantidades, e imprimir su remito.
- Al confirmar el envío, el stock de Buenos Aires baja y la mercadería queda
  **en camino**: no cuenta en ningún depósito.
- Al llegar, se **recibe** en Punto: con un toque si llegó todo, o corrigiendo
  lo que llegó. Recién ahí sube el stock de Córdoba.
- Lo que no llegó queda como **faltante**, a la vista, hasta que se resuelve.
- En Artículos y al armar otro envío se ve lo que ya está en camino a Córdoba.

### No objetivos

- Córdoba → Buenos Aires.
- Saldo o deuda entre sucursales, facturación entre razones sociales,
  cualquier cosa de ARCA.
- Datos de transporte tercerizado, COT u hoja de ruta.
- Las ventas "traídas" (Traslasierra vende stock de Buenos Aires y se lo
  llevan en el próximo viaje) **no se tocan**: ya bajaron el stock de Buenos
  Aires al venderse y no tienen que sumar al de Córdoba. El envío no las
  lista ni las incluye.
- Columnas nuevas en el Excel de stock.

### Lo que lo haría un fracaso aunque funcione

- Que el stock se mueva dos veces (doble toque, reintento, anular y volver a
  anular).
- Que lo que está en camino se pueda vender en Córdoba antes de llegar.
- Que un faltante desaparezca sin que nadie lo vea.
- Tocar la emisión de comprobantes (`crearDocumento`, `crearNota`), ARCA o
  el CAE.

## Cómo se arma (lo decidido)

### Enfoques que se consideraron

1. **En un paso**: al guardar, baja Buenos Aires y sube Córdoba en el mismo
   momento. Simple, pero mientras viaja Córdoba ve y puede vender lo que no
   llegó, y los faltantes se corrigen a mano sin registro.
2. **En dos pasos: envía Buenos Aires y recibe Córdoba.** Es el que se le
   recomendó a Damián; contestó "si" y se tomó como este (se confirma al
   aprobar el documento). Con vehículo propio el recibir tiene que ser liviano: el mismo que manejó
   toca "Llegó todo".

Y cómo guardarlo:

- **Como un tipo nuevo de comprobante** (`PuntoDocumento`): descartado. Ese
  circuito es el de las ventas (numeración por sucursal, ARCA, caja,
  `ajustarStockDe`); meter ahí un movimiento interno arriesga lo fiscal.
- **Tabla propia `PuntoTransferencia`**, como el remito de devolución al
  proveedor (`PuntoDevolucion`) y el acopio (`PuntoAcopio`). Elegido.

### El envío

- Se arma desde un lugar propio de Punto (ver "Pantalla"), eligiendo
  artículos por código, por nombre o escaneando, con su cantidad.
  Las cantidades siguen la misma regla que la venta (enteros, salvo los
  artículos que se venden fraccionados).
- Campos: quién lo lleva (texto, obligatorio), patente (opcional), nota
  (opcional).
- Cada renglón guarda, congelado al momento de armarlo: código, código de
  fabricante, descripción, cantidad enviada y **costo unitario con IVA**.
- El costo con IVA es el costo final que la página ya tiene de ese artículo
  (`p.costo`: con los descuentos del proveedor, IVA, flete y otro costo; el de
  un combo es la suma de sus piezas). No se vuelve a calcular. La página lo manda y el servidor lo guarda; como no mueve plata, no
  se recalcula en el servidor. Un artículo sin costo va con costo 0 y la
  pantalla y el PDF lo marcan "sin costo".
- Total del envío = suma de cantidad × costo.
- Numeración propia `TR-00000001`, con `PuntoNumerador` (clave
  `transferencia`), sin huecos por reintentos. La función que numera es nueva
  y va al lado de `siguienteDevolucion` y `siguienteAcopio` en
  `src/lib/punto-documentos.ts`; `crearDocumento` y `crearNota` no se tocan.
- Al confirmar: en una transacción se numera, se guarda y se baja el stock de
  Buenos Aires con `moverStockEnTx(tx, "BA", ...)`. Un combo baja sus piezas;
  esas piezas quedan guardadas en el renglón, para que recibir, resolver o
  anular muevan exactamente lo mismo aunque el combo cambie después.
- Si el artículo (o una pieza del combo) no tiene stock suficiente en Buenos
  Aires, se avisa en el renglón y se deja enviar igual: si la mercadería está
  arriba del vehículo, lo que está mal es el número. El aviso es nuevo; la
  venta no lo tiene y además frena los combos, acá no.
- Al elegir un artículo se ve su stock de Buenos Aires y, si ya hay, "N en
  camino a Córdoba", para no mandarlo dos veces.
- Doble toque o reintento: la página manda un `idLocal` único; el mismo
  `idLocal` devuelve el envío ya hecho y no mueve stock de nuevo.

### El remito (PDF)

- Mismo estilo que el remito de devolución (`src/lib/punto-scrap-pdf.ts`).
- Título "Remito interno — Envío entre depósitos" y número TR-00000001.
  Leyenda visible: "Movimiento interno. No válido como factura."
- De: Depósito Buenos Aires. A: Depósito Córdoba (Traslasierra).
- Fecha y hora, quién lo armó, quién lo lleva, patente si hay, nota.
- Renglones: código, cód. fabricante, artículo, cantidad, costo unitario con
  IVA, subtotal. Total de unidades y total al costo con IVA.
- Pie con dos firmas: "Entregó (Buenos Aires)" y "Recibió (Córdoba)".
- Una vez recibido, el PDF muestra además lo recibido y lo faltante por
  renglón.
- Se imprime al confirmar el envío y se puede reimprimir desde la lista.

### Estados

- **En camino**: enviado, sin recibir.
- **Recibido**: llegó todo.
- **Con faltante**: se recibió menos de lo enviado en algún renglón y queda
  algo sin resolver.
- **Recibido con faltante resuelto**: ya no queda nada sin resolver
  (se muestra como "Recibido", con el detalle).
- **Anulado**.

### Recibir

- Botón **"Llegó todo"**: sube el stock de Córdoba (`moverStockEnTx(tx, "TS",
  ...)`) por todo lo enviado y el envío queda "Recibido".
- Botón **"Llegó distinto"**: muestra los renglones con lo enviado y un campo
  "llegó" (por defecto igual a lo enviado). No se puede poner más de lo
  enviado; lo que sobra se manda en otro envío. Sube Córdoba por lo que
  llegó; la diferencia queda como faltante de ese renglón.
- Se recibe una sola vez. Un reintento no vuelve a sumar.

### Faltantes

Cada faltante se resuelve después, entero o de a partes (faltan 3: 1 llegó
después y 2 se rompieron). Cada resolución guarda cantidad, qué pasó, quién,
cuándo y el motivo, y no puede pasar de lo que falta. Lleva su propio
`idLocal`, para que un doble toque no mueva el stock dos veces. Son tres:

- **Llegó después**: sube el stock de Córdoba.
- **Vuelve a Buenos Aires** (no se cargó, quedó allá): sube el stock de
  Buenos Aires.
- **Se perdió o se rompió**: no vuelve a ningún stock; queda anotado con un
  motivo obligatorio.

Mientras haya faltantes sin resolver, el envío sale en la lista como "Con
faltante", y Gerencia lo ve en su aviso (como el aviso de scrap).

### Anular

- **En camino**: lo puede anular quien tiene el permiso de envíos, con un
  motivo. El stock vuelve a Buenos Aires.
- **Ya recibido** (con o sin faltante): solo un administrador, con motivo.
  Deshace todo lo que se movió: baja Córdoba por lo recibido, sube Buenos
  Aires por lo enviado y deshace lo resuelto de los faltantes. El stock puede
  quedar negativo si ya se vendió; se avisa antes de confirmar.
- Un envío anulado no se borra; se ve tachado en la lista y su PDF dice
  "ANULADO".

### Artículos

- Debajo del stock, cuando se mira el depósito de Córdoba: **"+N en camino"**
  si hay envíos en camino con ese artículo (como "+N en acopio").
- La ficha del artículo lista los envíos en camino con ese artículo (número,
  fecha, cantidad), también para los de Buenos Aires: ellos no ven el stock
  de Córdoba (V.0.12.45) y eso no cambia.
- El stock disponible para vender en Córdoba es el stock de Córdoba (lo en
  camino no suma). En Buenos Aires ya bajó al enviar.

### El Excel de stock y el de GBP

Importar de GBP pisa los dos stocks con los de GBP, y una planilla de stock
pisa el que se haya tocado. Si eso pasa con un envío en camino, lo enviado
puede quedar contado dos veces. No se frena: la revisión del Excel de Punto y
la importación de GBP **avisan** qué artículos tienen unidades en camino,
igual que hoy se avisa lo que está en acopio.

### Pantalla

- Una vista **"Envíos a Córdoba"** dentro de Comprobantes, al lado de "En
  acopio", con:
  - botón **"Armar envío"**;
  - la lista de envíos (los de 180 días, y siempre los que están en camino o
    con faltante, por viejos que sean), filtrable por "En camino", "Con faltante"
    y "Todos", con número, fecha, quién lo llevó, unidades, total al costo y
    estado;
  - por envío: Ver/Imprimir PDF, Recibir (si está en camino), Resolver
    faltante, Anular.
- Va en Comprobantes y no en Artículos porque ni el Cajero ni el de Depósito
  entran a Artículos, y pueden ser los que reciben.
- Al que tiene el permiso y trabaja en Traslasierra, con envíos en camino, le
  sale un aviso arriba (como los de pagos y scrap): "Hay N envíos en camino
  desde Buenos Aires. Cuando lleguen, tocá Llegó todo." El aviso abre la
  ventana de recibir desde cualquier solapa.
- A 390 px de ancho sin scroll horizontal.
- La ayuda de Punto (`src/lib/punto-ayuda.ts`) explica el envío.

### Permisos

- Permiso nuevo **"Envíos entre depósitos"** (id `envios`) en
  `src/lib/punto-permisos.ts`: armar, recibir, resolver faltantes, anular
  mientras está en camino, ver la lista y el PDF (que lleva costos). Los
  usuarios con todo (null) lo tienen solos. **A los demás hay que tildárselo**
  en Usuarios; los perfiles (Vendedor, Cajero, Depósito, Encargado) no
  cambian. Es un permiso aparte de "Despachar" a propósito: el que lo tiene ve
  el costo de lo que se manda.
- Cualquiera con el permiso puede enviar y recibir, sea de la sucursal que
  sea: el que maneja suele ser el mismo que recibe.
- Anular un envío ya recibido: solo administrador (el que maneja Usuarios).
- El servidor lo vuelve a mirar en cada pedido.

### A nombre de quién sale el papel

El emisor del PDF es la razón social de Buenos Aires del que lo arma (CONESA
SRL o SANITARIOS CNC, `Emisor` de `src/lib/punto-pdf.ts`). Si tiene las dos,
ninguna o es de Traslasierra: CONESA SRL.

## Restricciones

- Versión: la siguiente libre al publicar (hoy V.0.12.96; hay otro cambio en
  curso que puede usarla), con sus líneas de cambios en `src/lib/version.ts`.
- Migración **78_transferencia** (o la siguiente libre) (`prisma/migrations`), modelo
  `PuntoTransferencia`.
- Todo en castellano rioplatense, también los mensajes.
- `punto.ts` es un template literal público: nada de datos reales (ni costos,
  ni nombres, ni patentes) en el archivo ni en las pruebas.
- Las reglas sin base en un archivo `src/lib/punto-transferencia-reglas.ts`
  sin imports, probadas con `node --test` en `scripts/pruebas/`.
- No se tocan `crearDocumento`, `crearNota`, ARCA, la caja, el acopio ni el
  scrap.
- Se publica con push a main (GitHub Actions).

## Lo que queda para el que lo construye

- Los nombres internos, la forma de los JSON y de las rutas
  (`/sistema/transferencias` es la sugerencia).
- El armado exacto de la tarjeta y de la ventana de envío, siguiendo el
  estilo de scrap y acopio.
- Cómo se ve el detalle de lo recibido y lo faltante en el PDF.
- Índices de la tabla.

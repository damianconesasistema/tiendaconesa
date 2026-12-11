# Acopio: lo que el cliente pagó y deja para retirar después (Punto)

Fecha: 11/12/2026. Pedido de Damián (dueño de Sanitarios Conesa), en el sistema Punto
(`/sistema`). Razones sociales / sucursales: `srl`, `cnc`, `tsl`. Depósitos: `BA`, `TS`.

## Para qué

Damián: *"tenemos un tema cuando tenemos una venta que pagan y no retiran la mercadería,
tendríamos que armar algún sistema que sea como de acopio y quede descontando del stock pero
en el artículo que diga tengo 1 artículo vendido de tal sku y que quede como a cuenta"*.
Después: *"pensá algún sistema de acopio, cómo sería y qué sería mejor para armar"*. De tres
formas propuestas eligió **"La 1, acopio propio"**.

O sea: el cliente paga, la mercadería queda en el depósito a su nombre y se la lleva después,
de una vez o en partes. El stock para vender ya no la cuenta, pero cualquiera que mire el
artículo tiene que ver que hay unidades vendidas esperando que las retiren, y de quién son.

- **Objetivo:** que nadie venda ni cuente dos veces lo que ya es de un cliente; que el que
  atiende vea al toque qué le falta retirar a un cliente y le entregue en partes con un
  remito firmado; que se puedan cargar los acopios que ya existen hoy (de GBP o en papel).
- **No es objetivo:** acopio en pesos (plata a cuenta para llevar a precio de hoy: eso es el
  saldo a favor de cuenta corriente, ya existe); ventas en cuenta corriente (ver abajo);
  envíos a domicilio (el retiro puede llevar una nota tipo "lo llevó el flete"); avisos
  automáticos de acopios viejos.
- **Anti-objetivo:** que el stock baje dos veces (al vender y al retirar) o que vuelva mal
  al anular; que un acopio quede abierto cuando el cliente ya se llevó todo; **tocar algo
  fiscal**: el pedido del CAE a ARCA y su transacción no se tocan; ni la plata de la caja.

## Lo que hay hoy (V.0.12.94)

- **El stock baja al emitir.** `ajustarStockDe` (`src/lib/punto-documentos.ts` ~1207) resta
  los renglones del depósito del comprobante (`datos.deposito`, BA o TS) para los tipos de
  `MUEVEN_STOCK` (~1195: `factura`, `sin-comprobante` = Recibo X, `pedido-interno`,
  `nota-credito`); la nota de crédito suma (`ENTRA_STOCK`). Marca `datos.stock = "salio" |
  "devuelto"` para no moverlo dos veces. `moverStockEnTx` (`src/lib/punto-articulos.ts`
  ~812) es quien suma o resta; los combos y los códigos con "+" mueven sus piezas (~840). El
  stock puede quedar negativo.
- **El stock vive** en el renglón `Setting` `punto.articulos.v1` (JSON con `stockBA` y
  `stockTS` por artículo). Lo pisan el import de GBP (`guardarArticulos` ~583) y el Excel
  de Artículos (~1085).
- **Traslasierra vende también del depósito BA** (`src/lib/punto-depositos.ts`): baja el
  stock de BA y la mercadería viaja a Traslasierra ("traída"). SRL y CNC venden solo de BA.
- **El CAE se pide adentro de la transacción** que crea la factura (`crearDocumento`,
  ~681-701) y la nota de crédito (`crearNota`, ~1116-1136). Una factura con CAE no se edita
  ni se elimina: se corrige con nota de crédito.
- **Eliminar** (`eliminarDocumento` ~938, sin transacción; el stock vuelve después, desde
  `src/app/sistema/documentos/eliminar/route.ts`) devuelve el stock completo. **Editar**
  (`editarPresupuesto` ~776) devuelve lo de antes y saca lo de ahora.
- **Nota de crédito** (`crearNota` ~1043): sobre factura A o B, por cantidades de cada
  renglón (`datos.cants`), sin pasar lo que queda por devolver; su stock entra.
- **Despachado** (`despacharDocumento` ~1298; `datos.despacho`): marca el comprobante
  entero como entregado por el depósito; permiso `despachar` (lo tiene el perfil Depósito).
  En Comprobantes, el filtro **Sin despachar** (`preparacion`) lista lo emitido sin
  `datos.despacho`.
- **Comprobantes muestra solo la razón social en la que se trabaja** (`punto.ts` ~15333,
  Damián: *"no tengo que ver los comprobantes de Traslasierra en la sucursal de Sanitarios
  CNC, y así viceversa"*).
- **Cuenta corriente:** el cliente se lleva sin pagar; sale el pedido interno (o la
  factura) con el recuadro "RECIBO DE RETIRO · CUENTA CORRIENTE", valorizado y firmado
  (`src/lib/punto-pdf.ts` ~683). Ese recuadro es el modelo para el remito de retiro.
- **Pedidos** (`#v-pedidos`) es otra cosa: un pedido antes de facturar, con seña y estados
  "esperando mercadería" / "listo para retirar". No se toca.

## Formas que se pensaron

1. **Acopio propio (elegida).** Una tabla nueva: un acopio por compra, unido a su
   comprobante, con lo que falta retirar y la lista de retiros. Permite retirar en partes,
   cargar acopios viejos sin comprobante en Punto y no toca nada fiscal.
2. **Agrandar el Despachado** para que sea por renglón y en partes. Menos cosas nuevas, pero
   se mezcla con todas las ventas de mostrador (casi nadie las marca despachadas) y no deja
   cargar acopios viejos.
3. **Un depósito "Acopio"** al que pasa el stock vendido. El conteo cuadra solo, pero obliga
   a cambiar todo lo que lee stock (tienda, faltantes, Excel de GBP) y el riesgo es alto.

## Cómo funciona

### La regla del stock

El acopio **no mueve el stock**, salvo en dos casos explícitos (carga a mano con "descontar"
y anular con "vuelve a para vender", más abajo). El stock baja al emitir, como hoy, y es "lo
que hay para vender". El acopio anota cuántas de esas unidades vendidas siguen físicamente en
el depósito:

- **Para vender** = el stock de siempre (`stockBA` / `stockTS`).
- **En acopio** = la suma de lo que falta retirar en los acopios abiertos de ese depósito,
  de las tres razones sociales (es mercadería física: SRL y CNC comparten BA).
- **En el depósito** = para vender + en acopio. Es lo que hay que encontrar al contar.

Retirar baja "en acopio"; "para vender" no cambia. Un combo o un código con "+" se retira
entero, pero para sumar "en acopio" se separa en sus piezas, con las piezas que tenía al
momento de la venta (se guardan en el acopio).

### Los datos (migración 77, tabla `PuntoAcopio`)

Un renglón por acopio:

- `id`, `numero` (correlativo propio, se muestra "Acopio 12"), `creadoEn`, `actualizadoEn`,
  `version` (para que dos puestos no se pisen, como `PuntoVenta`).
- `sucursal` (srl/cnc/tsl): la razón social del comprobante.
- `dep` (BA/TS): **donde se retira**. Es el depósito del comprobante, salvo en una venta
  "traída" de Traslasierra, que se retira en `TS` aunque el stock haya bajado en BA.
- `clienteId` (si el cliente está en `PuntoCliente`) y `cliente` (el nombre como quedó).
- `documentoId` (único; null en uno cargado a mano) y `origen`: el texto del comprobante
  ("Factura B 0006-00000123", "Recibo X 4567") o, a mano, lo que escriba quien lo carga
  ("GBP Factura B 0002-00001234 del 20/11").
- `renglones` JSON: `[{cod, tit, cant, retirado, piezas?: [{cod, cant}]}]`. Lo pendiente de
  cada uno es `cant − retirado`.
- `pendiente` (número): la suma de lo pendiente, para listar rápido los abiertos.
- `estado`: `abierto` | `completo` (ya se llevó todo) | `anulado`.
- `retiros` JSON: `[{n, en, por, nombre, renglones:[{cod, cant}], nota}]`.
- `ajustes` JSON: lo que cambió lo pendiente sin ser un retiro (nota de crédito, edición,
  anulación), con quién, cuándo y por qué, para poder explicar cada número.
- `descontoStock` (bool): si este acopio bajó el stock él mismo (solo la carga a mano con
  "descontar").
- `nota`, `usuario` (quien lo creó), `anuladoEn`, `anuladoPor`, `motivoAnula`.

Las reglas puras (pendiente por renglón, aplicar un retiro, aplicar una nota de crédito,
rehacer después de editar el comprobante, sumar por código y depósito separando combos) van
en `src/lib/punto-acopio-reglas.ts`, con pruebas en `scripts/pruebas/`. El acceso a la base
en `src/lib/punto-acopio.ts`; la ruta en `src/app/sistema/acopios/route.ts`.

### Siempre después del comprobante, nunca adentro

Todo lo del acopio corre **después** de que el comprobante (o la nota de crédito) quedó
guardado, en su propia transacción, como hoy `ajustarStockDe`: crearlo, ajustarlo por una
nota de crédito, anularlo al eliminar. Así el pedido del CAE y su transacción quedan como
están. Si ese segundo paso falla, el comprobante vale igual: la pantalla reintenta y, si no
puede, avisa "La venta está, pero no quedó el acopio: pasala desde Comprobantes".

### Cómo nace un acopio

Solo para ventas **cobradas** de tipo **factura** o **Recibo X** (no cuenta corriente: ahí
el cliente se lleva sin pagar y firma que recibió; no pedido interno, que es justamente
eso; no presupuesto, remito ni notas).

- **Al cobrar en Venta:** una casilla "Lo retira después (acopio)" junto a la forma de pago,
  destildada. Con la casilla, el comprobante sale igual que hoy y enseguida se crea el
  acopio con todo pendiente; después se abre la ventana de retiro con todo en 0: si el
  cliente se lleva una parte en el momento, se anota ahí; si la cierra, queda todo
  pendiente.
- **Desde Comprobantes, uno ya emitido:** botón "Pasar a acopio" (el cajero se olvidó de
  tildarlo). Solo si cumple lo de arriba, no está eliminado, no está despachado y no tiene
  ya acopio.
- **A mano (los de hoy, de GBP o en papel):** en la lista de Acopios, "Cargar acopio":
  cliente, origen (texto libre), depósito y renglones (del catálogo). Con la casilla
  **"Descontar del stock (esta venta no pasó por GBP ni por Punto)"**, destildada: casi
  todas las ventas de hoy ya bajaron el stock en GBP; si alguna no, se tilda y el acopio lo
  baja él mismo (`descontoStock`).

### Retirar

Botón **Retiro** (en la lista de Acopios, en la ficha del cliente y en el aviso de Venta).
Abre una ventana con cada renglón pendiente y una cantidad a llevar (de 0 a lo pendiente;
fracciones solo si el artículo es fraccionable), una nota opcional y "Retira todo". Al
guardar:

- Suma a `retirado` y anota el retiro con quién lo entregó y cuándo. Bloquea el acopio en
  la transacción: dos retiros a la vez esperan uno al otro y el segundo ve lo que quedó.
- Si no queda nada pendiente, el acopio pasa a `completo` y su comprobante queda marcado
  como despachado (`datos.despacho`) por quien hizo el último retiro.
- Sale impreso el **remito de retiro**: número de acopio y de retiro, cliente, comprobante de
  origen, lo que se lleva (código, artículo, cantidad, **sin precios**: ya está pagado), lo
  que le queda por retirar, y el recuadro de firma, aclaración, DNI y fecha como el recibo
  de retiro de cuenta corriente. Se puede volver a imprimir desde el acopio.
- Se puede deshacer el último retiro (un clic equivocado): el que lo hizo o quien administra
  los usuarios de Punto, como el Despachado. Si el acopio estaba completo, vuelve a
  `abierto` y el comprobante pierde el despacho.

Mientras un comprobante tiene acopio abierto, su botón **Despachado** no está: lo entregan
los retiros.

**Permisos:** `despachar` (el perfil Depósito ya lo tiene) para retirar y para "Pasar a
acopio"; la casilla al cobrar va con el permiso de cobrar. **Cargar a mano y anular**, solo
quien administra los usuarios de Punto: crean o borran mercadería que se le debe a un
cliente sin una venta en el medio.

### Dónde se ve

Las listas, los avisos y los retiros son **de la razón social en la que se trabaja**, como
Comprobantes. Los números del artículo son **del depósito** (las tres razones sociales).

- **Comprobantes:** un ícono nuevo **En acopio** al lado de "Sin despachar", que abre la
  lista de acopios abiertos de la razón social (con comprobante y cargados a mano), del más
  viejo al más nuevo: número, cliente, desde cuándo ("hace 13 días"), depósito, lo que le
  falta retirar y Retiro. También se pueden ver los completos y anulados, y buscar por
  cliente o código. Los comprobantes con acopio **no** salen en "Sin despachar". Cada
  comprobante con acopio muestra "En acopio: falta retirar …" o "Acopio completo".
- **Ficha del artículo** (Artículos): debajo del stock, por depósito, "En acopio: 3 · En el
  depósito: 15", y los clientes de la razón social en la que se trabaja ("Juan Pérez 2");
  lo de otra razón social, sin nombre ("1 de otra sucursal"). Cada cliente abre su acopio.
- **Lista de Artículos y búsqueda en Venta:** junto al stock, un "+3 en acopio" chico cuando
  hay. Sin columnas nuevas (no puede haber scroll horizontal).
- **Excel de Artículos** (el que se baja): una columna "En acopio" para el que cuenta. Al
  subirlo de vuelta esa columna no se lee; si alguien carga un conteo, el aviso de la
  revisión recuerda que el stock es "para vender" (sin lo de acopio).
- **Clientes:** en la ficha, un recuadro "Acopio" con lo que le falta retirar y Retiro. **En
  Venta**, al elegir un cliente con acopio abierto, el aviso "Tiene para retirar: 2
  inodoros, 10 caños 110" con Retiro, igual que el aviso de cuenta corriente.

### Cuando el comprobante cambia

- **Nota de crédito** sobre una factura con acopio abierto: la ventana de la nota trae la
  casilla "Lo devuelto sale de lo que tenía sin retirar", tildada. Tildada, la pantalla no
  deja pasar lo pendiente de cada renglón; destildada, no deja pasar lo ya retirado (es
  mercadería que se llevó y la trae). La nota se emite igual que hoy; recién después se
  ajusta el acopio (tildada: baja lo pendiente; destildada: no cambia). Si el servidor
  encuentra que lo pendiente ya no alcanza (otro retiro en el medio), baja lo que haya y lo
  anota en `ajustes`. El stock entra igual que hoy. Sin nada pendiente, pasa a `completo`.
  Si esa nota se elimina (las internas se pueden), lo pendiente que bajó vuelve.
- **Eliminar** un comprobante con acopio (Recibo X; una factura con CAE no se elimina): el
  stock vuelve completo, como hoy, y el acopio pasa a `anulado`. Si ya hubo retiros, antes
  de eliminar avisa qué se llevó ("ya retiró 4 de 10: al eliminar vuelve al stock todo,
  también lo que se llevó"). **Recuperar** el comprobante vuelve a abrir su acopio como
  estaba.
- **Editar** un comprobante con acopio (Recibo X): cada renglón del acopio toma la cantidad
  nueva y conserva lo retirado; un artículo nuevo entra pendiente. Si en un renglón lo
  retirado pasa la cantidad nueva, no deja guardar ("ya retiró 4: no puede quedar en 3").
  Cambiar el depósito de un comprobante con retiros, tampoco.
- **Anular un acopio** (sin tocar el comprobante: el cliente lo abandonó, o un error de
  carga): pide el motivo y trae la casilla "Lo que faltaba retirar vuelve a para vender",
  tildada. Tildada, lo pendiente suma al stock del depósito; destildada (error de carga de
  un acopio que no descontó), no se mueve nada.

## Lo que decidí yo (corregible)

- Solo ventas cobradas (factura o Recibo X); cuenta corriente y pedido interno, no.
- En una venta traída a Traslasierra, el acopio se retira en Traslasierra.
- Listas y retiros por razón social; los números del artículo por depósito, sin nombres de
  otra razón social.
- Los combos se retiran enteros; para contar se separan en piezas.
- La carga a mano no descuenta stock salvo que se tilde; anular devuelve lo pendiente al
  stock salvo que se destilde.
- El remito de retiro va sin precios.
- Al completarse el acopio, el comprobante queda despachado por el último que entregó; con
  acopio abierto no hay botón Despachado.
- Cargar a mano y anular, solo quien administra usuarios; retirar, el permiso `despachar`.
- La casilla al cobrar está destildada por defecto.

## Lo que queda para quien lo arme

- El diseño exacto de la ventana de retiro y de la lista, siguiendo lo que ya hay en
  Comprobantes (íconos, `envio-caja`, sin scroll horizontal, celular de 390 px).
- Cómo baja la pantalla los acopios abiertos para sumar por código (una lectura al entrar y
  al volver a la solapa alcanza: son pocos).
- El texto de la ayuda (`src/lib/punto-ayuda.ts`) y la entrada de versión (V.0.12.95).
- Ningún dato real en `punto.ts` ni en las pruebas (el repositorio es público).

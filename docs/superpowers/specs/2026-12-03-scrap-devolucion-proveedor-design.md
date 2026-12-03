# Scrap: lo roto o fallado, apartado para devolverlo al proveedor (Punto)

Fecha: 03/12/2026. Pedido de Damián (dueño de Sanitarios Conesa), en el sistema Punto
(`/sistema`). Depósitos: `BA` (Buenos Aires) y `TS` (Traslasierra, Córdoba). Razones
sociales / sucursales: `srl`, `cnc`, `tsl`.

## Para qué

Damián: *"agregame el depósito tanto en Buenos Aires y Córdoba que tenga scrap y se pueda
pasar una unidad o stock a ese depósito para devolución o nota de crédito con el
proveedor"*, y enseguida: *"y se descuente del stock de venta pero siga contando,
¿entendés?"*.

Hoy, una unidad rota o con falla de fábrica sigue figurando como stock para vender: el
vendedor la ve, la vende y después no está. Y nadie lleva la cuenta de qué hay que
reclamarle a cada proveedor ni de qué notas de crédito faltan.

Lo que se busca:

1. Apartar unidades rotas o falladas de cada depósito: **dejan de estar para vender, pero
   siguen contando** como mercadería de la empresa hasta que se devuelven.
2. Devolverlas al proveedor con un **remito de devolución** (PDF) y después **anotar la nota
   de crédito** que manda el proveedor.
3. Ver siempre **qué hay en scrap de cada proveedor** y **qué notas de crédito faltan**.

## Lo que hay hoy (V.0.12.37)

- **El stock** vive en la lista de artículos de Punto (un JSON en `Setting`,
  `CLAVE_ARTICULOS`, `src/lib/punto-articulos.ts`): cada artículo tiene `stockBA` y
  `stockTS`. Lo mueve `moverStockEnTx` (ventas restan, notas de crédito de venta y facturas
  de compra suman) adentro de la transacción del que lo llama.
- **El import del Excel de GBP pisa `stockBA`/`stockTS`** de los códigos que trae con stock
  (`guardarArticulos`). Los campos "de Punto" (vende, mínimo, proveedor propio, fracciona…)
  el import no los toca.
- **En la página** (`src/app/sistema/punto.ts`) cada producto tiene `p.dep = { BA, TS }`
  (de `stockBA`/`stockTS`) y `p.stock` = el del depósito de la sucursal en la que se está.
  Eso usan: los colores del buscador de la venta, la lista de Artículos, el control de combos
  (`faltaParaCombo`/`faltaParaVender`), el pedido al proveedor (mínimos) y Revisar.
  `articuloServidorDe` manda `stockBA`/`stockTS` al servidor **solo si cambiaron** contra lo
  que vino del servidor (`GBP_CRUDO`).
- **Proveedores**: `PuntoProveedor` (Prisma, de GBP o dado de alta en Punto) con razón social,
  CUIT y domicilio. El artículo tiene `prov` (el nombre corto de GBP) y, a veces, `proveedor`
  propio (V.0.11.299).
- **Remito** hoy: el de una venta (`generarPdfPunto(..., { remito: true })`), sin precios,
  con "Recibí conforme" y firma. El recibo de cobranza (`src/lib/punto-recibo-pdf.ts`) es el
  ejemplo de un papel propio, numerado, que se arma de un registro de la base.

## Lo que decidió Damián

- **Remito y nota de crédito** (no solo "marcar devuelto"): Punto arma el remito de
  devolución para el proveedor y después se le anota el número de la nota de crédito.
- **Lista con historia** (no "un número por artículo"): cada pase a scrap queda anotado con
  artículo, cantidad, depósito, proveedor, motivo, quién y cuándo.
- **Lo que está en scrap se descuenta del stock para vender, pero sigue contando.**
- **Si se vende más de lo que hay para vender: avisa y deja** (ver más abajo).
- **La razón social del remito se elige al armarlo** ("sí, sería así"): el depósito de
  Buenos Aires lo comparten CONESA SRL (`srl`) y SANITARIOS CNC (`cnc`), con CUIT distintos,
  y la nota de crédito del proveedor tiene que venir al CUIT que le compró.

## Enfoques que se miraron

1. **Lista con historia — elegido.** Una tabla nueva con un renglón por cada pase a scrap y
   otra con los remitos de devolución. El stock del depósito sigue siendo el total físico;
   *para vender* = total − lo que está en scrap. Es lo único que deja saber qué se le
   devolvió a quién y qué nota de crédito falta, que es para lo que se pide.
2. **Un número por artículo** ("en scrap" por depósito en la ficha). Más rápido, pero sin
   proveedor, motivo ni historial; el remito se armaría a mano. Descartado por Damián.
3. **Un depósito aparte que le resta a Buenos Aires** (lo literal del pedido). Descartado:
   el próximo import de GBP le devolvería las unidades al depósito (GBP no sabe del scrap) y
   quedarían para vender y en scrap a la vez.

## Objetivos

- Pasar a scrap una cantidad de un artículo de un depósito, con proveedor y motivo.
- El artículo muestra cuánto tiene en total, cuánto en scrap y cuánto **para vender**; todo lo
  que hoy usa "hay stock" para vender usa **para vender**.
- Una pantalla **Scrap** con lo pendiente agrupado por proveedor (y depósito), desde donde se
  arma el **remito de devolución** (PDF numerado). Al armarlo, esas unidades **salen del
  stock** (total y scrap).
- Al remito se le anota después la **nota de crédito** (número, fecha y, si se quiere,
  importe). La pantalla muestra los remitos **esperando nota de crédito**.
- Deshacer lo hecho por error: sacar un renglón de scrap (vuelve a estar para vender) y anular
  un remito (las unidades vuelven a scrap y al stock).

## Fuera de esta etapa (no-objetivos)

- **La devolución de un cliente que va directo a scrap** (la nota de crédito de venta hoy
  devuelve al stock). Es el caso natural siguiente; queda para después.
- Mandar nada a GBP ni a ARCA. El remito de devolución **no es fiscal** (como el remito de
  venta: letra X, "documento no válido como factura").
- Llevar la plata de la nota de crédito a Cuentas y gastos o a la agenda de pagos.
- El reemplazo de la unidad por el proveedor (si repone en vez de dar nota de crédito, la
  mercadería que entra se carga como cualquier compra; en el remito se anota en la nota).
- Combos: no se pasan a scrap (se pasan sus piezas).

## Anti-objetivos (sería un fracaso aunque ande)

- Que una unidad en scrap **figure como disponible** en la venta, o que se venda sin que
  nadie se entere (ver "Vender más de lo que hay para vender").
- Que el scrap **haga desaparecer** mercadería del total antes de devolverla.
- Que el import de GBP **se coma** el scrap o lo duplique.
- Que se arme un remito **dos veces** con las mismas unidades (doble clic, reintento) o que el
  stock baje dos veces.
- Ensuciar `punto.ts` (repo público) o una migración con datos reales.

## Cómo funciona

### Pasar a scrap

- Desde la **ficha del artículo** (botón "Pasar a scrap") y desde la pantalla **Scrap**
  ("Agregar", buscando el artículo).
- Se elige: **depósito** (BA o TS; arranca el de la sucursal en la que se está), **cantidad**,
  **proveedor** y **motivo**.
  - **Proveedor**: arranca el del artículo (el propio, si tiene; si no, el que corresponde a
    su `prov`), y se puede cambiar por otro de la lista de proveedores. Puede quedar sin
    proveedor ("a definir"): se lo pone después, antes de armar el remito.
  - **Motivo**: texto corto con sugerencias ("Vino roto", "Falla de fábrica", "Se rompió en
    el local", "Le falta una pieza").
- **No se puede pasar más de lo que hay para vender en ese depósito.** Si el stock de Punto
  está mal (dice 0 y hay una rota en la mano), primero se corrige el stock.
- Cantidades enteras; con fracción solo si el artículo tiene "Se puede fraccionar".
- El renglón queda **pendiente**: el total del depósito no cambia; *para vender* baja.

### Lo que se ve en el artículo

- Ficha y lista de Artículos: junto al stock de cada depósito, cuánto está en scrap
  (p. ej. "10 · 2 en scrap"). En la venta y en el buscador, el número es **para vender**.
- Todo lo que hoy decide con el stock para vender (colores del buscador, combos, pedido al
  proveedor por mínimo, control al facturar si lo hubiera) usa **para vender**.

### Vender más de lo que hay para vender

Decisión de Damián: **avisa y deja**. Hoy Punto deja vender un artículo común aunque el stock
diga 0 (el de GBP no siempre está bien) y eso no cambia. Si la venta lleva de un artículo
**más de lo que hay para vender y ese artículo tiene unidades en scrap** en el depósito de la
venta, Punto avisa al sumarlo (o al subir la cantidad): *"Ojo: quedan 8 para vender; 2 están
en scrap"*, y deja seguir. No se frena al facturar ni en el servidor.

### Pantalla Scrap (adentro de Proveedores)

- **Pendiente**: los renglones en scrap agrupados por **proveedor** y, adentro, por
  **depósito**: artículo, cantidad, motivo, quién y cuándo. Por renglón: cambiar proveedor o
  motivo, y "Sacar de scrap" (fue un error: vuelve a estar para vender; queda anotado quién y
  cuándo).
- **Armar remito de devolución**: se tildan renglones **de un mismo proveedor y un mismo
  depósito**, se elige **a nombre de qué razón social** sale (ver el PDF) y se confirma. Sale el remito numerado y su PDF. Esos renglones pasan a
  **devueltos** en ese remito y las unidades **salen del stock** del depósito (total y
  scrap), todo en una transacción.
- **Remitos**: la lista de remitos de devolución, con su estado: **esperando nota de
  crédito** o **con nota de crédito** (número, fecha, importe si se cargó). Desde ahí: ver o
  imprimir el PDF, "Anotar nota de crédito", y "Anular remito" (las unidades vuelven a scrap
  y al stock; el remito queda marcado anulado, no se borra).
- Arriba, un resumen: cuántas unidades hay en scrap por depósito y cuántos remitos esperan
  nota de crédito.

### El remito de devolución (PDF)

- Mismo estilo que los comprobantes de Punto (`src/lib/punto-pdf.ts`). Letra **X**,
  "REMITO DE DEVOLUCIÓN", número propio (serie única, `RD-00000001`), fecha.
- **Emisor**: la razón social que se eligió al armar el remito, entre las que usan ese
  depósito (BA: CONESA SRL o SANITARIOS CNC; TS: TRASLASIERRA). Arranca en la de la sucursal
  en la que se está, si usa ese depósito. Se guarda en el remito.
- **Destinatario**: el proveedor (razón social, CUIT, domicilio si los tiene).
- Renglones: cantidad, código, código de fabricante, descripción y motivo. **Sin precios.**
  Total de unidades.
- Recuadro **"Recibí conforme"** con firma, aclaración, DNI y fecha (como el remito de venta).
- Pie: "Remito de devolución de mercadería. Documento no válido como factura." Si se anuló,
  la banda dice ANULADO.

### Nota de crédito

- En el remito: número de la nota de crédito (texto, p. ej. "A 0003-00012345"), fecha e
  importe opcional, y una nota libre ("repuso la unidad", "la descontó de la factura
  tal"). Se puede corregir. Queda quién y cuándo.
- Estados del remito: **esperando nota de crédito** → **con nota de crédito** (tiene
  número) o **resuelto sin nota de crédito** (el proveedor repuso la mercadería o lo arregló
  de otra forma: sin número, con la nota libre obligatoria). Los dos últimos salen de la
  lista "esperando". *(Decisión de diseño, no de Damián: si el proveedor repone en vez de
  dar nota de crédito, el remito no puede quedar esperando para siempre.)*

## Restricciones

- **Fuente de verdad**: dos tablas nuevas en Postgres (Prisma, migración nueva sin datos):
  los renglones de scrap y los remitos de devolución. El "en scrap" de cada artículo es la
  suma de sus renglones **pendientes**; no se guarda aparte en la lista de artículos.
- **El stock del artículo (`stockBA`/`stockTS`) sigue siendo el total físico.** Pasar a scrap
  no lo toca; armar el remito lo baja con `moverStockEnTx` en la misma transacción que marca
  los renglones devueltos; anular el remito lo vuelve a subir.
- **El import de GBP**: pisa el total como hoy (es lo mismo que pasa con lo que mueven las
  ventas). Mientras la unidad está en scrap, GBP la sigue contando en el total, que es lo
  correcto. Si después del remito se importa un stock de GBP que todavía la cuenta, el total
  sube y esa unidad queda "para vender": es el mismo límite que hoy tienen las ventas con el
  import, no se arregla acá.
- **Para vender = total − en scrap**, nunca negativo en la pantalla (si el total quedó por
  debajo del scrap, por un import o una venta, se muestra 0 para vender y Revisar lo avisa).
- `articuloServidorDe` compara el stock con el del servidor para saber si se cambió a mano:
  **no debe** mandar "para vender" como si fuera el total.
- Idempotencia: armar el remito lleva una marca (como `idLocal` de los comprobantes); el mismo
  pedido dos veces devuelve el mismo remito y no baja el stock dos veces. Un renglón que ya no
  está pendiente no entra en otro remito.
- **Permisos** (en el servidor, no solo en la página): pasar a scrap y sacar de scrap, quien
  tiene **Artículos**; armar y anular remitos y anotar la nota de crédito, quien tiene
  **Proveedores**. Cada sucursal ve y mueve solo los depósitos que puede (como la venta).
- Textos en castellano rioplatense. Nada de datos reales en `punto.ts` ni en la migración.
- Versión `V.0.12.NN` y su entrada en `src/lib/version.ts`; se publica con push a `main`
  (con el respaldo de la base antes, como siempre).

## Lo que queda para el que lo construye

- Los nombres de las tablas, columnas y rutas; cómo le llega a la página el "en scrap" de
  cada artículo (con los artículos o aparte), mientras la página use **para vender** donde
  se vende y el total donde se muestra el stock.
- El diseño exacto de la pantalla Scrap y de la ventana de "Pasar a scrap", siguiendo el
  estilo de Punto.
- Cómo se numera por dentro la serie `RD-` (mientras sea única y sin huecos por reintentos).
- Las pruebas: reglas puras (cuánto se puede pasar, para vender, qué renglones entran en un
  remito) con `node --test` en `scripts/pruebas/`, y el PDF mirado.

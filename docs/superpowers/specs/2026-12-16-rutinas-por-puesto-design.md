# Rutinas por puesto (manual) — diseño corto

**Pedido (Damián, 16/12/2026):** "tenemos que armar procesos de trabajo para
cada puesto la rutina diaria de cada encargado, vendedor etc". Eligió el
manual por puesto ("Sí, el manual") antes que una lista para tildar en Punto.

## Para qué

Que cada persona sepa qué le toca y cuándo: al llegar, durante el día, al
cerrar, cada semana y cada mes, y qué no le toca. Punto ya explica *cómo* se
hace cada cosa (la Ayuda, ~30 temas por permiso); lo que falta es *quién* y
*cuándo*. Sirve también para cuando Punto reemplace a GBP: cada uno con su hoja.

- **Meta:** una hoja por puesto, clara, para imprimir y entregar.
- **No es:** control de cumplimiento (eso sería la lista para tildar, más
  adelante y solo si la piden), ni sueldos, sanciones o evaluación.
- **Sería un fracaso si:** inventa tareas que no hacen, o nombra a personas
  reales (el repo es público).

## Formas consideradas

1. **Manual por puesto + «Mi día» en la Ayuda** — elegida. Rápido, se corrige
   sobre papel, y después vive adentro de Punto.
2. **Lista para tildar en Punto** (Gerencia ve quién cumplió) — descartada por
   ahora: otra pantalla, y conviene recién con las rutinas probadas.
3. Solo texto en el chat o en un Word suelto — descartada: no se entrega ni se
   pega en la pared.

## Cómo es

**Dos pasos, en este orden** (decisión mía: el contenido primero, el código
después, para no programar algo que se va a corregir):

1. **Borrador en PDF** — una hoja por puesto, tamaño A4:
   - Encabezado: el puesto y para qué está.
   - **Al abrir** / **Durante el día** / **Al cerrar** / **Cada semana** /
     **Cada mes**: tareas cortas, en orden, con el botón de Punto en negrita y
     el tema de la Ayuda donde está explicado.
   - **Lo que no hace** (por ejemplo, el vendedor no cobra ni descuenta).
   - **A quién le pasa cada cosa** (vendedor → caja → depósito).
   - **Fuera de Punto (completar a mano):** renglones en blanco para escribir
     lo que no sale del sistema (abrir el local, limpieza, exhibición,
     WhatsApp e Instagram, etc.). Lo escriben en el papel y mandan la foto.
   - Primera hoja: el circuito de una venta entre puestos, en un dibujo.
2. **«Mi día» en la Ayuda de Punto** — con el manual ya corregido: un tema por
   puesto en `src/lib/punto-ayuda.ts`, que cada uno ve según sus permisos.
   Nueva versión de Punto.

## Puestos (propuesta mía, sale de los permisos de Punto)

| Puesto | Lo que hace en Punto | Permisos |
|---|---|---|
| Vendedor | Arma la venta a Lista 2 y la manda a caja; presupuestos y WhatsApp; anota lo que piden y no hay. No cobra ni descuenta. | venta |
| Cajero / encargado de sucursal | Abre y cierra las dos cajas; cobra y emite; dos formas de pago; cuenta corriente; acopio; notas de crédito; faltas y salidas del personal. | caja, cobrar, habilitarcc, comprobantes |
| Depósito | Despacha; entrega acopios con remito; recibe mercadería con la factura del proveedor; envíos BA → Córdoba; scrap. | despachar, envios |
| Compras | Listas y facturas de proveedores, pedidos, faltantes, agenda de pagos. | listas, proveedores, pagos, productos |
| Gerencia | Avisos de pagos, revisa los cierres de las tres sucursales, cuentas y gastos, rentabilidad, contador, usuarios, fichas de empleados. | gerencia y todo |

Diferencias por sucursal que van en la hoja del cajero: los descuentos por
forma de pago (Traslasierra 12/8, Buenos Aires 20/15) y que los envíos los
arma Buenos Aires y los recibe Córdoba.

## Lo que queda a quien lo arme

- Redacción, orden de las tareas y el dibujo del circuito.
- Que cada botón nombrado exista con ese nombre en `punto.ts`.
- Nada de nombres de empleados, clientes, montos ni CUIT.

## Pendiente de Damián

- Corregir los puestos (si falta alguno o en Traslasierra una persona hace
  varios).
- Completar lo de fuera de Punto sobre el borrador.

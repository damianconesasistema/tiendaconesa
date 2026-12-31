// La ayuda de uso de Punto: lo que muestra el Asistente (V.0.12.47).
//
// Damian, 3/12/2026: "aca en el asistente podes hacer con screenshot y texto
// explicacion de todo como se hace cada cosa?", "datos de ventas y esas cosas
// que no diga", "solo ayuda con el sistema en el uso".
//
// Cada tema: los pasos (con **negrita** para los botones, que la pagina
// convierte; nada mas se interpreta), lo que conviene saber y las pantallas.
// Las capturas estan en public/punto-ayuda/: son del Punto de verdad, con
// Consumidor final y sin nombres de clientes, CUIT ni costos (el repositorio
// y esas imagenes son publicos).
//
// Quien ve cada tema: alcanza con uno de `permisos` (los ids de
// src/lib/punto-permisos.ts). Vacio = todos.
//
// Los nombres de los botones son los de punto.ts: si se cambia un boton
// alla, se cambia aca.
//
// Sin imports a proposito: lo cargan las pruebas con node solo
// (scripts/pruebas/punto-ayuda.test.ts).

export type CapturaAyuda = { src: string; pie: string };
export type TemaAyuda = {
  id: string;
  grupo: string;
  titulo: string;
  /** Una linea: para que sirve. Sale abajo del titulo en la lista. */
  resumen: string;
  /** Otras formas de decirlo, para el buscador. */
  palabras: string[];
  permisos: string[];
  /** Solo para el que ve el fichero de empleados, que no es un permiso:
   *  "todos" (también el encargado) o solo "gerencia". */
  empleados?: "todos" | "gerencia";
  pasos: string[];
  ojo?: string[];
  capturas: CapturaAyuda[];
};

export const GRUPOS_AYUDA: readonly string[] = [
  "Primeros pasos",
  "Venta y caja",
  "Comprobantes",
  "Clientes",
  "Artículos",
  "Proveedores y compras",
  "Scrap",
  "Reportes",
  "Usuarios",
  "Empleados",
  "Tienda web y simulador",
];

const cap = (archivo: string, pie: string): CapturaAyuda => ({ src: "/punto-ayuda/" + archivo, pie });

export const AYUDA: TemaAyuda[] = [
  // ------------------------------------------------------- Primeros pasos
  {
    id: "moverse",
    grupo: "Primeros pasos",
    titulo: "Moverse por Punto",
    resumen: "Las solapas de arriba, el Inicio, la sucursal y esta ayuda.",
    palabras: ["solapas", "menu", "inicio", "pantallas", "sucursal", "salir", "no veo", "no me aparece", "ayuda", "actualizar", "recargar", "refrescar"],
    permisos: [],
    pasos: [
      "Arriba están las solapas: **Venta**, **Comprobantes**, **Artículos**, **Proveedores**, **Clientes**, **Caja**, **Gerencia** y las demás. Tocá una para ir.",
      "En **Inicio** tenés un acceso a cada pantalla, con lo que se hace en ella.",
      "La sucursal en la que estás se ve arriba a la derecha. Si la cambiás con artículos cargados en la venta, te pregunta antes.",
      "Para terminar, **Salir**, arriba a la derecha. Si dejás Punto quieto un rato, la sesión se cierra sola y avisa antes.",
      "En el **Asistente** (arriba, al lado de la versión) escribí o decí con el micrófono lo que querés hacer y te muestra cómo, paso a paso.",
      "**Actualizar**, al lado del Asistente, trae lo último (lo que cargó otra persona o una versión nueva) y te deja en la misma pantalla. La venta que estás armando no se pierde. Si hay algo más sin guardar, pregunta antes.",
    ],
    ojo: ["Si una solapa o un botón no te aparece, es porque tu usuario no lo tiene. Lo habilita Gerencia, en Usuarios."],
    capturas: [cap("inicio.jpg", "Inicio: un acceso a cada pantalla.")],
  },
  {
    id: "instalar",
    grupo: "Primeros pasos",
    titulo: "Poner el ícono de Punto en la compu o en el celular",
    resumen: "Para entrar desde el ícono, sin buscar la página.",
    palabras: ["instalar", "icono", "acceso directo", "escritorio", "programa", "doble clic", "abrir", "compu", "pc", "celular", "telefono", "iphone", "android", "app", "pantalla de inicio"],
    permisos: [],
    pasos: [
      "**En la compu**: abrí Punto con **Chrome** o **Edge**. En la pantalla de ingreso tocá **Poner el ícono en el escritorio** y confirmá con **Instalar**. Si ya entraste, abajo a la izquierda aparece un aviso con el mismo botón.",
      "**En un Android**: abrí Punto con **Chrome**. En la pantalla de ingreso tocá **Poner el ícono en el celular** y confirmá con **Instalar**. Si no aparece solo, el mismo botón te muestra los pasos.",
      "**En un iPhone**: tocá **Compartir** (el cuadrado con la flecha para arriba), después **Agregar a Inicio** y **Agregar**. El iPhone no deja hacerlo con un solo botón.",
      "Queda el ícono de Conesa. Se abre Punto en su propia ventana, en la pantalla de ingreso.",
    ],
    ojo: [
      "Se hace una sola vez en cada compu o celular. Cada uno sigue entrando con su usuario y su contraseña.",
      "Si la sesión quedó abierta, entra directo. En una compu que usan varios, tocá **Salir** al terminar.",
    ],
    capturas: [],
  },

  // --------------------------------------------------------- Venta y caja
  {
    id: "vender",
    grupo: "Venta y caja",
    titulo: "Hacer una venta",
    resumen: "Cargar el cliente y los artículos y mandarla a la caja.",
    palabras: ["vender", "venta", "mostrador", "ticket", "cargar articulos", "agregar articulo", "confirmar pedido", "cliente", "buscar cliente", "cliente por nombre", "cantidad"],
    permisos: ["venta"],
    pasos: [
      "Entrá a **Venta**. Arriba, en Comprobante, tocá **Cliente** y escribí el nombre, el CUIT o el DNI: busca en todos los clientes. Tocá el que es (o Enter). Si no lo das, va a Consumidor final. Para cargar uno nuevo: Alt+N.",
      "Con **Cambiar** elegís el documento, la lista de precios, la condición de venta y el descuento.",
      "En el buscador escribí pedazos de la marca, el rubro, el nombre o el código, en cualquier orden. Tocá el renglón (o Enter) y entra a la venta.",
      "Para más de uno, poné el número en **Cant.** o escribilo adelante: 3*inodoro suma 3.",
      "Si el artículo no está en el sistema, **A mano**. El precio que ponés es el de Lista 1; la Lista 2 sale sola, con 25 % más. Después, en ese renglón, el precio se puede cambiar: escribilo en el casillero y Enter.",
      "Cuando está todo, **CONFIRMAR PEDIDO**: va a la caja de tu sucursal y el cajero lo cobra. Si lo cobra otra sucursal, **Pasar a otra sucursal**.",
    ],
    ojo: [
      "La venta no factura ni descuenta stock: eso pasa cuando el cajero la cobra.",
      "Lo que escribas en **Anotaciones** sale al pie del PDF y lo ve el cliente.",
    ],
    capturas: [cap("vender.jpg", "Venta: el buscador y los artículos de la venta.")],
  },
  {
    id: "presupuesto",
    grupo: "Venta y caja",
    titulo: "Presupuesto, borrador y WhatsApp",
    resumen: "Pasarle el precio al cliente sin venderle todavía.",
    palabras: ["presupuesto", "cotizar", "cotizacion", "borrador", "whatsapp", "guardar para despues", "precio", "mandar"],
    permisos: ["venta"],
    pasos: [
      "Cargá la venta como siempre: cliente y artículos.",
      "**Emitir presupuesto** (Alt+P) le da número y saca el PDF. No mueve stock ni caja.",
      "**Mandárselo por WhatsApp** (Alt+W) le manda el detalle al cliente.",
      "**Guardar como borrador** (Alt+B) la deja guardada sin número, para seguirla después: aparece arriba de los artículos, en Venta.",
      "Cuando vuelve a comprar, buscá el presupuesto en **Comprobantes** y tocá **Pasar a venta**.",
    ],
    ojo: ["Un presupuesto se puede **Editar** en Comprobantes mientras no se venda: queda con el mismo número."],
    capturas: [cap("vender.jpg", "Los botones para emitir están al lado de los artículos de la venta.")],
  },
  {
    id: "notas-cliente",
    grupo: "Venta y caja",
    titulo: "Anotar lo que pidió el cliente y no hay",
    resumen: "Para que quien hace los pedidos lo pida al proveedor.",
    palabras: ["notas", "no hay", "no tenemos", "falta", "pidio", "encargo", "anotar", "dictar"],
    permisos: ["venta"],
    pasos: [
      "En **Venta**, tocá **Notas**.",
      "Escribí o dictá lo que pidió el cliente.",
      "Lo ve quien hace los pedidos, en **Proveedores**, con el botón **Lo que piden los clientes**: lo que piden igual va junto y lo más pedido arriba.",
    ],
    capturas: [],
  },
  {
    id: "cobrar",
    grupo: "Venta y caja",
    titulo: "Cobrar un pedido y facturar",
    resumen: "El cajero cobra lo que mandaron desde Venta y emite la factura o el recibo.",
    palabras: ["cobrar", "facturar", "factura", "recibo", "pagar", "efectivo", "vuelto", "emitir", "por cobrar", "dolares", "dos formas de pago", "pago mixto", "parte transferencia"],
    permisos: ["cobrar"],
    pasos: [
      "Tiene que estar abierta hoy la caja de efectivo de la sucursal (mirá «Abrir y cerrar la caja»).",
      "Entrá a **Comprobantes**: arriba están los **Pedidos por cobrar**. Tocá **Abrir y cobrar** en el del cliente.",
      "Se abre en la pantalla de venta. Revisá el cliente, el documento y la forma de pago. Si querés el remito impreso con la factura, tildá **Sale con remito**.",
      "Tocá **Emitir factura**, **Emitir Recibo** (sin factura) o **Cerrar como pedido interno**.",
      "Si paga en efectivo se abre **Cobro en efectivo**: poné con cuánto paga (o **Justo**; también **Paga en dólares**) y **Cobrar y emitir**.",
      "Si paga una parte de otra manera (por ejemplo, efectivo y el resto por transferencia): **+ Otra forma de pago**, debajo de Caja. Elegí la forma, cuánto paga así y en qué caja entra; la de arriba se queda con el resto. Las dos, sin recargo y en pesos; con Remito no va.",
      "Los presupuestos del día se cobran igual, desde **Presupuestos de hoy**, en Comprobantes.",
    ],
    ojo: [
      "El efectivo va solo a la caja: no hay que elegirla. La factura y el Recibo X entran en la misma.",
      "La caja tiene que estar abierta aunque pague con tarjeta o transferencia. Si está cerrada, Punto te avisa y no emite nada.",
      "El stock sale recién cuando se cobra.",
      "Si el cliente se fue sin pagar: **Anular, no se cobra**. Para que lo cobre otra persona o dejarlo para después: **Dejar para que lo cobre otro**, arriba al lado de **Crear**.",
      "Si quedó abierta la caja de otro día, no deja cobrar: primero cerrala.",
    ],
    capturas: [],
  },
  {
    id: "despachar",
    grupo: "Venta y caja",
    titulo: "Marcar lo que salió del depósito",
    resumen: "Lo vendido que todavía no se entregó.",
    palabras: ["despachar", "despacho", "entregar", "entrega", "deposito", "preparacion", "sin despachar", "retira"],
    permisos: ["despachar"],
    pasos: [
      "En **Comprobantes**, elegí **Sin despachar**: está lo vendido que falta entregar.",
      "Cuando la mercadería sale, tocá **Despachado** en ese comprobante.",
      "Si lo marcaste por error, **Deshacer despacho**.",
    ],
    capturas: [],
  },
  {
    id: "anotar-gasto",
    grupo: "Venta y caja",
    titulo: "Anotar un gasto ya pagado (flete, comisionista, nafta)",
    resumen: "Una transferencia o un pago que ya se hizo: queda como gasto y se descuenta de la cuenta.",
    palabras: ["gasto", "anotar", "movimiento", "comisionista", "flete", "encomienda", "transferencia", "comprobante", "nafta", "combustible", "mercado pago", "descontar", "ticket"],
    permisos: ["caja", "cuentas"],
    pasos: [
      "Fijate arriba que esté la sucursal que pagó. Entrá a **Caja** (o a **Gerencia**, **Cuentas y gastos**) y tocá **Anotar movimiento**.",
      "**Adjuntar comprobante**: elegí la captura, la foto o el PDF. Punto lo lee y completa el monto, el día, a quién se le pagó y la cuenta.",
      "Revisá que diga **Gasto**, que **De qué cuenta** sea de donde salió la plata, y el **Rubro**. Un comisionista o una encomienda van en **Fletes**.",
      "**Guardar**: se descuenta de esa cuenta y queda en los gastos del mes, con el comprobante.",
    ],
    ojo: [
      "Si ya le pagaste antes a esa persona, el rubro viene como la última vez.",
      "Si no pudo leer el comprobante, tocá **Leer de nuevo** o completá los datos a mano: queda adjunto igual.",
      "Lo que salió de **Mercado Pago** o de un banco lo anota Gerencia; en la caja se anota lo que salió en efectivo.",
      "Si todavía no se pagó, va en la agenda de pagos.",
    ],
    capturas: [],
  },
  {
    id: "caja",
    grupo: "Venta y caja",
    titulo: "Abrir y cerrar la caja",
    resumen: "La caja de efectivo: el conteo de la mañana, los movimientos y el cierre del día.",
    palabras: ["caja", "cajas", "nueva caja", "crear caja", "banco", "mercado pago", "efectivo", "caja fuerte", "recibo x", "abrir caja", "cerrar caja", "arqueo", "cierre", "resumen del dia", "billetes", "retiro", "movimiento", "gasto", "apertura"],
    permisos: ["caja"],
    pasos: [
      "Entrá a **Caja**. Cada sucursal tiene una sola caja de efectivo, **EFECTIVO**: ahí entra lo cobrado en efectivo con factura, con Recibo X o como pedido interno.",
      "A la mañana, **Abrir caja**: contá los billetes de cada valor y poné las monedas y los dólares.",
      "Lo que entra o sale durante el día y no es una venta va con **Anotar movimiento**.",
      "A la noche, **Cerrar caja**: contá de nuevo, poné cuánto se retira y adónde va.",
      "Punto te muestra lo contado, lo que tendría que haber, la diferencia y lo que queda para mañana. Más abajo, en la misma ventana, el **Resumen del día** de la sucursal: lo cobrado con cada forma de pago, los comprobantes y lo anotado. Imprimilo: sale todo junto.",
    ],
    ojo: [
      "Gerencia ve además las cajas de Mercado Pago y de los bancos, con su saldo, lo de hoy y lo de este mes, y crea otra con **Nueva caja**. Esas no se abren ni se cierran: el saldo se calcula solo con las ventas cobradas y lo anotado.",
      "La plata del negocio que no está en el mostrador va en una **Caja fuerte**: Gerencia la crea con **Nueva caja**, eligiendo ese tipo. No se cobra en ella ni se abre o se cierra: la plata entra y sale con **Anotar movimiento** o al pagar.",
      "Al cerrar o abrir, el EFECTIVO de Gerencia → Cuentas y gastos queda igual a lo que quedó en la caja: no hay que emparejarlo a mano. Son los pesos; los dólares van aparte.",
      "Si lo que sale es para un banco de ustedes, anotalo antes de cerrar con **Anotar movimiento** → «Pasar a otra cuenta», así entra en el banco, y no lo pongas también como retiro.",
      "Abrir y cerrar la caja lo puede quien tiene Caja y Cobrar, o Cuentas.",
      "Si queda abierta una caja de otro día, no se puede cobrar con ella hasta cerrarla y volver a abrirla.",
      "Si un cierre quedó mal contado, Gerencia puede eliminar el último de esa caja, y se cuenta de nuevo.",
    ],
    capturas: [],
  },
  {
    id: "cuenta-corriente",
    grupo: "Venta y caja",
    titulo: "Cuenta corriente de un cliente",
    resumen: "Habilitarla, venderle a cuenta y cobrarle lo que debe.",
    palabras: ["cuenta corriente", "fiado", "a cuenta", "deuda", "debe", "saldo a favor", "limite", "pago a cuenta", "30 dias"],
    permisos: ["habilitarcc", "caja", "cobrar"],
    pasos: [
      "Para habilitarla: en **Clientes**, abrí el cliente y tocá **Habilitar cuenta corriente**. Elegí las sucursales y **Hasta cuánto puede deber** (un solo límite para todas).",
      "Para venderle a cuenta, en la venta elegí la condición 08-Cuenta corriente 30 días.",
      "Para cobrarle: en **Caja**, **Cobrar cuenta corriente**, o desde el cliente con **Cobrar**. Puede pagar lo que debe o dejar un **Pago a cuenta**.",
      "Si le queda saldo a favor, se le descuenta solo en la próxima compra.",
    ],
    ojo: [
      "Si paga en efectivo, va a la caja de efectivo de la sucursal, sea para cancelar facturas, Recibos X o un pago a cuenta.",
      "Habilitarla lo puede solo quien tiene el permiso Habilitar cuenta corriente.",
      "El botón **Pago a cuenta** aparece solo si el cliente tiene la cuenta corriente habilitada en esa sucursal. Lo que ya debe se le cobra igual: cada venta, y lo que no es de una venta con su propio botón **Cobrar**.",
    ],
    capturas: [],
  },

  // --------------------------------------------------------- Comprobantes
  {
    id: "comprobantes",
    grupo: "Comprobantes",
    titulo: "Buscar un comprobante y reimprimirlo",
    resumen: "Facturas, presupuestos, remitos y notas de todos los vendedores.",
    palabras: ["comprobantes", "buscar factura", "reimprimir", "pdf", "imprimir", "remito", "historial", "ventas anteriores", "whatsapp"],
    permisos: ["comprobantes"],
    pasos: [
      "Entrá a **Comprobantes**. Elegí qué ver: Facturas, Presupuestos, Remitos, Notas de crédito, Sin despachar, En acopio, Retiros de mercadería, Scrap, Eliminados o todo.",
      "Elegí el período: de Hoy a Último año (de entrada, los últimos 30 días).",
      "En el buscador poné el cliente, el número, el vendedor, un artículo o la caja.",
      "En **Caja** se ve a cuál entró cada cobro y con qué se pagó. Una nota de crédito resta de la caja de su factura; en cuenta corriente entra recién cuando el cliente paga.",
      "Tocá el renglón para ver los artículos. Ahí están **PDF**, **Imprimir**, **WhatsApp** y **Remito**.",
    ],
    capturas: [cap("comprobantes.jpg", "Comprobantes: los tipos arriba y la lista con sus botones.")],
  },
  {
    id: "editar-eliminar",
    grupo: "Comprobantes",
    titulo: "Cambiar un presupuesto, eliminar y recuperar",
    resumen: "Corregir un presupuesto o sacar un comprobante que no va.",
    palabras: ["editar", "cambiar presupuesto", "corregir", "eliminar", "borrar", "recuperar", "eliminados", "pasar a venta"],
    permisos: ["comprobantes"],
    pasos: [
      "En **Comprobantes**, en el presupuesto, **Editar**: se abre en Venta. Cambiá lo que haga falta y **Guardar cambios** (queda con el mismo número). **Dejar de editar** lo deja como estaba.",
      "Para venderlo, **Pasar a venta**.",
      "**Eliminar** lo saca de la lista y de la caja y devuelve el stock. No se borra del todo: queda en **Eliminados**.",
      "Desde **Eliminados**, **Recuperar** lo vuelve a poner.",
    ],
    ojo: [
      "Eliminar lo puede quien tiene ese permiso.",
      "Una factura con CAE no se elimina: se anula con una nota de crédito.",
    ],
    capturas: [],
  },
  {
    id: "nota-credito-cliente",
    grupo: "Comprobantes",
    titulo: "Nota de crédito a un cliente",
    resumen: "Cuando devuelve algo o hay que anular una factura.",
    palabras: ["nota de credito", "devolucion", "devuelve", "anular factura", "error en la factura", "nc", "reintegro"],
    permisos: ["cobrar"],
    pasos: [
      "En **Comprobantes**, elegí **Facturas** y buscá la factura.",
      "Tocá **Nota de crédito**.",
      "Poné cuánto **Devuelve** de cada artículo y el **Motivo**.",
      "**Hacer la nota de crédito**.",
    ],
    ojo: [
      "El stock vuelve al depósito de la factura.",
      "Si la factura tiene CAE, la nota de crédito también va a ARCA.",
    ],
    capturas: [],
  },

  {
    // V.0.12.95. Damián, 11/12/2026: "una venta que pagan y no retiran la
    // mercaderia ... que quede como a cuenta".
    id: "acopio",
    grupo: "Comprobantes",
    titulo: "Acopio: lo que pagó y retira después",
    resumen: "El cliente pagó y se lleva la mercadería de a partes, cada vez con su remito.",
    palabras: ["acopio", "retira despues", "pagado sin retirar", "a cuenta", "retiro", "remito de retiro", "deja la mercaderia", "entrega parcial"],
    permisos: ["cobrar", "despachar"],
    pasos: [
      "Al cobrar, tildá **Lo retira después (acopio)** y emití como siempre. La venta baja el stock y queda en acopio.",
      "Te pregunta si se lleva algo ahora: poné cuánto en **Se lleva** y **Guardar retiro**, o **Nada por ahora**.",
      "Cada vez que viene a buscar algo: **Comprobantes → En acopio**, **Retiro**, las cantidades y **Guardar retiro**. Sale el remito para que lo firme.",
      "Si te olvidaste la casilla: en el comprobante, **Pasar a acopio**.",
      "Los de antes de Punto (GBP o en papel): **Cargar acopio**, con el cliente, de dónde viene y los artículos.",
      "En Artículos, el stock es lo que hay **para vender**; al lado dice **+N en acopio**. En el depósito hay las dos cosas juntas.",
    ],
    ojo: [
      "En Venta y en la ficha del cliente se ve lo que tiene para retirar, con el botón **Retiro**.",
      "Si devuelve algo, la **Nota de crédito** pregunta si sale de lo que tenía sin retirar.",
      "Un retiro mal anotado se deshace desde la ventana del acopio. **Anular** un acopio lo hace quien administra los usuarios.",
      "La cuenta corriente no va en acopio: se lleva firmando el recibo de retiro.",
    ],
    capturas: [],
  },

  {
    // Damián, 12/12/2026: "necesito armar una tranferencia de depositos de
    // mercaderia", "es cuando se pasa mercaderia de buenos aires a cordoba".
    // V.0.12.187, 29/12/2026: "no son envíos, son retiros de mercadería que se
    // lleva con transporte propio". V.0.12.190: "entre las tres sucursales".
    id: "envios",
    grupo: "Comprobantes",
    titulo: "Pasar mercadería de una sucursal a otra",
    resumen: "Lo que una sucursal se lleva de otra: sale con remito al costo con IVA, entra en el stock cuando confirman que llegó y queda anotado para pagarlo.",
    palabras: ["retiro de mercaderia", "retirar mercaderia", "transferencia de depositos", "envio a cordoba", "cordoba", "traslasierra", "buenos aires", "pasar mercaderia", "devolver mercaderia", "entre depositos", "entre sucursales", "en camino", "faltante", "remito interno", "recibir mercaderia", "mercaderia por pagar", "deuda", "costo"],
    permisos: ["envios"],
    pasos: [
      "**Comprobantes → Retiros de mercadería → Anotar retiro**. Elegí **de dónde sale** y **a qué sucursal va**: CONESA SRL, SANITARIOS CNC o TRASLASIERRA.",
      "Buscá cada artículo por nombre, código o código de barras y poné la cantidad. Abajo se ve el **total al costo con IVA**.",
      "Elegí **quién la retira** entre los usuarios del sistema. La **patente** es opcional: elegí una de las que ya se cargaron, o **Otra patente** para escribir una nueva, que queda para la próxima. Tocá **Confirmar el retiro**. Sale el remito con el costo de cada artículo.",
      "Baja del stock de donde sale y queda **en camino**: no cuenta en ningún stock hasta que llegue.",
      "Cuando llega, la sucursal que la recibe abre el retiro (está en el aviso de arriba) y toca **Llegó todo**. Ahí entra sola en su stock: no hay que cargarla a mano.",
      "Si no coincide, tocá **Llegó distinto** y cambiá solo lo que no llegó completo (0 si no llegó nada). Lo que faltó queda a la vista hasta que alguien toque **Resolver**.",
      "Para pagarla (Gerencia): **Gerencia → Cuentas y gastos → Mercadería por pagar entre sucursales**. Tocá **Pagar**, elegí de qué caja sale y a cuál entra, y cuánto.",
      "Si un retiro se cargó por error o de prueba: ahí mismo, **Eliminar**. Deja de deberse, el stock vuelve a donde estaba y queda en **ver los eliminados**.",
    ],
    ojo: [
      "Da lo mismo en qué sucursal estés parado: vale lo que elegís en **De dónde sale** y **A qué sucursal va**.",
      "CONESA SRL y SANITARIOS CNC comparten el depósito de Buenos Aires: entre ellas el stock no cambia ni hay que confirmar la llegada, solo queda anotado lo que se debe.",
      "Se debe el **costo con IVA del día del retiro**, el mismo que dice el remito, aunque después cambie el precio.",
      "Un pago puede ser de una parte: cubre primero los retiros más viejos. Si se anula en Movimientos, la deuda vuelve sola.",
      "Lo que vuelve a donde salió no se debe. Lo que se perdió o se rompió en el viaje, sí.",
      "Es un movimiento interno: no pasa por ARCA. Si no alcanza el stock, avisa, pero se puede retirar igual.",
      "Lo que vas cargando queda guardado en esa compu hasta que confirmes: se puede cerrar y seguir después.",
      "**Anular** devuelve el stock a como estaba. Uno en camino lo anula el que anota retiros; si ya entró, solo quien administra los usuarios.",
      "Hace falta el permiso **Retiros de mercadería**, que se tilda en Usuarios.",
    ],
    capturas: [],
  },

  // -------------------------------------------------------------- Clientes
  {
    id: "clientes",
    grupo: "Clientes",
    titulo: "Buscar o cargar un cliente",
    resumen: "Los datos del cliente vienen solos de ARCA con el CUIT.",
    palabras: ["cliente", "clientes", "nuevo cliente", "alta", "cuit", "dni", "arca", "baja", "datos", "telefono", "cumpleaños", "cumpleaños de clientes"],
    permisos: ["clientes"],
    pasos: [
      "Entrá a **Clientes** y buscá por nombre, CUIT, DNI, domicilio, localidad, teléfono o mail.",
      "Para uno nuevo: **Nuevo cliente**. Poné el CUIT o el DNI y **Traer de ARCA**: el nombre, la condición de IVA y el domicilio vienen solos.",
      "Completá teléfono y mail, elegí la lista de precios y **Guardar el cliente**.",
      "Para cambiar uno, abrilo desde la lista. Si ya no compra, tildá **dado de baja (no se borra)**.",
      "**Excel** y **PDF** bajan la lista de clientes.",
      "En la ficha podés poner el **Cumpleaños**: el día y el mes alcanzan, el año es opcional.",
    ],
    ojo: [
      "Arriba de la lista están los **Próximos cumpleaños**: tocá uno y se abre su ficha, con el teléfono para saludarlo.",
      "El día antes y el mismo día aparece un aviso arriba. También puede llegar a la mañana a la compu o al celular: tocá la campanita en cada aparato donde lo quieras.",
    ],
    capturas: [cap("cliente-nuevo.jpg", "Cliente nuevo: con el CUIT y Traer de ARCA se completa solo.")],
  },

  // ------------------------------------------------------------- Artículos
  {
    id: "articulos-buscar",
    grupo: "Artículos",
    titulo: "Buscar un artículo y ver su stock y precio",
    resumen: "La ficha con el stock de cada depósito y las listas.",
    palabras: ["articulo", "articulos", "producto", "stock", "precio", "lista 1", "lista 2", "buscar", "codigo", "exportar"],
    permisos: ["productos"],
    pasos: [
      "Entrá a **Artículos**. En el buscador poné proveedor, marca, nombre, código o código de fabricante.",
      "Filtrá con **Proveedor**, **Marca** o **Rubro** y ordená con **Ordenar**.",
      "Tocá el lápiz para abrir la ficha: el stock de cada depósito, el costo, la Lista 1 y la Lista 2.",
      "**Exportar lo que ves**: **Excel** o **PDF** de lo que quedó filtrado.",
    ],
    capturas: [cap("articulos.jpg", "Artículos: el buscador, los filtros y Exportar lo que ves.")],
  },
  {
    id: "articulos-lista-precios",
    grupo: "Artículos",
    titulo: "Sacar una lista de precios en Excel o PDF",
    resumen: "Para mandar a un cliente, sin costos, o para uso interno con costo y markup.",
    palabras: ["lista de precios", "lista mayorista", "mayorista", "lista 1", "lista 2", "contado", "exportar", "excel", "pdf", "markup", "margen", "mandar precios"],
    permisos: ["productos"],
    pasos: [
      "En **Artículos**, tocá **Lista de precios**.",
      "Elegí **Para clientes** (no lleva costo, markup, margen, stock ni proveedor) o **Uso interno** (lleva todo).",
      "Elegí qué artículos van: por proveedor, marca, rubro o escribiendo el nombre o el código. Si antes tildaste algunos, van esos.",
      "Tildá los precios: Lista Mayorista, Lista 1, Lista 2 o Contado. El descuento de contado se puede cambiar.",
      "Tocá **Excel** o **PDF**. La que es para clientes puede llevar la fecha hasta la que valen los precios.",
    ],
    capturas: [],
  },
  {
    id: "articulos-revisar",
    grupo: "Artículos",
    titulo: "Revisar artículos con problemas",
    resumen: "Los que pierden plata, tienen las listas al revés o les falta algo.",
    palabras: ["revisar", "pierde plata", "margen bajo", "listas al reves", "le falta algo", "precio raro", "stock negativo", "errores"],
    permisos: ["productos"],
    pasos: [
      "En **Artículos**, arriba está **Revisar**.",
      "Cada tarjeta es un problema: Pierde plata, Margen bajo, Listas al revés, Le falta algo, Precio raro, No cierra con GBP, Combos y Stock negativo.",
      "Tocá una y abajo quedan solo esos artículos. Abrilos con el lápiz y corregilos.",
    ],
    capturas: [cap("articulos.jpg", "Arriba, Revisar: tocá una tarjeta para ver esos artículos.")],
  },
  {
    id: "articulo-cambiar",
    grupo: "Artículos",
    titulo: "Cambiar, crear o armar un combo",
    resumen: "Corregir un artículo, cargar uno nuevo o cambiar muchos a la vez.",
    palabras: ["editar articulo", "cambiar precio", "crear articulo", "nuevo articulo", "combo", "cambios masivos", "subir excel", "actualizar", "no tomo los cambios", "eliminar articulo", "lista mayorista", "markup mayorista", "markup lista 2", "subir lista 2"],
    permisos: ["productos"],
    pasos: [
      "Para cambiar uno: abrilo con el lápiz, cambiá lo que haga falta y **Guardar los cambios**.",
      "Para uno nuevo: **Crear uno**. Para varios que se venden juntos: **Armar un combo**.",
      "**Cambios masivos** cambia muchos a la vez; **Subir Excel** trae los cambios de una planilla. Hay que tocar **Aplicar** y esperar el **Listo**: una franja arriba dice cuánto va y podés seguir trabajando.",
      "En **Cambios masivos**, sin tildar nada ni filtrar, van todos los artículos. Tocás qué querés cambiar, ponés el % y abajo ves cómo queda cada uno antes de aplicar. En **Markups** están juntos la Lista 1 (% sobre el costo), la Lista 2 (% sobre la Lista 1) y la Lista Mayorista (% sobre el costo): la casilla que dejás vacía no se toca. Se puede deshacer desde **Cambios anteriores**.",
      "Del Excel solo se toma la columna que cambiaste. Si cambiás un descuento o la lista del proveedor, el markup queda igual y la Lista 1 y la 2 se recalculan.",
      "Si lo cambió otra persona, **Actualizar** (al lado de los filtros) trae los cambios sin recargar la página.",
      "**Eliminar el artículo** lo saca; se ven con **Ver los eliminados**.",
    ],
    ojo: [
      "Guardar cambios en artículos necesita el permiso Importar.",
      "Si arriba dice **Se está subiendo un Excel**, esperá a que esa persona termine, así no se pisa información.",
    ],
    capturas: [],
  },
  {
    id: "adjuntar-factura",
    grupo: "Artículos",
    titulo: "Cargar la factura de un proveedor (suma stock)",
    resumen: "Punto lee la factura y suma lo que llegó.",
    palabras: ["adjuntar", "factura de compra", "factura del proveedor", "sumar stock", "llego mercaderia", "ingreso", "compra", "ia"],
    permisos: ["productos"],
    pasos: [
      "En **Artículos**, **Adjuntar**. Subí la factura, o varias juntas: se cargan de a una. Si es una foto, **Leerlo con la IA**.",
      "Cada renglón dice si **Ya está**, **¿Es este?** (confirmá el artículo), **Nuevo** o **no va**.",
      "¿Dice **Nuevo** y ya lo tenés? **Ya lo tengo: asociarlo**, elegís el artículo y no se crea de nuevo.",
      "Revisá **Lo que vale para todos**.",
      "**Cargar los artículos**: suma el stock y avisa si cambió el precio.",
    ],
    ojo: [
      "La misma factura no se suma dos veces.",
      "Para guardar hace falta el permiso Importar.",
      "La nota de crédito de un proveedor no se carga por acá: sumaría stock.",
    ],
    capturas: [],
  },

  // ------------------------------------------------- Proveedores y compras
  {
    id: "proveedores",
    grupo: "Proveedores y compras",
    titulo: "Buscar o cargar un proveedor",
    resumen: "Con el CUIT, la razón social viene sola de ARCA.",
    palabras: ["proveedor", "proveedores", "nuevo proveedor", "alta proveedor", "cuit", "arca", "contacto", "whatsapp proveedor"],
    permisos: ["proveedores"],
    pasos: [
      "Entrá a **Proveedores**. En la lista buscás por razón social, **marca**, CUIT, localidad, teléfono o contacto. Con la marca aparece la razón social que la vende.",
      "**Nuevo proveedor**: poné el CUIT y **Traer de ARCA**. Completá el contacto, el WhatsApp y el mail.",
      "**Guardar el proveedor**.",
      "Para cambiar uno, **Editar** en su renglón. **Excel** y **PDF** bajan la lista.",
    ],
    capturas: [cap("proveedor-nuevo.jpg", "Proveedor nuevo: con el CUIT y Traer de ARCA.")],
  },
  {
    id: "pedidos-proveedor",
    grupo: "Proveedores y compras",
    titulo: "Hacer un pedido a un proveedor y recibirlo",
    resumen: "Armar la orden de compra, mandarla y anotar lo que llegó.",
    palabras: ["pedido", "pedir", "orden de compra", "oc", "comprar", "llego", "recibir", "mercaderia"],
    permisos: ["proveedores"],
    pasos: [
      "En **Proveedores**, en Pedidos a proveedores, **Nuevo pedido**. Elegí el proveedor y **Armar el pedido**.",
      "Sumá los artículos en **Sumá un artículo…** y **Guardar el pedido**: le da un número.",
      "Mandalo con **Imprimir**, **WhatsApp** o **Mail** y tocá **Marcar como enviado**.",
      "Cuando llega, poné en **Llegaron** cuántos vinieron (o **Llegó todo**) y tocá **Llegó la mercadería**.",
      "Si lo que falta no viene, **Cerrar (lo que falta no viene)**.",
    ],
    ojo: ["Recibir el pedido no suma el stock: el stock lo suma la factura, con Adjuntar en Artículos."],
    capturas: [cap("pedidos-proveedor.jpg", "Pedidos a proveedores: Nuevo pedido y Sacar faltantes.")],
  },
  {
    id: "faltantes",
    grupo: "Proveedores y compras",
    titulo: "Faltantes: qué hay que pedir",
    resumen: "Lo que quedó por debajo del mínimo, listo para sumar a los pedidos.",
    palabras: ["faltantes", "falta", "reponer", "minimo", "sin stock", "que pedir", "reporte de faltantes"],
    permisos: ["proveedores"],
    pasos: [
      "En **Proveedores**, en Pedidos a proveedores, **Sacar faltantes**.",
      "Sale **Faltantes para pedir**.",
      "Elegí lo que querés y **Sumar a los pedidos**.",
      "Lo que anotaron los vendedores con **Notas** también está en Proveedores.",
    ],
    capturas: [cap("pedidos-proveedor.jpg", "Sacar faltantes está arriba de los pedidos.")],
  },
  {
    id: "listas-proveedor",
    grupo: "Proveedores y compras",
    titulo: "Subir la lista de precios de un proveedor",
    resumen: "Actualizar los costos desde el Excel del proveedor.",
    palabras: ["lista de precios", "subir lista", "actualizar precios", "aumento", "excel proveedor", "costos", "cambiar precios"],
    permisos: ["importar", "listas"],
    pasos: [
      "En **Proveedores**, **Subir la lista** y elegí el archivo del proveedor.",
      "Indicá qué columna es cada cosa y revisá lo que cambia en cada solapa.",
      "**Aplicar** los cambios. Si algo salió mal, **Deshacer** en Últimas subidas.",
      "Para subir o bajar por porcentaje: solapa **Listas de precios**, **Cambiar precios** y **Ver qué pasa** antes de confirmar.",
    ],
    ojo: ["Nada se aplica hasta que lo confirmás."],
    capturas: [],
  },
  {
    id: "pagos",
    grupo: "Proveedores y compras",
    titulo: "Facturas y pagos a proveedores",
    resumen: "Cargar lo que hay que pagar y marcar lo pagado.",
    palabras: ["pagos", "pagar proveedor", "agenda de pagos", "vencimiento", "deuda proveedor", "factura de compra", "nota de crédito", "nota de débito", "nota de crédito proveedor", "restar nota de crédito"],
    permisos: ["pagos"],
    pasos: [
      "Para anotar una factura de compra: en **Proveedores**, **Editar** el proveedor, **Facturas y notas del proveedor** y **Cargar**.",
      "En la agenda de pagos, **Nuevo pago** y **Agendar**: queda con su fecha. En **Proveedores** están solo los pagos a proveedores; en **Gerencia**, **Cuentas y gastos**, están también los gastos.",
      "Si se paga con **eCheq** o **cheque**, elegilo en **Cómo se paga** y poné el **N°**. En cuotas hay un casillero para cada uno. Si todavía no lo tenés, se carga después con **Editar**.",
      "Si es un **gasto** (alquiler, luz, impuestos), se agenda desde **Gerencia**, **Cuentas y gastos**: en **Qué es** elegí Gasto del negocio y **A quién se paga** muestra la lista de los gastos, aparte de los proveedores. Si no está, escribilo y queda agregado.",
      "Si es la boleta de un **servicio** (luz, gas, agua, internet y teléfono) y trae **dos vencimientos**, elegí ese rubro y poné el segundo en **2º vencimiento**. Pasada la primera fecha no figura vencido: avisa cuántos días quedan hasta la segunda. Si se repite todos los meses, el del mes que viene ya sale con las dos. Si por pagar en la segunda cobran recargo, poné en **Monto pagado** lo que se pagó.",
      "Si es un gasto de **todos los meses que se paga por semana**: en **Se repite** elegí **Cada mes, por semana**, poné el total del mes y la fecha del primer pago. Se reparte solo en 4 o 5 pagos, según el mes, y abajo se ve cada fecha con su monto. Al pagar el último se agendan los del mes que viene.",
      "Si querés cambiar uno que va por semana, **Editar** deja elegir **Solo este pago** o **Este y los que siguen**.",
      "Si va en **cuotas**, **Editar** y **Eliminar** dejan elegir **Solo esta cuota** o **Esta y las que faltan**. Al editar se elige también qué pasa con las fechas (una por mes, por ejemplo) y abajo se ve cómo queda cada una antes de guardar. Lo ya pagado no se toca.",
      "Si el rubro de un gasto no está en la lista, Gerencia elige **+ Agregar un rubro…** y lo escribe: queda para la próxima.",
      "Para ver solo un tipo de pago, tocá el título de la columna: en **Forma** tildá **eCheq** y quedan solo esos, con su total. También se filtra por mes, a quién, quién paga, moneda y situación, y se ordena. El filtro queda escrito al lado del buscador: tocalo para sacarlo.",
      "Para bajar la agenda: **Excel** (se puede corregir y volver a subir con Subir Excel), **Calendario** (un Excel con una hoja por mes, cada pago en su día, y la solapa Total con la suma de todos los meses; lo que se repite va también en los 12 meses que siguen, en más claro y como «Previsto», con el último monto cargado) o **PDF**.",
      "Para adjuntar la factura a un pago: en ese renglón, **Facturas** y **Subir factura** (PDF o foto). Queda guardada en el proveedor y unida al pago.",
      "Si el proveedor mandó una **nota de crédito** (resta) o de **débito** (suma): en el renglón del pago, **NC / ND**. Poné el número y el total, o subí el PDF o la foto, mirá la cuenta y **Guardar**. El pago queda con lo que hay que pagar. Al agendar uno nuevo es igual, con **+ Nota de crédito o débito**.",
      "Si la factura tenía descuento **por pago en término**, la nota lleva el mismo; si no corresponde, destildalo.",
      "Si la nota de crédito llegó cuando la factura **ya estaba pagada**, cargala igual en **NC / ND**: queda a favor, y la agenda avisa en el próximo pago a ese proveedor.",
      "Si una nota de crédito se agendó como un pago, suma en vez de restar: en ese renglón tocá **Es una nota de crédito y está sumando: arreglar** y elegí de qué pago se resta.",
      "Si la deuda es en dólares, en **Moneda** elegí **Dólares** y poné el monto en dólares. Los totales de pesos y de dólares van aparte.",
      "Cuando lo pagás, **Pagar** y **Marcar pagado**.",
      "Al pagar una deuda en dólares, en **Se paga con** elegí **Pesos, al dólar del día** (viene puesto el Banco Nación venta; se puede tocar **Blue** o escribir otro) o **Dólares**. Con pesos, de la cuenta salen esos pesos. Con dólares queda pagado y no se descuenta de ninguna cuenta, porque son en pesos.",
      "Si la boleta vino con otro valor (la luz, el gas), poné en **Monto pagado** lo que se pagó: queda ese valor y no queda un resto pendiente.",
      "Si el gasto ya está pagado y el monto quedó mal: arriba de la agenda elegí **Lo pagado**, tocá **Corregir monto** y poné el valor exacto. También se corrige en la cuenta. Un pago a proveedor se corrige con **Deshacer**.",
    ],
    ojo: [
      "La agenda muestra solo lo de la sucursal elegida arriba. Para ver lo de otra, cambiá la sucursal.",
      "Lo vencido y lo que vence en esa sucursal aparece como aviso arriba de todo. Lo de las otras se ve al cambiar de sucursal.",
      "Esto no mueve stock.",
      "Cada nota va con los pagos del mismo proveedor, la misma moneda y la misma razón social. Para cambiar el monto de un pago que tiene notas, sacalas primero con **NC / ND**.",
    ],
    capturas: [],
  },

  // ----------------------------------------------------------------- Scrap
  {
    id: "scrap-pasar",
    grupo: "Scrap",
    titulo: "Pasar un artículo a scrap (roto o fallado)",
    resumen: "Lo que no se puede vender y va a volver al proveedor.",
    palabras: ["scrap", "roto", "fallado", "falla", "defecto", "rotura", "no se puede vender", "devolucion proveedor"],
    permisos: ["productos", "caja", "scrap"],
    pasos: [
      "En **Comprobantes**, elegí **Scrap** (si tenés la solapa **Scrap**, también desde ahí).",
      "Buscá el **Artículo** y elegí el **Depósito**, la **Cantidad**, el **Proveedor** (o A definir) y el **Motivo**.",
      "**Pasar a scrap**.",
    ],
    ojo: [
      "Sale del stock para vender, pero sigue en el total hasta que se devuelve al proveedor.",
      "Si lo pasaste por error: en Proveedores, tarjeta Scrap, **Sacar de scrap**.",
      "Si se cargó el artículo equivocado: en esa misma tarjeta, **Cambiar** y elegí el correcto (solo Gerencia).",
      "Si la unidad rota está pero el sistema dice que no hay stock: Gerencia tilda **La unidad rota está**. Se suma al stock y queda en scrap, no para vender.",
      "Mientras quede algo en scrap, Gerencia ve el aviso arriba todos los días.",
    ],
    capturas: [cap("scrap-pasar.jpg", "Comprobantes → Scrap: el artículo, el depósito y el motivo.")],
  },
  {
    id: "scrap-devolver",
    grupo: "Scrap",
    titulo: "Devolver el scrap al proveedor (remito)",
    resumen: "Armar el remito de devolución para que el proveedor lo retire.",
    palabras: ["devolver scrap", "remito de devolucion", "devolucion", "retira el proveedor", "armar remito"],
    permisos: ["proveedores", "scrap"],
    pasos: [
      "En **Proveedores**, en la tarjeta **Scrap** (o en la solapa **Scrap**, si tenés esa), elegí el proveedor.",
      "Si dice Proveedor a definir, **Cambiar** y elegilo.",
      "Tildá lo que se devuelve y **Armar remito**.",
      "Elegí **Sale a nombre de** (la razón social que le compró: la nota de crédito tiene que venir a ese CUIT), una nota si querés, y **Armar el remito**. Se baja el PDF.",
    ],
    ojo: [
      "En este paso esas unidades salen del stock.",
      "**Anular** el remito las vuelve a scrap y al stock: lo hace el que tiene Proveedores.",
    ],
    capturas: [
      cap("scrap.jpg", "Proveedores → Scrap: lo que está para devolver, por proveedor."),
      cap("scrap-remito.jpg", "El remito de devolución: a nombre de qué razón social sale."),
    ],
  },
  {
    id: "scrap-nota-credito",
    grupo: "Scrap",
    titulo: "Cuando el proveedor manda la nota de crédito",
    resumen: "Anotarla para cerrar el remito de devolución.",
    palabras: ["nota de credito proveedor", "nc proveedor", "remito esperando", "cerrar devolucion", "scrap resuelto"],
    permisos: ["proveedores"],
    pasos: [
      "En **Proveedores**, tarjeta **Scrap**, mirá **Remitos esperando nota de crédito**.",
      "Tocá **Nota de crédito** en ese remito.",
      "**Mandó la nota de crédito**: poné el número, la fecha y el importe. O **Se resolvió sin nota de crédito** y contá cómo.",
      "**Guardar**.",
    ],
    ojo: [
      "No se adjunta ningún archivo y no mueve stock: ya salió con el remito.",
      "No la cargues por Adjuntar en Artículos: sumaría stock.",
      "Esto cierra el remito, pero no resta del pago. Para que reste, cargala también en la agenda de pagos, con **NC / ND** en el pago de ese proveedor.",
    ],
    capturas: [cap("scrap.jpg", "Abajo de la tarjeta Scrap están los remitos esperando nota de crédito.")],
  },

  // -------------------------------------------------------------- Reportes
  {
    id: "reportes",
    grupo: "Reportes",
    titulo: "Dónde está cada reporte",
    resumen: "Ventas, caja, faltantes, proveedores, artículos, clientes y lo del contador.",
    palabras: ["reportes", "reporte", "informe", "ventas", "listado", "exportar", "excel", "pdf", "estadisticas", "faltantes", "resumen"],
    permisos: [],
    pasos: [
      "Ventas del día por sucursal: **Gerencia**, solapa **Resumen** (la sucursal se elige arriba).",
      "Ganancia de lo vendido hoy: **Gerencia**, solapa **Rentabilidad**.",
      "Ventas de otros días, una por una y con su PDF: **Comprobantes**, eligiendo el período (hasta el último año).",
      "Archivos para el contador (todas las ventas, Libro IVA Ventas, notas de crédito, detalle por artículo): **Gerencia**, solapa **Contable**.",
      "Gastos y cuentas del mes o entre fechas: **Gerencia**, solapa **Cuentas y gastos**.",
      "La caja del día: **Caja**.",
      "Faltantes: **Proveedores**, **Sacar faltantes**.",
      "Proveedores, artículos y clientes: en cada pantalla, **Excel** o **PDF** (en Artículos, **Exportar lo que ves**).",
    ],
    ojo: ["Ves los que tu usuario tiene habilitados."],
    capturas: [cap("contador.jpg", "Gerencia → Contable: los archivos para el contador.")],
  },
  {
    id: "contador",
    grupo: "Reportes",
    titulo: "Bajar los archivos para el contador",
    resumen: "Libro IVA Ventas, notas de crédito y el detalle, como archivo.",
    palabras: ["contador", "libro iva", "iva ventas", "contable", "csv", "archivo", "auditoria"],
    permisos: ["contable"],
    pasos: [
      "**Gerencia**, solapa **Contable**. Elegí la razón social arriba.",
      "En **Para el contador**, tocá el que necesitás: Todas las ventas, Libro IVA Ventas, Notas de crédito o Detalle por artículo.",
      "Se baja un CSV con punto y coma, que abre el Excel. Adjuntalo al mail.",
    ],
    ojo: ["Todas las ventas es el archivo de la casa; al contador va el Libro IVA Ventas."],
    capturas: [cap("contador.jpg", "Para el contador: un archivo por cada cosa.")],
  },
  {
    id: "descuentos-banco",
    grupo: "Venta y caja",
    titulo: "Impuestos y retenciones del banco",
    resumen: "Anotar lo que el banco descuenta, para que Punto diga lo mismo que el extracto.",
    palabras: ["banco", "impuesto al cheque", "retencion", "retenciones", "sircreb", "comision", "ingresos brutos", "iibb", "debito", "extracto", "emparejar", "mercado pago", "cheque", "captura", "foto", "masivo", "fecha"],
    permisos: ["cuentas"],
    pasos: [
      "Entrá a **Caja** y tocá el banco (o Mercado Pago). Después, **Impuestos y retenciones**.",
      "**Leer la captura o el extracto**: elegí una o varias capturas de la lista de movimientos del banco (o el PDF). Punto encuentra todos los impuestos, retenciones y comisiones, cada uno con su día.",
      "Revisá la lista: destildá lo que no va. Lo que ya estaba anotado o se repite en otra captura viene sin tildar.",
      "Si preferís a mano, poné el día del débito y copiá cada monto. Los que no te cobraron quedan vacíos.",
      "En **Cuánto dice el banco** poné el saldo del extracto: te muestra si ya coincide o cuánto falta.",
      "**Guardar**. Quedan como gastos de esa cuenta, uno por día y por tipo, y baja el saldo.",
    ],
    ojo: [
      "Lo de antes del día en que arrancó la cuenta en Punto queda como gasto de su día y no baja el saldo. Si el saldo de arranque no lo tenía descontado, poné **Cuánto dice el banco** y Punto ofrece corregirlo para que quede igual.",
      "No hace falta abrir el detalle de cada movimiento en la app del banco: alcanza con la lista.",
      "También está en **Gerencia**, **Cuentas y gastos**, con el botón **Impuestos** de cada cuenta.",
      "Si queda una diferencia que no sabés de qué es, **Emparejar**, en esa misma pantalla, anota un ajuste por lo que falta.",
      "Si te equivocaste, anulá ese movimiento en la lista y cargalo de nuevo.",
    ],
    capturas: [],
  },
  {
    id: "transparencia-fiscal",
    grupo: "Reportes",
    titulo: "La Ley 27.743 en la Factura B",
    resumen: "El recuadro con el IVA contenido, y la alícuota de Ingresos Brutos de CABA.",
    palabras: ["transparencia fiscal", "27.743", "iva contenido", "ingresos brutos", "iibb", "alicuota", "caba", "agip"],
    permisos: ["cuentas"],
    pasos: [
      "La **Factura B** lleva sola, abajo a la izquierda, el recuadro **Régimen de Transparencia Fiscal al Consumidor** con el IVA contenido. No hay que hacer nada.",
      "Para las de Buenos Aires, la Ciudad pide además la **alícuota de Ingresos Brutos** desde el 1/1/2027: pedísela al contador.",
      "En **Gerencia**, solapa **Contable**, **Ingresos Brutos de CABA en la Factura B**: elegí la razón social, poné la alícuota, desde qué fecha y si es Convenio Multilateral. **Guardar la alícuota**.",
      "Si cambia, cargá la nueva con su fecha: las facturas de antes conservan la que tenían.",
    ],
    ojo: ["Sin alícuota cargada, no se imprime nada de Ingresos Brutos.", "Traslasierra no la lleva: es de la Ciudad."],
    capturas: [],
  },

  // -------------------------------------------------------------- Usuarios
  {
    id: "usuarios",
    grupo: "Usuarios",
    titulo: "Crear un usuario y darle permisos",
    resumen: "Quién entra, a qué sucursal y qué puede tocar.",
    palabras: ["usuario", "usuarios", "permisos", "perfil", "contraseña", "empleado", "nuevo usuario", "acceso"],
    permisos: ["gerencia"],
    pasos: [
      "Arriba a la derecha, al lado de **Salir**, tocá **Usuarios**.",
      "En **Nuevo usuario**: nombre, usuario, una contraseña provisoria, las sucursales y el perfil. **Crear usuario**.",
      "La persona entra con esa contraseña y elige la suya.",
      "Para cambiar lo que ve alguien: en su tarjeta, cambiá el perfil o los tildes y **Guardar**.",
      "El **Fichero de empleados** se da aparte, en la misma tarjeta: No, Encargado (la gente de sus sucursales; sin ninguna elegida, las tres) o Gerencia.",
    ],
    ojo: [
      "Lo ve solo quien administra usuarios.",
      "Sin ninguna sucursal tildada, puede usar cualquiera.",
      "Para que alguien vea solo el Scrap: tildá **Scrap** y destildá **Proveedores**. Le aparece la solapa Scrap y nada más de Proveedores.",
    ],
    capturas: [cap("usuarios.jpg", "Usuarios: Nuevo usuario y Ver el sistema como otro.")],
  },
  {
    id: "ver-como",
    grupo: "Usuarios",
    titulo: "Ver Punto como lo ve otro",
    resumen: "Revisar qué le aparece a un perfil antes de dárselo.",
    palabras: ["ver como", "ver el sistema como otro", "probar perfil", "que ve", "permisos"],
    permisos: ["gerencia"],
    pasos: [
      "En Usuarios, **Ver el sistema como otro**: elegí el perfil o la persona y la sucursal.",
      "**Ver así**: Punto se abre como lo vería esa persona.",
      "Para volver, **Volver a mi usuario**, en la franja de arriba.",
    ],
    ojo: ["Es de verdad: lo que hagas queda a tu nombre."],
    capturas: [cap("usuarios.jpg", "Arriba, Ver el sistema como otro.")],
  },
  {
    id: "pin-gerencia",
    grupo: "Usuarios",
    titulo: "El PIN para entrar a Gerencia",
    resumen: "Que no alcance con encontrar la compu abierta con el usuario de un dueño.",
    palabras: ["pin", "codigo", "codigo de acceso", "clave de gerencia", "bloquear gerencia", "intentaron entrar", "olvide el pin", "cambiar pin"],
    permisos: ["gerencia"],
    pasos: [
      "En **Usuarios**, en la tarjeta de quien lo usa, tocá **Poner PIN de Gerencia**. Lo pone otro de los dueños, no uno mismo.",
      "Escribí los 4 números dos veces y **Guardar PIN**.",
      "Desde ahí, cada vez que esa persona toque **Gerencia** o **Usuarios**, Punto se lo pide, en cualquier sucursal.",
      "Si se olvida, se pone otro desde el mismo lugar con **Cambiar el PIN de Gerencia**. Para sacarlo, **Sacarle el PIN**.",
    ],
    ojo: [
      "Al salir de Gerencia se cierra. También se cierra sola a los 5 minutos sin tocar nada, y al recargar la página.",
      "A los 5 PIN equivocados queda cerrada 15 minutos. Un PIN nuevo la libera.",
      "Si alguien pone un PIN equivocado, o abre la ventana y la cierra sin ponerlo, a Damián le aparece una franja roja arriba en Punto. El PIN equivocado también le llega al celular, si tiene prendidos los avisos.",
      "Sin el PIN, vender, cobrar, la caja y los proveedores andan igual. Los gastos y los sueldos se ven recién al ponerlo.",
    ],
    capturas: [],
  },

  // ----------------------------------------------------------- Empleados
  // Dos temas: lo que el encargado no ve, tampoco se le nombra.
  {
    id: "empleados",
    grupo: "Empleados",
    titulo: "El fichero de empleados",
    resumen: "Anotar faltas, llegadas tarde y salidas, y ver los cumpleaños.",
    palabras: ["empleados", "personal", "falta", "faltas", "anotar falta", "llegada tarde", "salida medica", "acto de colegio", "pidio salir", "salir antes", "permiso para salir", "cumpleaños", "vacaciones", "horario", "ficha"],
    permisos: [],
    empleados: "todos",
    pasos: [
      "Está en **Gerencia**, en la solapa **Empleados**.",
      "Para anotar algo, **Anotar** al lado del nombre: elegí qué pasó (falta, llegó tarde, se fue antes…), el día y **Guardar**.",
      "Si pidió salir, está en **Pidió salir**: salida médica, cumpleaños, acto de colegio u otra. Puede ser por unas horas o el día entero.",
      "Tocando el nombre se abre su ficha, con el horario, los mismos botones para anotar y lo anotado en el año.",
      "Si algo se cargó mal, **Anular** y por qué: deja de contar, pero queda tachado.",
    ],
    ojo: [
      "Con el horario cargado, Punto calcula solo los minutos de una llegada tarde.",
      "El día antes y el mismo día de un cumpleaños aparece un aviso arriba. También puede llegar a la mañana a la compu o al celular: tocá la campanita en cada aparato donde lo quieras.",
      "Las fichas y las vacaciones las carga Gerencia. El encargado anota a la gente de sus sucursales, no en su propia ficha, y anula lo que anotó él.",
    ],
    capturas: [],
  },
  {
    id: "empleados-gerencia",
    grupo: "Empleados",
    titulo: "Empleados: lo que carga Gerencia",
    resumen: "Las fichas, las vacaciones, las sanciones y quién ve cada cosa.",
    palabras: ["empleado nuevo", "ficha", "alta", "baja", "sueldo", "vacaciones", "sancion", "apercibimiento", "suspension", "certificado", "horario", "encargado", "dos sucursales"],
    permisos: [],
    empleados: "gerencia",
    pasos: [
      "En **Gerencia**, **Empleados**, tocá **Nueva ficha**: alcanza con el nombre y la sucursal, que puede ser más de una. El horario, el cumpleaños, los días de vacaciones y el sueldo son opcionales.",
      "Las vacaciones y las sanciones tienen su botón en la ficha de cada uno, en **Lo carga Gerencia**. También están en **Anotar**, en la lista.",
      "El certificado de una salida médica se suma al anotarla, o después con **Adjuntar**.",
      "Cuando alguien se va, en su ficha, **Dar de baja**. No se borra nada y se puede reincorporar.",
    ],
    ojo: [
      "El encargado ve a la gente de sus sucursales y anota faltas, tardanzas y salidas. Las sanciones no le aparecen, y tampoco el motivo ni el certificado de una salida médica, el sueldo ni los datos personales.",
      "Si alguien tiene más de una sucursal, lo ve el encargado de cada una de ellas.",
      "Al que es encargado conviene unirle su usuario en la ficha: así no puede anotar en la propia.",
      "El sueldo de la ficha es un dato: Punto no calcula nada con él. Los que se pagan van en Cuentas y gastos, Sueldos.",
      "Quién entra se elige en Usuarios, en **Fichero de empleados**.",
    ],
    capturas: [],
  },
  {
    id: "sueldos",
    grupo: "Empleados",
    titulo: "Pagar los sueldos",
    resumen: "Quién cobra, cuánto, cuándo toca y qué falta pagar.",
    palabras: ["sueldo", "sueldos", "sabado", "semana", "jornal", "quincena", "recibo de sueldo", "pagar empleados", "aumento", "imprimir sueldo", "comprobante de sueldo", "adelanto", "adelantos", "anticipo"],
    permisos: ["cuentas"],
    pasos: [
      "En **Gerencia**, **Cuentas y gastos**, los **Sueldos** son una parte de la agenda de pagos. Muestra los de la sucursal elegida arriba.",
      "La primera vez: **Personas y montos**, elegí el nombre de la lista (o escribilo), si cobra por semana o por mes, cuánto y desde cuándo, y **Agregar**. En una misma sucursal puede haber de las dos formas.",
      "Por semana: se paga todos los sábados, 4 o 5 según el mes. Por mes: con recibo, para pagar del 1 al 10.",
      "Para pagar: **Pagar** en el renglón de la agenda, o **Ver el mes** y **Pagar** abajo de ese sábado o de ese mes. Destildá al que no, corregí el monto si esta vez cobra distinto, elegí de dónde sale la plata y confirmá.",
      "Para saber si una semana ya se pagó: en la agenda queda en verde y dice **Pagado** con la fecha. En **Ver el mes** se ve persona por persona.",
      "En **Ver el mes**, tocando el monto de una persona se paga sola, se cambia ese monto, se marca que esa semana no se le paga o, si ya está pagado, se deshace.",
      "Para imprimir lo que se pagó, ahora o más adelante: en **Ver el mes**, **Imprimir** debajo de esa fecha. Sale un comprobante por persona, para firmar y cortar. Tocando el monto pagado de una persona se imprime solo el suyo.",
      "Si alguien pide un adelanto: en **Caja**, **Anotar movimiento**, **Retiro**, y en el detalle «Adelanto» y su nombre. Punto lo resta solo del próximo sueldo: el aviso del día de pago, la agenda y **Ver el mes** ya muestran lo que se le da. Al tocar **Pagar**, arriba dice quién sacó un adelanto, cuándo y cuánto se le da. Si no se lo tenés que descontar ahora, destildalo: queda para el próximo.",
      "El recibo de sueldo se adjunta al pagar o después, tocando el monto ya pagado.",
    ],
    ojo: [
      "Avisa solo: a los que cobran por semana, el viernes y el sábado; a los que cobran por mes, del 1 al 10. En la agenda sale un renglón por día de pago, con el total.",
      "Para pasar a alguien de una forma a la otra: **Sacar**, y agregarlo de nuevo con la otra.",
      "Un aumento se pone en **Personas y montos**: vale desde el próximo pago. Lo que ya se pagó no cambia.",
      "Al pagar queda como gasto de Sueldos en la cuenta elegida.",
      "Un adelanto ya descontado pasa de retiro a gasto de Sueldos: así en los gastos queda el sueldo entero. Para anularlo, primero deshacé el pago de ese sueldo.",
    ],
    capturas: [],
  },

  // ----------------------------------------------- Tienda web y simulador
  {
    id: "web",
    grupo: "Tienda web y simulador",
    titulo: "El panel de la tienda web",
    resumen: "Los pedidos y productos de la tienda online, sin salir de Punto.",
    palabras: ["web", "tienda", "tienda online", "pedidos web", "panel", "pagina"],
    permisos: ["web"],
    pasos: [
      "En **Web** está el panel de la tienda online, con tu usuario: pedidos, productos, precios y lo demás.",
      "Lo que cambies ahí cambia en la tienda. **Abrirlo en otra pestaña** lo muestra más grande.",
      "Cuando Mercado Pago aprueba el pago, la venta entra sola en **CONESA SRL** (tarda hasta 2 minutos): suma en la cuenta de Mercado Pago y en Rentabilidad, y baja el stock de Buenos Aires. En **Comprobantes** figura como **Venta web** con el número del pedido.",
    ],
    ojo: [
      "La comisión de Mercado Pago se anota sola, aparte, como un gasto de esa cuenta: no la cargues a mano.",
      "Si el pedido se cancela o Mercado Pago devuelve el pago, la venta, el stock y la comisión se deshacen solos. Si en el pedido se cambia un artículo, cambia también la venta.",
      "La factura se sigue haciendo desde el pedido: acá no se factura.",
      "Entran las que se pagan por Mercado Pago desde el 29/12/2026. Los pedidos 1, 3 y 4, de antes, figuran con el día en que se pagaron y no movieron el saldo ni el stock. Las que se coordinan por WhatsApp o transferencia no entran solas.",
    ],
    capturas: [],
  },
  {
    id: "simulador",
    grupo: "Tienda web y simulador",
    titulo: "Simulador de costo",
    resumen: "Calcular el precio desde el costo del proveedor y sus descuentos.",
    palabras: ["simulador", "calcular precio", "costo", "descuentos", "cuanto cobrar"],
    permisos: ["simulador"],
    pasos: [
      "En **Simulador**, poné el costo del proveedor y sus descuentos: te calcula el precio.",
      "También lee Excel, PDF y fotos.",
      "No cambia nada en Punto: es para calcular.",
    ],
    capturas: [],
  },
];

// Leer los renglones de una foto o un PDF escaneado, con IA (Google Gemini).
//
// Para qué: la lista del proveedor llega por WhatsApp como foto del
// presupuesto, no como Excel. Del Excel, del CSV y del PDF con texto los
// renglones salen en la misma página, sin servidor y sin costo. De una foto
// no: una foto son píxeles, y hay que leerla.
//
// Se usa la API REST directa, igual que en gemini.ts: no agrega ninguna
// dependencia al proyecto.
//
// La regla de oro acá es NO INVENTAR. Si un renglón no se lee, se omite; si
// no se lee ningún renglón, se devuelve vacío y la pantalla lo dice. Un
// renglón inventado en una lista de precios termina en un artículo con el
// precio mal, y eso es peor que no tener nada.

import { facturaDeIA, type FacturaIA } from "./punto-factura-ia";
import { modelosDeRepuesto, ordenDeModelos, pideOtroModelo, topeDeIntento } from "./gemini-repuesto";

const MODEL = process.env.GEMINI_MODEL_VISION ||
  process.env.GEMINI_MODEL ||
  "gemini-3.5-flash";

export type Leido = {
  ok?: true;
  /** Primera fila = encabezados. Después, un arreglo por renglón. */
  filas?: string[][];
  /** V.0.12.55: de una factura, el número, los CUIT y los descuentos de
   *  toda la factura (ya revisados: ver punto-factura-ia.ts). */
  factura?: FacturaIA;
  error?: string;
};

const INSTRUCCIONES = `Sos el que carga artículos en el sistema de una casa de sanitarios en Argentina.

En la imagen hay una lista de precios, un presupuesto, una factura o un remito. Sacá de ahí los renglones de artículos, nada más.

Devolvé SOLO un JSON con esta forma, sin texto alrededor y sin markdown:

{"columnas":["codigo","descripcion","cantidad","precio"],"filas":[["AB-12","INODORO LARGO BLANCO","2","118450.00"]],"factura":{"clase":"factura","numero":"0004-00001234","tipo":"A","fecha":"2026-12-05","vence":"2026-12-20","neto":"100000.00","iva":"21000.00","total":"121000.00","dto_pago":"","cuit_emisor":"30-12345678-9","cuit_cliente":"20-12345678-9","descuentos":[{"detalle":"Descuento del 10% por pago contado","porcentaje":"10"}]}}

Reglas, y son estrictas:
- Un elemento de "filas" por cada renglón de artículo que se lea en la imagen. Ni uno más.
- PROHIBIDO inventar. Si un renglón está borroso o cortado y no lo podés leer con seguridad, no lo pongas.
- Si un dato de un renglón no está (no hay código, no hay cantidad), dejá la celda en "".
- Si el artículo no tiene código y su nombre está en una columna "Producto", el nombre va en "descripcion" y "codigo" queda en "".
- Los precios, tal como están en el papel: el número solo, sin el signo $ y sin separador de miles. Si el papel dice 1.234,56 poné 1234.56. El precio es el de UNA unidad, sin IVA si el papel lo separa.
- Si la lista trae más de un precio por renglón (por ejemplo lista y con descuento), agregá la columna que haga falta a "columnas" y ponela en todas las filas.
- NO incluyas los totales, el subtotal, el IVA, los datos del cliente, ni los encabezados del papel como si fueran artículos.
- Los renglones de descuento o recargo que valen para toda la factura (por ejemplo "DESCUENTO F. Descuento del 10% por Condición de Pago Contado Efectivo", "Bonificación 3% retiro de fábrica", casi siempre con el importe en negativo) NO son artículos: no van en "filas". Van en "factura.descuentos", cada uno con su texto en "detalle" y el porcentaje en "porcentaje" (el número solo).
- "factura" va solo si es una factura, un remito o una nota: "numero" es el número del comprobante (punto de venta y número, por ejemplo 0004-00009427), "cuit_emisor" el CUIT de quien la hizo (el del membrete) y "cuit_cliente" el CUIT del cliente a quien está hecha. Lo que no esté o no se lea bien, no lo pongas. Si es una lista de precios o un presupuesto sin esos datos, no pongas "factura". "clase" es qué comprobante es: "factura", "nota de crédito" (también los códigos 003, 008, 013 y 053 de ARCA), "nota de débito" (002, 007, 012 y 052) o "remito". También, si están: "tipo" es la letra del comprobante (A, B, C, M, E o X); "fecha" la de emisión y "vence" la del vencimiento del pago, las dos como AAAA-MM-DD; "neto" el importe neto gravado, "iva" la suma de todos los IVA y "total" el total de la factura, el número solo con punto para los decimales; "dto_pago" el porcentaje de descuento que la factura ofrece por pagar antes de una fecha y que NO está restado en el total (si ya está restado, va en "descuentos" y "dto_pago" queda en "").
- Si en la imagen no hay ninguna lista de artículos, devolvé {"columnas":[],"filas":[]}.`;

/** Para el simulador de costo (src/app/simulador-de-costo): copiar la tabla
 *  TAL CUAL, con los titulos del papel. Ahi se elige despues de que columna
 *  sale el precio (una lista Piazza trae "Precio de lista" y "Costo Unitario
 *  SIN IVA"), asi que no sirve juntar todo en "precio". La regla de no
 *  inventar es la misma. */
const INSTRUCCIONES_TABLA = `Sos el que carga listas de precios de proveedores en una casa de sanitarios y grifería en Argentina.

En el archivo hay una lista de precios, un presupuesto o una factura de un proveedor. Copiá la tabla de artículos tal cual está.

Devolvé SOLO un JSON con esta forma, sin texto alrededor y sin markdown:

{"columnas":["Artículo","Descripción","Cantidad","Precio de lista"],"filas":[["B0100","AMALFI INODORO LARGO","6","567356.38"]]}

Reglas, y son estrictas:
- "columnas": los títulos de las columnas como están escritos en el papel, en el mismo orden. Si una columna no tiene título, poné uno corto que diga qué es.
- Un elemento de "filas" por cada renglón de artículo, con una celda por columna, en el mismo orden. Ni un renglón más.
- PROHIBIDO inventar. Si un renglón está borroso o cortado y no lo podés leer con seguridad, no lo pongas.
- Si una celda está vacía en el papel, dejala en "".
- Los importes: el número solo, sin el signo $ y sin separador de miles, con punto para los decimales. Si el papel dice 1.234,56 poné 1234.56.
- Los códigos de artículo, tal cual: no les saques ceros ni letras.
- NO incluyas los totales, el subtotal general, el IVA, el final, los datos del cliente ni los títulos del papel como si fueran artículos.
- Si hay varias hojas, todos los renglones juntos y en orden.
- Si no hay ninguna lista de artículos, devolvé {"columnas":[],"filas":[]}.`;

/** V.0.12.83: Punto → Lista de precios del proveedor, cuando el PDF no se
 *  puede leer de otra forma. Hay listas sin códigos y en grilla (ROTAR:
 *  capacidad por renglón y bicapa / tricapa / cuatricapa por columna, en
 *  varias tablas por hoja). Para cruzarlas por la descripción, cada precio
 *  tiene que salir en su propio renglón con la tabla, la columna y la medida
 *  escritas. La regla de no inventar es la misma. */
const INSTRUCCIONES_LISTA = `Sos el que carga listas de precios de proveedores en una casa de sanitarios en Argentina.

En el archivo hay una lista de precios de un proveedor. Puede venir con códigos o sin códigos, y puede venir en varias tablas por hoja, a veces en grilla: la medida o capacidad en los renglones y las variantes (por ejemplo BICAPA, TRICAPA, CUATRICAPA) en las columnas.

Devolvé SOLO un JSON con esta forma, sin texto alrededor y sin markdown:

{"columnas":["Código","Descripción","Precio"],"filas":[["","TANQUES VERTICALES BICAPA 550 LTS","61775"],["AB-12","INODORO LARGO BLANCO","118450.00"]]}

Reglas, y son estrictas:
- Un renglón por cada PRECIO que haya en la lista. Si una grilla tiene 3 columnas de precio, cada renglón de la grilla da 3 renglones.
- "Descripción": el título de la tabla, la variante (el título de la columna del precio, si la grilla tiene varias) y la medida o capacidad del renglón, en ese orden y como están escritos. Por ejemplo "TANQUES VERTICALES TRICAPA 1100 LTS", "CAMARAS SEPTICAS C/TAPA ROSCA 500 LTS", "BIODIGESTORES 800 LTS". Si el renglón ya trae un nombre ("Tapa plástica para tanque"), ese nombre.
- Las medidas y capacidades sin separador de miles: 1100, no 1.100.
- "Código": el del renglón si la lista lo trae; si no, "".
- "Precio": el número solo, sin el signo $ y sin separador de miles, con punto para los decimales. Si el papel dice 1.234,56 poné 1234.56.
- Una celda de precio vacía en el papel no es un renglón: no la pongas.
- PROHIBIDO inventar. Si un precio está borroso o cortado y no lo podés leer con seguridad, no lo pongas.
- NO incluyas totales, notas al pie, datos de contacto ni títulos sueltos como si fueran artículos.
- Si hay varias hojas, todos los renglones juntos y en orden.
- Si no hay ninguna lista de precios, devolvé {"columnas":[],"filas":[]}.`;

/** Lo que vuelve de Google, antes de creerle nada. */
type Crudo = { columnas?: unknown; filas?: unknown; factura?: unknown };

/** Deja pasar sólo lo que tiene forma de tabla de texto. */
function limpiar(c: Crudo): string[][] {
  const filas = Array.isArray(c.filas) ? c.filas : [];
  const buenas: string[][] = [];
  for (const f of filas) {
    if (!Array.isArray(f)) continue;
    const celdas = f.map((x) =>
      x === null || x === undefined ? "" : String(x).trim(),
    );
    // Un renglón sin nada escrito no es un renglón.
    if (celdas.some((x) => x !== "")) buenas.push(celdas);
  }
  if (!buenas.length) return [];

  const cols = Array.isArray(c.columnas)
    ? c.columnas.map((x) => String(x ?? "").trim())
    : [];
  const ancho = Math.max(cols.length, ...buenas.map((f) => f.length));

  // Todas las filas con el mismo ancho, para que la pantalla pueda armar la
  // tabla sin agujeros.
  const parejas = buenas.map((f) => {
    const g = f.slice(0, ancho);
    while (g.length < ancho) g.push("");
    return g;
  });

  const cab = cols.length
    ? cols.slice(0, ancho)
    : ["Código", "Descripción", "Cantidad", "Precio"].slice(0, ancho);
  while (cab.length < ancho) cab.push("Columna " + (cab.length + 1));

  return [cab, ...parejas];
}

/** Saca el JSON de la respuesta, aunque venga envuelto en ```json. */
function sacarJson(texto: string): Crudo | null {
  const limpio = texto.replace(/^```(?:json)?/i, "").replace(/```\s*$/, "").trim();
  const desde = limpio.indexOf("{");
  const hasta = limpio.lastIndexOf("}");
  if (desde < 0 || hasta <= desde) return null;
  try {
    return JSON.parse(limpio.slice(desde, hasta + 1)) as Crudo;
  } catch {
    return null;
  }
}

/** Lo que se usa de lo que contesta Google. */
type Contestado = { error?: { message?: string }; candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[] } | null;

/** El texto que contestó, junto. */
const textoContestado = (data: Contestado): string =>
  (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("").trim();

type Vuelta = { r: { ok: boolean; status: number }; data: Contestado };

/** V.0.12.198: los modelos que se quedaron mudos, y cuándo. */
const colgados = new Map<string, number>();

type Parte = { inline_data: { mime_type: string; data: string } } | { text: string };

/** V.0.12.63: los modelos que tiene Google, para elegir uno de repuesto. Se
 *  piden una vez cada 6 horas; si Google no contesta, lista vacía (y queda el
 *  error del modelo principal). */
let modelosGuardados: { lista: unknown; cuando: number } | null = null;
async function listaDeModelos(key: string): Promise<unknown> {
  if (modelosGuardados && Date.now() - modelosGuardados.cuando < 6 * 60 * 60 * 1000) return modelosGuardados.lista;
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
      headers: { "x-goog-api-key": key },
      signal: AbortSignal.timeout(5_000),
    });
    if (!r.ok) return [];
    const lista = ((await r.json()) as { models?: unknown })?.models ?? [];
    modelosGuardados = { lista, cuando: Date.now() };
    return lista;
  } catch {
    return [];
  }
}

/** V.0.12.62: la llamada a Gemini, con los topes de tiempo, los reintentos y
 *  los mensajes de error. La usan la lectura de renglones (leerComprobante) y
 *  la del comprobante de un gasto (leerPagoConIA). Devuelve el texto que
 *  contestó, o el error ya explicado. */
async function pedirAGemini(
  key: string,
  partes: Parte[],
  op: {
    limiteTotal: number;
    limiteIntento: number;
    maxTokens: number;
    /** Qué hacer si Google no devuelve nada. */
    sinRespuesta: string;
    /** Qué hacer si Google tarda demasiado. */
    tardo: string;
  },
): Promise<{ texto: string } | { error: string }> {
  // Cuanto se espera, como mucho. Sin esto, si Google se cuelga la llamada
  // no termina nunca y el navegador queda en "la IA esta leyendo" para
  // siempre: el que esta en el mostrador no sabe si esperar o salir.
  // Ojo: el `maxDuration` del route NO alcanza. Eso lo respeta Vercel, y
  // aca el sistema corre con `next start` en la VM, donde no hace nada.
  const EMPEZO = Date.now();
  const queda = () => op.limiteTotal - (Date.now() - EMPEZO);

  async function llamar(modelo: string, tope: number): Promise<Vuelta> {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`,
        {
          signal: AbortSignal.timeout(Math.max(1_000, Math.min(tope, queda()))),
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({
            contents: [{ role: "user", parts: partes }],
            generationConfig: {
              // Cero creatividad: esto es copiar un papel, no redactar.
              temperature: 0,
              maxOutputTokens: op.maxTokens,
              responseMimeType: "application/json",
            },
          }),
        },
      );
      return { r, data: (await r.json()) as Contestado };
    } catch (e) {
      const n = (e as Error)?.name;
      if (n !== "TimeoutError" && n !== "AbortError") throw e;
      // V.0.12.198: se quedó mudo. Se anota, para no esperarlo de nuevo.
      colgados.set(modelo, Date.now());
      return { r: { ok: false, status: 504 }, data: null };
    }
  }

  try {
    // V.0.12.63: si el modelo está saturado (o sin cupo, o no existe), se
    // prueba con otro antes de rendirse. Cada modelo tiene su propia
    // capacidad: el 10/12/2026 un comprobante quedó sin leer por un 503 que
    // los dos reintentos con el mismo modelo no salvaron.
    // V.0.12.198: también si no contesta. El 30/12/2026 se quedaba mudo y se
    // gastaba todo el tiempo esperándolo.
    const enFila = async () => ordenDeModelos(MODEL, modelosDeRepuesto(await listaDeModelos(key), MODEL), colgados, Date.now());
    let fila = colgados.has(MODEL) ? await enFila() : [MODEL];
    let primera: Vuelta | null = null;
    let buena: Vuelta | null = null;
    let floja: Vuelta | null = null;
    for (let i = 0; i < fila.length && !buena; i++) {
      if (i > 0 && queda() < 6_000) break;
      const modelo = fila[i];
      const tope = i === 0 && modelo === MODEL ? op.limiteIntento : topeDeIntento(queda(), op.limiteTotal, fila.length - 1 - i);
      try {
        let x = await llamar(modelo, tope);
        // Se satura seguido y contesta 503. Es pasajero. Pero el reintento no
        // puede comerse el tope: si ya no queda tiempo, se contesta con lo
        // que hay en vez de hacer esperar al pedo.
        for (let n = 1; i === 0 && n <= 2 && (x.r.status === 503 || x.r.status === 500); n++) {
          if (queda() < 8_000) break;
          await new Promise((res) => setTimeout(res, n * 2000));
          x = await llamar(modelo, tope);
        }
        // V.0.12.208: contestó, pero cortado o sin nada que se entienda (el
        // que piensa antes de escribir gasta del mismo tope). El 31/12/2026 el
        // comprobante de una transferencia falló dos veces así y se leyó bien
        // minutos después: se prueba con otro modelo antes de rendirse.
        const texto = x.r.ok ? textoContestado(x.data) : "";
        const sirve = x.r.ok && sacarJson(texto) !== null;
        if (x.r.ok && !sirve) {
          console.warn(`[leer-comprobante] "${modelo}" contestó algo que no se entiende (${x.data?.candidates?.[0]?.finishReason || "sin motivo"}, ${texto.length} letras).`);
          floja ??= x;
        }
        primera ??= x;
        if (sirve) {
          buena = x;
          colgados.delete(modelo);
          if (modelo !== MODEL) console.warn(`[leer-comprobante] "${MODEL}" no anduvo (${colgados.has(MODEL) ? "no contesta" : primera.r.status}); leí con "${modelo}".`);
        }
      } catch (e) {
        // Un repuesto que falla: se sigue con el próximo, y si no hay, con el
        // error del primero.
        if (!primera) throw e;
      }
      if (i === 0 && !buena && primera) {
        if (!primera.r.ok && !pideOtroModelo(primera.r.status, primera.data?.error?.message || "")) break;
        if (fila.length === 1) fila = [modelo, ...(await enFila()).filter((m) => m !== modelo)];
      }
    }
    const final = buena ?? floja ?? primera;
    if (!final || final.r.status === 504) return { error: op.tardo };
    const { r, data } = final;

    if (!r.ok) {
      const msg = data?.error?.message || `Google respondió ${r.status}`;
      if (r.status === 400 && /API key not valid/i.test(msg)) {
        return {
          error:
            "La clave de Google no es válida o se venció. Tiene que ser una " +
            "de AI Studio, cargada en GEMINI_API_KEY en el servidor. Ojo: el " +
            "formato cambió, las nuevas empiezan con \"AQ.\" y son más largas " +
            "que las viejas \"AIza\".",
        };
      }
      if (r.status === 503 || /overloaded|high demand/i.test(msg)) {
        return {
          error:
            "Google tiene la IA saturada en este momento, también los modelos " +
            "de repuesto. No es problema del sistema: probá de nuevo en un minuto.",
        };
      }
      if (r.status === 429) {
        return {
          error:
            `Google cortó por límite de uso con el modelo "${MODEL}". Esperá ` +
            `un rato y probá de nuevo. Detalle de Google: ${msg}`,
        };
      }
      if (r.status === 413 || /too large|exceeds/i.test(msg)) {
        return {
          error:
            "La imagen es muy grande para mandarla. Sacá la foto de nuevo con " +
            "menos resolución, o mandá el PDF.",
        };
      }
      return { error: msg };
    }

    const texto = textoContestado(data);
    if (!texto) return { error: op.sinRespuesta };
    return { texto };
  } catch (e) {
    const err = e as Error;
    if (err?.name === "TimeoutError" || err?.name === "AbortError") return { error: op.tardo };
    return { error: `No se pudo contactar a Google: ${err.message}` };
  }
}

export async function leerComprobante(
  base64: string,
  mime: string,
  /** "renglones" (Punto: codigo, descripcion, cantidad, precio), "tabla"
   *  (el simulador de costo: la tabla con sus titulos) o "lista" (Punto,
   *  lista de precios del proveedor: un renglón por precio, V.0.12.83). */
  modo: "renglones" | "tabla" | "lista" = "renglones",
): Promise<Leido> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return {
      error:
        "Falta cargar GEMINI_API_KEY en el servidor. Sin eso no puedo leer " +
        "fotos. Mientras tanto, el Excel, el CSV y el PDF con texto entran igual.",
    };
  }
  if (!base64) return { error: "No me llegó la imagen." };

  const r = await pedirAGemini(
    key,
    [
      { inline_data: { mime_type: mime, data: base64 } },
      { text: modo === "tabla" ? INSTRUCCIONES_TABLA : modo === "lista" ? INSTRUCCIONES_LISTA : INSTRUCCIONES },
    ],
    {
      // La tabla entera tarda mas en escribirse que unos renglones. Igual queda
      // debajo de los 120 s que nginx espera al servidor.
      // Y debajo de los 100 s de Cloudflare, que si no corta con su propio error.
      limiteTotal: modo !== "renglones" ? 90_000 : 75_000,
      limiteIntento: modo !== "renglones" ? 80_000 : 40_000,
      // Una lista entera de proveedor, con todas sus columnas, no entra
      // en 8192: el JSON quedaba cortado y no se podia leer.
      maxTokens: modo !== "renglones" ? 32768 : 8192,
      sinRespuesta: "Google no devolvió nada. Probá de nuevo, o cargá los artículos a mano.",
      tardo:
        "Google tardo demasiado y corte la espera. No es problema del " +
        "archivo: proba de nuevo en un minuto. Si sigue igual, carga los " +
        "articulos desde el Excel o el CSV del proveedor.",
    },
  );
  if ("error" in r) return { error: r.error };

  try {
    const crudo = sacarJson(r.texto);
    if (!crudo) {
      return {
        error:
          "La IA contestó algo que no pude entender. Probá de nuevo con una " +
          "foto más derecha y con mejor luz.",
      };
    }

    const filas = limpiar(crudo);
    // La cabecera de la factura solo en Punto ("renglones"): el simulador
    // copia la tabla tal cual y no la usa.
    const factura = modo === "renglones" ? facturaDeIA(crudo.factura) : null;
    return factura ? { ok: true, filas, factura } : { ok: true, filas };
  } catch (e) {
    return { error: `No pude leer lo que contestó la IA: ${(e as Error).message}` };
  }
}

/** V.0.12.62: el comprobante de un gasto (foto, PDF, captura o el texto de
 *  la transferencia) para "Anotar movimiento de plata". Devuelve el JSON tal
 *  como lo contestó la IA: lo revisa gastoDeIA (punto-gasto-ia.ts). */
export async function leerPagoConIA(
  entrada: { base64: string; mime: string } | { texto: string },
  instrucciones: string,
  /** V.0.12.196: un extracto son muchos renglones, tarda más en escribirlos. */
  largo = false,
): Promise<{ crudo: unknown } | { error: string }> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    return {
      error:
        "Falta cargar GEMINI_API_KEY en el servidor: sin eso no puedo leer el " +
        "comprobante. Completá los datos a mano; el comprobante queda adjunto igual.",
    };
  }
  const r = await pedirAGemini(
    key,
    "texto" in entrada
      ? [{ text: instrucciones + "\n\nLos datos del pago:\n" + entrada.texto }]
      : [{ inline_data: { mime_type: entrada.mime, data: entrada.base64 } }, { text: instrucciones }],
    {
      // Un comprobante son pocos datos: se contesta rápido. La página espera
      // 60 s, más que esto, para que llegue el mensaje de acá.
      limiteTotal: largo ? 90_000 : 45_000,
      // V.0.12.198: la mitad, para que quede tiempo de probar con otro modelo.
      // Una captura se lee en segundos; un PDF de varias hojas tarda más.
      limiteIntento: largo ? ("mime" in entrada && entrada.mime === "application/pdf" ? 45_000 : 25_000) : 20_000,
      // V.0.12.208: es un tope, no lo que se gasta. Con 1024 quedaba cortado.
      maxTokens: largo ? 32768 : 8192,
      sinRespuesta: "La IA no devolvió nada: probá de nuevo, o completá los datos a mano.",
      tardo: "La IA tardó demasiado y corté la espera: probá de nuevo en un minuto, o completá los datos a mano.",
    },
  );
  if ("error" in r) return { error: r.error };
  const crudo = sacarJson(r.texto);
  if (!crudo) return { error: "La IA contestó algo que no pude entender: completá los datos a mano." };
  return { crudo };
}

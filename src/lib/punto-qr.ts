import { createHmac, timingSafeEqual } from "node:crypto";

// El QR de las etiquetas de los artículos (V.0.12.59). Damián, 9/12/2026:
// "ponerle un QR a los artículos y escanearlo con el celular y que me diga el
// precio"; "la idea es usarlo los vendedores y que eso te lo cargue como en
// un presupuesto"; "quiero que los clientes escaneen el QR con su celular y
// vean el precio de lista 2 y el de contado efectivo".
//
// El QR lleva la direccion de la pagina del precio (conesa.com.ar/precio/...)
// con el codigo del articulo y una firma. Con la camara comun del celular
// abre esa pagina (el cliente ve el precio del dia, sin usuario); desde Punto,
// el escaner de la Venta saca el codigo y suma el articulo. La firma es para
// que nadie pueda ir probando codigos (1, 2, 3...) y llevarse la lista entera:
// sin la etiqueta impresa no hay direccion valida. El precio no va en el QR:
// cambia y la etiqueta no se reimprime.

/** Cuantas letras de la firma van en la direccion. */
export const LARGO_FIRMA = 10;
/** Lo que agrega la tarjeta en 1 pago, el mismo de Punto: el contado es la
 *  Lista 2 dividida por esto (12 % menos). */
export const RECARGO_1PAGO = 1.1363636363636365;
/** Donde empieza la direccion de la pagina del precio. */
export const RUTA_PRECIO = "/precio/";

/** La firma de un codigo con la clave guardada (punto-qr-clave.ts). */
export function firmaQr(cod: string, clave: string): string {
  return createHmac("sha256", clave).update(`punto-qr:${cod}`).digest("base64url").slice(0, LARGO_FIRMA);
}

/** La direccion (sin el dominio) que va en el QR de ese articulo. */
export function rutaQr(cod: string, clave: string): string {
  return `${RUTA_PRECIO}${encodeURIComponent(cod)}.${firmaQr(cod, clave)}`;
}

/** El codigo y la firma de lo que viene despues de /precio/. La firma va al
 *  final, despues del ultimo punto (no tiene puntos; el codigo puede). */
export function leerRutaQr(parte: string): { cod: string; firma: string } | null {
  const s = String(parte ?? "").split(/[?#]/)[0];
  const i = s.lastIndexOf(".");
  if (i <= 0) return null;
  const firma = s.slice(i + 1);
  if (firma.length !== LARGO_FIRMA || !/^[A-Za-z0-9_-]+$/.test(firma)) return null;
  let cod: string;
  try {
    cod = decodeURIComponent(s.slice(0, i)).trim();
  } catch {
    return null;
  }
  if (!cod || cod.length > 40) return null;
  return { cod, firma };
}

/** Si la firma es la de ese codigo (comparada sin dar pistas por el tiempo). */
export function firmaValida(cod: string, firma: string, clave: string): boolean {
  const bien = Buffer.from(firmaQr(cod, clave));
  const vino = Buffer.from(String(firma ?? ""));
  return vino.length === bien.length && timingSafeEqual(vino, bien);
}

/** Lo que ve el cliente: la Lista 2 (precio de lista, 1 pago) y el contado
 *  efectivo, en pesos enteros como la tienda. Null si no hay precio. */
export function preciosParaElCliente(lista2: number): { lista: number; contado: number } | null {
  const l = Number(lista2);
  if (!Number.isFinite(l) || !(l > 0)) return null;
  return { lista: Math.round(l), contado: Math.round(l / RECARGO_1PAGO) };
}

/** Lo que leyo el escaner de la Venta. El QR de una etiqueta trae el codigo
 *  de Punto; otra cosa (un codigo de barras de fabrica, un codigo escrito) se
 *  busca en Punto: el codigo, los aprendidos y el de fabricante. Una direccion
 *  que no es de una etiqueta no sirve. */
export function codigoDeLectura(
  texto: string,
): { tipo: "punto"; cod: string } | { tipo: "codigo"; codigo: string } | null {
  const s = String(texto ?? "").trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) {
    let u: URL;
    try {
      u = new URL(s);
    } catch {
      return null;
    }
    const host = u.hostname.toLowerCase();
    if (!(host === "conesa.com.ar" || host.endsWith(".conesa.com.ar"))) return null;
    if (!u.pathname.startsWith(RUTA_PRECIO)) return null;
    const l = leerRutaQr(u.pathname.slice(RUTA_PRECIO.length));
    return l ? { tipo: "punto", cod: l.cod } : null;
  }
  if (s.length > 64 || /\s/.test(s)) return null;
  return { tipo: "codigo", codigo: s };
}

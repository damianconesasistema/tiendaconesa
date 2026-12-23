// Marcas chicas que recuerda el navegador, compartidas entre todas las
// direcciones de la tienda (tienda., buenosaires. y conesa.com.ar).
//
// V.0.12.141 (Damian, 23/12/2026): la sesion es una galleta de .conesa.com.ar,
// o sea una sola para todas las direcciones, pero el reloj de inactividad y la
// ultima venta avisada iban en localStorage, que es de cada direccion por
// separado. Abrir una quieta desde ayer cerraba la sesion de todas mientras se
// trabajaba en otra, y la misma venta se avisaba de nuevo en cada una. Van en
// una galleta con el mismo dominio que la sesion (dominioDeLaSesion, en
// admin-auth.ts). No llevan nada privado: una hora y una fecha.
//
// Punto (src/app/sistema/punto.ts, marca "marcaNav") tiene la misma cuenta
// escrita en su pagina: scripts/pruebas/marca-navegador.test.ts mira que
// coincidan. Sin imports a proposito.

/** La ultima vez que la persona toco algo (ms). La comparte con Punto. */
export const MARCA_ACTIVIDAD = "conesa_actividad";
/** La fecha de la ultima venta avisada (ISO). */
export const MARCA_VENTA_VISTA = "conesa_venta_vista";

const DURA = 400 * 24 * 60 * 60; // lo maximo que guarda el navegador, en segundos

function dominio(host: string): string {
  const p = host.split(".");
  if (p.length < 3 || /^[0-9.]+$/.test(host)) return "";
  return "; domain=." + p.slice(-3).join(".");
}

export function leerMarcaDe(galletas: string, nombre: string): string {
  for (const g of String(galletas).split(";")) {
    const s = g.trim();
    if (s.indexOf(nombre + "=") === 0) {
      try {
        return decodeURIComponent(s.slice(nombre.length + 1));
      } catch {
        return "";
      }
    }
  }
  return "";
}

/** Lo que va en document.cookie. Con el valor vacio, la borra. */
export function textoDeLaMarca(nombre: string, valor: string, host: string, https: boolean): string {
  return (
    nombre + "=" + encodeURIComponent(valor) + "; path=/" + dominio(host) +
    "; max-age=" + (valor ? DURA : 0) + "; samesite=lax" + (https ? "; secure" : "")
  );
}

/** De dos fechas ISO, la mas nueva; la que no se entiende no cuenta. */
export function masNueva(a: string, b: string): string {
  const ta = Date.parse(a), tb = Date.parse(b);
  if (Number.isNaN(ta)) return Number.isNaN(tb) ? "" : b;
  return Number.isNaN(tb) || ta >= tb ? a : b;
}

export function leerMarca(nombre: string): string {
  return leerMarcaDe(document.cookie, nombre);
}

export function ponerMarca(nombre: string, valor: string): void {
  document.cookie = textoDeLaMarca(nombre, valor, location.hostname, location.protocol === "https:");
}

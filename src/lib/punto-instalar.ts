// V.0.12.195. Damián, 30/12/2026: "que el sistema se instale con un acceso
// directo en la pc ... para que ingresen haciendo doble click y ya cargue el
// login". Lo instala el navegador (public/punto-manifest.json); acá, los pasos
// para cuando no lo ofrece solo. El aviso de adentro de Punto está en punto.ts
// ([instalar]); el botón del ingreso, en components/admin/InstalarPunto.tsx.
// V.0.12.202: el botón del ingreso, también en el celular. Los nombres de los
// menús son los de las guías de Apple y de Chrome (diciembre de 2026).

export type Donde = "pc" | "android" | "ios";
export type Navegador = "chrome" | "edge" | "otro" | "android" | "android-otro" | "iphone" | "iphone-otro";

/** toques: navigator.maxTouchPoints; fino: se maneja con mouse. */
export function dondeInstala(o: { agente: string; toques: number; fino: boolean }): Donde {
  // El iPad dice que es una Mac: lo delata la pantalla táctil.
  if (/iPhone|iPad|iPod/.test(o.agente) || (/Macintosh/.test(o.agente) && o.toques > 1)) return "ios";
  if (/Android/.test(o.agente)) return "android";
  // Una tablet Android puede pedir las páginas "como compu".
  return o.fino || !/Linux/.test(o.agente) ? "pc" : "android";
}

/** Adentro de Instagram, Facebook y parecidas no se puede instalar. */
const ADENTRO_DE_OTRA = /FBAN|FBAV|Instagram|; wv\)/;

/** `ofrece`: el navegador sabe instalar páginas (Chrome, Edge y parecidos). */
export function navegadorDe(agente: string, ofrece: boolean, donde: Donde = "pc"): Navegador {
  if (donde === "ios") return ADENTRO_DE_OTRA.test(agente) ? "iphone-otro" : "iphone";
  if (donde === "android") return /Chrome\//.test(agente) && !/SamsungBrowser|OPR\/|EdgA\//.test(agente) && !ADENTRO_DE_OTRA.test(agente) ? "android" : "android-otro";
  return !ofrece ? "otro" : /\bEdg\//.test(agente) ? "edge" : "chrome";
}

export function pasosInstalar(n: Navegador): string[] {
  if (n === "iphone")
    return [
      "Tocá Compartir (el cuadrado con la flecha para arriba). Si no lo ves, está en el menú que aparece al lado de la dirección.",
      "Bajá y elegí Agregar a Inicio. Después tocá Agregar.",
      "Queda el ícono de Conesa en la pantalla de inicio. Si ya lo agregaste, entrá desde ahí.",
    ];
  if (n === "iphone-otro") return ["Desde acá adentro no se puede. Abrí esta página con Safari y tocá de nuevo este botón."];
  if (n === "android")
    return [
      "Tocá los tres puntitos de Chrome, arriba a la derecha.",
      "Elegí Instalar y crear acceso directo (en algunos dice Agregar a la pantalla principal) y confirmá con Instalar.",
      "Queda el ícono de Conesa en la pantalla de inicio. Si ya lo instalaste, entrá desde ahí.",
    ];
  if (n === "android-otro") return ["Abrí esta página con Chrome y tocá de nuevo este botón."];
  if (n === "otro") return ["Este navegador no puede instalarlo. Abrí esta página con Chrome o Edge y tocá de nuevo este botón."];
  const yaEsta = "Si ya lo instalaste en esta compu, buscá el ícono de Conesa en el escritorio.";
  if (n === "edge")
    return [
      "Tocá el ícono de instalar, a la derecha de la barra de direcciones, y después Instalar.",
      "Si te pregunta, tildá la opción de crear el acceso directo en el escritorio.",
      yaEsta,
    ];
  return [
    "Tocá los tres puntitos de Chrome (arriba a la derecha) y después Transmitir, guardar y compartir.",
    "Elegí Instalar página como app y confirmá con Instalar.",
    yaEsta,
  ];
}

// V.0.12.195. Damián, 30/12/2026: "que el sistema se instale con un acceso
// directo en la pc ... para que ingresen haciendo doble click y ya cargue el
// login". Lo instala el navegador (public/punto-manifest.json); acá, los pasos
// para cuando no lo ofrece solo. El aviso de adentro de Punto está en punto.ts
// ([instalar]); el botón del ingreso, en components/admin/InstalarPunto.tsx.

export type Navegador = "chrome" | "edge" | "otro";

/** `ofrece`: el navegador sabe instalar páginas (Chrome, Edge y parecidos). */
export const navegadorDe = (agente: string, ofrece: boolean): Navegador =>
  !ofrece ? "otro" : /\bEdg\//.test(agente) ? "edge" : "chrome";

export function pasosInstalar(n: Navegador): string[] {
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

// El nombre de una persona (los usuarios de Punto y del panel), siempre con
// mayuscula inicial: "FREDY LOPEZ", "fredy lopez" o "fReDy LoPeZ" quedan
// "Fredy Lopez". Damian, 2/12/2026: "estos usuarios hacelos mayuscula
// minuscula como el resto, y cuando escribis que respete eso, no importa como
// lo pongas, asi quedan todos iguales".
//
// Modulo sin imports para que la prueba (scripts/pruebas/nombre-persona.test.ts)
// lo pueda cargar con node --test.

/** Van en minuscula salvo al principio: "María de la Paz". */
const PARTICULAS = new Set(["de", "del", "la", "las", "los", "y", "e", "da", "di", "do", "dos", "van", "von"]);

const VOCAL = /[aeiouáéíóúüàèìòùâêîôû]/i;

/** Una parte de un nombre (entre espacios, guiones o apostrofes). */
function parte(p: string, primera: boolean): string {
  if (!p) return p;
  const min = p.toLocaleLowerCase("es");
  if (!primera && PARTICULAS.has(min)) return min;
  // Sin vocales es una sigla o una inicial ("SRL", "J."): toda en mayuscula.
  if (!VOCAL.test(min)) return p.toLocaleUpperCase("es");
  return min.charAt(0).toLocaleUpperCase("es") + min.slice(1);
}

/** El nombre limpio (sin < ni >, sin espacios de mas, hasta 60 letras) y con
 *  mayuscula inicial en cada palabra. */
export function nombrePropio(texto: string): string {
  const limpio = String(texto ?? "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  let primera = true;
  return limpio
    .split(" ")
    .map((palabra) =>
      // "María-José", "O'Brien": cada pedazo con su mayuscula.
      palabra
        .split(/([-'’])/)
        .map((p, i) => {
          if (i % 2 === 1) return p; // el guion o el apostrofe
          const r = parte(p, primera);
          if (p) primera = false;
          return r;
        })
        .join(""),
    )
    .join(" ");
}

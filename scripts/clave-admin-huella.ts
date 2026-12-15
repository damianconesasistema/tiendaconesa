// Arma la huella de una contraseña nueva de admin (V.0.12.106).
//
//   printf '%s' "$CLAVE" | node scripts/clave-admin-huella.ts
//
// Lo usa .github/workflows/claves.yml cuando hay un secreto NUEVA_CLAVE_ADMIN:
// la contraseña se lee de la entrada (no de la línea de comandos) y sale solo
// la huella, lista para guardar en Setting "panel.admin.clave". Al servidor
// nunca llega la contraseña. Es la misma huella que guarda el panel cuando
// admin la cambia desde Usuarios (src/lib/clave-admin.ts).
import { readFileSync } from "node:fs";
import { huella, textoClaveGuardada } from "../src/lib/claves-reglas.ts";

const clave = readFileSync(0, "utf8").replace(/\r?\n$/, "");
if (clave.length < 8 || clave.length > 200) {
  console.error("La contraseña tiene que tener entre 8 y 200 letras o números.");
  process.exit(1);
}
process.stdout.write(textoClaveGuardada({ huella: huella(clave), desde: Date.now() }) + "\n");

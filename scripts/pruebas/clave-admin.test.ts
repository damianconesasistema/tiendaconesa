// node --test scripts/pruebas/clave-admin.test.ts
// La contraseña de "admin" se cambia desde el panel (V.0.12.106). Antes vivía
// solo en /etc/conesa.env, y el 7/11/2026 ese archivo quedó a la vista en una
// captura. Las contraseñas de acá son inventadas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  adminEntraCon,
  claveCorrecta,
  huella,
  leerClaveGuardada,
  sesionDeAdminVale,
  textoClaveGuardada,
} from "../../src/lib/claves-reglas.ts";

const DEL_SERVIDOR = "la-del-archivo-123";

test("sin contraseña guardada en el panel, admin entra con la del servidor (como antes)", () => {
  assert.equal(adminEntraCon(DEL_SERVIDOR, null, DEL_SERVIDOR), true);
  assert.equal(adminEntraCon("otra-cualquiera", null, DEL_SERVIDOR), false);
  assert.equal(adminEntraCon("", null, ""), false);
  assert.equal(adminEntraCon("algo", null, null), false);
});

test("con la del panel guardada, la del servidor deja de servir", () => {
  const g = { huella: huella("nueva-clave-456"), desde: 1000 };
  assert.equal(adminEntraCon("nueva-clave-456", g, DEL_SERVIDOR), true);
  assert.equal(adminEntraCon(DEL_SERVIDOR, g, DEL_SERVIDOR), false);
  assert.equal(adminEntraCon("nueva-clave-45", g, DEL_SERVIDOR), false);
});

test("la contraseña nunca se guarda: se guarda su huella", () => {
  const h = huella("nueva-clave-456");
  assert.ok(!h.includes("nueva-clave-456"));
  assert.match(h, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.equal(claveCorrecta("nueva-clave-456", h), true);
  assert.notEqual(huella("nueva-clave-456"), h, "cada vez con su sal");
});

test("lo guardado se lee de vuelta, y lo que no tiene forma no vale", () => {
  const g = { huella: huella("x-12345678"), desde: 1700000000000 };
  assert.deepEqual(leerClaveGuardada(textoClaveGuardada(g)), g);
  assert.equal(leerClaveGuardada(null), null);
  assert.equal(leerClaveGuardada(""), null);
  assert.equal(leerClaveGuardada("no es json"), null);
  assert.equal(leerClaveGuardada(JSON.stringify({ huella: "texto-plano", desde: 1 })), null);
  assert.equal(leerClaveGuardada(JSON.stringify({ huella: g.huella })), null);
});

test("al cambiarla se cierran las sesiones de admin abiertas antes", () => {
  const g = { huella: huella("nueva-clave-456"), desde: 5000 };
  assert.equal(sesionDeAdminVale(4999, g), false, "la que entró antes del cambio");
  assert.equal(sesionDeAdminVale(5000, g), true, "la que abre el cambio mismo");
  assert.equal(sesionDeAdminVale(9000, g), true);
  assert.equal(sesionDeAdminVale(1, null), true, "sin cambio en el panel, no se echa a nadie");
});

// Resetear la de admin sin entrar al panel (Actions → Claves, secreto
// NUEVA_CLAVE_ADMIN): GitHub arma la huella con scripts/clave-admin-huella.ts y
// al servidor viaja solo la huella, nunca la contraseña.
function armar(clave: string) {
  return spawnSync(process.execPath, ["scripts/clave-admin-huella.ts"], { input: clave, encoding: "utf8" });
}

test("la huella que arma GitHub la acepta el panel, y solo con esa contraseña", () => {
  const r = armar("Nueva-De-Prueba-2026");
  assert.equal(r.status, 0, r.stderr);
  const valor = r.stdout.trim();
  assert.match(valor, /^\{"huella":"scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}","desde":[0-9]{13}\}$/);
  assert.ok(!valor.includes("Nueva-De-Prueba-2026"));
  const g = leerClaveGuardada(valor);
  assert.ok(g);
  assert.equal(adminEntraCon("Nueva-De-Prueba-2026", g, DEL_SERVIDOR), true);
  assert.equal(adminEntraCon(DEL_SERVIDOR, g, DEL_SERVIDOR), false);
  assert.ok(Math.abs(g!.desde - Date.now()) < 60_000);
});

test("una contraseña de menos de 8 no se arma", () => {
  const r = armar("corta");
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout.trim(), "");
});

test("un Enter al final de lo pegado no forma parte de la contraseña", () => {
  const g = leerClaveGuardada(armar("Nueva-De-Prueba-2026\n").stdout.trim());
  assert.equal(adminEntraCon("Nueva-De-Prueba-2026", g, null), true);
});

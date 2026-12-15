// node --test scripts/pruebas/rotar-claves.test.ts
// Cambiar las claves del servidor sin terminal (V.0.12.106): deploy/rotar-claves.sh
// con CONESA_PEDIDO, como lo corre .github/workflows/claves.yml. Corre en modo
// prueba (CONESA_PROBAR=1): no toca Postgres, ni systemd, ni internet. Todas
// las claves de acá son inventadas.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const VIEJO = [
  'DATABASE_URL="postgresql://conesa:viejaBase123@localhost:5432/conesa"',
  "ADMIN_PASSWORD=viejaPanel999",
  "ADMIN_COOKIE_SECRET=viejoSecreto00000000000000000000000000",
  "MP_ACCESS_TOKEN=APP_USR-1111111111111111-010101-abcdefabcdefabcdefabcdefabcdefab-1",
  "RESEND_API_KEY=re_viejo",
  "GEMINI_API_KEY=AIzaViejo",
  "DEMO_PASSWORD=PONETUCLAVEACA",
  "SITE_URL=https://conesa.com.ar",
].join("\n") + "\n";

function correr(pedido: string, extra: Record<string, string> = {}, inicial = VIEJO) {
  const dir = mkdtempSync(join(tmpdir(), "rotar-"));
  const env = join(dir, "conesa.env");
  const ped = join(dir, "pedido");
  writeFileSync(env, inicial);
  writeFileSync(ped, pedido);
  const r = spawnSync("bash", ["deploy/rotar-claves.sh"], {
    encoding: "utf8",
    env: {
      ...process.env,
      CONESA_PROBAR: "1",
      CONESA_ENV: env,
      CONESA_COPIAS: dir,
      CONESA_ADMIN_PASS: join(dir, "admin-pass"),
      CONESA_PEDIDO: ped,
      ...extra,
    },
  });
  const nuevo = readFileSync(env, "utf8");
  const v = (k: string) => (nuevo.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [])[1];
  const copias = readdirSync(dir).filter((f) => f.startsWith("conesa.env.antes"));
  return { r, salida: r.stdout + r.stderr, nuevo, v, copias, dir };
}

test("sin terminal: secreto de sesión y base nuevos, la contraseña de admin y el resto quedan", () => {
  const { r, v, salida, copias } = correr("sesiones=s\nbase=s\nguardar=s\n");
  assert.equal(r.status, 0, salida);
  const secreto = v("ADMIN_COOKIE_SECRET")!;
  assert.notEqual(secreto, "viejoSecreto00000000000000000000000000");
  assert.equal(secreto.length, 48);
  assert.equal(v("ADMIN_PASSWORD"), "viejaPanel999");
  const base = v("DATABASE_URL")!;
  assert.match(base, /^postgresql:\/\/conesa:[A-Za-z0-9]{32}@localhost:5432\/conesa$/);
  assert.ok(!base.includes("viejaBase123"));
  assert.equal(v("MP_ACCESS_TOKEN"), "APP_USR-1111111111111111-010101-abcdefabcdefabcdefabcdefabcdefab-1");
  assert.equal(v("RESEND_API_KEY"), "re_viejo");
  assert.equal(v("DEMO_PASSWORD"), undefined, "la de la demo ya no la usa nada");
  assert.equal(v("SITE_URL"), "https://conesa.com.ar");
  assert.deepEqual(copias, [], "la copia con las claves viejas se borra sola");
});

test("lo que imprime no muestra ninguna clave, ni vieja ni nueva", () => {
  const { salida, v } = correr("sesiones=s\nbase=s\nguardar=s\nRESEND_API_KEY=re_nueva_123\n");
  for (const secreto of ["viejaBase123", "viejaPanel999", "viejoSecreto", "re_viejo", "re_nueva_123", "AIzaViejo",
    "PONETUCLAVEACA", v("ADMIN_COOKIE_SECRET")!, v("DATABASE_URL")!.split(":")[2].split("@")[0]])
    assert.ok(!salida.includes(secreto), `se ve ${secreto}`);
  assert.equal(v("RESEND_API_KEY"), "re_nueva_123");
});

test("un token nuevo de Mercado Pago de la misma cuenta se guarda", () => {
  // En modo prueba Mercado Pago contesta la cuenta 1, la del token de ahora.
  const nuevo = "APP_USR-1111111111111111-141226-0123456789abcdef0123456789abcdef-1";
  const { v, salida } = correr(`MP_ACCESS_TOKEN=${nuevo}\nguardar=s\n`);
  assert.equal(v("MP_ACCESS_TOKEN"), nuevo);
  assert.match(salida, /misma cuenta/);
  assert.ok(!salida.includes("PRUEBA"), "no imprime el nombre de la cuenta");
});

test("un token de OTRA cuenta de Mercado Pago no se guarda", () => {
  // En modo prueba Mercado Pago contesta siempre la cuenta 1; el token de
  // ahora es de la cuenta 555.
  const deOtra = VIEJO.replace(/^MP_ACCESS_TOKEN=.*$/m, "MP_ACCESS_TOKEN=APP_USR-1111111111111111-010101-abcdefabcdefabcdefabcdefabcdefab-555");
  const nuevo = "APP_USR-2222222222222222-141226-0123456789abcdef0123456789abcdef-1";
  const { v, salida } = correr(`MP_ACCESS_TOKEN=${nuevo}\nguardar=s\n`, {}, deOtra);
  assert.equal(v("MP_ACCESS_TOKEN"), "APP_USR-1111111111111111-010101-abcdefabcdefabcdefabcdefabcdefab-555");
  assert.match(salida, /NO es la misma cuenta/);
});

test("la Public Key en vez del token no se guarda", () => {
  const { v } = correr("MP_ACCESS_TOKEN=APP_USR-1a2b3c4d-1234-5678-9abc-def012345678\nguardar=s\n");
  assert.equal(v("MP_ACCESS_TOKEN"), "APP_USR-1111111111111111-010101-abcdefabcdefabcdefabcdefabcdefab-1");
});

test("si la tienda no arranca con las claves nuevas, vuelve todo como estaba", () => {
  const { r, nuevo, salida } = correr("sesiones=s\nbase=s\nguardar=s\n", { CONESA_PROBAR_FALLA: "1" });
  assert.equal(r.status, 1);
  assert.equal(nuevo, VIEJO);
  assert.match(salida, /Vuelvo todo atrás/);
});

test("un pedido vacío no cambia nada", () => {
  const { r, nuevo, copias } = correr("");
  assert.equal(r.status, 0);
  assert.equal(nuevo, VIEJO);
  assert.deepEqual(copias, []);
});

test("sin el archivo del pedido no hace nada", () => {
  const { r, nuevo } = correr("sesiones=s\nguardar=s\n", { CONESA_PEDIDO: "/no/existe" });
  assert.equal(r.status, 1);
  assert.equal(nuevo, VIEJO);
  assert.ok(!existsSync("/no/existe"));
});

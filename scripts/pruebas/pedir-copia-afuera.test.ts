// node --test scripts/pruebas/pedir-copia-afuera.test.ts
// La copia de la base fuera de Google la pide el servidor después de cada
// respaldo programado (16/12/2026): GitHub casi no corría el horario de
// respaldo-afuera.yml. deploy/pedir-copia-afuera.sh le pide la copia a GitHub
// con un permiso que solo sirve para eso, y deploy/programar-respaldos.sh lo
// deja en el cron. Acá curl es de mentira (CONESA_CURL) y el permiso es
// inventado: no se llama a GitHub.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const PERMISO = "github_pat_11FALSO0000000000_inventadoParaLaPrueba";
const URL_COPIA =
  "https://api.github.com/repos/damianconesasistema/tiendaconesa/actions/workflows/respaldo-afuera.yml";

// Un curl de mentira: anota cada llamada (argumentos y lo que le llega por
// la entrada) y contesta el código que toca, uno por llamada.
const CURL_FALSO = `#!/usr/bin/env bash
d="$(dirname "$0")"
n=$(( $(cat "$d/n" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$d/n"
printf '%s\\n' "$*" > "$d/args.$n"
cat > "$d/entrada.$n"
sed -n "\${n}p" "$d/codigos"
`;

function pedir(codigos: string[], opciones: { args?: string[]; permiso?: string | null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "copia-"));
  const curl = join(dir, "curl-falso.sh");
  writeFileSync(curl, CURL_FALSO);
  writeFileSync(join(dir, "codigos"), codigos.join("\n") + "\n");
  const archivo = join(dir, "permiso");
  if (opciones.permiso !== null) writeFileSync(archivo, opciones.permiso ?? PERMISO + "\n");
  const r = spawnSync("bash", ["deploy/pedir-copia-afuera.sh", ...(opciones.args ?? [])], {
    encoding: "utf8",
    env: { ...process.env, CONESA_CURL: curl, CONESA_COPIA_PERMISO: archivo, CONESA_COPIA_ESPERA: "0" },
  });
  const llamadas = existsSync(join(dir, "n")) ? Number(readFileSync(join(dir, "n"), "utf8")) : 0;
  const args = (n: number) => readFileSync(join(dir, `args.${n}`), "utf8");
  const entrada = (n: number) => readFileSync(join(dir, `entrada.${n}`), "utf8");
  return { r, salida: r.stdout + r.stderr, llamadas, args, entrada };
}

test("pide la copia a GitHub con el permiso del archivo, sin mostrarlo", () => {
  const { r, salida, llamadas, args, entrada } = pedir(["204"]);
  assert.equal(r.status, 0, salida);
  assert.equal(llamadas, 1);
  assert.match(args(1), /-X POST/);
  assert.ok(args(1).includes(URL_COPIA + "/dispatches"), args(1));
  assert.ok(args(1).includes('{"ref":"main"}'), args(1));
  assert.ok(entrada(1).includes(`Authorization: Bearer ${PERMISO}"`), "el permiso viaja por la entrada, sin el salto de línea");
  assert.ok(!args(1).includes(PERMISO), "el permiso no va en la línea de comandos (se vería con ps)");
  assert.ok(!salida.includes(PERMISO), "el permiso no se imprime");
  assert.match(salida, /pedida la copia fuera de Google/);
});

test("un permiso guardado con fin de línea de Windows sirve igual", () => {
  const { r, entrada } = pedir(["204"], { permiso: PERMISO + "\r\n" });
  assert.equal(r.status, 0);
  assert.ok(entrada(1).includes(`Bearer ${PERMISO}"`), entrada(1));
});

test("sin el permiso no llama a GitHub y dice qué falta", () => {
  const { r, salida, llamadas } = pedir(["204"], { permiso: null });
  assert.equal(r.status, 1);
  assert.equal(llamadas, 0);
  assert.match(salida, /NO SE PIDIO/);
  assert.match(salida, /TOKEN_COPIA_AFUERA/);
});

test("si GitHub no contesta o da error suyo, reintenta", () => {
  const { r, salida, llamadas } = pedir(["000", "502", "204"]);
  assert.equal(r.status, 0, salida);
  assert.equal(llamadas, 3);
});

test("se rinde después de tres intentos y lo avisa", () => {
  const { r, salida, llamadas } = pedir(["000", "000", "000", "204"]);
  assert.equal(r.status, 1);
  assert.equal(llamadas, 3);
  assert.match(salida, /AVISO/);
});

test("un permiso que GitHub rechaza no se reintenta", () => {
  const { r, salida, llamadas } = pedir(["401", "204"]);
  assert.equal(r.status, 1);
  assert.equal(llamadas, 1);
  assert.match(salida, /401/);
});

test("--probar mira que GitHub acepte el permiso sin pedir una copia", () => {
  const { r, salida, llamadas, args } = pedir(["200"], { args: ["--probar"] });
  assert.equal(r.status, 0, salida);
  assert.equal(llamadas, 1);
  assert.doesNotMatch(args(1), /POST|dispatches/);
  assert.ok(args(1).trim().endsWith(URL_COPIA), args(1));
  assert.match(salida, /GitHub acepta el permiso/);
});

test("--probar sin permiso lo dice y no llama", () => {
  const { r, salida, llamadas } = pedir(["200"], { args: ["--probar"], permiso: null });
  assert.equal(r.status, 1);
  assert.equal(llamadas, 0);
  assert.match(salida, /TOKEN_COPIA_AFUERA/);
});

// deploy/programar-respaldos.sh, que corre Publicar en el servidor.
function programar(conPedido = true) {
  const dir = mkdtempSync(join(tmpdir(), "cron-"));
  const ejecutable = "#!/usr/bin/env bash\necho \"CORRIDO $(basename \"$0\") $*\"\n";
  writeFileSync(join(dir, "conesa-backup"), ejecutable, { mode: 0o755 });
  if (conPedido) writeFileSync(join(dir, "conesa-pedir-copia"), ejecutable, { mode: 0o755 });
  const cron = join(dir, "cron-conesa-backup");
  const r = spawnSync("bash", ["deploy/programar-respaldos.sh"], {
    encoding: "utf8",
    env: { ...process.env, CONESA_BIN: dir.replace(/\\/g, "/"), CONESA_CRON: cron },
  });
  return { r, salida: r.stdout + r.stderr, cron: existsSync(cron) ? readFileSync(cron, "utf8") : "", dir: dir.replace(/\\/g, "/") };
}

test("el cron pide la copia de afuera después de cada respaldo, solo si salió bien", () => {
  const { r, salida, cron, dir } = programar();
  assert.equal(r.status, 0, salida);
  assert.equal(
    cron,
    `0 5,17 * * * root ${dir}/conesa-backup >> /var/log/conesa-backup.log 2>&1 && ${dir}/conesa-pedir-copia >> /var/log/conesa-backup.log 2>&1\n`,
  );
  assert.match(salida, /CORRIDO conesa-pedir-copia --probar/, "muestra en la publicación si GitHub acepta el permiso");
});

test("sin el script que pide la copia no deja el cron a medias", () => {
  const { r, salida, cron } = programar(false);
  assert.equal(r.status, 1);
  assert.equal(cron, "");
  assert.match(salida, /conesa-pedir-copia/);
});

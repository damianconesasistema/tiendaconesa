// node --test scripts/pruebas/limpiar-respaldos.test.ts
// La limpieza de los respaldos viejos en el depósito de Google (29/12/2026,
// deploy/limpiar-respaldos.sh): quedan todos los del último mes y el último
// de cada mes anterior. Acá gcloud es de mentira (CONESA_GCLOUD): no se llama
// a Google ni se borra nada de verdad.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const AHORA = "2026-12-29 13:00";
const DEP = "gs://deposito-de-prueba/";

// Un gcloud de mentira: "storage ls" muestra lo que hay en la lista y
// "storage rm" anota lo que le piden borrar y lo saca de la lista.
const GCLOUD_FALSO = `#!/usr/bin/env bash
d="$(dirname "$0")"
printf '%s\\n' "$*" >> "$d/llamadas"
case "$1 $2" in
  "storage ls")
    [ -f "$d/sin-lista" ] && exit 1
    cat "$d/lista"; echo "TOTAL: 99 objects, 123456 bytes (120.56kiB)" ;;
  "storage rm")
    cat > "$d/borrados"
    [ -f "$d/no-borra" ] && exit 1
    grep -v -F -f "$d/borrados" "$d/lista" > "$d/lista.nueva"; mv "$d/lista.nueva" "$d/lista" ;;
esac
`;

type Copia = string | [string, number];
const linea = (c: Copia) => {
  const [n, t] = typeof c === "string" ? [c, 60_000_000] : c;
  return `${String(t).padStart(10)}  2026-01-01T00:00:00Z  ${DEP}${n}`;
};
const c = (sello: string) => `conesa-${sello}.sql.gz`;

function limpiar(copias: Copia[], o: { args?: string[]; bucket?: string | null; falla?: "sin-lista" | "no-borra"; ahora?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "respaldos-"));
  const gcloud = join(dir, "gcloud-falso.sh");
  writeFileSync(gcloud, GCLOUD_FALSO, { mode: 0o755 });
  writeFileSync(join(dir, "lista"), copias.map(linea).join("\n") + "\n");
  writeFileSync(join(dir, "conesa.env"), `OTRA_CLAVE="no-mostrar-esto"\n` + (o.bucket === null ? "" : `BUCKET=${o.bucket ?? "deposito-de-prueba"}\n`));
  if (o.falla) writeFileSync(join(dir, o.falla), "");
  const r = spawnSync("bash", ["deploy/limpiar-respaldos.sh", ...(o.args ?? [])], {
    encoding: "utf8",
    env: { ...process.env, CONESA_GCLOUD: gcloud, CONESA_ENV: join(dir, "conesa.env"), CONESA_AHORA: o.ahora ?? AHORA },
  });
  const leer = (n: string) => (existsSync(join(dir, n)) ? readFileSync(join(dir, n), "utf8").split("\n").filter(Boolean) : []);
  return {
    r,
    salida: r.stdout + r.stderr,
    borrados: leer("borrados").map((x) => x.replace(DEP, "")),
    llamadas: leer("llamadas"),
    quedan: leer("lista").map((x) => x.split(DEP)[1]),
  };
}

test("borra los de más de 30 días y deja el último de cada mes", () => {
  const { r, salida, borrados, quedan } = limpiar([
    c("2026-10-27_2037"), c("2026-10-28_0300"), c("2026-10-31_0300"), c("2026-10-31_2210"),
    c("2026-11-01_0300"), c("2026-11-15_1200"), c("2026-11-30_0300"), c("2026-11-30_1700"),
    c("2026-12-15_0500"), c("2026-12-29_0500"),
  ]);
  assert.equal(r.status, 0, salida);
  assert.deepEqual(borrados, [
    c("2026-10-27_2037"), c("2026-10-28_0300"), c("2026-10-31_0300"),
    c("2026-11-01_0300"), c("2026-11-15_1200"),
  ]);
  assert.deepEqual(quedan, [
    c("2026-10-31_2210"), c("2026-11-30_0300"), c("2026-11-30_1700"),
    c("2026-12-15_0500"), c("2026-12-29_0500"),
  ]);
});

test("el corte es de 30 días justos, con la hora", () => {
  const { borrados } = limpiar([
    c("2026-11-29_1259"), c("2026-11-29_1300"), c("2026-11-29_1301"), c("2026-11-30_1700"), c("2026-12-29_0500"),
  ]);
  assert.deepEqual(borrados, [c("2026-11-29_1259")]);
});

test("cruza el año: en enero no toca los de fin de diciembre", () => {
  const { borrados } = limpiar(
    [c("2026-12-01_0500"), c("2026-12-20_0500"), c("2026-12-31_1700"), c("2027-01-15_0500")],
    { ahora: "2027-01-15 08:30" },
  );
  assert.deepEqual(borrados, [c("2026-12-01_0500")]);
});

test("--probar dice qué borraría y no borra nada", () => {
  const copias = [c("2026-10-27_2037"), c("2026-10-31_2210"), c("2026-12-29_0500")];
  const { r, salida, borrados, llamadas, quedan } = limpiar(copias, { args: ["--probar"] });
  assert.equal(r.status, 0, salida);
  assert.deepEqual(borrados, []);
  assert.ok(!llamadas.some((l) => l.includes("storage rm")), llamadas.join(" | "));
  assert.deepEqual(quedan, copias);
  assert.match(salida, /se borrar[ií]an 1/);
  assert.match(salida, /2026-10-31_2210/, "nombra el que queda de cada mes");
});

test("si no hay un respaldo de los últimos 2 días no borra ninguno", () => {
  const { r, salida, borrados } = limpiar([c("2026-10-27_2037"), c("2026-10-31_2210"), c("2026-12-26_0500")]);
  assert.equal(r.status, 1);
  assert.deepEqual(borrados, []);
  assert.match(salida, /NO BORRO NADA/);
});

test("si no puede leer el depósito, o no hay depósito, no borra", () => {
  const sinLista = limpiar([c("2026-10-27_2037")], { falla: "sin-lista" });
  assert.equal(sinLista.r.status, 1);
  assert.deepEqual(sinLista.borrados, []);
  const vacio = limpiar([], {});
  assert.equal(vacio.r.status, 1);
  const sinDeposito = limpiar([c("2026-10-27_2037")], { bucket: null });
  assert.equal(sinDeposito.r.status, 1);
  assert.deepEqual(sinDeposito.llamadas, []);
});

test("solo toca archivos que se llaman como un respaldo", () => {
  const { r, borrados } = limpiar([
    "otra-cosa.txt", "conesa-2026-10-27_2037.sql.gz.cms", "conesa-guardar.sql.gz", "copia-conesa-2026-10-27_2037.sql.gz",
    c("2026-10-27_2037"), c("2026-10-31_0300"), c("2026-12-29_0500"),
  ]);
  assert.equal(r.status, 0);
  assert.deepEqual(borrados, [c("2026-10-27_2037")]);
});

test("si el último del mes salió cortado, guarda el último entero", () => {
  const { borrados } = limpiar([
    [c("2026-10-30_0300"), 42_000_000], [c("2026-10-31_0300"), 43_000_000], [c("2026-10-31_2210"), 20], c("2026-12-29_0500"),
  ]);
  assert.deepEqual(borrados, [c("2026-10-30_0300"), c("2026-10-31_2210")]);
});

test("sin nada viejo no llama a borrar", () => {
  const { r, salida, llamadas } = limpiar([c("2026-11-30_1700"), c("2026-12-29_0500")]);
  assert.equal(r.status, 0, salida);
  assert.ok(!llamadas.some((l) => l.includes("storage rm")));
  assert.match(salida, /nada para borrar/);
});

test("si Google no los borra lo avisa y falla", () => {
  const { r, salida } = limpiar([c("2026-10-27_2037"), c("2026-10-31_2210"), c("2026-12-29_0500")], { falla: "no-borra" });
  assert.equal(r.status, 1);
  assert.match(salida, /AVISO/);
});

test("no muestra las claves del servidor", () => {
  const { salida } = limpiar([c("2026-10-27_2037"), c("2026-10-31_2210"), c("2026-12-29_0500")]);
  assert.ok(!salida.includes("no-mostrar-esto"));
});

// deploy/programar-respaldos.sh, que corre Publicar en el servidor, lo deja
// en el cron una vez por día.
function programar(conLimpieza = true, veces = 1) {
  const dir = mkdtempSync(join(tmpdir(), "cron-")).replace(/\\/g, "/");
  const nombres = ["conesa-backup", "conesa-pedir-copia", ...(conLimpieza ? ["conesa-limpiar-respaldos"] : [])];
  for (const n of nombres) writeFileSync(join(dir, n), "#!/usr/bin/env bash\n", { mode: 0o755 });
  const env = { ...process.env, CONESA_BIN: dir, CONESA_CRON: `${dir}/cron-backup`, CONESA_CRON_LIMPIAR: `${dir}/cron-limpiar` };
  let r = spawnSync("bash", ["deploy/programar-respaldos.sh"], { encoding: "utf8", env });
  for (let i = 1; i < veces; i++) r = spawnSync("bash", ["deploy/programar-respaldos.sh"], { encoding: "utf8", env });
  const leer = (n: string) => (existsSync(join(dir, n)) ? readFileSync(join(dir, n), "utf8") : "");
  return { r, salida: r.stdout + r.stderr, dir, backup: leer("cron-backup"), limpiar: leer("cron-limpiar") };
}

test("la limpieza queda programada una vez por día", () => {
  const { r, salida, dir, limpiar: cron } = programar();
  assert.equal(r.status, 0, salida);
  assert.equal(cron, `30 8 * * * root ${dir}/conesa-limpiar-respaldos >> /var/log/conesa-backup.log 2>&1\n`);
  assert.match(programar(true, 2).salida, /limpieza.*ya estaba/);
});

test("si falta la limpieza, los respaldos se programan igual", () => {
  const { r, backup, limpiar: cron } = programar(false);
  assert.equal(r.status, 0);
  assert.match(backup, /conesa-backup/);
  assert.equal(cron, "");
});

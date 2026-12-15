// node --test scripts/pruebas/firewall.test.ts
// El firewall del servidor: a 80 y 443 entra solo Cloudflare (V.0.12.106,
// deploy/firewall-cloudflare.sh). Se prueba lo que escribe ("reglas"), que no
// toca nada: poner las reglas de verdad lo hace el servidor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SCRIPT = "deploy/firewall-cloudflare.sh";
const SIN_RED = "http://127.0.0.1:9/no-hay";

function reglas(v4 = SIN_RED, v6 = SIN_RED): string {
  const r = spawnSync("bash", [SCRIPT, "reglas"], {
    encoding: "utf8",
    env: { ...process.env, CONESA_CF_V4_URL: v4, CONESA_CF_V6_URL: v6 },
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

function archivo(texto: string): string {
  const dir = mkdtempSync(join(tmpdir(), "fw-"));
  const p = join(dir, "lista.txt");
  writeFileSync(p, texto);
  return "file:///" + p.replace(/\\/g, "/").replace(/^\//, "");
}

test("a 80 y 443 entra solo Cloudflare, y el 22 no se toca", () => {
  const t = reglas();
  for (const r of ["173.245.48.0/20", "104.16.0.0/13", "172.64.0.0/13", "131.0.72.0/22", "2606:4700::/32"])
    assert.ok(t.includes(r), `falta ${r}`);
  assert.match(t, /tcp dport \{ 80, 443 \} ip saddr @cloudflare4 accept/);
  assert.match(t, /tcp dport \{ 80, 443 \} drop/);
  assert.match(t, /iif "lo" accept/);
  assert.match(t, /policy accept;/);
  // Los rangos "/22" no son el puerto 22: lo que importa es que toda regla
  // de puertos hable solo de 80 y 443.
  const puertos = t.split("\n").filter((l) => l.includes("dport"));
  assert.equal(puertos.length, 3);
  for (const l of puertos) assert.match(l, /dport \{ 80, 443 \}/);
});

test("la tabla se reemplaza entera: correrlo dos veces no duplica nada", () => {
  const t = reglas();
  const i = t.indexOf("table inet conesa_cloudflare\ndelete table inet conesa_cloudflare\ntable inet conesa_cloudflare {");
  assert.ok(i >= 0);
});

test("usa la lista que publica Cloudflare si se puede bajar", () => {
  const nuevas = ["1.2.3.0/24", "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
    "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22"];
  const t = reglas(archivo(nuevas.join("\n") + "\n"));
  assert.ok(t.includes("1.2.3.0/24"));
  assert.ok(!t.includes("131.0.72.0/22"), "no tiene que mezclar con la guardada");
});

test("si lo que baja no es una lista, usa la guardada", () => {
  const t = reglas(archivo("<html>Cloudflare está caído</html>\n"), archivo("nada\n"));
  assert.ok(t.includes("173.245.48.0/20"));
  assert.ok(t.includes("2400:cb00::/32"));
  assert.ok(!t.includes("html"));
});

test("si la lista viene cortada (muy pocas), usa la guardada", () => {
  const t = reglas(archivo("1.2.3.0/24\n"));
  assert.ok(!t.includes("1.2.3.0/24"));
  assert.ok(t.includes("104.16.0.0/13"));
});

// node --test scripts/pruebas/punto-cc-documentos.test.ts
// Cuenta corriente: qué CUIT o DNI está "en dos fichas" (src/lib/punto-cc.ts).
// Corre la consulta de verdad, sacada del archivo, contra una base chiquita en
// memoria. Los clientes son inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const FUENTE = readFileSync(new URL("../../src/lib/punto-cc.ts", import.meta.url), "utf8");
const consulta = /const repetidos = await db\.\$queryRaw<[^>]*>`([^`]+)`/.exec(FUENTE)?.[1];

function repetidos(fichas: { id: string; cuit: string; dni: string }[]): string[] {
  assert.ok(consulta, "no encontré la consulta de documentos repetidos en punto-cc.ts");
  const db = new DatabaseSync(":memory:");
  db.exec('CREATE TABLE "PuntoCliente" ("id" TEXT PRIMARY KEY, "cuit" TEXT NOT NULL, "dni" TEXT NOT NULL)');
  const alta = db.prepare('INSERT INTO "PuntoCliente" VALUES (?, ?, ?)');
  for (const f of fichas) alta.run(f.id, f.cuit, f.dni);
  return (db.prepare(consulta).all() as { d: string }[]).map((r) => r.d).sort();
}

test("un cliente con el mismo número en CUIT y en DNI no está repetido", () => {
  assert.deepEqual(repetidos([{ id: "a", cuit: "11222333", dni: "11222333" }]), []);
});

test("el mismo documento en dos clientes sí está repetido", () => {
  assert.deepEqual(
    repetidos([
      { id: "a", cuit: "20111111112", dni: "" },
      { id: "b", cuit: "20111111112", dni: "" },
      { id: "c", cuit: "27222222223", dni: "22222222" },
      { id: "d", cuit: "", dni: "22222222" },
      // Uno lo tiene en los dos campos y otro en uno: son dos fichas.
      { id: "e", cuit: "33444555", dni: "33444555" },
      { id: "f", cuit: "", dni: "33444555" },
    ]),
    ["20111111112", "22222222", "33444555"],
  );
});

test("sin documento, o con uno muy corto, no cuenta", () => {
  assert.deepEqual(
    repetidos([
      { id: "a", cuit: "", dni: "" },
      { id: "b", cuit: "", dni: "" },
      { id: "c", cuit: "123", dni: "" },
      { id: "d", cuit: "123", dni: "" },
    ]),
    [],
  );
});

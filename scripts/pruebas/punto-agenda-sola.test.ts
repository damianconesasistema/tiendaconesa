import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// V.0.12.167. Damián, con un pago que había agendado otro usuario: "cuando se
// carga agendar un pago debería actualizarse sola la página cuando se termina
// de cargar para verlo".
const fuente = readFileSync(new URL("../../src/app/sistema/punto.ts", import.meta.url), "utf8").replace(/\\\\/g, "\\");
const bloque = (n: string) => {
  const m = new RegExp(`/\\* \\[${n}:ini\\] \\*/([\\s\\S]*?)/\\* \\[${n}:fin\\] \\*/`).exec(fuente);
  assert.ok(m, `falta el bloque [${n}]`);
  return m[1];
};
type Resp = { pagos?: { id: string; sucursal?: string }[]; avisos?: null; hoy?: string; error?: string };
function armar() {
  const el = { hidden: false }, PG = { d: null as Resp | null, error: "", avisos: null, ver: "pend", sit: "", busca: "", tipo: "", cols: {} as Record<string, unknown> };
  const pedidos: ((r: Resp) => void)[] = [];
  let pintadas = 0;
  const f = new Function("document", "PG", "puede", "pedirJson", "PG_URL", "pintarListaPg", "pintarAvisoPagos",
    `${bloque("pgtraer")}; return { pintarPagos };`)(
    { getElementById: () => el }, PG, () => true, () => new Promise((ok) => pedidos.push(ok)), "/pagos", () => { pintadas++; }, () => {},
  ) as { pintarPagos: (sola?: boolean) => Promise<void> };
  return { PG, pedidos, pintarPagos: f.pintarPagos, pintadas: () => pintadas };
}
const con = (...ids: string[]): Resp => ({ pagos: ids.map((id) => ({ id })), avisos: null, hoy: "2026-12-28" });

test("la agenda abierta trae sola lo que cargó otro, y si no hay nada nuevo no se repinta", async () => {
  const a = armar();
  let p = a.pintarPagos(); a.pedidos[0](con("a")); await p;
  const antes = a.pintadas();
  p = a.pintarPagos(true); a.pedidos[1](con("a")); await p;
  assert.equal(a.pintadas(), antes, "igual que antes: no se toca la pantalla");
  p = a.pintarPagos(true); a.pedidos[2](con("a", "b")); await p;
  assert.equal(a.pintadas(), antes + 1);
  assert.equal(a.PG.d!.pagos!.length, 2);
});

test("una respuesta vieja que llega tarde no tapa el pago recién agendado", async () => {
  const a = armar();
  const vieja = a.pintarPagos(true), nueva = a.pintarPagos();
  a.pedidos[1](con("a", "nuevo")); await nueva;
  a.pedidos[0](con("a")); await vieja;
  assert.equal(a.PG.d!.pagos!.length, 2);
});

test("si la vuelta sola falla, queda lo que se estaba viendo, sin cartel de error", async () => {
  const a = armar();
  let p = a.pintarPagos(); a.pedidos[0](con("a")); await p;
  p = a.pintarPagos(true); a.pedidos[1]({ error: "No hay conexión" }); await p;
  assert.equal(a.PG.d!.pagos!.length, 1);
  assert.equal(a.PG.error, "");
});

test("la vuelta de cada 15 segundos incluye la agenda, en Gerencia y en Proveedores", () => {
  const f = /async function refrescarTodo\(\)\{[\s\S]*?\n\}/.exec(fuente);
  assert.ok(f);
  assert.match(f[0], /v === "cuentas" \|\| v === "proveedores"[^\n]*pintarPagos\(true\)/);
});

test("recién agendado se ve aunque hubiera un filtro que lo tapaba", () => {
  const armarVer = (tapado: boolean) => {
    const PG = { ver: "pagados", sit: "vencido", busca: "luz", tipo: "gasto", cols: { forma: 1 } as Record<string, unknown> };
    const campos: Record<string, { value: string }> = { pgVer: { value: "pagados" }, pgBusca: { value: "luz" }, pgTipo: { value: "gasto" } };
    let pintadas = 0, marcada = "";
    const fila = { classList: { add: (c: string) => { marcada = c; }, remove: () => {} }, scrollIntoView: () => {} };
    const document = {
      getElementById: (id: string) => campos[id],
      querySelector: () => (!tapado || pintadas ? { closest: () => fila } : null),
    };
    new Function("document", "PG", "pintarListaPg", "setTimeout", `${bloque("pgver")}; pgMostrar("n1");`)(document, PG, () => { pintadas++; }, () => 0);
    return { PG, campos, pintadas, marcada };
  };
  const t = armarVer(true);
  assert.deepEqual(t.PG, { ver: "pend", sit: "", busca: "", tipo: "", cols: {} });
  assert.deepEqual([t.campos.pgVer.value, t.campos.pgBusca.value, t.campos.pgTipo.value], ["pend", "", ""]);
  assert.equal(t.marcada, "pg-recien");
  const v = armarVer(false);
  assert.equal(v.PG.busca, "luz", "si ya se ve, el filtro queda");
  assert.equal(v.marcada, "pg-recien");
});

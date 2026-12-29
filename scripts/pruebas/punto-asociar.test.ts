// node --test scripts/pruebas/punto-asociar.test.ts
// Asociar los artículos con los proveedores de la lista (V.0.11.288).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aplicarAsociaciones,
  claveAsoc,
  esRubroGbp,
  limpiarAsociaciones,
  proveedorAsociado,
} from "../../src/lib/punto-asociar-reglas.ts";

const asoc = {
  porNombre: { [claveAsoc("COOPERATIVA FENIX LTDA")]: "COOP.FENIX LTDA.", [claveAsoc("CAÑOS BRAGANZA")]: "BRAGANZA SA" },
  porMarca: { [claveAsoc("TST")]: "TST SA" },
};

test("rubro de GBP o proveedor", () => {
  assert.equal(esRubroGbp("09.SANITARIOS"), true);
  assert.equal(esRubroGbp("20.ZISCONTINUADOS"), true);
  assert.equal(esRubroGbp(""), true);
  assert.equal(esRubroGbp("FV S.A."), false);
  assert.equal(esRubroGbp("F.S.JUSTO"), false);
});

test("el proveedor asociado: por nombre, o por marca si trae un rubro", () => {
  assert.equal(proveedorAsociado({ cat: "COOPERATIVA FENIX LTDA", prov: "FENIX" }, asoc), "COOP.FENIX LTDA.");
  assert.equal(proveedorAsociado({ cat: "Caños Braganza ", prov: "BRAGANZA" }, asoc), "BRAGANZA SA");
  assert.equal(proveedorAsociado({ cat: "09.SANITARIOS", prov: "TST" }, asoc), "TST SA");
  // Un proveedor que no está asociado queda como está, aunque la marca sí lo esté.
  assert.equal(proveedorAsociado({ cat: "FV S.A.", prov: "TST" }, asoc), "FV S.A.");
  assert.equal(proveedorAsociado({ cat: "09.SANITARIOS", prov: "PIAZZA" }, asoc), "09.SANITARIOS");
});

test("aplicar: cambia solo los asociados y guarda el de GBP", () => {
  const arts = [{ cod: "1", cat: "09.SANITARIOS", prov: "TST" }, { cod: "2", cat: "FV S.A.", prov: "FV" }];
  const r = aplicarAsociaciones(arts, asoc);
  assert.deepEqual(r[0], { cod: "1", cat: "TST SA", prov: "TST", catGbp: "09.SANITARIOS" });
  assert.equal(r[1], arts[1]);
  assert.deepEqual(aplicarAsociaciones(arts, { porNombre: {}, porMarca: {} }), arts);
});

// V.0.12.49. Damián: "porque pones caños braganza, es braganza s.a." (GBP
// les manda la marca "CAÑOS BRAGANZA").
test("marcas: se ve el nombre corregido y la de GBP queda en provGbp", () => {
  const conMarcas = { ...asoc, marcas: { [claveAsoc("CAÑOS BRAGANZA")]: "BRAGANZA SA", [claveAsoc("TST")]: "TST" } };
  const arts = [
    { cod: "B02-04", cat: "CAÑOS BRAGANZA", prov: "CAÑOS BRAGANZA" },
    { cod: "1", cat: "09.SANITARIOS", prov: "Caños Braganza" },
    { cod: "2", cat: "FV S.A.", prov: "TST" },
    { cod: "3", cat: "FV S.A.", prov: "FV" },
  ];
  const r = aplicarAsociaciones(arts, conMarcas);
  assert.deepEqual(r[0], { cod: "B02-04", cat: "BRAGANZA SA", prov: "BRAGANZA SA", catGbp: "CAÑOS BRAGANZA", provGbp: "CAÑOS BRAGANZA" });
  // El proveedor por marca se busca con la marca de GBP, no con la corregida.
  assert.deepEqual(r[1], { cod: "1", cat: "09.SANITARIOS", prov: "BRAGANZA SA", provGbp: "Caños Braganza" });
  // Si ya se llama así, no cambia nada.
  assert.equal(r[2], arts[2]);
  assert.equal(r[3], arts[3]);
});

test("limpiar: las marcas solo si vienen", () => {
  const a = limpiarAsociaciones({ porNombre: {}, porMarca: {}, marcas: { "Caños Braganza": " BRAGANZA SA ", Y: "" } });
  assert.deepEqual(a, { porNombre: {}, porMarca: {}, marcas: { CANOSBRAGANZA: "BRAGANZA SA" } });
  const b = limpiarAsociaciones({ porNombre: {}, porMarca: {} });
  assert.equal(typeof b === "object" && b.marcas, undefined);
  assert.equal(typeof limpiarAsociaciones({ marcas: [] }), "string");
});

test("limpiar: claves normalizadas, lo vacío se saca", () => {
  const a = limpiarAsociaciones({ porNombre: { "Cooperativa Fénix Ltda": " COOP.FENIX LTDA. ", "X": "" }, porMarca: { tst: "TST SA" } });
  assert.deepEqual(a, { porNombre: { COOPERATIVAFENIXLTDA: "COOP.FENIX LTDA." }, porMarca: { TST: "TST SA" } });
  assert.equal(typeof limpiarAsociaciones(null), "string");
  assert.equal(typeof limpiarAsociaciones({ porNombre: [] }), "string");
});

// V.0.12.164. Damián, con el mismo proveedor dos veces en el filtro de
// Artículos: "debería ser uno solo, unificalo". Datos inventados.
test("el mismo proveedor escrito con otros puntos o espacios va con el nombre de la lista", () => {
  const con = { porNombre: {}, porMarca: { [claveAsoc("PLASTI")]: "PLASTICOS INVENTADOS SA" }, lista: ["PLASTICOS INVENTADOS SA", "GRIFOS 22 S.R.L."] };
  const arts = [
    { cod: "1", cat: "PLASTICOS INVENTADOS S.A.", prov: "PLASTI" },
    { cod: "2", cat: "09.SANITARIOS", prov: "PLASTI" },
    { cod: "3", cat: "Grifos22 SRL", prov: "G22" },
    { cod: "4", cat: "OTRO QUE NO ESTA S.A.", prov: "OTRO" },
    { cod: "5", cat: "FV S.A.", prov: "FV", proveedor: "GRIFOS 22 SRL" },
    { cod: "6", cat: "PLASTICOS INVENTADOS SA", prov: "PLASTI" },
  ];
  const r = aplicarAsociaciones(arts, con);
  assert.deepEqual(r.map((a) => a.cat), [
    "PLASTICOS INVENTADOS SA", "PLASTICOS INVENTADOS SA", "GRIFOS 22 S.R.L.", "OTRO QUE NO ESTA S.A.", "GRIFOS 22 S.R.L.", "PLASTICOS INVENTADOS SA",
  ]);
  // Lo de GBP queda, para la ventana de asociar y para volver atrás.
  assert.equal((r[0] as { catGbp?: string }).catGbp, "PLASTICOS INVENTADOS S.A.");
  assert.equal(r[3], arts[3]);
  assert.equal(r[5], arts[5]);
  // Si la lista tiene dos que se escriben casi igual, manda la primera.
  assert.equal(aplicarAsociaciones([arts[0]], { ...con, porMarca: {}, lista: ["PLASTICOS INVENTADOS SA", "PLASTICOS INVENTADOS S.A."] })[0].cat, "PLASTICOS INVENTADOS SA");
  // Sin la lista (no se pudo leer), con lo ya asociado alcanza.
  assert.equal(aplicarAsociaciones([arts[0]], { ...con, lista: undefined })[0].cat, "PLASTICOS INVENTADOS SA");
  // Un rubro de GBP nunca se toma por proveedor.
  assert.equal(aplicarAsociaciones([{ cat: "09.SANITARIOS", prov: "X" }], { porNombre: {}, porMarca: {}, lista: ["09 SANITARIOS"] })[0].cat, "09.SANITARIOS");
});

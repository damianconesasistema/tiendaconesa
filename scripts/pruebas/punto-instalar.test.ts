// node --test scripts/pruebas/punto-instalar.test.ts
// V.0.12.195 (Damián, 30/12/2026: "que el sistema se instale con un acceso
// directo en la pc ... para que ingresen haciendo doble click y ya cargue el
// login"). Desde la V.0.12.61 se ofrecía solo en el celular.
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { dondeInstala, navegadorDe, pasosInstalar } from "../../src/lib/punto-instalar.ts";

const de = (r: string) => new URL("../../" + r, import.meta.url);
const fuente = readFileSync(de("src/app/sistema/punto.ts"), "utf8");
type O = { instalada?: boolean; cerrado?: boolean; celu?: boolean; ios?: boolean; pc?: boolean; evento?: boolean };
const que = (o: O) => {
  const b = /\/\* \[instalar:ini\] \*\/([\s\S]*?)\/\* \[instalar:fin\] \*\//.exec(fuente);
  assert.ok(b, "falta el bloque [instalar]");
  return (new Function(`${b[1].replace(/\\\\/g, "\\")}; return queInstalar;`)() as (o: O) => string | null)(o);
};

test("en la compu se ofrece cuando el navegador lo permite", () => {
  assert.equal(que({ pc: true, evento: true }), "pc");
  assert.equal(que({ pc: true }), null, "sin permiso del navegador no hay nada que ofrecer");
});

test("en el celular, como siempre", () => {
  assert.equal(que({ celu: true, evento: true }), "celu");
  assert.equal(que({ celu: true }), null);
  assert.equal(que({ celu: true, ios: true }), "ios", "el iPhone no avisa: van los pasos");
  assert.equal(que({ evento: true }), null, "una tablet grande: ni compu ni celular");
});

test("instalado, o si dijo «Ahora no», no insiste", () => {
  for (const o of [{ pc: true }, { celu: true }, { celu: true, ios: true }]) {
    assert.equal(que({ ...o, evento: true, instalada: true }), null);
    assert.equal(que({ ...o, evento: true, cerrado: true }), null);
  }
});

test("el ícono abre Punto, que sin sesión manda al ingreso", () => {
  const m = JSON.parse(readFileSync(de("public/punto-manifest.json"), "utf8"));
  assert.equal(m.start_url, "/sistema");
  assert.equal(m.display, "standalone");
  assert.ok("/sistema/entrar".startsWith(m.scope), "el ingreso se abre en la misma ventana");
  for (const t of ["192x192", "512x512"]) {
    const i = m.icons.find((x: { sizes: string }) => x.sizes === t);
    assert.ok(i && existsSync(de("public" + i.src)), "falta el ícono " + t);
  }
});

test("si el navegador no lo ofrece solo, los pasos son los de ese navegador", () => {
  assert.match(pasosInstalar("chrome").join(" "), /Instalar página como app/);
  assert.match(pasosInstalar("edge").join(" "), /barra de direcciones/);
  assert.match(pasosInstalar("edge").join(" "), /escritorio/);
  assert.match(pasosInstalar("otro").join(" "), /Chrome o Edge/);
});

// V.0.12.202. Damián, 30/12/2026: "lo del ingreso que instala la app podés
// hacerlo también para celulares". El botón del ingreso, según el aparato.
const UA = {
  win: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36",
  edge: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36 Edg/149.0.0.0",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15",
  android: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Mobile Safari/537.36",
  tabletAndroid: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36",
  samsung: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36",
  firefox: "Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0",
  instagramAndroid: "Mozilla/5.0 (Linux; Android 15; SM-A555M; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/149.0.0.0 Mobile Safari/537.36 Instagram 400.0.0",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
  iphoneChrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/149.0.0.0 Mobile/15E148 Safari/604.1",
  iphoneFacebook: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/500.0.0]",
};

test("el botón del ingreso sabe si es una compu, un Android o un iPhone", () => {
  assert.equal(dondeInstala({ agente: UA.win, toques: 0, fino: true }), "pc");
  assert.equal(dondeInstala({ agente: UA.win, toques: 10, fino: true }), "pc", "notebook con pantalla táctil");
  assert.equal(dondeInstala({ agente: UA.mac, toques: 0, fino: true }), "pc");
  assert.equal(dondeInstala({ agente: UA.android, toques: 5, fino: false }), "android");
  assert.equal(dondeInstala({ agente: UA.android, toques: 5, fino: true }), "android", "celular con lápiz");
  assert.equal(dondeInstala({ agente: UA.tabletAndroid, toques: 5, fino: false }), "android", "una tablet que se hace pasar por compu");
  assert.equal(dondeInstala({ agente: UA.iphone, toques: 5, fino: false }), "ios");
  assert.equal(dondeInstala({ agente: UA.mac, toques: 5, fino: false }), "ios", "el iPad dice que es una Mac");
});

test("los pasos del celular son los de ese celular", () => {
  const pasos = (agente: string, donde: "android" | "ios") => pasosInstalar(navegadorDe(agente, true, donde)).join(" ");
  assert.match(pasos(UA.android, "android"), /tres puntitos.*Instalar y crear acceso directo.*Agregar a la pantalla principal/);
  for (const x of [UA.iphone, UA.iphoneChrome]) assert.match(pasos(x, "ios"), /Compartir.*Agregar a Inicio.*Agregar/);
  for (const x of [UA.samsung, UA.firefox, UA.instagramAndroid]) assert.match(pasos(x, "android"), /con Chrome/, x);
  assert.match(pasos(UA.iphoneFacebook, "ios"), /con Safari/, "adentro de Facebook o Instagram no se puede");
  for (const x of [UA.android, UA.iphone]) assert.doesNotMatch(pasos(x, x === UA.android ? "android" : "ios"), /escritorio|compu/);
});

test("en la compu sigue como estaba", () => {
  assert.equal(navegadorDe(UA.win, true), "chrome");
  assert.equal(navegadorDe(UA.edge, true), "edge");
  assert.equal(navegadorDe(UA.mac, false), "otro");
});

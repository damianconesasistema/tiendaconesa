// node --test scripts/pruebas/web-push.test.ts
// V.0.12.72: los avisos al celular (Web Push, RFC 8291 y RFC 8292), con
// node:crypto y sin librerías de afuera.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import { cifrarPush, clavesVapidNuevas, firmaVapid, limpiarSuscripcion } from "../../src/lib/web-push.ts";

const b64 = (s: string) => Buffer.from(s, "base64url");

// RFC 8291, apéndice A: el ejemplo completo.
const UA_PUBLICA = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const UA_PRIVADA = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94";
const AS_PRIVADA = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";
const AS_PUBLICA = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
const AUTH = "BTBZMqHH6r4Tts7J_aSIgg";
const SAL = "DGv6ra1nlYgDCS1FRnbzlw";
const TEXTO = "When I grow up, I want to be a watermelon";
const CUERPO =
  "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN";

test("el ejemplo del RFC es coherente (las claves públicas salen de las privadas)", () => {
  const ua = createECDH("prime256v1"); ua.setPrivateKey(b64(UA_PRIVADA));
  assert.equal(ua.getPublicKey().toString("base64url"), UA_PUBLICA);
  const as = createECDH("prime256v1"); as.setPrivateKey(b64(AS_PRIVADA));
  assert.equal(as.getPublicKey().toString("base64url"), AS_PUBLICA);
});

test("cifrado: da exactamente el cuerpo del ejemplo del RFC 8291", () => {
  const c = cifrarPush(TEXTO, UA_PUBLICA, AUTH, { sal: b64(SAL), privada: b64(AS_PRIVADA) });
  assert.equal(c.toString("base64url"), CUERPO);
});

test("cifrado: el celular lo puede descifrar (con claves nuevas cada vez)", () => {
  const ua = createECDH("prime256v1"); ua.generateKeys();
  const auth = Buffer.from("0123456789abcdef");
  const c = cifrarPush('{"titulo":"Pagos: 1 vence hoy"}', ua.getPublicKey().toString("base64url"), auth.toString("base64url"));
  const sal = c.subarray(0, 16), largo = c[20], asPub = c.subarray(21, 21 + largo), cifrado = c.subarray(21 + largo);
  assert.equal(c.readUInt32BE(16), 4096);
  const ikm = Buffer.from(hkdfSync("sha256", ua.computeSecret(asPub), auth,
    Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), asPub]), 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, sal, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, sal, Buffer.from("Content-Encoding: nonce\0"), 12));
  const d = createDecipheriv("aes-128-gcm", cek, nonce);
  d.setAuthTag(cifrado.subarray(cifrado.length - 16));
  const plano = Buffer.concat([d.update(cifrado.subarray(0, cifrado.length - 16)), d.final()]);
  assert.equal(plano[plano.length - 1], 2);
  assert.equal(plano.subarray(0, plano.length - 1).toString(), '{"titulo":"Pagos: 1 vence hoy"}');
  // Cada envío usa otra sal y otra clave.
  const otro = cifrarPush("x", ua.getPublicKey().toString("base64url"), auth.toString("base64url"));
  assert.notEqual(otro.subarray(0, 16).toString("hex"), sal.toString("hex"));
});

test("firma VAPID: un JWT ES256 que se verifica con la clave pública", () => {
  const c = clavesVapidNuevas();
  assert.equal(b64(c.publica).length, 65);
  assert.equal(b64(c.privada).length, 32);
  const f = firmaVapid("https://fcm.googleapis.com/fcm/send/abc:def", c, "https://conesa.com.ar", 1_800_000_000_000);
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(f);
  assert.ok(m, f);
  const [h, p, s] = m![1].split(".");
  assert.deepEqual(JSON.parse(b64(h).toString()), { typ: "JWT", alg: "ES256" });
  assert.deepEqual(JSON.parse(b64(p).toString()), { aud: "https://fcm.googleapis.com", exp: 1_800_000_000 + 12 * 3600, sub: "https://conesa.com.ar" });
  assert.equal(m![2], c.publica);
  const pub = b64(c.publica);
  const clave = createPublicKey({
    key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") },
    format: "jwk",
  });
  assert.ok(verify("sha256", Buffer.from(h + "." + p), { key: clave, dsaEncoding: "ieee-p1363" }, b64(s)));
});

test("suscripción: solo de los servicios de avisos conocidos y con las claves bien", () => {
  const keys = { p256dh: UA_PUBLICA, auth: AUTH };
  assert.deepEqual(limpiarSuscripcion({ endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys }),
    { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: UA_PUBLICA, auth: AUTH });
  for (const ok of [
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/QK1",
    "https://wns2-bn3p.notify.windows.com/w/?token=abc",
  ]) assert.equal(typeof limpiarSuscripcion({ endpoint: ok, keys }), "object", ok);
  for (const mal of [
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://evil.example.com/push",
    "https://fcm.googleapis.com.evil.com/x",
    "https://169.254.169.254/latest",
    "",
  ]) assert.equal(typeof limpiarSuscripcion({ endpoint: mal, keys }), "string", mal);
  assert.equal(typeof limpiarSuscripcion({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "corta", auth: AUTH } }), "string");
  assert.equal(typeof limpiarSuscripcion({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: UA_PUBLICA, auth: "AAAA" } }), "string");
  assert.equal(typeof limpiarSuscripcion(null), "string");
});

test("el aviso sale con la etiqueta que le pasan", async () => {
  const { mandarPush } = await import("../../src/lib/web-push.ts");
  const ec = createECDH("prime256v1");
  ec.generateKeys();
  const s = { endpoint: "https://fcm.googleapis.com/fcm/send/inventado", p256dh: ec.getPublicKey().toString("base64url"), auth: randomBytes(16).toString("base64url") };
  const antes = globalThis.fetch;
  let cab: Record<string, string> = {};
  globalThis.fetch = (async (_u: string, o: { headers: Record<string, string> }) => ((cab = o.headers), new Response(null, { status: 201 }))) as unknown as typeof fetch;
  try {
    assert.equal((await mandarPush(s, "hola", clavesVapidNuevas(), "https://ejemplo.invalid", "cumples")).ok, true);
  } finally {
    globalThis.fetch = antes;
  }
  assert.equal(cab.Topic, "cumples");
});

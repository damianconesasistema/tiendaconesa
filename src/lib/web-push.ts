import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from "node:crypto";

// V.0.12.72: los avisos al celular por Web Push, con node:crypto y sin
// librerías de afuera. Damián eligió "Notificación de Punto" en vez de
// WhatsApp para los vencimientos de la agenda de pagos.
//
// - El celular, al prender los avisos, da una "suscripción": la dirección de
//   su servicio de avisos (Google, Mozilla, Apple o Microsoft) y dos claves.
// - Punto le manda el aviso a esa dirección cifrado para ese celular (RFC
//   8291, aes128gcm) y firmado con las claves de Punto (VAPID, RFC 8292).
//
// Probado contra el ejemplo del RFC 8291 (scripts/pruebas/web-push.test.ts).

export type ClavesVapid = { publica: string; privada: string };
export type Suscripcion = { endpoint: string; p256dh: string; auth: string };

/** Las claves de Punto para firmar los avisos (se crean una vez y se guardan). */
export function clavesVapidNuevas(): ClavesVapid {
  const e = createECDH("prime256v1");
  e.generateKeys();
  return { publica: e.getPublicKey().toString("base64url"), privada: e.getPrivateKey().toString("base64url") };
}

/** El encabezado Authorization: un JWT ES256 para el servicio de avisos de
 *  esa dirección, que vence en 12 horas. */
export function firmaVapid(endpoint: string, claves: ClavesVapid, sujeto: string, ahora = Date.now()): string {
  const pub = Buffer.from(claves.publica, "base64url");
  const clave = createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      d: claves.privada,
      x: pub.subarray(1, 33).toString("base64url"),
      y: pub.subarray(33, 65).toString("base64url"),
    },
    format: "jwk",
  });
  const parte = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const datos = parte({ typ: "JWT", alg: "ES256" }) + "." +
    parte({ aud: new URL(endpoint).origin, exp: Math.floor(ahora / 1000) + 12 * 3600, sub: sujeto });
  const firma = sign("sha256", Buffer.from(datos), { key: clave, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `vapid t=${datos}.${firma}, k=${claves.publica}`;
}

/** El cuerpo cifrado para ese celular (RFC 8291). "prueba" fija la sal y la
 *  clave de este envío: solo para comparar con el ejemplo del RFC. */
export function cifrarPush(texto: string | Buffer, p256dh: string, auth: string, prueba?: { sal: Buffer; privada: Buffer }): Buffer {
  const ua = Buffer.from(p256dh, "base64url");
  const secreto = Buffer.from(auth, "base64url");
  if (ua.length !== 65 || ua[0] !== 4 || secreto.length !== 16) throw new Error("Las claves de ese celular no son válidas.");
  const e = createECDH("prime256v1");
  if (prueba) e.setPrivateKey(prueba.privada);
  else e.generateKeys();
  const asPub = e.getPublicKey();
  const ikm = Buffer.from(
    hkdfSync("sha256", e.computeSecret(ua), secreto, Buffer.concat([Buffer.from("WebPush: info\0"), ua, asPub]), 32),
  );
  const sal = prueba?.sal ?? randomBytes(16);
  const cek = Buffer.from(hkdfSync("sha256", ikm, sal, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, sal, Buffer.from("Content-Encoding: nonce\0"), 12));
  const c = createCipheriv("aes-128-gcm", cek, nonce);
  // Un solo registro: el texto y el delimitador 0x02 (sin relleno).
  const cifrado = Buffer.concat([c.update(Buffer.concat([Buffer.from(texto), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([sal, rs, Buffer.from([asPub.length]), asPub, cifrado]);
}

/** Los servicios de avisos de los navegadores: Punto no le manda nada a
 *  ninguna otra dirección (que nadie lo use para pegarle a otro lado). */
const SERVICIOS: readonly RegExp[] = [
  /^fcm\.googleapis\.com$/,
  /^([a-z0-9-]+\.)*push\.services\.mozilla\.com$/,
  /^([a-z0-9-]+\.)*push\.apple\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];

/** Lo que manda la página al prender los avisos (PushSubscription.toJSON()). */
export function limpiarSuscripcion(x: unknown): Suscripcion | string {
  const o = (x && typeof x === "object" ? x : {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = typeof o.endpoint === "string" ? o.endpoint.trim() : "";
  let u: URL;
  try {
    u = new URL(endpoint);
  } catch {
    return "El navegador no dio la dirección para los avisos.";
  }
  if (u.protocol !== "https:" || endpoint.length > 1000 || !SERVICIOS.some((r) => r.test(u.hostname)))
    return "Ese navegador usa un servicio de avisos que Punto no conoce.";
  const p256dh = typeof o.keys?.p256dh === "string" ? o.keys.p256dh.trim() : "";
  const auth = typeof o.keys?.auth === "string" ? o.keys.auth.trim() : "";
  const pk = Buffer.from(p256dh, "base64url"), au = Buffer.from(auth, "base64url");
  if (pk.length !== 65 || pk[0] !== 4 || au.length !== 16) return "El navegador no dio bien las claves para los avisos.";
  return { endpoint, p256dh, auth };
}

/** Manda un aviso. tema: si el celular estuvo apagado, el nuevo reemplaza al
 *  que quedó esperando con el MISMO tema (el de mañana al de hoy). Cada clase
 *  de aviso va con el suyo: hasta V.0.12.101 iban todos con uno solo y el de
 *  cumpleaños podía tapar al de pagos. Hasta 32 letras, números, - o _
 *  (RFC 8030). "vencida" = ese celular ya no los recibe (apagó los
 *  avisos o desinstaló): hay que borrar la suscripción. */
export async function mandarPush(
  s: Suscripcion,
  texto: string,
  claves: ClavesVapid,
  sujeto: string,
  tema: string,
  horas = 20,
): Promise<{ ok: boolean; status: number; vencida: boolean; detalle: string }> {
  const r = await fetch(s.endpoint, {
    method: "POST",
    headers: {
      Authorization: firmaVapid(s.endpoint, claves, sujeto),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(horas * 3600),
      Urgency: "normal",
      Topic: tema,
    },
    body: new Uint8Array(cifrarPush(texto, s.p256dh, s.auth)),
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  // Si no salió, lo que contestó el servicio (para el Registro).
  const detalle = r.ok ? "" : (await r.text().catch(() => "")).replace(/\s+/g, " ").trim().slice(0, 200);
  return { ok: r.ok, status: r.status, vencida: r.status === 404 || r.status === 410, detalle };
}

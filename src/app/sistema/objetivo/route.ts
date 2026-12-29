import { registrar } from "@/lib/actividad";
import { prisma } from "@/lib/db";
import { limpiarObjetivo } from "@/lib/punto-objetivo-reglas";
import { puedePunto } from "@/lib/punto-permisos";
import { sinGerencia } from "@/lib/punto-pin-reglas";
import { yoPunto } from "@/lib/punto-yo";
import { quienEntra } from "../clave";

// El margen objetivo (V.0.12.187). Damián, 29/12/2026: "el margen objetivo le
// puse 25 y no toma el cambio". Vivía en la pantalla y al recargar volvía a 35:
// ahora queda en Setting, igual para todas las compus y las tres sucursales.
//   GET  -> {objetivo: numero | null}
//   POST {yo, objetivo} -> {ok, objetivo} (permiso «Rentabilidad»)
// Los errores van con 200 y {error}: Cloudflare tapa los 5xx.

export const dynamic = "force-dynamic";

const CLAVE = "punto.margen.objetivo";

function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store, max-age=0" },
  });
}

export async function GET(): Promise<Response> {
  if ((await quienEntra()) !== "ok") return json({ error: "Tenés que entrar con tu usuario." }, 401);
  try {
    const f = await prisma.setting.findUnique({ where: { key: CLAVE } });
    return json({ objetivo: f ? limpiarObjetivo(f.value) : null });
  } catch {
    return json({ error: "No pude leer el margen objetivo: probá de nuevo en un momento." });
  }
}

export async function POST(req: Request): Promise<Response> {
  if ((await quienEntra()) !== "ok") return json({ error: "Se cerró tu sesión: entrá de nuevo con tu usuario." }, 401);
  let cuerpo: { objetivo?: unknown; yo?: unknown };
  try {
    cuerpo = (await req.json()) as typeof cuerpo;
  } catch {
    return json({ error: "No entendí lo que me mandaste." });
  }
  if (!cuerpo || typeof cuerpo !== "object") return json({ error: "No entendí lo que me mandaste." });
  try {
    let yo = await yoPunto();
    if (!yo) return json({ error: "Se cerró tu sesión: entrá de nuevo con tu usuario." }, 401);
    if (yo.cerrada) yo = sinGerencia(yo);
    if (typeof cuerpo.yo === "string" && cuerpo.yo && cuerpo.yo !== yo.usuario)
      return json({ error: `En esta compu ahora entró ${yo.usuario}: recargá la página para seguir con tu usuario. No se guardó nada.` });
    if (!puedePunto(yo.permisos, "renta")) return json({ error: "El margen objetivo lo cambia quien tiene el permiso «Rentabilidad»." });
    const objetivo = limpiarObjetivo(cuerpo.objetivo);
    if (objetivo === null) return json({ error: "El margen objetivo va de 0 a 90." });
    const value = String(objetivo);
    await prisma.setting.upsert({ where: { key: CLAVE }, create: { key: CLAVE, value }, update: { value } });
    await registrar("Punto: cambió el margen objetivo", `${value.replace(".", ",")} %`, yo.usuario);
    return json({ ok: true, objetivo });
  } catch {
    return json({ error: "No se pudo guardar el margen objetivo: probá de nuevo en un momento." });
  }
}

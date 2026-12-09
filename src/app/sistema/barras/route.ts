import { registrar } from "@/lib/actividad";
import { leerArticulos } from "@/lib/punto-articulos";
import { limpiarCodigoBarras } from "@/lib/punto-barras";
import { guardarBarra, leerBarras } from "@/lib/punto-barras-guardar";
import { yoPunto } from "@/lib/punto-yo";
import { quienEntra } from "../clave";

// Los codigos de barras de fabrica que Punto aprende (V.0.12.59, ver
// src/lib/punto-barras.ts). Con usuario de Punto:
// GET -> {barras: {codigo de barras: codigo de Punto}}.
// POST {yo, codigo, cod}: ese codigo de barras es ese articulo. Lo hace el
// vendedor en la Venta, cuando el escaner lee uno que Punto no conoce.

export const dynamic = "force-dynamic";

function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store, max-age=0" },
  });
}

export async function GET(): Promise<Response> {
  if ((await quienEntra()) !== "ok") return json({ error: "Tenés que entrar con tu usuario." }, 401);
  try {
    return json({ ok: true, barras: await leerBarras() });
  } catch {
    return json({ error: "No pude leer los códigos de barras: probá de nuevo en un momento." });
  }
}

export async function POST(req: Request): Promise<Response> {
  if ((await quienEntra()) !== "ok") return json({ error: "Tenés que entrar con tu usuario." }, 401);
  let yo: Awaited<ReturnType<typeof yoPunto>>;
  try {
    yo = await yoPunto();
  } catch {
    return json({ error: "No pude leer tu usuario: probá de nuevo en un momento." });
  }
  if (!yo) return json({ error: "Tenés que entrar con tu usuario." }, 401);
  let cuerpo: { yo?: unknown; codigo?: unknown; cod?: unknown };
  try {
    cuerpo = (await req.json()) as typeof cuerpo;
  } catch {
    return json({ error: "No entendí lo que me mandaste." }, 400);
  }
  if (typeof cuerpo.yo === "string" && cuerpo.yo && cuerpo.yo !== yo.usuario)
    return json({ error: `En esta compu ahora entró ${yo.usuario}: recargá la página para seguir con tu usuario. No se guardó nada.` });
  const codigo = limpiarCodigoBarras(cuerpo.codigo);
  if (!codigo) return json({ error: "Ese código de barras no se puede guardar." }, 400);
  const cod = typeof cuerpo.cod === "string" ? cuerpo.cod.trim().slice(0, 40) : "";
  try {
    const a = cod ? (await leerArticulos()).articulos.find((x) => x && x.cod === cod && !x.eliminado) : null;
    if (!a) return json({ error: "Ese artículo no está en Punto." }, 400);
    const r = await guardarBarra(codigo, cod);
    if (typeof r === "string") return json({ error: r });
    await registrar("Punto: aprendió un código de barras", `${codigo} = ${cod} ${a.tit}`, yo.usuario);
    return json({ ok: true, barras: r });
  } catch {
    return json({ error: "No pude guardar el código de barras: probá de nuevo en un momento." });
  }
}

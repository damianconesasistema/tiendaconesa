import { registrar } from "@/lib/actividad";
import { puedePunto } from "@/lib/punto-permisos";
import { FALTA_PIN } from "@/lib/punto-pin-reglas";
import { yoPunto } from "@/lib/punto-yo";
import { revisarIibb } from "@/lib/transparencia-fiscal";
import { guardarIibbCaba, leerIibbCaba } from "@/lib/transparencia-guardar";
import { quienEntra } from "../clave";

// La alicuota de Ingresos Brutos de CABA que va en la Factura B (V.0.12.158,
// ver src/lib/transparencia-fiscal.ts). La carga Gerencia.
// GET -> {iibb: {sucursal: [{desde, pct, convenio}]}}.
// POST {yo, sucursal, pct, desde, convenio}: suma esa vigencia, o corrige la
//   de esa fecha. POST {yo, sucursal, quitar: fecha}: la saca.

export const dynamic = "force-dynamic";

function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store, max-age=0" },
  });
}

/** El usuario de Gerencia, o la respuesta de por que no. */
async function gerencia(): Promise<{ usuario: string } | Response> {
  if ((await quienEntra()) !== "ok") return json({ error: "Tenés que entrar con tu usuario." }, 401);
  let yo: Awaited<ReturnType<typeof yoPunto>>;
  try {
    yo = await yoPunto();
  } catch {
    return json({ error: "No pude leer tu usuario: probá de nuevo en un momento." });
  }
  if (!yo) return json({ error: "Tenés que entrar con tu usuario." }, 401);
  if (!puedePunto(yo.permisos, "cuentas")) return json({ error: "La alícuota de Ingresos Brutos la carga Gerencia." }, 403);
  if (yo.cerrada) return json(FALTA_PIN);
  return yo;
}

export async function GET(): Promise<Response> {
  const yo = await gerencia();
  if (yo instanceof Response) return yo;
  try {
    return json({ ok: true, iibb: await leerIibbCaba() });
  } catch {
    return json({ error: "No pude leer la alícuota: probá de nuevo en un momento." });
  }
}

export async function POST(req: Request): Promise<Response> {
  const yo = await gerencia();
  if (yo instanceof Response) return yo;
  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "No entendí lo que me mandaste." }, 400);
  }
  if (typeof cuerpo.yo === "string" && cuerpo.yo && cuerpo.yo !== yo.usuario)
    return json({ error: `En esta compu ahora entró ${yo.usuario}: recargá la página para seguir con tu usuario. No se guardó nada.` });
  try {
    if (typeof cuerpo.quitar === "string") {
      const suc = String(cuerpo.sucursal ?? "");
      const estaba = (await leerIibbCaba())[suc]?.find((v) => v.desde === cuerpo.quitar);
      if (!estaba) return json({ error: "Esa alícuota ya no está." });
      const iibb = await guardarIibbCaba(suc, estaba.desde);
      await registrar("Punto: quitó una alícuota de Ingresos Brutos de CABA", `${suc}: ${estaba.pct} % desde ${estaba.desde}`, yo.usuario);
      return json({ ok: true, iibb });
    }
    const r = revisarIibb(cuerpo);
    if (typeof r === "string") return json({ error: r });
    const iibb = await guardarIibbCaba(r.sucursal, r.v);
    await registrar(
      "Punto: cargó la alícuota de Ingresos Brutos de CABA",
      `${r.sucursal}: ${r.v.pct} % desde ${r.v.desde}${r.v.convenio ? ", Convenio Multilateral" : ""}`,
      yo.usuario,
    );
    return json({ ok: true, iibb });
  } catch {
    return json({ error: "No pude guardar la alícuota: probá de nuevo en un momento." });
  }
}

import QRCode from "qrcode";
import { PUNTO_URL } from "@/lib/dominio";
import { leerArticulos } from "@/lib/punto-articulos";
import { rutaQr } from "@/lib/punto-qr";
import { claveQr } from "@/lib/punto-qr-clave";
import { yoPunto } from "@/lib/punto-yo";
import { quienEntra } from "../clave";

// POST /sistema/etiquetas {cods: [...]} (V.0.12.59): las etiquetas con QR de
// esos articulos, para imprimir desde Articulos. Cada una con su nombre, su
// codigo, la direccion de la pagina del precio (firmada, ver
// src/lib/punto-qr.ts) y el QR en SVG. Devuelve {etiquetas: [{cod, tit, url,
// svg}], noEstan}. Con usuario de Punto.

export const dynamic = "force-dynamic";
const MAXIMO = 300;

function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store, max-age=0" },
  });
}

export async function POST(req: Request): Promise<Response> {
  if ((await quienEntra()) !== "ok") return json({ error: "Tenés que entrar con tu usuario." }, 401);
  try {
    if (!(await yoPunto())) return json({ error: "Tenés que entrar con tu usuario." }, 401);
  } catch {
    return json({ error: "No pude leer tu usuario: probá de nuevo en un momento." });
  }
  let cuerpo: { cods?: unknown };
  try {
    cuerpo = (await req.json()) as typeof cuerpo;
  } catch {
    return json({ error: "No entendí lo que me mandaste." }, 400);
  }
  const cods = [
    ...new Set(
      (Array.isArray(cuerpo?.cods) ? cuerpo.cods : [])
        .filter((x): x is string => typeof x === "string")
        .map((x) => x.trim().slice(0, 40))
        .filter(Boolean),
    ),
  ];
  if (!cods.length) return json({ error: "No llegó ningún artículo." }, 400);
  if (cods.length > MAXIMO) return json({ error: `Son más de ${MAXIMO} etiquetas de una vez: imprimilas en tandas.` }, 400);
  try {
    const [g, clave] = await Promise.all([leerArticulos(), claveQr()]);
    const porCod = new Map(g.articulos.filter((a) => a && !a.eliminado).map((a) => [a.cod, a]));
    const etiquetas: { cod: string; tit: string; url: string; svg: string }[] = [];
    let noEstan = 0;
    for (const cod of cods) {
      const a = porCod.get(cod);
      if (!a) {
        noEstan++;
        continue;
      }
      const url = PUNTO_URL + rutaQr(cod, clave);
      const svg = await QRCode.toString(url, { type: "svg", margin: 0, errorCorrectionLevel: "M" });
      etiquetas.push({ cod, tit: a.tit, url, svg });
    }
    return json({ ok: true, etiquetas, noEstan });
  } catch {
    return json({ error: "No pude armar las etiquetas: probá de nuevo en un momento." });
  }
}

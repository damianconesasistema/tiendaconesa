import { registrar } from "@/lib/actividad";
import { leerDeudas, leerEliminados, pagarDeuda } from "@/lib/punto-deuda-envios";
import { limpiarPagoDeuda } from "@/lib/punto-deuda-envios-reglas";
import { nombreSucursalPunto, puedePunto } from "@/lib/punto-permisos";
import { sinGerencia } from "@/lib/punto-pin-reglas";
import { type YoPunto, yoPunto } from "@/lib/punto-yo";
import { quienEntra } from "../../clave";

// Lo que se deben las sucursales entre ellas por la mercadería
// retirada (reglas en src/lib/punto-deuda-envios-reglas.ts). Solo Gerencia: el
// permiso «cuentas», y con el PIN puesto si ese usuario lo tiene.
//
// GET -> {deudas: [{sucursal, deudor, debe, …}], eliminados}: deudor le debe a
//   sucursal; eliminados, los retiros anulados (se eliminan en ../route.ts)
// POST {yo, accion:"pagar", idLocal, de, deudor, monto, cuentaId, cuentaDestinoId, nota}
// Los errores van con 200 y {error}: Cloudflare tapa los 5xx con su página.

export const dynamic = "force-dynamic";

function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "private, no-store, max-age=0",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
    },
  });
}

async function quienSoy(): Promise<YoPunto | Response> {
  if ((await quienEntra()) !== "ok") return json({ error: "Se cerró tu sesión: entrá de nuevo con tu usuario." }, 401);
  let yo: YoPunto | null;
  try {
    yo = await yoPunto();
  } catch {
    return json({ error: "No pude leer los permisos de tu usuario: probá de nuevo en un momento." });
  }
  if (!yo) return json({ error: "Se cerró tu sesión: entrá de nuevo con tu usuario." }, 401);
  if (yo.cerrada) yo = sinGerencia(yo);
  if (!puedePunto(yo.permisos, "cuentas")) return json({ error: "La mercadería por pagar la ve Gerencia." });
  return yo;
}

export async function GET(): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  try {
    const [deudas, eliminados] = await Promise.all([leerDeudas(), leerEliminados()]);
    return json({ deudas, eliminados });
  } catch {
    return json({ error: "No pude leer la mercadería por pagar: probá de nuevo en un momento." });
  }
}

export async function POST(req: Request): Promise<Response> {
  const yo = await quienSoy();
  if (yo instanceof Response) return yo;
  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await req.json()) as Record<string, unknown>;
  } catch {
    return json({ error: "No entendí lo que me mandaste." });
  }
  if (!cuerpo || typeof cuerpo !== "object" || cuerpo.accion !== "pagar") return json({ error: "No entendí lo que me mandaste." });
  if (typeof cuerpo.yo === "string" && cuerpo.yo && cuerpo.yo !== yo.usuario)
    return json({ error: `En esta compu ahora entró ${yo.usuario}: recargá la página para seguir con tu usuario. No se guardó nada.` });
  const p = limpiarPagoDeuda(cuerpo);
  if (typeof p === "string") return json({ error: p });
  try {
    const r = await pagarDeuda(p, yo.usuario);
    if (typeof r === "string") return json({ error: r });
    if (!r.yaEstaba)
      await registrar(
        `Punto: ${nombreSucursalPunto(p.deudor)} le pagó mercadería a ${nombreSucursalPunto(p.de)}`,
        `$ ${p.monto.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · ${r.origen} (${nombreSucursalPunto(p.deudor)}) → ${r.destino} · ${r.detalle}`,
        yo.usuario,
      );
    return json({ ok: true, yaEstaba: r.yaEstaba, deudas: r.deudas });
  } catch {
    return json({ error: "No se pudo guardar el pago: probá de nuevo en un momento." });
  }
}

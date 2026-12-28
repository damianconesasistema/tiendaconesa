import { registrar } from "@/lib/actividad";
import { getAdminSession } from "@/lib/admin-auth";
import { anotarQueCerro, cerrarPase, intentosSinVer, marcarVistos, probarPin, renovarPase } from "@/lib/punto-pin";
import { AVISAR_A, MAX_FALLAS } from "@/lib/punto-pin-reglas";
import { esSucursalPunto, nombreSucursalPunto } from "@/lib/punto-permisos";
import { avisarIntento } from "@/lib/punto-push";
import { quienEntra } from "../clave";

// El PIN para entrar a Gerencia (V.0.12.161; src/lib/punto-pin.ts).
//
// GET -> {intentos, hasta}: los que intentaron entrar y todavía no vio. Solo
//   para Damián (AVISAR_A); a los demás, vacío.
// POST {accion}:
//   - "entrar" {pin, sucursal}: si está bien, el pase; si no, queda anotado,
//     en el Registro y le llega el aviso a Damián.
//   - "seguir": sigue usando Gerencia, el pase vale 10 minutos más.
//   - "cerrar": salió de Gerencia.
//   - "dejar" {sucursal}: cerró la ventana sin poner el PIN.
//   - "visto" {hasta}: Damián ya lo vio.
// El PIN se pone y se saca en Usuarios (../usuarios). Nunca se anota ni se
// contesta. Los errores van con 200 y {error}: Cloudflare tapa los 5xx.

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

const SIN_SESION = "Se cerró tu sesión: entrá de nuevo con tu usuario.";
const horaAR = (t: number) =>
  new Date(t).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" });

export async function GET(): Promise<Response> {
  if ((await quienEntra()) !== "ok") return json({ error: SIN_SESION }, 401);
  const s = await getAdminSession();
  if (!s || !AVISAR_A.includes(s.username)) return json({ intentos: [], hasta: "" });
  try {
    return json(await intentosSinVer());
  } catch {
    return json({ error: "No pude leer los intentos: probá de nuevo en un momento." });
  }
}

export async function POST(req: Request): Promise<Response> {
  const c = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!c || typeof c !== "object" || Array.isArray(c)) return json({ error: "No entendí el pedido." }, 400);
  if (c.accion === "cerrar") {
    // Devolver el pase nunca da de más: no hace falta mirar nada.
    await cerrarPase();
    return json({ ok: true });
  }
  if ((await quienEntra()) !== "ok") return json({ error: SIN_SESION }, 401);
  const s = await getAdminSession();
  if (!s) return json({ error: SIN_SESION }, 401);
  const sucursal = typeof c.sucursal === "string" && esSucursalPunto(c.sucursal) ? c.sucursal : "";
  try {
    if (c.accion === "seguir") return json({ ok: await renovarPase(s) });
    if (c.accion === "dejar") {
      await anotarQueCerro(s.username, sucursal);
      return json({ ok: true });
    }
    if (c.accion === "visto") {
      const hasta = new Date(typeof c.hasta === "string" ? c.hasta : "");
      if (!AVISAR_A.includes(s.username) || Number.isNaN(hasta.getTime())) return json({ error: "No entendí qué ya viste." }, 400);
      await marcarVistos(hasta);
      return json({ ok: true });
    }
    if (c.accion !== "entrar") return json({ error: "No entendí qué hacer." }, 400);

    const r = await probarPin(s, c.pin, sucursal);
    if (r.como === "sin-pin") return json({ ok: true, sinPin: true });
    if (r.como === "bien") return json({ ok: true });
    const donde = sucursal ? nombreSucursalPunto(sucursal) : "";
    const hora = r.hasta ? horaAR(r.hasta) : "";
    const que = r.como === "frenado" ? `probó de nuevo mientras estaba frenado hasta las ${hora}` : `van ${r.fallas}${hora ? `, frenado hasta las ${hora}` : ""}`;
    await registrar("Punto: PIN de Gerencia equivocado", `${que}${donde ? ` · ${donde}` : ""}`, s.username);
    // Sin esperarlo: el servicio de avisos puede tardar y no cambia lo que se
    // contesta. Si ya estaba frenado no se manda otro (el aviso ya salió).
    if (r.como === "mal") void avisarIntento(AVISAR_A, s.username, { fallas: r.fallas, frenado: hora, donde, hora: horaAR(Date.now()) }).catch(() => {});
    if (hora) return json({ error: `Hubo varios PIN equivocados: Gerencia queda cerrada hasta las ${hora}.`, frenado: true });
    const quedan = r.como === "mal" ? MAX_FALLAS - r.fallas : 0;
    return json({ error: `PIN equivocado. ${quedan === 1 ? "Queda 1 intento" : `Quedan ${quedan} intentos`}. Queda anotado.` });
  } catch {
    return json({ error: "No pude mirar el PIN: probá de nuevo en un momento." });
  }
}

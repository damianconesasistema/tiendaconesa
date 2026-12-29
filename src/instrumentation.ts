import type { Instrumentation } from "next";

// Cada error del servidor queda anotado en el Registro, con la pantalla, el
// mensaje de verdad y quien estaba (src/lib/errores.ts). Damian, 20/11/2026,
// con "No se pudo mostrar esta pantalla": "que es esto que tira?". Lo que
// anota el servidor no se puede ver desde afuera; esto si.

/** V.0.11.296: los precios de la tienda web desde Punto, solos. Al arrancar
 *  el servidor se arma una marca (solo la conoce este proceso) y cada 15
 *  minutos se pide la actualizacion a si mismo, por la misma direccion que
 *  usa el panel: asi el local y los recargos salen como en el panel
 *  (src/app/api/admin/precios-punto, src/lib/tienda-sync-punto.ts). Damian,
 *  27/11/2026: "Si, automatico". */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  avisosAlCelular();
  ventasWeb();
  const g = globalThis as unknown as { __tiendaSyncMarca?: string; __tiendaSyncReloj?: ReturnType<typeof setInterval> };
  if (g.__tiendaSyncReloj) return;
  const { randomUUID } = await import("node:crypto");
  g.__tiendaSyncMarca = randomUUID();
  // "next start -p 3001" (deploy/conesa@.service): el puerto de este proceso.
  const i = process.argv.findIndex((a) => a === "-p" || a === "--port");
  const puerto = process.env.PORT || (i >= 0 ? process.argv[i + 1] : "") || "3000";
  const vuelta = async () => {
    try {
      await fetch(`http://127.0.0.1:${puerto}/api/admin/precios-punto`, {
        method: "POST",
        headers: { "x-tienda-sync": g.__tiendaSyncMarca ?? "" },
        signal: AbortSignal.timeout(10 * 60_000),
      });
    } catch {
      /* la proxima vuelta lo vuelve a probar */
    }
  };
  const primera = setTimeout(vuelta, 3 * 60_000);
  primera.unref?.();
  g.__tiendaSyncReloj = setInterval(vuelta, 15 * 60_000);
  g.__tiendaSyncReloj.unref?.();
}

/** V.0.12.192: las ventas de la tienda web entran solas en CONESA SRL, cada 2
 *  minutos (src/lib/punto-venta-web.ts). Damián, 29/12/2026: "¿la estás
 *  anotando en la sucursal de Conesa SRL?... por eso debería entrar". */
function ventasWeb(): void {
  const g = globalThis as unknown as { __puntoVentasWebReloj?: ReturnType<typeof setInterval> };
  if (g.__puntoVentasWebReloj) return;
  const vuelta = async () => {
    try {
      await (await import("@/lib/punto-venta-web")).ventasWebAPunto();
    } catch (e) {
      const { anotarError } = await import("@/lib/errores");
      await anotarError({
        donde: "ventas de la web en Punto",
        que: `No pude mirar los pedidos; se prueba de nuevo en 2 minutos. ${String((e as Error)?.message || e).slice(0, 200)}`,
        tipo: "en el servidor, al pasar las ventas de la web a Punto",
        usuario: "sistema",
      });
    }
  };
  const primera = setTimeout(vuelta, 60_000);
  primera.unref?.();
  g.__puntoVentasWebReloj = setInterval(vuelta, 2 * 60_000);
  g.__puntoVentasWebReloj.unref?.();
}

/** V.0.12.72: los avisos al celular, a las 7 de la mañana
 *  (src/lib/punto-push.ts). Mira cada 10 minutos si ya es la hora y si hoy
 *  todavía no salieron; el día se toma en la base, así sale uno solo. Damián,
 *  10/12/2026: eligió "Notificación de Punto" en vez de WhatsApp. Va cada uno
 *  por su lado: si uno falla, los otros salen igual. */
function avisosAlCelular(): void {
  const g = globalThis as unknown as { __puntoAvisosReloj?: ReturnType<typeof setInterval> };
  if (g.__puntoAvisosReloj) return;
  const vuelta = async () => {
    for (const [cual, de] of [
      ["avisosDelDia", "pagos"],
      ["avisosCumplesDelDia", "cumpleaños"],
      ["avisosClientesDelDia", "cumpleaños de clientes"],
    ] as const) {
      try {
        const r = await (await import("@/lib/punto-push"))[cual]();
        if (r?.fallados) {
          const { anotarError } = await import("@/lib/errores");
          await anotarError({
            donde: `aviso de ${de} al celular`,
            que: `De ${r.celulares} celulares, ${r.fallados} no recibieron el aviso de ${de} de hoy.${r.motivo ? ` ${r.motivo}` : ""}`,
            tipo: "en el servidor, en el aviso de la mañana",
            usuario: "sistema",
          });
        }
      } catch (e) {
        // No salio ninguno: la proxima vuelta lo vuelve a probar (el dia se
        // toma recien al mandar). Queda en Errores por si se repite.
        try {
          const { anotarError } = await import("@/lib/errores");
          await anotarError({
            donde: `aviso de ${de} al celular`,
            que: `No pude armar el aviso de ${de} de hoy; se prueba de nuevo en 10 minutos. ${String((e as Error)?.message || e).slice(0, 200)}`,
            tipo: "en el servidor, en el aviso de la mañana",
            usuario: "sistema",
          });
        } catch {
          /* sin poder anotarlo, igual se prueba de nuevo */
        }
      }
    }
  };
  const primera = setTimeout(vuelta, 4 * 60_000);
  primera.unref?.();
  g.__puntoAvisosReloj = setInterval(vuelta, 10 * 60_000);
  g.__puntoAvisosReloj.unref?.();
}

/** Lo que no es un error: ir a otra pagina o "no existe". */
const NO_ES_ERROR = /^(NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT_SIDE_RENDERING)/;

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const e = (err ?? {}) as { message?: unknown; digest?: unknown; stack?: unknown };
    const mensaje = String(e.message ?? err).trim();
    const codigo = typeof e.digest === "string" ? e.digest : null;
    if (NO_ES_ERROR.test(mensaje) || NO_ES_ERROR.test(codigo ?? "")) return;
    const [{ anotarError }, { usuarioDeLaGalleta }] = await Promise.all([
      import("@/lib/errores"),
      import("@/lib/admin-auth"),
    ]);
    const galleta = request.headers["cookie"];
    const pila = String(e.stack ?? "")
      .split("\n")
      .slice(1, 3)
      .map((l) => l.trim())
      .join(" | ");
    const tipo =
      context.routeType === "action"
        ? "en el servidor, en una acción"
        : context.routeType === "render"
          ? "en el servidor, al armar la pantalla"
          : context.routeType === "route"
            ? "en el servidor, en una dirección de datos"
            : `en el servidor (${String(context.routeType)})`;
    await anotarError({
      donde: request.path,
      que: [mensaje, pila].filter(Boolean).join(" — "),
      codigo,
      tipo,
      usuario: usuarioDeLaGalleta(Array.isArray(galleta) ? galleta.join("; ") : galleta),
    });
  } catch {
    /* anotar un error nunca puede causar otro */
  }
};

import { leerArticulos } from "@/lib/punto-articulos";
import { leerAsociaciones } from "@/lib/punto-asociar";
import { VACIAS, aplicarAsociaciones } from "@/lib/punto-asociar-reglas";
import { listaDosDePunto } from "@/lib/punto-precio-reglas";
import { firmaValida, leerRutaQr, preciosParaElCliente } from "@/lib/punto-qr";
import { claveQr } from "@/lib/punto-qr-clave";
import { contextoPrecioPunto } from "@/lib/tienda-desde-punto";
import { precioSinImpuestos } from "@/lib/transparencia-fiscal";

// GET /precio/<codigo>.<firma>: la pagina que abre el QR de la etiqueta de un
// articulo (V.0.12.59, ver src/lib/punto-qr.ts). Damián: "quiero que los
// clientes escaneen el QR con su celular y vean el precio de lista 2 y el de
// contado efectivo". Sin usuario: el precio del dia (Lista 2 de Punto, como
// la tienda) y el contado efectivo. Nada de costos ni stock. Sin la firma
// buena no muestra nada.

export const dynamic = "force-dynamic";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pesos = (n: number) => `$ ${n.toLocaleString("es-AR", { maximumFractionDigits: 0 })}`;

function pagina(cuerpo: string, status = 200): Response {
  const html = `<!doctype html><html lang="es-AR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Precio · Sanitarios Conesa</title>
<link rel="icon" href="/icon.png">
<style>
*{box-sizing:border-box}
body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f6f4f1;color:#1d1a17}
main{max-width:460px;margin:0 auto;padding:22px 16px 40px}
.marca{display:flex;align-items:center;gap:10px;font-weight:800;letter-spacing:.08em;font-size:13px;color:#e63020;text-transform:uppercase}
.marca img{width:34px;height:34px;border-radius:8px}
.card{background:#fff;border:1px solid #e7e2dc;border-radius:16px;padding:20px 18px;margin-top:16px;box-shadow:0 4px 18px rgba(0,0,0,.05)}
h1{font-size:21px;line-height:1.25;margin:0 0 6px}
.cod{font-size:13px;color:#7a726a}
.precio{display:flex;justify-content:space-between;align-items:baseline;gap:12px;padding:14px 0;border-top:1px solid #eee7df}
.precio:first-of-type{margin-top:14px}
.precio .k{font-size:14px;color:#5b544d}
.precio .k small{display:block;font-size:12px;color:#8a8279;margin-top:2px}
.precio .v{font-size:24px;font-weight:800;white-space:nowrap}
.precio.contado .v{color:#e63020;font-size:30px}
.sinimp{text-align:right;font-size:11.5px;color:#7a726a;margin:-8px 0 12px}
.nota{font-size:12.5px;color:#7a726a;line-height:1.5;margin:16px 2px 0}
.nada{font-size:16px;line-height:1.5}
</style></head><body><main>
<div class="marca"><img src="/icon.png" alt="">Sanitarios Conesa</div>
${cuerpo}
</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

const sinPrecio = (tit: string | null) =>
  pagina(
    `<div class="card">${tit ? `<h1>${esc(tit)}</h1>` : ""}<p class="nada">Consultá el precio de este artículo en el mostrador.</p></div>`,
  );

export async function GET(_req: Request, ctx: { params: Promise<{ clave: string }> }): Promise<Response> {
  const { clave } = await ctx.params;
  const l = leerRutaQr(clave);
  let valida = false;
  try {
    valida = !!l && firmaValida(l.cod, l.firma, await claveQr());
  } catch {
    return pagina(`<div class="card"><p class="nada">No pudimos leer el precio ahora: probá de nuevo en un momento.</p></div>`, 503);
  }
  if (!l || !valida)
    return pagina(`<div class="card"><p class="nada">Esta etiqueta no es válida. Consultá el precio en el mostrador.</p></div>`, 404);

  try {
    const [g, asoc, { ctx: cp }] = await Promise.all([
      leerArticulos(),
      leerAsociaciones().catch(() => VACIAS),
      contextoPrecioPunto(),
    ]);
    const crudo = g.articulos.find((a) => a && a.cod === l.cod && !a.eliminado);
    if (!crudo) return sinPrecio(null);
    const [a] = aplicarAsociaciones([crudo], asoc);
    const p = preciosParaElCliente(listaDosDePunto(a, cp) ?? 0);
    if (!p) return sinPrecio(a.tit);
    // V.0.12.158 (Ley 27.743, Res. 4/2025): el neto, en letra mas chica.
    const neto = (n: number) =>
      `<div class="sinimp">PRECIO SIN IMPUESTOS NACIONALES: ${pesos(precioSinImpuestos(n, crudo.iva) ?? n)}</div>`;
    const hoy = new Date().toLocaleDateString("es-AR", { day: "numeric", month: "numeric", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });
    return pagina(`<div class="card">
<h1>${esc(a.tit)}</h1>
<div class="cod">Código ${esc(a.cod)}</div>
<div class="precio"><div class="k">Precio de lista<small>1 pago con tarjeta</small></div><div class="v">${pesos(p.lista)}</div></div>
${neto(p.lista)}
<div class="precio contado"><div class="k">Contado efectivo</div><div class="v">${pesos(p.contado)}</div></div>
${neto(p.contado)}
</div>
<p class="nota">Precios de hoy, ${esc(hoy)}, con IVA incluido. Pueden cambiar sin aviso. Por otras formas de pago, consultá en el mostrador.</p>`);
  } catch {
    return pagina(`<div class="card"><p class="nada">No pudimos leer el precio ahora: probá de nuevo en un momento.</p></div>`, 503);
  }
}

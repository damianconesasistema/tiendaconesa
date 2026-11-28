import { NextResponse, type NextRequest } from "next/server";
import {
  DIRECCIONES_VIEJAS,
  TIENDA_URL,
  quedaEnLaViejaDireccion,
} from "@/lib/dominio";

// Tres cosas (la 3, por https, va abajo), y a proposito nada mas: esto corre en cada pedido del sitio, asi
// que no toca la base ni decide nada mas que esto.
//
// 1. MUDANZA A tienda.conesa.com.ar (Damian, 17/11/2026: "los subdominios no
//    deberian estar mas, la idea es que sea tienda.conesa.com.ar y esa es la
//    global"). El que entra por conesa.com.ar, www, buenosaires o
//    traslasierra va a la misma pagina en tienda.conesa.com.ar. Lo que sigue
//    atendiendose donde esta (el aviso de MercadoPago, el panel, el sistema
//    del local) esta en src/lib/dominio.ts.
//
// 2. Deja la ruta pedida en una cabecera para que las pantallas de servidor
//    puedan mirarla. Lo necesita el armazon del sitio: cuando la tienda de
//    una sucursal no esta habilitada, su subdominio manda a la pagina
//    general, pero el PANEL de esa sucursal tiene que seguir entrando. Sin
//    saber que ruta se pidio, el armazon no puede distinguir "me entraron a
//    comprar" de "me entraron a administrar".
export function middleware(req: NextRequest) {
  // nginx pasa el Host original; x-forwarded-host lo pone Cloudflare.
  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "")
    .toLowerCase()
    .split(":")[0];
  const ruta = req.nextUrl.pathname;

  if (DIRECCIONES_VIEJAS.has(host) && !quedaEnLaViejaDireccion(req.method, ruta)) {
    // 301: es una mudanza definitiva. Asi Google pasa lo que ya tenia
    // ganado (posicion, links) a la direccion nueva.
    return NextResponse.redirect(`${TIENDA_URL}${ruta}${req.nextUrl.search}`, 301);
  }

  // 3. SIEMPRE POR HTTPS (V.0.11.303). http://tienda.conesa.com.ar se servia
  //    entera sin candado: la cabecera HSTS solo protege al que ya entro una
  //    vez por https. Cloudflare dice por donde llego el visitante en
  //    cf-visitor. Solo GET/HEAD (un POST redirigido pierde el cuerpo), nunca
  //    /.well-known (la renovacion del certificado entra por http) y solo para
  //    nuestras direcciones (que nadie arme una redireccion a otro sitio).
  if (
    (req.method === "GET" || req.method === "HEAD") &&
    !ruta.startsWith("/.well-known/") &&
    (host === "conesa.com.ar" || host.endsWith(".conesa.com.ar")) &&
    /"scheme"\s*:\s*"http"/.test(req.headers.get("cf-visitor") ?? "")
  ) {
    return NextResponse.redirect(`https://${host}${ruta}${req.nextUrl.search}`, 301);
  }

  const headers = new Headers(req.headers);
  headers.set("x-ruta", ruta);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Todo menos los archivos que sirve Next (imagenes optimizadas, estaticos):
  // esos no pasan por ninguna pantalla y no necesitan la cabecera.
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

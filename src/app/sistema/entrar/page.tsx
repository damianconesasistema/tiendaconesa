import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { InstalarPunto } from "@/components/admin/InstalarPunto";
import { LoginForm } from "@/components/admin/LoginForm";
import { quienEntra } from "@/app/sistema/clave";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Ingreso a Punto",
  robots: { index: false, follow: false },
  // El icono del sistema (el de la tienda, mas claro), no el de la tienda.
  icons: {
    icon: [{ url: "/punto-icon.png", type: "image/png" }],
    apple: [{ url: "/punto-apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  // V.0.12.61: si se instala en el celular desde acá, es Punto (no la tienda).
  manifest: "/punto-manifest.json",
  appleWebApp: { capable: true, title: "Punto Conesa", statusBarStyle: "default" },
};

// La entrada al sistema Punto, con los usuarios del panel. Damian,
// 19/11/2026: "armame un panel de login para entrar con usuario que no sea
// una flotante de windows para loguearte". Ver src/app/sistema/clave.ts.
export default async function EntrarAlSistema({ searchParams }: { searchParams: Promise<{ motivo?: string }> }) {
  if ((await quienEntra()) === "ok") redirect("/sistema");
  // V.0.11.259: la pagina cierra la sesion despues de 2 horas sin usarla.
  const porInactividad = (await searchParams).motivo === "inactividad";

  // Pantalla propia del sistema, sin el encabezado, el pie ni los botones de
  // la tienda (Damian, 23/11/2026: "eso tiene que ser un login aparte, no es
  // el login de la pagina, es del sistema"): tapa todo lo de la tienda.
  return (
    <main className="fixed inset-0 z-[1000] flex flex-col items-center overflow-auto bg-[#f5f4f2] px-6 py-16">
      {/* mt-auto y mb-auto: centrado, pero si no entra se puede subir hasta arriba. */}
      <div className="mt-auto w-full max-w-md rounded-2xl border border-[var(--border)] bg-white p-8 shadow-sm sm:p-10">
        <div className="text-center">
          <span className="font-display text-xs font-bold uppercase tracking-[0.35em] text-[var(--brand-red)]">
            Sistema Punto
          </span>
          <h1 className="mt-3 font-display text-3xl font-black uppercase leading-tight">Ingreso al sistema</h1>
          <p className="mt-2 text-sm text-[var(--muted)]">
            Entrá con tu usuario y tu contraseña, los mismos del panel.
          </p>
          {porInactividad && (
            <p className="mt-4 rounded-lg bg-[#fbf0dd] px-3 py-2 text-sm text-[#a35a06]">
              Se cerró la sesión porque pasaron 2 horas sin usar el sistema en esta compu. Lo que estabas armando quedó guardado.
            </p>
          )}
        </div>
        <LoginForm inicio="/sistema" />
      </div>
      <InstalarPunto />
      <p className="mb-auto mt-6 text-xs text-[var(--muted)]">Sanitarios Conesa · sistema interno</p>
    </main>
  );
}

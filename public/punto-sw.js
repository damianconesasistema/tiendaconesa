// V.0.12.72: el que muestra en el celular el aviso de la agenda de pagos
// (src/lib/punto-push.ts manda el aviso cada mañana a las 7). Damián,
// 10/12/2026, eligió "Notificación de Punto" en vez de WhatsApp.
//
// V.0.12.100: también el de los cumpleaños de los empleados. Cada aviso dice
// en "ir" qué pantalla abre (si no dice, la agenda).
//
// No guarda nada ni toca las páginas de Punto (no intercepta pedidos): solo
// muestra el aviso y, al tocarlo, abre la agenda.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { cuerpo: e.data ? e.data.text() : "" };
  }
  e.waitUntil(
    self.registration.showNotification(d.titulo || "Punto", {
      body: d.cuerpo || "",
      tag: d.tag || "agenda-pagos",
      renotify: true,
      icon: "/punto-icon-192.png",
      badge: "/punto-icon-192.png",
      lang: "es-AR",
      data: { url: d.url || "/sistema#proveedores", ir: d.ir || "pagos" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/sistema", self.location.origin).href;
  e.waitUntil(
    (async () => {
      const abiertas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const punto = abiertas.find((w) => new URL(w.url).pathname.startsWith("/sistema"));
      if (punto) {
        // Punto ya está abierto: que vaya a esa pantalla sin recargar (no se
        // pierde lo que se estaba haciendo).
        await punto.focus();
        punto.postMessage({ ir: (e.notification.data && e.notification.data.ir) || "pagos" });
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});

/* Tu Panel · service worker: la app abre al instante y funciona sin conexión.
   Archivos de la app: se sirven de la copia local y se actualizan en segundo plano.
   Supabase y el puente (otros dominios) nunca pasan por aquí. */
const VERSION = "tp-1.2.0";
const SHELL = [
  "./", "index.html", "config.js", "shim.js", "fonts.css", "manifest.webmanifest",
  "vendor/three.min.js", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png",
  "fonts/bricolage-grotesque-latin-wght-normal.woff2", "fonts/bricolage-grotesque-latin-ext-wght-normal.woff2",
  "fonts/manrope-latin-wght-normal.woff2", "fonts/manrope-latin-ext-wght-normal.woff2"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;           // Supabase, puente, etc.: directo a la red
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(req, { ignoreSearch: true });
    const net = fetch(req).then((r) => { if (r && r.ok) cache.put(req, r.clone()); return r; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    const r = await net;
    if (r) return r;
    if (req.mode === "navigate") { const idx = await cache.match("index.html"); if (idx) return idx; }
    return new Response("Sin conexión", { status: 503 });
  })());
});

/* Avisos (cumpleaños): llegan desde el servidor aunque la app esté cerrada. */
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Tu Panel", {
    body: d.body || "", tag: d.tag || "tp", icon: "icons/icon-192.png", badge: "icons/icon-192.png",
    data: { url: d.url || "./" }
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    for (const c of cs) { if ("focus" in c) { c.navigate && c.navigate(url).catch(() => {}); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});

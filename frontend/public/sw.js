/* ParkFee service worker: makes the app installable and keeps the shell usable offline.
   Pages and API data are network-first (never served stale when online); static assets are cache-first. */
const VERSION = "pf-v2";
const SHELL = ["/offline.html", "/icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) return;
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).catch(() => caches.match("/offline.html")));
    return;
  }
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/mock/")) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(req, copy));
      return res;
    })));
  }
});

/* Web push (host notifications). Only this app's own pages open from a notification. */
self.addEventListener("push", (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch {}
  const path = typeof data.href === "string" && /^\/(host|bookings|notifications)(\/[\w/-]*)?$/.test(data.href) ? data.href : "/host/notifications";
  e.waitUntil(self.registration.showNotification(data.title || "ParkFee update", {
    body: data.body || "Open ParkFee to see your latest update.", icon: "/icons/icon-192.png", data: { path },
  }));
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const path = (e.notification.data && e.notification.data.path) || "/host/notifications";
  e.waitUntil(self.clients.openWindow(path));
});

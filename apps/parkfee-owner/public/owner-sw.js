const cacheName = "parkfee-owner-offline-v2";
self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(["/owner-offline.html", "/owner-icon-192.png", "/owner-icon-512.png"])));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("parkfee-owner-offline-") && key !== cacheName).map(key => caches.delete(key)))));
});
self.addEventListener("fetch", event => {
  if (event.request.method === "GET" && event.request.mode === "navigate" && new URL(event.request.url).origin === self.location.origin) {
    event.respondWith(fetch(event.request).catch(() => caches.match("/owner-offline.html")));
  }
});
self.addEventListener("push", event => {
  let data = {};
  try { data = event.data?.json() ?? {}; } catch {}
  const path = typeof data.href === "string" && /^\/(notifications|bookings|parking)(\/|$)/.test(data.href) ? data.href : "/notifications";
  event.waitUntil(self.registration.showNotification(data.title || "ParkFee update", {
    body: data.body || "Open ParkFee to see your latest update.", icon: "/owner-icon-192.png", data: { path },
  }));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil(clients.openWindow(event.notification.data.path));
});

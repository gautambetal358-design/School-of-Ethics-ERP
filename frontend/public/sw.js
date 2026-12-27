const CACHE_NAME = "soe-erp-shell-v2";
const APP_SHELL_URL = new URL("/index.html", self.location.origin).href;

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      const response = await fetch(APP_SHELL_URL, { cache: "reload" });
      if (response.ok) await cache.put(APP_SHELL_URL, response);
    } catch {
      // The app shell will be cached after the first successful online page visit.
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith("soe-erp-shell-") && name !== CACHE_NAME).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(APP_SHELL_URL, response.clone());
        return response;
      } catch {
        return await cache.match(APP_SHELL_URL) || new Response(
          '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>School of Ethics</title><body style="font-family:sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center;color:#0f4c81;background:#e6f3ff"><div><h2>You are offline</h2><p>Open the ERP once while online to save the app shell and attendance list on this device.</p><button onclick="location.reload()" style="padding:12px 22px;border:0;border-radius:10px;background:#1583d8;color:#fff;font-weight:700">Try again</button></div></body>',
          { headers: { "Content-Type": "text/html; charset=utf-8" } },
        );
      }
    })());
    return;
  }

  if (["script", "style", "worker", "font", "image"].includes(request.destination)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok) await cache.put(request, response.clone());
        return response;
      } catch {
        return Response.error();
      }
    })());
  }
});

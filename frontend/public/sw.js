// Makes the site installable as an app. Nothing is cached, so users always get the latest version
// and private ERP data is never stored on the phone; when offline, page loads show a short message.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(() => new Response(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>School of Ethics</title><body style="font-family:sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center;color:#0f4c81;background:#e6f3ff"><div><h2>You are offline</h2><p>Connect to the internet and open the app again.</p><button onclick="location.reload()" style="padding:12px 22px;border:0;border-radius:10px;background:#1583d8;color:#fff;font-weight:700">Try again</button></div></body>',
    { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});

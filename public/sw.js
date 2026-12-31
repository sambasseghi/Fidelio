// Keeps a copy of the site on the device so it opens and plays with no internet.
// The site's own files always come fresh from the network when there is one, so updates show
// straight away, and the saved copy is only used offline. Fonts and the scroll script never
// change, so they come from the saved copy first.
const CACHE = "fidelio-v1";
const SHELL = ["/", "/theme.css", "/config.js", "/client.js", "/app.js", "/packs.js", "/cardextras.js", "/packsound.js", "/pack3d.js", "/fx.js", "/facts.js",
  "/vendor/gsap.min.js", "/vendor/SplitText.min.js", "/favicon.svg", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];
const FOREVER = ["https://fonts.googleapis.com/", "https://fonts.gstatic.com/", "https://unpkg.com/"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: "reload" })).catch(() => {})))));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  // fonts and the scroll script: saved copy first
  if (FOREVER.some(p => req.url.startsWith(p))) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok || res.type === "opaque") { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  // only the site's own files; the database and posters are left alone
  if (url.origin !== location.origin || url.pathname.startsWith("/admin")) return;
  e.respondWith(fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req.mode === "navigate" ? "/" : req, copy)); }
    return res;
  }).catch(() => caches.match(req.mode === "navigate" ? "/" : req, { ignoreSearch: true })
    .then(hit => hit || (req.mode === "navigate" ? caches.match("/") : Response.error()))));
});

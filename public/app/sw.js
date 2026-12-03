// WARPATH · service worker de la app (scope /app/)
// - Shell de la app y /shared/*.js: stale-while-revalidate (precacheados).
// - /api/*, /play.html, websockets y todo lo demás: red directa (nunca se cachea).
// - Si falla la red en una navegación sin copia en caché: pantalla offline.
const CACHE = 'es-app-v3';
const SHELL = [
  '/app/', '/app/index.html', '/app/app.css', '/app/app.js', '/app/lib.js', '/app/intro.js', '/app/auth.js', '/app/home.js', '/app/servers.js', '/app/classes.js', '/app/settings.js', '/app/profile.js',
  '/app/manifest.webmanifest',
  '/warpath.css', '/assets/warpath-logo.webp', '/assets/warpath-icon.webp', '/app/icons/icon-192.png', '/app/icons/icon-512.png', '/app/icons/maskable-512.png',
  '/app/icons/apple-touch-icon.png', '/app/icons/favicon-64.png',
  '/shared/weapons.js', '/shared/progression.js', '/shared/maps.js', '/shared/modes.js',
];

const OFFLINE_HTML = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#070b11"><title>Sin conexión · WARPATH</title>
<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;background:#070b11;color:#e8ecef;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-align:center;padding:24px}
main{display:grid;gap:14px;justify-items:center;max-width:420px}svg{width:84px;height:84px;color:#2f8cff}h1{margin:0;font-size:1.6rem}p{margin:0;color:#a3b0bc;line-height:1.5}
button{min-height:48px;padding:10px 26px;border:0;border-radius:0;background:#2f8cff;color:#031024;font:800 1rem system-ui;cursor:pointer;text-transform:uppercase;letter-spacing:.06em}button:focus-visible{outline:3px solid #6db3ff;outline-offset:3px}</style></head>
<body><main><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M2 5h5l4 16 5-14 5 14 4-16h5l-7 22h-4l-3-9-3 9h-4z" fill="currentColor"/></svg>
<h1>Sin conexión</h1><p>Sin conexión: la app necesita internet para jugar.</p><button onclick="location.reload()">Reintentar</button></main></body></html>`;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // addAll falla entero si un recurso falla: se añaden uno a uno para no bloquear la instalación
    await Promise.all(SHELL.map((u) => cache.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('es-app-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const cacheable = (url) => url.origin === location.origin && (
  (url.pathname.startsWith('/app/') && url.pathname !== '/app/sw.js') ||
  (url.pathname.startsWith('/shared/') && url.pathname.endsWith('.js')) ||
  url.pathname === '/warpath.css' || url.pathname === '/assets/warpath-logo.webp' || url.pathname === '/assets/warpath-icon.webp'
);

async function staleWhileRevalidate(request, { navigate } = {}) {
  const cache = await caches.open(CACHE);
  const key = navigate ? '/app/index.html' : request;
  const cached = await cache.match(key, { ignoreSearch: true });
  const net = fetch(request).then((res) => {
    if (res && res.ok && res.type === 'basic') cache.put(key, res.clone()).catch(() => {});
    return res;
  }).catch(() => null);
  if (cached) { net.catch(() => {}); return cached; }
  const res = await net;
  if (res) return res;
  if (navigate) return new Response(OFFLINE_HTML, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  return Response.error();
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const p = url.pathname;
  if (p.startsWith('/api/') || p === '/api' || p === '/play.html' || p === '/status') return;   // red directa
  if (req.mode === 'navigate') {
    if (p === '/app/' || p === '/app/index.html' || p === '/app') return event.respondWith(staleWhileRevalidate(req, { navigate: true }));
    return;   // otras navegaciones (portada, juego): red normal
  }
  if (cacheable(url)) event.respondWith(staleWhileRevalidate(req));
});

self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });

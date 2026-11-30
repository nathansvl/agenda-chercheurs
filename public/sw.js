// Service worker d'Aux aguets (30/11/2026, installation de l'application).
// Réseau d'abord, et rien n'est mis en cache : les pages connectées (agenda, réglages) viennent toujours du serveur,
// pour ne jamais montrer un agenda périmé ni garder les données d'un compte sur l'appareil.
// Seule exception : une page « hors ligne » sans donnée personnelle, dont les textes (5 langues, src/i18n/lots/installer.*.json)
// sont envoyés par public/installer.js depuis une page du site.
const CACHE = 'aa-hors-ligne-1';
const CLE = '/__hors-ligne';
const ENTETES = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };

const echapper = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function page(t) {
  t = t || {};
  const titre = t.titre || 'Hors ligne / Offline', texte = t.texte || '', bouton = t.bouton || '↻';
  return '<!doctype html><html lang="' + echapper(t.lang || 'fr') + '"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1"><title>' + echapper(titre) + ', Aux aguets</title>'
    + '<style>:root{--papier:#fff;--encre:#151515;color-scheme:light dark}@media (prefers-color-scheme:dark){:root{--papier:#121212;--encre:#f0f0ec}}'
    + 'body{margin:0;min-block-size:100vh;display:grid;place-items:center;padding:16px;box-sizing:border-box;background:var(--papier);color:var(--encre);'
    + 'font:400 1.0625rem/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}main{max-inline-size:440px}'
    + 'h1{font-size:1.75rem;line-height:1.1;letter-spacing:-.02em;margin:0 0 12px}p{margin:0 0 20px}'
    + 'button{font:700 1rem/1 inherit;min-block-size:44px;padding:0 18px;border:2px solid var(--encre);border-radius:0;background:var(--encre);color:var(--papier);cursor:pointer}</style>'
    + '</head><body><main><h1>' + echapper(titre) + '</h1>' + (texte ? '<p>' + echapper(texte) + '</p>' : '')
    + '<button type="button" onclick="location.reload()">' + echapper(bouton) + '</button></main></body></html>';
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  // Préchargement de navigation : la requête part pendant que le service worker démarre, sans délai ajouté.
  if (self.registration.navigationPreload) { try { await self.registration.navigationPreload.enable(); } catch (x) {} }
  await self.clients.claim();
})()));

self.addEventListener('message', e => {
  const d = e.data;
  if (!d || d.type !== 'hors-ligne') return;
  e.waitUntil(caches.open(CACHE).then(c => c.put(CLE, new Response(page(d), { headers: ENTETES }))));
});

self.addEventListener('fetch', e => {
  const r = e.request;
  // Seules les navigations GET passent ici ; formulaires, API, scripts, images et polices vont au réseau sans intermédiaire.
  if (r.mode !== 'navigate' || r.method !== 'GET') return;
  e.respondWith((async () => {
    try {
      const pre = await e.preloadResponse;
      if (pre) return pre;
      return await fetch(r);
    } catch (x) {
      const c = await caches.match(CLE);
      return c || new Response(page(), { status: 503, headers: ENTETES });
    }
  })());
});

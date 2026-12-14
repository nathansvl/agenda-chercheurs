// En-têtes de sécurité (S7) posés sur chaque réponse par le middleware. SEC06 (revue du 14/12/2026) : vercel.json pose
// exactement les mêmes valeurs pour tout le site (fichiers statiques, sw.js, coque prérendue de l'agenda, que le middleware
// ne voit pas) ; tests/entetes.test.ts vérifie que les deux restent identiques.
export const ENTETES: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'Content-Security-Policy': [
    "default-src 'self'",
    "img-src 'self' data: https://tiles.openfreemap.org",
    "style-src 'self' 'unsafe-inline'",
    "script-src 'self' 'unsafe-inline'",
    "connect-src 'self' https://tiles.openfreemap.org",
    "worker-src 'self' blob:",
    "font-src 'self' https://tiles.openfreemap.org",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
};

// En-têtes de sécurité (S7) posés sur chaque réponse par le middleware. SEC06 (revue du 14/12/2026) : vercel.json pose
// exactement les mêmes valeurs pour tout le site (fichiers statiques, sw.js, coque prérendue de l'agenda, que le middleware
// ne voit pas) ; tests/entetes.test.ts vérifie que les deux restent identiques.
// N18 (28/12/2026, décision de Nathan) : la géolocalisation est ouverte au seul domaine du Var (« Me localiser » de l'essai
// R2) : geolocation=(self) sur var.auxaguets.org, geolocation=() partout ailleurs. vercel.json pose la même règle par hôte
// (conditions has et missing sur var.auxaguets.org).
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

/** Permissions-Policy du Var : la page elle-même peut demander la position (jamais un cadre d'un autre site). */
export const PERMISSIONS_VAR = 'camera=(), microphone=(), geolocation=(self), interest-cohort=()';
export const ENTETES_VAR: Record<string, string> = { ...ENTETES, 'Permissions-Policy': PERMISSIONS_VAR };
/** En-têtes de sécurité de l'espace de la requête. */
export const entetesDe = (espace: string | undefined) => espace === 'var' ? ENTETES_VAR : ENTETES;

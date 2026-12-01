import { defineMiddleware } from 'astro:middleware';
import { auth } from './lib/auth';
import { langueDepuis, traduire, type Langue } from './i18n';
import { estPassagere, pool } from './lib/db';
import { pageIndisponible } from './lib/indisponible';

// En-têtes de sécurité (S7) posés sur chaque réponse.
const ENTETES: Record<string, string> = {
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

export const onRequest = defineMiddleware(async (ctx, next) => {
  // Déclencheur Vercel Cron (01/12/2026) : ni session ni langue, aucune lecture de la base.
  if (ctx.url.pathname.startsWith('/api/cron/')) {
    ctx.locals.user = null; ctx.locals.session = null;
    const r = await next();
    for (const [k, v] of Object.entries(ENTETES)) r.headers.set(k, v);
    return r;
  }
  const cookieLangue = ctx.cookies.get('langue')?.value;
  const l: Langue = langueDepuis(ctx.request, cookieLangue);
  const api = ctx.url.pathname.startsWith('/api/');
  const calme = () => { const r = pageIndisponible(l, api); for (const [k, v] of Object.entries(ENTETES)) r.headers.set(k, v); return r; };

  // Passe 3 (P3-04, 01/12/2026) : une session illisible (base lente ou coupée) n'est pas une déconnexion. Avant, l'erreur
  // donnait « pas de session » : renvoi à l'accueil comme déconnecté (P9). Un second essai, puis, si la personne a une
  // session (cookie présent), la page calme « Un instant » au lieu de la traiter en inconnue.
  // Essai en local seulement (travail/test_panne_p3.py) : l'en-tête x-simuler-panne imite une panne de Neon.
  const simulee = import.meta.env.DEV ? ctx.request.headers.get('x-simuler-panne') : null;
  const panne = () => Promise.reject(Object.assign(new Error('Query read timeout'), {}));
  const lire = () => simulee === 'session' ? panne() as never : auth.api.getSession({ headers: ctx.request.headers });
  let session: Awaited<ReturnType<typeof lire>> = null;
  try { session = await lire(); }
  catch (e) {
    try { await new Promise(r => setTimeout(r, 400)); session = await lire(); }
    catch (e2) {
      console.error('session illisible :', (e2 as Error).message);
      if (/session_token/.test(ctx.request.headers.get('cookie') ?? '')) return calme();
    }
  }
  // Better Auth peut aussi rendre « pas de session » sur une panne qu'il a rattrapée : avec un cookie de session, on vérifie
  // que la base répond (une requête minuscule, seulement dans ce cas rare) avant de traiter la personne en inconnue.
  if (!session && /session_token/.test(ctx.request.headers.get('cookie') ?? '')) {
    const ok = await pool('role_auth').query('select 1').then(() => true, () => false);
    if (!ok) return calme();
  }
  ctx.locals.user = session?.user ?? null;
  ctx.locals.session = session?.session ?? null;

  ctx.locals.langue = l;
  ctx.locals.t = traduire(l);
  const param = new URL(ctx.request.url).searchParams.get('lang');
  if (param === l && cookieLangue !== l) ctx.cookies.set('langue', l, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });

  // P3-04 : une panne passagère de la base pendant le calcul d'une page donne la page calme (jamais la pile du code ni
  // l'anglais du serveur) ; les autres erreurs suivent leur cours (page 500 du site).
  let reponse: Response;
  try { reponse = simulee === 'page' ? await panne() as never : await next(); }
  catch (e) {
    if (!estPassagere(e)) throw e;
    console.error('base indisponible :', ctx.url.pathname, (e as Error).message);
    return calme();
  }
  for (const [k, v] of Object.entries(ENTETES)) reponse.headers.set(k, v);
  return reponse;
});

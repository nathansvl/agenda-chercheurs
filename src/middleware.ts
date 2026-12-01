import { defineMiddleware } from 'astro:middleware';
import { auth } from './lib/auth';
import { langueDepuis, traduire, type Langue } from './i18n';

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
  const session = await auth.api.getSession({ headers: ctx.request.headers }).catch(() => null);
  ctx.locals.user = session?.user ?? null;
  ctx.locals.session = session?.session ?? null;

  const cookieLangue = ctx.cookies.get('langue')?.value;
  const l: Langue = langueDepuis(ctx.request, cookieLangue);
  ctx.locals.langue = l;
  ctx.locals.t = traduire(l);
  const param = new URL(ctx.request.url).searchParams.get('lang');
  if (param === l && cookieLangue !== l) ctx.cookies.set('langue', l, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });

  const reponse = await next();
  for (const [k, v] of Object.entries(ENTETES)) reponse.headers.set(k, v);
  return reponse;
});

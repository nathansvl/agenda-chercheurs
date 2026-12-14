import type { APIRoute } from 'astro';
import { auth } from '../lib/auth';
import { pool } from '../lib/db';
import { autoriserConnexion, ipDe, nouveauJetonAppareil } from '../lib/code-connexion';
import { retenirAdresse } from '../lib/adresse-code';

// R06 (30/11/2026) : % refusé dans l'adresse (il n'a rien à y faire et servait de joker).
const ADRESSE = /^[^\s@%]+@[^\s@%]+\.[^\s@%]+$/;

// Passe 3 (P3-04, P9) : /connexion ouverte directement (bouton retour, adresse retapée) affichait « Cette page n'existe pas ».
// La connexion se fait depuis l'accueil.
export const GET: APIRoute = (ctx) => ctx.redirect(ctx.locals.user ? '/agenda' : '/');

export const POST: APIRoute = async (ctx) => {
  const f = await ctx.request.formData();
  const email = String(f.get('email') ?? '').trim().toLowerCase().slice(0, 200);
  if (!ADRESSE.test(email)) return ctx.redirect('/?erreur');
  // S7, R05 et R07 (30/11/2026) : limites par adresse, par IP et globale avant tout envoi de mail.
  let ip: string | undefined;
  try { ip = ctx.clientAddress; } catch {}
  if (!(await autoriserConnexion('mail', email, ipDe(ctx.request, ip)))) {
    // « Recevoir un nouveau code » refusé : on reste sur l'écran du code, le précédent est encore valable.
    if (f.get('depuis') !== 'code') return ctx.redirect('/?trop');
    retenirAdresse(ctx.cookies, email, ctx.url.protocol === 'https:');
    return ctx.redirect('/?envoye=1&code-trop');
  }
  // Un nouveau code annule les liens internes encore valides pour cette adresse.
  // R06 : comparaison exacte de l'adresse dans le JSON, plus aucun LIKE (une adresse « %@%.% » effaçait ceux de tout le monde).
  await pool('role_auth').query(
    `delete from verification where case when left(value, 1) = '{' then value::jsonb->>'email' end = $1`, [email]);
  // UA4 (30/11/2026) : le code ne vaut que sur l'appareil qui le demande (cookie de 20 minutes, propre à ce navigateur).
  const appareil = ctx.cookies.get('appareil_code')?.value && /^[A-Za-z0-9_-]{20,64}$/.test(ctx.cookies.get('appareil_code')!.value) ? ctx.cookies.get('appareil_code')!.value : nouveauJetonAppareil();
  ctx.cookies.set('appareil_code', appareil, { path: '/', httpOnly: true, sameSite: 'lax', secure: ctx.url.protocol === 'https:', maxAge: 20 * 60 });
  try {
    await auth.api.signInMagicLink({
      body: { email, callbackURL: '/agenda', newUserCallbackURL: '/bienvenue', errorCallbackURL: '/?lien-expire', metadata: { langue: ctx.locals.langue, appareil } } as any,
      headers: ctx.request.headers,
    });
  } catch (e) {
    console.error('code de connexion :', (e as Error).message);
    return ctx.redirect('/?erreur');
  }
  // SEC07 (14/12/2026) : l'adresse reste dans un cookie de 20 minutes, jamais dans l'adresse de la page.
  retenirAdresse(ctx.cookies, email, ctx.url.protocol === 'https:');
  return ctx.redirect('/?envoye=1');
};

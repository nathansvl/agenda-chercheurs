import type { APIRoute } from 'astro';
import { auth } from '../lib/auth';
import { pool } from '../lib/db';
import { autoriserConnexion, ipDe } from '../lib/code-connexion';

// R06 (30/11/2026) : % refusé dans l'adresse (il n'a rien à y faire et servait de joker).
const ADRESSE = /^[^\s@%]+@[^\s@%]+\.[^\s@%]+$/;

export const POST: APIRoute = async (ctx) => {
  const f = await ctx.request.formData();
  const email = String(f.get('email') ?? '').trim().toLowerCase().slice(0, 200);
  if (!ADRESSE.test(email)) return ctx.redirect('/?erreur');
  // S7, R05 et R07 (30/11/2026) : limites par adresse, par IP et globale avant tout envoi de mail.
  let ip: string | undefined;
  try { ip = ctx.clientAddress; } catch {}
  if (!(await autoriserConnexion('mail', email, ipDe(ctx.request, ip)))) {
    // « Recevoir un nouveau code » refusé : on reste sur l'écran du code, le précédent est encore valable.
    return ctx.redirect(f.get('depuis') === 'code' ? '/?envoye=' + encodeURIComponent(email) + '&code-trop' : '/?trop');
  }
  // Un nouveau code annule les liens internes encore valides pour cette adresse.
  // R06 : comparaison exacte de l'adresse dans le JSON, plus aucun LIKE (une adresse « %@%.% » effaçait ceux de tout le monde).
  await pool('role_auth').query(
    `delete from verification where case when left(value, 1) = '{' then value::jsonb->>'email' end = $1`, [email]);
  try {
    await auth.api.signInMagicLink({
      body: { email, callbackURL: '/agenda', newUserCallbackURL: '/bienvenue', errorCallbackURL: '/?lien-expire', metadata: { langue: ctx.locals.langue } } as any,
      headers: ctx.request.headers,
    });
  } catch (e) {
    console.error('code de connexion :', (e as Error).message);
    return ctx.redirect('/?erreur');
  }
  return ctx.redirect('/?envoye=' + encodeURIComponent(email));
};

import type { APIRoute } from 'astro';
import crypto from 'node:crypto';
import { auth } from '../lib/auth';
import { pool } from '../lib/db';

export const POST: APIRoute = async (ctx) => {
  const f = await ctx.request.formData();
  const email = String(f.get('email') ?? '').trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return ctx.redirect('/?erreur');
  // S7 : au plus 3 liens par adresse en 15 minutes (la clé est un haché, jamais l'adresse en clair).
  const cle = 'lien:' + crypto.createHash('sha256').update(email).digest('hex');
  const local = (process.env.AUTH_LIMITE_LOCALE ?? import.meta.env.AUTH_LIMITE_LOCALE) === 'large';
  const permis = local || (await pool('role_app').query("select app.autoriser($1, 3, interval '15 minutes') ok", [cle])).rows[0].ok;
  if (!permis) return ctx.redirect('/?trop');
  try {
    await auth.api.signInMagicLink({
      body: { email, callbackURL: '/agenda', newUserCallbackURL: '/bienvenue', errorCallbackURL: '/?lien-expire', metadata: { langue: ctx.locals.langue } } as any,
      headers: ctx.request.headers,
    });
  } catch (e) {
    console.error('lien magique :', (e as Error).message);
    return ctx.redirect('/?erreur');
  }
  return ctx.redirect('/?envoye=' + encodeURIComponent(email));
};

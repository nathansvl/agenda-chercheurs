import type { APIRoute } from 'astro';
import { auth } from '../lib/auth';

export const POST: APIRoute = async (ctx) => {
  const f = await ctx.request.formData();
  const email = String(f.get('email') ?? '').trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return ctx.redirect('/?erreur');
  try {
    await auth.api.signInMagicLink({
      body: { email, callbackURL: '/agenda', newUserCallbackURL: '/bienvenue', errorCallbackURL: '/?erreur', metadata: { langue: ctx.locals.langue } } as any,
      headers: ctx.request.headers,
    });
  } catch (e) {
    console.error('lien magique :', (e as Error).message);
    return ctx.redirect('/?erreur');
  }
  return ctx.redirect('/?envoye=' + encodeURIComponent(email));
};

import type { APIRoute } from 'astro';
import { auth } from '../lib/auth';

// R21 (30/11/2026) : la déconnexion passe par un formulaire en POST (pied de page), protégé par checkOrigin d'Astro.
// Un simple lien venu d'un autre site ne déconnecte plus personne : le GET renvoie seulement vers l'accueil.
export const GET: APIRoute = (ctx) => ctx.redirect('/');

export const POST: APIRoute = async (ctx) => {
  const r = await auth.api.signOut({ headers: ctx.request.headers, asResponse: true });
  const reponse = ctx.redirect('/');
  for (const c of r.headers.getSetCookie?.() ?? []) reponse.headers.append('set-cookie', c);
  return reponse;
};

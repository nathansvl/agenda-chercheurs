import type { APIRoute } from 'astro';
import { auth } from '../../../lib/auth';

// La demande de lien passe uniquement par /connexion (limite par adresse, annulation des anciens liens) :
// l'appel direct à l'envoi de Better Auth est refusé.
export const ALL: APIRoute = async (ctx) => {
  if (/\/sign-in\/magic-link\/?$/.test(new URL(ctx.request.url).pathname)) return new Response('Passe par la page de connexion.', { status: 404 });
  return auth.handler(ctx.request);
};

import type { APIRoute } from 'astro';
import { auth } from '../../../lib/auth';

// La demande de lien passe uniquement par /connexion (limite par adresse, annulation des anciens liens) :
// l'appel direct à l'envoi de Better Auth est refusé.
export const ALL: APIRoute = async (ctx) => {
  if (/\/sign-in\/magic-link\/?$/.test(new URL(ctx.request.url).pathname)) return new Response('Passe par la page de connexion.', { status: 404 });
  const r = await auth.handler(ctx.request);
  // 049 (espaces, 08/12/2026) : Better Auth rend absolue la page d'arrivée sur BETTER_AUTH_URL (auxaguets.org). Depuis un autre
  // hôte (var.auxaguets.org), la personne repartait sur l'autre site, sans la session posée sur le sien. Une redirection vers
  // l'adresse de base est ramenée à son chemin : elle reste sur l'hôte de la requête.
  const loc = r.headers.get('location');
  const base = (import.meta.env.BETTER_AUTH_URL ?? process.env.BETTER_AUTH_URL ?? '') as string;
  if (loc && base && loc.startsWith(base) && ctx.url.origin !== new URL(base).origin) {
    const u = new URL(loc);
    const h = new Headers(r.headers); h.set('location', u.pathname + u.search + u.hash);
    return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
  }
  return r;
};

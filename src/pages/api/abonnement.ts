import type { APIRoute } from 'astro';
import { nouveauJetonAgenda } from '../../lib/agenda-ics';

// F06 : créer ou changer l'adresse d'agenda. L'adresse se relit ensuite sur la page (jamais dans une adresse de redirection).
export const POST: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return new Response(null, { status: 401 });
  const f = await ctx.request.formData();
  if (!['creer', 'renouveler'].includes(String(f.get('action') ?? ''))) return new Response(null, { status: 400 });
  const jeton = await nouveauJetonAgenda(user.id);
  // Passe 3 (P3-11) : le jeton revient dans la réponse (requête de la personne elle-même, même origine, jamais mis en cache),
  // pour que la page affiche l'adresse et les boutons tout de suite, sans relire toute la page.
  if (ctx.request.headers.get('accept')?.includes('application/json')) return Response.json({ ok: true, jeton }, { headers: { 'Cache-Control': 'no-store' } });
  const retour = String(f.get('retour') ?? '');
  const sur = retour.startsWith('/') && !retour.startsWith('//') && !retour.includes(String.fromCharCode(92)) ? retour : '/reglages#abonnement';
  return ctx.redirect(sur);
};

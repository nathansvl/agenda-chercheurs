import type { APIRoute } from 'astro';
import { nouveauJetonAgenda } from '../../lib/agenda-ics';

// F06 : créer ou changer l'adresse d'agenda. L'adresse se relit ensuite sur la page (jamais dans une adresse de redirection).
export const POST: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return new Response(null, { status: 401 });
  const f = await ctx.request.formData();
  if (!['creer', 'renouveler'].includes(String(f.get('action') ?? ''))) return new Response(null, { status: 400 });
  await nouveauJetonAgenda(user.id);
  if (ctx.request.headers.get('accept')?.includes('application/json')) return Response.json({ ok: true });
  const retour = String(f.get('retour') ?? '');
  const sur = retour.startsWith('/') && !retour.startsWith('//') && !retour.includes(String.fromCharCode(92)) ? retour : '/reglages#abonnement';
  return ctx.redirect(sur);
};

import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';

// « Ça m'intéresse », « J'y vais », « Pas pour moi ». Un second clic sur le même avis l'annule.
export const POST: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return new Response(null, { status: 401 });
  const f = await ctx.request.formData();
  const id = String(f.get('evenement') ?? '');
  const valeur = String(f.get('valeur') ?? '');
  if (!['interesse', 'jyvais', 'pas_pour_moi'].includes(valeur) || !id) return new Response(null, { status: 400 });
  const etat = await commeUtilisateur(user.id, async c => {
    const avant = (await c.query('select valeur from avis where user_id = $1 and evenement_id = $2', [user.id, id])).rows[0]?.valeur;
    if (avant === valeur) { await c.query('delete from avis where user_id = $1 and evenement_id = $2', [user.id, id]); return null; }
    await c.query(`insert into avis (user_id, evenement_id, valeur) values ($1,$2,$3) on conflict (user_id, evenement_id) do update set valeur = $3, le = now()`, [user.id, id, valeur]);
    return valeur;
  });
  if (ctx.request.headers.get('accept')?.includes('application/json')) return Response.json({ valeur: etat });
  return ctx.redirect((String(f.get('retour') ?? '/agenda') || '/agenda') + '#e-' + encodeURIComponent(id));
};

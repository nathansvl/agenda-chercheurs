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
  const existe = await commeUtilisateur(user.id, async c => (await c.query('select 1 from evenements where id = $1', [id])).rowCount! > 0);
  if (!existe) return new Response(null, { status: 404 });
  const etat = await commeUtilisateur(user.id, async c => {
    const avant = (await c.query('select valeur from avis where user_id = $1 and evenement_id = $2', [user.id, id])).rows[0]?.valeur;
    // Le signet retire aussi un ancien « J'y vais » (bouton retiré le 30/11/2026, compté comme enregistré).
    if (avant === valeur || (valeur === 'interesse' && avant === 'jyvais')) { await c.query('delete from avis where user_id = $1 and evenement_id = $2', [user.id, id]); return null; }
    await c.query(`insert into avis (user_id, evenement_id, valeur) values ($1,$2,$3) on conflict (user_id, evenement_id) do update set valeur = $3, le = now()`, [user.id, id, valeur]);
    return valeur;
  });
  if (ctx.request.headers.get('accept')?.includes('application/json')) return Response.json({ valeur: etat });
  // Retour seulement vers une page du site (jamais une adresse extérieure).
  const retour = String(f.get('retour') ?? '');
  const sur = retour.startsWith('/') && !retour.startsWith('//') && !retour.includes(String.fromCharCode(92)) ? retour : '/agenda';
  // Sans JavaScript, un écart affiche en haut de l'agenda « Événement écarté. Annuler » (F04).
  const u = new URL(sur, 'http://x');
  u.searchParams.delete('ecarte');
  if (etat === 'pas_pour_moi' && u.pathname === '/agenda' && !u.searchParams.has('ecartes')) { u.searchParams.set('ecarte', id); return ctx.redirect(u.pathname + u.search + '#annonce-ecart'); }
  return ctx.redirect(u.pathname + u.search + '#e-' + encodeURIComponent(id));
};

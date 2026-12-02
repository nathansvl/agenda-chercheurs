import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';

// « Plus comme ça » (plus) et « Pas pour moi » (moins), lot des micro-interactions (02/12/2026, migration 040). Un second
// appui sur le même retour l'annule. « Pas pour moi » masque aussi l'événement (avis pas_pour_moi) ; l'annuler rétablit
// l'avis d'avant (champ « avant », envoyé par le bouton Annuler). Les retours partent dans la consigne du classement
// suivant (src/lib/classement.ts, blocGouts), jamais tout de suite : un appui ne coûte aucun appel.
export const POST: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return new Response(null, { status: 401 });
  const f = await ctx.request.formData();
  const id = String(f.get('evenement') ?? '');
  const sens = String(f.get('sens') ?? '');
  const avant = String(f.get('avant') ?? '');
  if (!id || !['plus', 'moins'].includes(sens)) return new Response(null, { status: 400 });
  const res = await commeUtilisateur(user.id, async c => {
    const ev = (await c.query('select titre from evenements where id = $1', [id])).rows[0];
    if (!ev) return null;
    const deja = (await c.query('select sens from gouts where user_id = $1 and evenement_id = $2', [user.id, id])).rows[0]?.sens;
    let etat: string | null;
    if (deja === sens) {
      await c.query('delete from gouts where user_id = $1 and evenement_id = $2', [user.id, id]);
      etat = null;
    } else {
      await c.query(`insert into gouts (user_id, evenement_id, sens, titre) values ($1, $2, $3, $4)
        on conflict (user_id, evenement_id) do update set sens = $3, titre = $4, le = now()`, [user.id, id, sens, String(ev.titre).slice(0, 300)]);
      etat = sens;
    }
    // L'avis suit : « Pas pour moi » masque ; quitter « Pas pour moi » remet l'avis d'avant (ou rien).
    let avis = (await c.query('select valeur from avis where user_id = $1 and evenement_id = $2', [user.id, id])).rows[0]?.valeur ?? null;
    if (etat === 'moins') {
      await c.query(`insert into avis (user_id, evenement_id, valeur) values ($1, $2, 'pas_pour_moi') on conflict (user_id, evenement_id) do update set valeur = 'pas_pour_moi', le = now()`, [user.id, id]);
      avis = 'pas_pour_moi';
    } else if (deja === 'moins' && avis === 'pas_pour_moi') {
      if (['interesse', 'jyvais'].includes(avant)) { await c.query(`update avis set valeur = $3, le = now() where user_id = $1 and evenement_id = $2`, [user.id, id, avant]); avis = avant; }
      else { await c.query('delete from avis where user_id = $1 and evenement_id = $2', [user.id, id]); avis = null; }
    }
    return { sens: etat, avis };
  });
  if (!res) return new Response(null, { status: 404 });
  if (ctx.request.headers.get('accept')?.includes('application/json')) return Response.json(res);
  // Sans JavaScript : retour à la fiche (ou, pour « Pas pour moi », à l'annonce « Événement écarté. Annuler » de l'agenda).
  const retour = String(f.get('retour') ?? '');
  const sur = retour.startsWith('/') && !retour.startsWith('//') && !retour.includes(String.fromCharCode(92)) ? retour : '/agenda';
  const u = new URL(sur, 'http://x');
  u.searchParams.delete('ecarte');
  if (res.sens === 'moins' && u.pathname === '/agenda' && !u.searchParams.has('ecartes')) { u.searchParams.set('ecarte', id); return ctx.redirect(u.pathname + u.search + '#annonce-ecart'); }
  return ctx.redirect(u.pathname + u.search + '#e-' + encodeURIComponent(id));
};

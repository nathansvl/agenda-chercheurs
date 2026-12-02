// 02/12/2026 (demande de Nathan) : retirer un sujet, un domaine, une personne suivie ou un pont depuis la colonne de
// l'agenda (croix de chaque ligne, après une confirmation du site). Seules les lignes du compte connecté sont touchées
// (règles par ligne). Le classement par profil est relancé (P7-01 : l'ancien reste affiché, « mise à jour en cours »).
// Réponse JSON pour le script de la page (confirmation avant de recharger), redirection sinon (formulaire sans JavaScript).
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { normaliser, memeNom } from '../../lib/tri';
import { disciplinesDe } from '../../lib/ponts';
import { programmerClassement } from '../../lib/classer-direct';

export const POST: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return new Response(null, { status: 401 });
  const f = await ctx.request.formData();
  const genre = String(f.get('genre') ?? '');
  const libelle = String(f.get('libelle') ?? '').trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!['mot', 'domaine', 'personne', 'pont'].includes(genre) || !libelle) return new Response(null, { status: 400 });
  const n = normaliser(libelle);
  // Lot des micro-interactions (02/12/2026) : « Annuler » pendant 6 s après un retrait remet ce qui vient d'être retiré.
  if (f.get('remettre') === '1') {
    const remis = await commeUtilisateur(user.id, async c => {
      if (genre === 'mot') {
        const deja = (await c.query(`select mot from mots_cles where user_id = $1 and liste = 'privilegier'`, [user.id])).rows.some(x => normaliser(x.mot) === n);
        if (!deja) await c.query(`insert into mots_cles (user_id, mot, liste) values ($1, $2, 'privilegier')`, [user.id, libelle]);
        return true;
      }
      if (genre === 'personne') {
        const deja = (await c.query(`select nom from personnes where user_id = $1 and sens = 'suivre'`, [user.id])).rows.some(x => memeNom(x.nom, libelle));
        if (!deja) await c.query(`insert into personnes (user_id, nom, sens) values ($1, $2, 'suivre') on conflict do nothing`, [user.id, libelle]);
        return true;
      }
      if (genre === 'domaine') {
        const p = (await c.query('select discipline from profils where user_id = $1', [user.id])).rows[0];
        if (!p) return false;
        const liste = disciplinesDe(String(p.discipline ?? ''));
        if (!liste.some(d => normaliser(d) === n)) await c.query('update profils set discipline = $2, maj_le = now() where user_id = $1', [user.id, [...liste, libelle].join(' ; ').slice(0, 300)]);
        return true;
      }
      const r = await c.query(`update ponts_gardes g set garde = true from ponts p where g.user_id = $1 and p.id = g.pont_id and lower(p.equivalent) = lower($2)`, [user.id, libelle]);
      return (r.rowCount ?? 0) > 0;
    });
    if (remis && genre !== 'pont') programmerClassement(user, 10_000);
    if (ctx.request.headers.get('accept')?.includes('application/json')) return Response.json({ ok: remis, libelle }, { status: remis ? 200 : 404 });
    const u0 = new URL('/agenda', ctx.url); u0.searchParams.set('ajuste', 'remis'); u0.searchParams.set('nom', libelle);
    return ctx.redirect(u0.pathname + u0.search);
  }
  const retire = await commeUtilisateur(user.id, async c => {
    if (genre === 'mot') {
      const r = await c.query(`select mot from mots_cles where user_id = $1 and liste = 'privilegier'`, [user.id]);
      const vises = r.rows.map(x => x.mot as string).filter(m => normaliser(m) === n);
      if (vises.length) await c.query(`delete from mots_cles where user_id = $1 and liste = 'privilegier' and mot = any($2)`, [user.id, vises]);
      return vises.length > 0;
    }
    if (genre === 'personne') {
      const r = await c.query(`select nom from personnes where user_id = $1 and sens = 'suivre'`, [user.id]);
      const vises = r.rows.map(x => x.nom as string).filter(m => memeNom(m, libelle) || normaliser(m) === n);
      if (vises.length) await c.query(`delete from personnes where user_id = $1 and sens = 'suivre' and nom = any($2)`, [user.id, vises]);
      return vises.length > 0;
    }
    if (genre === 'domaine') {
      const p = (await c.query('select discipline from profils where user_id = $1', [user.id])).rows[0];
      if (!p) return false;
      const avant = disciplinesDe(String(p.discipline ?? ''));
      const apres = avant.filter(d => normaliser(d) !== n);
      if (apres.length === avant.length) return false;
      await c.query('update profils set discipline = $2, maj_le = now() where user_id = $1', [user.id, apres.join(' ; ')]);
      return true;
    }
    // Pont coché : il n'est plus gardé (l'écran des ponts des réglages le recoche).
    const r = await c.query(`update ponts_gardes g set garde = false from ponts p where g.user_id = $1 and g.garde and p.id = g.pont_id and lower(p.equivalent) = lower($2)`, [user.id, libelle]);
    return (r.rowCount ?? 0) > 0;
  });
  if (retire && genre !== 'pont') programmerClassement(user, 10_000);
  if (ctx.request.headers.get('accept')?.includes('application/json')) return Response.json({ ok: retire, libelle }, { status: retire ? 200 : 404 });
  const retour = String(f.get('retour') ?? '');
  const u = new URL(/^\/agenda(\?|$)/.test(retour) && !retour.includes('//') ? retour : '/agenda', ctx.url);
  u.searchParams.delete('sujet'); u.searchParams.set('ajuste', 'retire'); u.searchParams.set('nom', libelle); u.searchParams.set('genre', genre);
  return ctx.redirect(u.pathname + u.search);
};

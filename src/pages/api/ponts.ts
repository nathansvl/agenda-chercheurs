import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { pontsProposes } from '../../lib/ponts';
import { lireProfil } from '../../lib/profil';

export const POST: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return (ctx.request.headers.get('accept') ?? '').includes('application/json')
    ? new Response(JSON.stringify({ ok: false, erreur: 'connexion' }), { status: 401, headers: { 'Content-Type': 'application/json; charset=utf-8' } })
    : ctx.redirect('/');
  const f = await ctx.request.formData();
  const coches = new Set(f.getAll('pont').map(x => parseInt(String(x), 10)).filter(Number.isFinite));
  const vus = f.getAll('vus').flatMap(v => String(v).split(',')).map(x => parseInt(x, 10)).filter(Number.isFinite);
  await commeUtilisateur(user.id, async c => {
    // N'accepter que les ponts réellement proposés pour les sujets de cette personne (jamais ceux d'un autre compte).
    const profil = await lireProfil(c, user.id);
    const permis = new Set((profil ? await pontsProposes(c, user.id, profil.mots, profil.discipline) : []).map(p => Number(p.id)));
    await c.query('delete from ponts_gardes where user_id = $1 and not (pont_id = any($2))', [user.id, [...permis]]);
    for (const id of vus.filter(id => permis.has(id))) await c.query(`insert into ponts_gardes (user_id, pont_id, garde) values ($1,$2,$3) on conflict (user_id, espace, pont_id) do update set garde = $3`, [user.id, id, coches.has(id)]);
    await c.query('select app.recompter_ponts()');
  });
  // P4-23 (passe 4, 02/12/2026) : les réglages enregistrent les ponts à chaque case cochée (public/profil.js) ; la réponse
  // est alors un JSON, sans redirection.
  if ((ctx.request.headers.get('accept') ?? '').includes('application/json')) {
    return new Response(JSON.stringify({ ok: true }), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
  const retour = String(f.get('retour') ?? '');
  // Accueil pas à pas : retour vers l'écran suivant (chemin local seulement).
  // Depuis le 29/11/2026, l'écran des ponts vient en dernier : il mène aussi à l'agenda.
  if ((retour.startsWith('/bienvenue') || retour.startsWith('/agenda?bienvenue')) && !retour.includes(String.fromCharCode(92))) return ctx.redirect(retour);
  return ctx.redirect('/reglages?ok=ponts#enregistre');
};

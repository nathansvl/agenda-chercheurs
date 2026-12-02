import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { memeNom, nomTropVague } from '../../lib/tri';
import { programmerClassement } from '../../lib/classer-direct';

// F10 (fiche) : suivre, ou ne plus suivre, un intervenant en touchant son nom. Un second appui annule.
// Seules les lignes de la personne connectée sont lues et écrites (règles par ligne de app.personnes).
export const POST: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return new Response(null, { status: 401 });
  const f = await ctx.request.formData();
  const nom = String(f.get('nom') ?? '').trim().replace(/\s+/g, ' ');
  if (nom.length < 4 || nom.length > 80 || nomTropVague(nom)) return new Response(null, { status: 400 });
  const suivi = await commeUtilisateur(user.id, async c => {
    const deja = (await c.query(`select nom from personnes where user_id = $1 and sens = 'suivre'`, [user.id])).rows
      .map(r => r.nom as string).filter(n => memeNom(n, nom));  // U7 : plus de tolérance d'une lettre ici
    if (deja.length) {
      await c.query(`delete from personnes where user_id = $1 and sens = 'suivre' and nom = any($2)`, [user.id, deja]);
      return false;
    }
    const n = (await c.query(`select count(*)::int n from personnes where user_id = $1 and sens = 'suivre'`, [user.id])).rows[0].n;
    if (n >= 40) return null;
    await c.query(`insert into personnes (user_id, nom, sens) values ($1, $2, 'suivre') on conflict do nothing`, [user.id, nom]);
    return true;
  });
  if (suivi === null) return new Response(null, { status: 409 });
  programmerClassement(user, 10_000);
  if (ctx.request.headers.get('accept')?.includes('application/json')) return Response.json({ suivi, nom });
  const retour = String(f.get('retour') ?? '');
  const sur = retour.startsWith('/') && !retour.startsWith('//') && !retour.includes(String.fromCharCode(92)) ? retour : '/agenda';
  return ctx.redirect(sur);
};

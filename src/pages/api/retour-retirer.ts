import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';

// P8-15 et P9-15 (passes 8 et 9, 03/12/2026) : retirer sa propre question tant qu'elle n'a pas de réponse (migration 042 :
// la base refuse toute autre suppression, quel que soit l'identifiant envoyé).
export const POST: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return ctx.redirect('/');
  const id = String((await ctx.request.formData()).get('id') ?? '');
  let n = 0;
  if (/^\d{1,18}$/.test(id)) {
    try { n = await commeUtilisateur(user.id, async c => (await c.query(`delete from retours where id = $1 and user_id = $2 and reponse = ''`, [id, user.id])).rowCount ?? 0); }
    catch (e) { console.error('retirer une question :', (e as Error).message); }
  }
  return ctx.redirect(n ? '/retours?retire' : '/retours');
};

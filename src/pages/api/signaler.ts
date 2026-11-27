import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';

export const POST: APIRoute = async (ctx) => {
  const f = await ctx.request.formData();
  const orga = !!f.get('organisateur');
  const retour = orga ? '/organisateurs' : '/signaler';
  let lien: URL;
  try { lien = new URL(String(f.get('lien') ?? '').trim()); if (!/^https?:$/.test(lien.protocol)) throw 0; } catch { return ctx.redirect(retour); }
  const userId = ctx.locals.user?.id ?? null;
  await commeUtilisateur(userId, c => c.query('insert into signalements (user_id, lien, note, organisateur, contact) values ($1,$2,$3,$4,$5)',
    [userId, lien.href.slice(0, 500), String(f.get('note') ?? '').slice(0, 1000), orga, orga ? String(f.get('contact') ?? '').slice(0, 200) : '']));
  return ctx.redirect(retour + '?merci');
};

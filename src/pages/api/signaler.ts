import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';

export const POST: APIRoute = async (ctx) => {
  const f = await ctx.request.formData();
  const orga = !!f.get('organisateur');
  const retour = orga ? '/organisateurs' : '/signaler';
  const description = String(f.get('description') ?? '').trim().slice(0, 1500);
  let lien = '';
  const brut = String(f.get('lien') ?? '').trim();
  if (brut) { try { const u = new URL(brut); if (/^https?:$/.test(u.protocol)) lien = u.href.slice(0, 500); } catch {} }
  if (!lien && description.length < 10) return ctx.redirect(retour + '?manque');
  const userId = ctx.locals.user?.id ?? null;
  const genre = f.get('genre') === 'source' ? 'source' : 'evenement';
  await commeUtilisateur(userId, c => c.query('insert into signalements (user_id, lien, note, organisateur, contact, genre) values ($1,$2,$3,$4,$5,$6)',
    [userId, lien || '(sans lien)', [description, String(f.get('note') ?? '')].filter(Boolean).join(' / ').slice(0, 2500), orga, orga ? String(f.get('contact') ?? '').slice(0, 200) : '', genre]));
  return ctx.redirect(retour + '?merci');
};

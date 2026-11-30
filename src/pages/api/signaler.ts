import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { hacher, ipDe } from '../../lib/code-connexion';

// UA6 (30/11/2026) : écriture possible sans compte, donc limitée par IP (et par compte connecté) et pour tout le site.
async function permis(ctx: Parameters<APIRoute>[0], quoi: string) {
  let ip: string | undefined; try { ip = ctx.clientAddress; } catch {}
  const cles: [string, number, string][] = [
    [`${quoi}:ip:` + hacher('ip:' + ipDe(ctx.request, ip)), 20, '1 hour'],
    ...(ctx.locals.user ? [[`${quoi}:compte:${ctx.locals.user.id}`, 40, '1 day'] as [string, number, string]] : []),
    [`${quoi}:global`, 400, '1 day'],
  ];
  return commeUtilisateur(ctx.locals.user?.id ?? null, async c => {
    for (const [k, m, f] of cles) if (!(await c.query('select app.autoriser($1, $2, $3::interval) ok', [k, m, f])).rows[0].ok) return false;
    return true;
  });
}

export const POST: APIRoute = async (ctx) => {
  const f = await ctx.request.formData();
  const orga = !!f.get('organisateur');
  const retour = orga ? '/organisateurs' : '/signaler';
  const description = String(f.get('description') ?? '').trim().slice(0, 1500);
  let lien = '';
  const brut = String(f.get('lien') ?? '').trim();
  if (brut) { try { const u = new URL(brut); if (/^https?:$/.test(u.protocol)) lien = u.href.slice(0, 500); } catch {} }
  if (!lien && description.length < 10) return ctx.redirect(retour + '?manque');
  if (!(await permis(ctx, 'signaler'))) return ctx.redirect(retour + '?merci');  // trop d'envois : rien n'est gardé, sans le dire à un script
  const userId = ctx.locals.user?.id ?? null;
  const genre = f.get('genre') === 'source' ? 'source' : 'evenement';
  await commeUtilisateur(userId, c => c.query('insert into signalements (user_id, lien, note, organisateur, contact, genre) values ($1,$2,$3,$4,$5,$6)',
    [userId, lien || '(sans lien)', [description, String(f.get('note') ?? '')].filter(Boolean).join(' / ').slice(0, 2500), orga, orga ? String(f.get('contact') ?? '').slice(0, 200) : '', genre]));
  return ctx.redirect(retour + '?merci');
};

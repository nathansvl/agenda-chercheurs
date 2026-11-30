import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { VERSION } from '../../lib/marque';

// F16 : une question ou une remarque, connectée ou non.
export const POST: APIRoute = async (ctx) => {
  const f = await ctx.request.formData();
  const message = String(f.get('message') ?? '').trim().slice(0, 2000);
  // U3 (30/11/2026) : la page de retour est un chemin du site, jamais une adresse extérieure (//, \\ ou schéma).
  const brut = String(f.get('page') ?? '').slice(0, 200);
  const page = /^\/(?![\/\\])[^\s\\]*$/.test(brut) ? brut : '/';
  if (message.length < 2) return ctx.redirect(page || '/');
  const userId = ctx.locals.user?.id ?? null;
  // F05 : une question posée depuis une fiche reste rattachée à son événement (page « /agenda#e-<id> »), relu dans « Mes questions et retours ».
  const evt = String(f.get('evenement') ?? '');
  await commeUtilisateur(userId, async c => {
    let p = page, fonction = String(f.get('fonction') ?? '').slice(0, 60);
    if (userId && /^[A-Za-z0-9_.-]{3,150}$/.test(evt) && (await c.query('select 1 from evenements where id = $1', [evt])).rowCount) { p = '/agenda#e-' + evt; fonction = 'evenement'; }
    await c.query('insert into retours (user_id, page, fonction, message, version) values ($1,$2,$3,$4,$5)', [userId, p.slice(0, 200), fonction, message, VERSION]);
  });
  if (ctx.request.headers.get('accept')?.includes('application/json')) return Response.json({ ok: true });
  return ctx.redirect(userId ? '/retours?merci' : (page || '/') + '?merci');
};

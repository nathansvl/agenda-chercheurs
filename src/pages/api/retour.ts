import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { VERSION } from '../../lib/marque';

// F16 : une question ou une remarque, connectée ou non.
export const POST: APIRoute = async (ctx) => {
  const f = await ctx.request.formData();
  const message = String(f.get('message') ?? '').trim().slice(0, 2000);
  const page = String(f.get('page') ?? '').slice(0, 200);
  if (message.length < 2) return ctx.redirect(page || '/');
  const userId = ctx.locals.user?.id ?? null;
  await commeUtilisateur(userId, c => c.query('insert into retours (user_id, page, fonction, message, version) values ($1,$2,$3,$4,$5)',
    [userId, page, String(f.get('fonction') ?? '').slice(0, 60), message, VERSION]));
  if (ctx.request.headers.get('accept')?.includes('application/json')) return Response.json({ ok: true });
  return ctx.redirect(userId ? '/retours?merci' : (page || '/') + '?merci');
};

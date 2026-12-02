import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';

// Disposition de la liste de l'agenda (lot des micro-interactions, 02/12/2026, migration 040) : confortable (défaut),
// compacte, planning par jour (la grille est retirée le 02/12/2026). Retenue dans le compte, pour la retrouver sur un autre appareil.
const DISPOSITIONS = ['confortable', 'compacte', 'planning'];
export const POST: APIRoute = async (ctx) => {
  const user = ctx.locals.user;
  if (!user) return new Response(null, { status: 401 });
  const f = await ctx.request.formData();
  const d = String(f.get('disposition') ?? '');
  if (!DISPOSITIONS.includes(d)) return new Response(null, { status: 400 });
  await commeUtilisateur(user.id, c => c.query('update profils set disposition = $2 where user_id = $1', [user.id, d]));
  if (ctx.request.headers.get('accept')?.includes('application/json')) return Response.json({ disposition: d });
  const retour = String(f.get('retour') ?? '');
  const sur = retour.startsWith('/agenda') && !retour.includes('//') && !retour.includes(String.fromCharCode(92)) ? retour : '/agenda';
  return ctx.redirect(sur);
};

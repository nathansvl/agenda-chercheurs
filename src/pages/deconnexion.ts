import type { APIRoute } from 'astro';
import { auth } from '../lib/auth';

export const GET: APIRoute = async (ctx) => {
  const r = await auth.api.signOut({ headers: ctx.request.headers, asResponse: true });
  const reponse = ctx.redirect('/');
  for (const c of r.headers.getSetCookie?.() ?? []) reponse.headers.append('set-cookie', c);
  return reponse;
};

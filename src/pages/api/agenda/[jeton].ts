import type { APIRoute } from 'astro';
import { calendrier } from '../../../lib/agenda-ics';

export const GET: APIRoute = async ({ params, url }) => {
  const jeton = String(params.jeton ?? '').replace(/\.ics$/, '');
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(jeton)) return new Response('Introuvable', { status: 404 });
  const ics = await calendrier(jeton, url.searchParams.get('tout') === '1');
  if (!ics) return new Response('Introuvable', { status: 404 });
  return new Response(ics, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=900', 'X-Robots-Tag': 'noindex' } });
};

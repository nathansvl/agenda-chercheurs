// M2 : gabarit du mail hebdomadaire « Aux aguets Var » (V4, 09/12/2026), rendu local seulement (src/lib/var-mail.ts).
import type { APIRoute } from 'astro';
import { mailM2 } from '../../lib/var-mail';
export const GET: APIRoute = ({ locals }) => locals.espace !== 'var'
  ? new Response('Introuvable', { status: 404 })
  : new Response(mailM2(), { headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex' } });

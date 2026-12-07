// Ouvertures du mail de la semaine, en nombre global seulement (décision de Nathan du 07/12/2026, CNIL) : la même image
// pour tous les destinataires d'un envoi groupé (« lot » = jour de l'envoi), sans aucun identifiant de personne. Elle ajoute
// 1 au compteur du lot et du jour (app.compter_ouverture, 043), rien d'autre : ni IP, ni navigateur, ni compte.
// Limites, dites dans le rapport : Gmail charge l'image par son relais (souvent une fois par ouverture), Apple Mail la
// précharge pour tous (ouvertures gonflées), Outlook et les lecteurs qui bloquent les images ne comptent pas.
import type { APIRoute } from 'astro';
import { waitUntil } from '@vercel/functions';
import { commeUtilisateur } from '../../../lib/db';

export const prerender = false;
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

export const GET: APIRoute = ({ params }) => {
  const lot = String(params.lot ?? '').replace(/\.gif$/, '');
  if (/^[0-9a-z-]{4,40}$/.test(lot) && process.env.SUIVI !== 'off') {
    const p = commeUtilisateur(null, c => c.query('select app.compter_ouverture($1)', [lot])).catch(e => console.error('[ouverture]', (e as Error).message));
    try { waitUntil(p); } catch { /* hors Vercel */ }
  }
  return new Response(GIF, { status: 200, headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0', 'Content-Length': String(GIF.length) } });
};

// Ouvertures du mail de la semaine, en nombre global seulement (décision de Nathan du 07/12/2026, CNIL) : la même image
// pour tous les destinataires d'un envoi groupé (« lot » = jour de l'envoi), sans aucun identifiant de personne. Elle ajoute
// 1 au compteur du lot et du jour (app.compter_ouverture, 043), rien d'autre : ni IP, ni navigateur, ni compte.
// Limites, dites dans le rapport : Gmail charge l'image par son relais (souvent une fois par ouverture), Apple Mail la
// précharge pour tous (ouvertures gonflées), Outlook et les lecteurs qui bloquent les images ne comptent pas.
import type { APIRoute } from 'astro';
import { waitUntil } from '@vercel/functions';
import { commeUtilisateur } from '../../../lib/db';
import { ipDe } from '../../../lib/code-connexion';
import { autoriserEnMemoire, empreinteIp, lotPlausible } from '../../../lib/limite-memoire';

export const prerender = false;
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

// SEC03 (14/12/2026) : seul le jour d'un envoi des 14 derniers jours compte ; 60 ouvertures par 10 minutes et par IP en mémoire
// (les relais d'images de Gmail partagent quelques IP, d'où une limite large), et au plus 3 000 par lot et par jour en base.
export const GET: APIRoute = ({ params, request, clientAddress }) => {
  const lot = String(params.lot ?? '').replace(/\.gif$/, '');
  let ip: string | undefined;
  try { ip = clientAddress; } catch {}
  if (lotPlausible(lot) && process.env.SUIVI !== 'off' && autoriserEnMemoire('ouverture:' + empreinteIp(ipDe(request, ip)), 60, 600_000)) {
    const p = commeUtilisateur(null, async c => {
      if ((await c.query('select app.autoriser($1, 3000, $2::interval) ok', ['ouverture:' + lot, '1 day'])).rows[0].ok) await c.query('select app.compter_ouverture($1)', [lot]);
    }).catch(e => console.error('[ouverture]', (e as Error).message));
    try { waitUntil(p); } catch { /* hors Vercel */ }
  }
  return new Response(GIF, { status: 200, headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0', 'Content-Length': String(GIF.length) } });
};

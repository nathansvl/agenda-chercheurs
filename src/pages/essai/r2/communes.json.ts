// Communes du Var et des départements voisins pour « Me localiser » (N18, 28/12/2026) : [nom, code postal, lat, lon, 1 si
// Var]. Le navigateur cherche lui-même la plus proche de sa position : cette liste est la même pour tous et la requête ne
// porte aucune position. Tirée de src/data/lieux-var.json (communes seulement, sans les lieux-dits). Espace var seulement.
import type { APIRoute } from 'astro';
import { LIEUX } from '../../../lib/var-lieux';

const corps = JSON.stringify({
  communes: LIEUX.filter(l => l.genre === 'c').map(l => [l.nom, l.cp, l.lat, l.lon, l.code.startsWith('83') ? 1 : 0]),
});

export const GET: APIRoute = ({ locals }) => {
  if (locals.espace !== 'var') return new Response('Introuvable', { status: 404 });
  return new Response(corps, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } });
};

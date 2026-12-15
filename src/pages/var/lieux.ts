// Autocomplétion du lieu de départ du Var : villes, villages et lieux-dits (src/lib/var-lieux.ts, liste embarquée, aucun
// appel réseau). Espace var seulement (404 ailleurs).
import type { APIRoute } from 'astro';
import { chercherLieux, lieuxProches, libelle, type Lieu } from '../../lib/var-lieux';

export const GET: APIRoute = ({ locals, url }) => {
  if (locals.espace !== 'var') return new Response('Introuvable', { status: 404 });
  const q = (url.searchParams.get('q') ?? '').slice(0, 60);
  const l = chercherLieux(q, 8);
  // Rien ne commence par le texte tapé : noms proches (« Vouliez-vous dire … ? »), pris dans la même liste.
  const proches = l.length ? [] : lieuxProches(q, 3);
  // lat, lon : la carte du départ de l'accueil se centre dessus (15/12/2026, public/var-carte.js).
  const forme = (x: Lieu) => ({ code: x.code, nom: x.nom, genre: x.genre, libelle: libelle(x), lat: x.lat, lon: x.lon });
  return new Response(JSON.stringify({ lieux: l.map(forme), proches: proches.map(forme) }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  });
};

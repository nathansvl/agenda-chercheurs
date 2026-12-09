// Autocomplétion du lieu de départ du Var : villes, villages et lieux-dits (src/lib/var-lieux.ts, liste embarquée, aucun
// appel réseau). Espace var seulement (404 ailleurs).
import type { APIRoute } from 'astro';
import { chercherLieux, libelle } from '../../lib/var-lieux';

export const GET: APIRoute = ({ locals, url }) => {
  if (locals.espace !== 'var') return new Response('Introuvable', { status: 404 });
  const l = chercherLieux((url.searchParams.get('q') ?? '').slice(0, 60), 8);
  return new Response(JSON.stringify({ lieux: l.map(x => ({ code: x.code, nom: x.nom, genre: x.genre, libelle: libelle(x) })) }), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' },
  });
};

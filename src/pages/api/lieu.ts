// F14 : confirme tout de suite la commune retenue pour le point de départ (même recherche qu'à l'enregistrement).
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { chercherLieu, communesPossibles } from '../../lib/lieux';

const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

export const GET: APIRoute = async ({ locals, url, request }) => {
  const user = locals.user;
  if (!user) return json({ erreur: 'connexion' }, 401);
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 120);
  if (q.length < 2) return json({ trouve: null });
  const permis = await commeUtilisateur(user.id, async c => (await c.query('select app.autoriser($1, 60, $2::interval) ok', [`lieu:${user.id}`, '10 minutes'])).rows[0].ok);
  if (!permis) return json({ erreur: 'limite' }, 429);
  // R39 (30/11/2026) : si le navigateur abandonne la requête (nouvelle frappe), la recherche s'arrête aussi.
  // Plusieurs communes possibles (« Clermont ») : la liste, et rien de retenu tant que la personne n'a pas choisi.
  const choix = await communesPossibles(q, request.signal);
  if (request.signal.aborted) return json({ trouve: null, abandon: true });
  if (choix) return json({ trouve: null, choix });
  const trouve = await chercherLieu(q, request.signal);
  if (request.signal.aborted) return json({ trouve: null, abandon: true });
  return json({ trouve: trouve ? { libelle: trouve.libelle, lat: trouve.lat, lon: trouve.lon } : null });
};

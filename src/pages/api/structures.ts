// Autocomplétion du laboratoire ou de l'établissement (P8-03, 02/12/2026) : référentiel app.structures (RNSR complet,
// principaux établissements du supérieur, organismes de tutelle ; collecte/structures.mjs). Recherche tolérante : sigle,
// nom, ville, tutelles, numéro d'unité, sans accents, par début de mot (« cercr », « lab d'anthropo »). Une requête courte
// par frappe (index trigramme), 8 lignes au plus. Aucun profil lu.
// Les postes, eux, se cherchent dans le navigateur (référentiel de 30 entrées embarqué dans la page, src/lib/poste.ts).
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { normaliser } from '../../lib/tri';
import { libelleStructure } from '../../lib/labo';

const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
/** Petits mots qui ne servent pas à chercher (« lab d'anthropo » cherche « lab » et « anthropo »). */
const VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'et', 'en', 'a', 'au', 'aux', 'of', 'the', 'and']);

export const GET: APIRoute = async ({ locals, url }) => {
  const user = locals.user;
  if (!user) return json({ erreur: 'connexion' }, 401);
  const q = normaliser(String(url.searchParams.get('q') ?? '').slice(0, 80));
  const mots = q.split(' ').filter(m => m && !VIDES.has(m)).slice(0, 6);
  if (!mots.length || mots.join('').length < 2) return json({ structures: [] });
  const lignes = await commeUtilisateur(user.id, async c => {
    const ok = (await c.query('select app.autoriser($1, 600, $2::interval) ok', [`structures:${user.id}`, '10 minutes'])).rows[0].ok;
    if (!ok) return null;
    // Chaque mot tapé commence un mot de la clé (« lab » trouve « laboratoire », « anthropo » trouve « anthropologie »).
    const conditions = mots.map((_, i) => `cle like $${i + 1}`).join(' and ');
    return (await c.query(`select id, genre, sigle, nom, ville, site, tutelles, cle from app.structures where ${conditions} limit 200`,
      mots.map(m => `% ${m}%`))).rows;
  });
  if (lignes === null) return json({ erreur: 'limite' }, 429);
  // Rang : sigle tapé en entier, puis nom qui commence par ce qui est tapé, puis établissements et organismes avant les
  // équipes (on cherche plus souvent « Université Jean Monnet » que l'une de ses 60 unités), puis nom le plus court.
  const tape = mots.join(' ');
  const rang = (r: any) => {
    const sigle = normaliser(r.sigle ?? ''), nom = normaliser(r.nom ?? '');
    return (sigle === tape ? 0 : sigle.startsWith(tape) ? 1 : nom.startsWith(tape) ? 2 : (' ' + nom).includes(' ' + mots[0]) ? 3 : 4) * 10
      + (r.genre === 'labo' ? 1 : 0);
  };
  const tri = lignes.sort((a: any, b: any) => rang(a) - rang(b) || a.nom.length - b.nom.length).slice(0, 8);
  return json({ structures: tri.map((r: any) => ({ id: r.id, genre: r.genre, sigle: r.sigle, nom: r.nom, ville: r.ville, site: r.site,
    tutelles: r.tutelles, libelle: libelleStructure(r) })) });
};

// Autocomplétion des domaines et des sujets : lexique ouvert (HAL, OpenAlex, Wikidata ; collecte/lexique/construire.mjs)
// plus les mots-clés et disciplines des événements à venir, qui passent devant avec leur nombre d'événements.
// Aucun profil n'est lu.
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { espaceCourant } from '../../lib/espace';
import { normaliser, aujourdhui } from '../../lib/tri';
import { instantane } from '../../lib/instantane';
import { proposerTermes } from '../../lib/lexique-recherche';

const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

// Termes de l'agenda (mots-clés de la source et disciplines des événements à venir), recalculés toutes les 10 minutes.
// 049 (espaces) : un cache par espace.
const agendas = new Map<string, { quand: number; sujets: Map<string, { t: string; n: number }>; domaines: Map<string, { t: string; n: number }> }>();
async function termesAgenda(userId: string) {
  let agenda = agendas.get(espaceCourant());
  if (agenda && Date.now() - agenda.quand < 600_000) return agenda;
  // Instantané embarqué (01/12/2026, alerte Neon) : mêmes événements, lus sur le disque de la fonction.
  const inst = instantane(), jour = aujourdhui();
  const lignes = inst ? inst.evenements.filter(e => (e.date_fin ?? e.date_debut) >= jour)
    : await commeUtilisateur(userId, async c => (await c.query(
    `select themes, disciplines from evenements where not masque and coalesce(date_fin, date_debut) >= current_date`)).rows as { themes: string[]; disciplines: string[] }[]);
  const compter = (m: Map<string, { t: string; n: number }>, t: string) => {
    t = t.replace(/\s+/g, ' ').trim();
    if (t.length < 3 || t.length > 60 || /^[a-z0-9-]+$/.test(t) && t.includes('-')) return; // « conferences-grand-public » : identifiant de source
    const k = normaliser(t); const x = m.get(k);
    if (x) x.n++; else m.set(k, { t, n: 1 });
  };
  const sujets = new Map<string, { t: string; n: number }>(), domaines = new Map<string, { t: string; n: number }>();
  for (const l of lignes) {
    for (const t of l.themes ?? []) compter(sujets, t);
    for (const t of l.disciplines ?? []) compter(domaines, t);
  }
  agenda = { quand: Date.now(), sujets, domaines };
  agendas.set(espaceCourant(), agenda);
  return agenda;
}

export const GET: APIRoute = async ({ locals, url }) => {
  const user = locals.user;
  if (!user) return json({ erreur: 'connexion' }, 401);
  const q = normaliser(url.searchParams.get('q') ?? '').slice(0, 60);
  const genre = url.searchParams.get('genre') === 'domaines' ? 'domaines' : 'sujets';
  const langue = String(locals.langue ?? 'fr');
  if (q.length < 2) return json({ termes: [] });
  const ok = await commeUtilisateur(user.id, async c => (await c.query('select app.autoriser($1, 600, $2::interval) ok', [`lexique:${user.id}`, '10 minutes'])).rows[0].ok);
  if (!ok) return json({ erreur: 'limite' }, 429);
  const ag = await termesAgenda(user.id);
  const termes = proposerTermes(q, genre, langue, ag);
  return json({ termes });
};

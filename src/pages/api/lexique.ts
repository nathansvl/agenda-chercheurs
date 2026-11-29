// Autocomplétion des domaines et des sujets : lexique ouvert (HAL, OpenAlex, Wikidata ; collecte/lexique/construire.mjs)
// plus les mots-clés et disciplines des événements à venir, qui passent devant avec leur nombre d'événements.
// Aucun profil n'est lu.
import type { APIRoute } from 'astro';
import lexique from '../../data/lexique.json';
import { commeUtilisateur } from '../../lib/db';
import { normaliser } from '../../lib/tri';

type Terme = { t: string; l: string; p: number; k: string; m: string[] };
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

// Index construit une fois par instance : clé normalisée et ses mots.
let index: { domaines: Terme[]; sujets: Terme[] } | null = null;
function indexer() {
  if (index) return index;
  const f = (liste: [string, string, number][]) => liste.map(([t, l, p]) => { const k = normaliser(t); return { t, l, p, k, m: k.split(' ') }; });
  index = { domaines: f(lexique.domaines as [string, string, number][]), sujets: f(lexique.sujets as [string, string, number][]) };
  return index;
}

// Termes de l'agenda (mots-clés de la source et disciplines des événements à venir), recalculés toutes les 10 minutes.
let agenda: { quand: number; sujets: Map<string, { t: string; n: number }>; domaines: Map<string, { t: string; n: number }> } | null = null;
async function termesAgenda(userId: string) {
  if (agenda && Date.now() - agenda.quand < 600_000) return agenda;
  const lignes = await commeUtilisateur(userId, async c => (await c.query(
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
  return agenda;
}

// Score : début de l'expression > début d'un mot ; un terme présent dans l'agenda passe devant.
function score(k: string, m: string[], q: string, mots: string[]) {
  if (!mots.every(w => m.some(x => x.startsWith(w)))) return -1;
  if (k === q) return 100;
  if (k.startsWith(q)) return 60 - Math.min(20, k.length / 4);
  return 30 - Math.min(20, k.length / 4);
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
  const mots = q.split(' ');
  const ag = await termesAgenda(user.id);
  const vus = new Map<string, { t: string; n: number; s: number }>();
  for (const [k, v] of ag[genre]) {
    const s = score(k, k.split(' '), q, mots);
    if (s >= 0) vus.set(k, { t: v.t, n: v.n, s: s + 40 + Math.min(20, v.n * 2) });
  }
  const liste = indexer()[genre];
  const trouves: { t: string; n: number; s: number; k: string }[] = [];
  for (const x of liste) {
    if (!x.k.includes(mots[0])) continue;
    const s = score(x.k, x.m, q, mots);
    if (s < 0) continue;
    const deja = vus.get(x.k);
    if (deja) { deja.s += 5; continue; }
    trouves.push({ t: x.t, n: 0, s: s + x.p + (x.l === langue ? 8 : x.l === 'fr' || x.l === 'en' ? 0 : -5), k: x.k });
  }
  const tout = [...vus.values(), ...trouves].sort((a, b) => b.s - a.s || a.t.localeCompare(b.t));
  const termes: { t: string; n: number }[] = []; const pris = new Set<string>();
  for (const x of tout) { const k = normaliser(x.t); if (pris.has(k)) continue; pris.add(k); termes.push({ t: x.t, n: x.n }); if (termes.length >= 8) break; }
  return json({ termes });
};

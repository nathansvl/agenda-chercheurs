// Autocomplétion des domaines et des sujets : lexique ouvert (HAL, OpenAlex, Wikidata ; collecte/lexique/construire.mjs)
// plus les mots-clés et disciplines des événements à venir, qui passent devant avec leur nombre d'événements.
// Aucun profil n'est lu.
import type { APIRoute } from 'astro';
import lexique from '../../data/lexique.json';
// Champs entiers de chaque discipline absents des sources ouvertes en français (tests à l'aveugle du 01/12/2026 :
// « sociologie des organisations », « formation des enseignants », « droit de la consommation »…), écrits à la main.
import champs from '../../data/lexique-champs.json';
import { commeUtilisateur } from '../../lib/db';
import { espaceCourant } from '../../lib/espace';
import { normaliser, aujourdhui } from '../../lib/tri';
import { instantane } from '../../lib/instantane';

type Brut = [string, string, number, string?];
type Terme = { t: string; l: string; p: number; b: string; k?: string; m?: string[] };
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

// R42 (30/11/2026) : l'index était construit en passant normaliser() (décomposition et expressions régulières) sur les
// 199 000 termes au premier appel de chaque instance (270 ms mesurés, en plus de l'analyse du JSON).
// Désormais chaque terme garde une clé de tri « b », choisie pour que b.includes(mot) donne exactement le même résultat
// que l'ancienne clé normalisée (aucun terme perdu) :
//   - la clé écrite par collecte/lexique/construire.mjs (4e case) quand le fichier a été reconstruit : rien à calculer ;
//   - sinon, pour un terme en ASCII sans accent isolé (^ ou `), sa simple mise en minuscules : les suites de lettres et de
//     chiffres y sont les mêmes que dans la clé normalisée, et un mot cherché ne contient ni espace ni ponctuation ;
//   - sinon (environ 10 % des termes), normaliser().
// La clé complète et ses mots ne sont calculés que pour les termes qui passent ce premier filtre. Mesuré : 100 ms au
// lieu de 270 avec le fichier actuel, quelques millisecondes une fois le fichier reconstruit.
const A_NORMALISER = /[^\x00-\x7f]|[\^`]/;
const cleRapide = (e: Brut) => e[3] ?? (A_NORMALISER.test(e[0]) ? normaliser(e[0]) : e[0].toLowerCase());
let index: { domaines: Terme[]; sujets: Terme[] } | null = null;
function indexer() {
  if (index) return index;
  const f = (liste: Brut[]) => liste.map(e => ({ t: e[0], l: e[1], p: e[2], b: cleRapide(e), k: e[3] }));
  index = { domaines: f([...(champs.domaines as unknown as Brut[]), ...(lexique.domaines as unknown as Brut[])]),
    sujets: f([...(champs.sujets as unknown as Brut[]), ...(lexique.sujets as unknown as Brut[])]) };
  return index;
}
const cleComplete = (x: Terme) => { if (x.k === undefined) x.k = normaliser(x.t); return x.k; };
const motsDe = (x: Terme) => (x.m ??= cleComplete(x).split(' '));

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
    if (!x.b.includes(mots[0])) continue;
    const k = cleComplete(x);
    const s = score(k, motsDe(x), q, mots);
    if (s < 0) continue;
    const deja = vus.get(k);
    if (deja) { deja.s += 5; continue; }
    trouves.push({ t: x.t, n: 0, s: s + x.p + (x.l === langue ? 8 : x.l === 'fr' || x.l === 'en' ? 0 : -5), k });
  }
  const tout = [...vus.values(), ...trouves].sort((a, b) => b.s - a.s || a.t.localeCompare(b.t));
  const termes: { t: string; n: number }[] = []; const pris = new Set<string>();
  for (const x of tout) { const k = normaliser(x.t); if (pris.has(k)) continue; pris.add(k); termes.push({ t: x.t, n: x.n }); if (termes.length >= 8) break; }
  return json({ termes });
};

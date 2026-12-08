// Noms proposés pendant la saisie d'une personne à suivre (F10, élargi le 30/11/2026 ; ETAT-DE-L-ART.md « Autocomplétion
// des personnes ») : intervenants des événements publiés d'abord, puis theses.fr (docteurs et doctorants inscrits en France,
// directeurs, jurys) et OpenAlex (auteurs du monde entier). Seuls les caractères tapés partent vers les annuaires ;
// seule la discipline de la personne est lue, pour ranger les homonymes (P5-04), et elle ne sort pas du site.
import type { APIRoute } from 'astro';
import { commeUtilisateur } from '../../lib/db';
import { espaceCourant } from '../../lib/espace';
import { normaliser, personnesDe } from '../../lib/tri';
import { estNomPersonne } from '../../lib/nom-personne';

const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const env = (k: string) => ((import.meta as any).env?.[k] ?? process.env[k]) as string | undefined;
export type Nom = { nom: string; precision: string; avenir: number; total: number; source: 'agenda' | 'theses' | 'openalex' };

// Intervenants de l'agenda, recalculés toutes les 10 minutes.
// 049 (espaces) : un cache par espace, les intervenants d'un espace ne sont jamais proposés dans l'autre.
const agendas = new Map<string, { quand: number; noms: Map<string, Nom> }>();
async function nomsAgenda(userId: string) {
  const agenda = agendas.get(espaceCourant());
  if (agenda && Date.now() - agenda.quand < 600_000) return agenda.noms;
  const lignes = await commeUtilisateur(userId, async c => (await c.query(
    `select intervenants, coalesce(date_fin, date_debut) >= current_date avenir from evenements where not masque and intervenants <> ''`)).rows as { intervenants: string; avenir: boolean }[]);
  const noms = new Map<string, Nom>();
  for (const l of lignes) for (const p of personnesDe(l.intervenants)) {
    const k = normaliser(p.nom);
    const x = noms.get(k) ?? { nom: p.nom, precision: '', avenir: 0, total: 0, source: 'agenda' as const };
    x.precision ||= p.precision; x.total++; if (l.avenir) x.avenir++;
    noms.set(k, x);
  }
  agendas.set(espaceCourant(), { quand: Date.now(), noms });
  return noms;
}

// Réponses des annuaires gardées une heure (même saisie, même réponse).
const cache = new Map<string, { quand: number; noms: Nom[] }>();
async function annuaire(cle: string, url: string, lire: (j: any) => Nom[]) {
  const c = cache.get(cle);
  if (c && Date.now() - c.quand < 3_600_000) return c.noms;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'AuxAguets/1.0 (+https://auxaguets.org)', Accept: 'application/json' }, signal: AbortSignal.timeout(3500) });
    if (!r.ok) return [];
    const noms = lire(await r.json());
    if (cache.size > 5000) cache.clear();
    cache.set(cle, { quand: Date.now(), noms });
    return noms;
  } catch { return []; }
}
const premiers = (a: unknown, n = 1) => (Array.isArray(a) ? a : []).filter(Boolean).slice(0, n).join(', ');
// theses.fr ne cherche que des mots entiers : « agathe fara » ne trouvait Agathe Faranda qu'une fois le nom tapé en entier
// (retour de Nathan du 30/11/2026). Son moteur accepte une requête par champ avec joker : chaque mot complet doit être un nom
// ou un prénom, et le dernier, en cours de frappe, peut aussi en être le début.
function requeteTheses(mots: string[]) {
  const propre = (w: string) => w.replace(/[^\p{L}\p{N}'-]/gu, '').replace(/'/g, ' ').trim().split(' ')[0];
  const m = mots.map(propre).filter(Boolean);
  if (!m.length) return '';
  const dernier = m.pop()!;
  return [...m.map(w => `(nom:${w} OR prenom:${w})`), `(nom:${dernier} OR prenom:${dernier} OR nom:${dernier}* OR prenom:${dernier}*)`].join(' AND ');
}
// Passe 3 (P3-22) : discipline et établissement gardés à part, pour remplacer l'établissement (celui des thèses, souvent
// ancien : Albane Geslin « Paris 10 », Vinciane Despret « Grenoble ») par l'affiliation la plus récente connue d'OpenAlex.
type NomTheses = Nom & { discipline?: string; etablissement?: string };
const theses = (q: string) => annuaire('t:' + q, `https://theses.fr/api/v1/personnes/recherche/?q=${encodeURIComponent(q)}&debut=0&nombre=12`,
  j => (j.personnes ?? []).map((p: any) => ({
    nom: `${p.prenom ?? ''} ${p.nom ?? ''}`.trim(), source: 'theses' as const, avenir: 0, total: 0,
    discipline: premiers(p.disciplines), etablissement: premiers(p.etablissements),
    precision: [premiers(p.disciplines), premiers(p.etablissements)].filter(Boolean).join(', '),
  } as NomTheses)));
const openalex = (q: string) => {
  const cle = env('OPENALEX_KEY');
  return annuaire('o:' + q, `https://api.openalex.org/autocomplete/authors?q=${encodeURIComponent(q)}${cle ? '&api_key=' + encodeURIComponent(cle) : ''}`,
    j => (j.results ?? []).map((r: any) => ({ nom: String(r.display_name ?? ''), source: 'openalex' as const, avenir: 0, total: Number(r.works_count) || 0, precision: String(r.hint ?? '') })));
};

export const GET: APIRoute = async ({ locals, url }) => {
  const user = locals.user;
  if (!user) return json({ erreur: 'connexion' }, 401);
  const brut = (url.searchParams.get('q') ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
  const q = normaliser(brut);
  if (q.length < 2) return json({ noms: [] });
  const ok = await commeUtilisateur(user.id, async c => (await c.query('select app.autoriser($1, 400, $2::interval) ok', [`noms:${user.id}`, '10 minutes'])).rows[0].ok);
  if (!ok) return json({ erreur: 'limite' }, 429);
  const mots = q.split(' ');
  // Chaque mot tapé commence un mot du nom (« corine pell » trouve Corine Pelluchon, pas « Pellerin Corinne » seul).
  const colle = (nom: string) => { const k = normaliser(nom).split(' '); return mots.every(m => k.some(w => w.startsWith(m))); };
  // theses.fr par début de nom (requeteTheses), dès 3 lettres en tout.
  // Passe 3 (P3-22) : « Philippe Hune » ne proposait rien quand la requête par champ de theses.fr ne répondait pas à temps
  // ou que le quota d'OpenAlex (partagé par adresse IP) était épuisé. Si la recherche à plusieurs mots ne donne rien, on
  // relance theses.fr sur le seul nom en cours de frappe (« hune* »), et le filtre « chaque mot tapé commence un mot du nom »
  // garde Philippe Huneman.
  const parDebut = async () => {
    if (q.length < 3 || !requeteTheses(mots)) return [] as NomTheses[];
    const r = await theses(requeteTheses(mots)) as NomTheses[];
    if (r.length || mots.length < 2) return r;
    const dernier = mots[mots.length - 1];
    return dernier.length >= 3 ? await theses(requeteTheses([dernier])) as NomTheses[] : r;
  };
  const [ag, th, oa] = await Promise.all([
    nomsAgenda(user.id),
    parDebut(),
    q.length >= 3 ? openalex(brut) : Promise.resolve([] as Nom[]),
  ]);
  // Affiliation la plus récente : l'indice d'OpenAlex (dernier établissement connu, last_known_institutions) remplace
  // l'établissement tiré des thèses quand les deux existent. Pour les trois premiers noms de theses.fr sans jumeau dans la
  // réponse d'OpenAlex, une recherche par le nom complet (gardée une heure) ; l'homonyme le plus publié l'emporte.
  const affiliation = new Map<string, string>();
  const noter = (liste: Nom[]) => { for (const n of [...liste].sort((a, b) => b.total - a.total)) { const k = normaliser(n.nom); if (n.precision && !affiliation.has(k)) affiliation.set(k, n.precision); } };
  noter(oa);
  const aCompleter = th.filter(n => colle(n.nom) && !affiliation.has(normaliser(n.nom))).slice(0, 3);
  const cherches = new Set(aCompleter.map(n => normaliser(n.nom)));
  if (aCompleter.length) for (const r of await Promise.all(aCompleter.map(n => openalex(n.nom)))) noter(r.filter(x => cherches.has(normaliser(x.nom))));
  for (const n of th) {
    const recent = affiliation.get(normaliser(n.nom));
    if (recent) n.precision = [n.discipline, recent].filter(Boolean).join(', ');
  }
  const vus = new Set<string>(); const sortie: Nom[] = [];
  // P4-07 (passe 4, 02/12/2026) : les annuaires proposaient comme personnes des recensions (« Recensión de Dominique MÉDA,
  // Université Paris Dauphine-PSL »), des listes d'auteurs et des laboratoires (« Philippe Martin Comptrasec ») : seuls les
  // noms de personne plausibles passent (lib/nom-personne), avec majuscules exigées pour les annuaires.
  const prendre = (n: Nom) => { const k = normaliser(n.nom); if (!n.nom || vus.has(k) || !colle(n.nom)) return;
    if (!estNomPersonne(n.nom, { strict: n.source !== 'agenda' })) return; vus.add(k); sortie.push({ nom: n.nom, precision: n.precision, avenir: n.avenir, total: n.total, source: n.source }); };
  [...ag.values()].filter(n => colle(n.nom)).sort((a, b) => b.avenir - a.avenir || b.total - a.total || a.nom.localeCompare(b.nom)).slice(0, 5).forEach(prendre);
  th.slice(0, 6).forEach(prendre);
  oa.sort((a, b) => b.total - a.total).slice(0, 6).forEach(prendre);
  // P5-04 (passe 5, 02/12/2026) : des homonymes d'une autre discipline venaient en tête (génie civil, Inserm pour une
  // historienne ; « Barbara Gomes, King's College London » pour une juriste). La discipline de la personne (sa propre ligne
  // de profil, rien d'autre et rien n'en sort) range en fin de liste les annuaires dont la précision nomme une autre
  // discipline sans aucun mot de la sienne ; ceux de l'agenda et ceux sans précision gardent leur place.
  const disc = await commeUtilisateur(user.id, async c => (await c.query('select discipline from profils where user_id = $1', [user.id])).rows[0]?.discipline as string | undefined).catch(() => undefined);
  const motsDisc = new Set(normaliser(disc ?? '').split(' ').filter(m => m.length >= 4));
  const ailleurs = (n: Nom) => motsDisc.size > 0 && n.source !== 'agenda' && !!n.precision && !normaliser(n.precision).split(' ').some(m => motsDisc.has(m));
  const ranges = [...sortie.filter(n => !ailleurs(n)), ...sortie.filter(ailleurs)];
  return json({ noms: ranges.slice(0, 10) });
};

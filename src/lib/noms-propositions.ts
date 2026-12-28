// Propositions de noms de personnes à suivre (F10, 30/11/2026), sorties de src/pages/api/noms.ts le 14/12/2026 pour être
// mesurées sans serveur ni base (tests C1, D10). Intervenants de l'agenda d'abord, puis theses.fr (docteurs et doctorants
// inscrits en France, directeurs, jurys) et OpenAlex (auteurs du monde entier). Seuls les caractères tapés partent vers les
// annuaires ; la discipline de la personne (passée par l'appelant) sert seulement à ranger les homonymes.
//
// 14/12/2026 (tests C1, D10) :
//  - lenteur (« Recherche des propositions… » 5 à 6 s, Y4, Y7) : la seconde vague d'OpenAlex (affiliation récente des
//    noms de theses.fr) attendait la première, chacune jusqu'à 3,5 s ; tout tient désormais dans un budget de 2,5 s pour
//    les annuaires (la seconde vague n'a que le temps qui reste, et ce qui n'a pas répondu est laissé de côté) ;
//  - fautes de frappe (« sylvie tisot ») : theses.fr renvoyait bien Sylvie Tissot, mais le filtre « chaque mot tapé
//    commence un mot du nom » l'écartait ; un mot de 5 lettres et plus admet désormais une faute (src/lib/tolerance.ts) ;
//  - doublons d'OpenAlex (« Marta » et « Marthe Torre-Schaub », même rattachement) : fusionnés ;
//  - « Xavier Leroy (rien à venir) » sans établissement ni discipline : un nom de l'agenda reprend la précision trouvée
//    dans les annuaires.
import { normaliser } from './tri';
import { estNomPersonne } from './nom-personne';
import { commencePresque, distanceDebut } from './tolerance';

export type Nom = { nom: string; precision: string; avenir: number; total: number; source: 'agenda' | 'theses' | 'openalex' };
type NomTheses = Nom & { discipline?: string; etablissement?: string };

const env = (k: string) => ((import.meta as any).env?.[k] ?? process.env[k]) as string | undefined;
/** Budget total des annuaires pour une saisie (ms). */
export const BUDGET_ANNUAIRES = 2500;
/** Seuil de tolérance aux fautes pour un mot de nom tapé. */
const SEUIL_FAUTE_NOM = 5;

// Réponses des annuaires gardées une heure (même saisie, même réponse).
const cache = new Map<string, { quand: number; noms: Nom[] }>();

// 28/12/2026 (lenteur, suivi d'usage : 2,5 s en médiane et 8,1 s au 90e centile côté serveur) : mesuré en production avec
// l'en-tête Server-Timing, « annuaires » valait 2 510 à 2 640 ms à chaque saisie, c'est-à-dire tout le budget, et aucun nom
// de theses.fr ne revenait, alors que le même appel répond en 0,1 à 0,6 s depuis un poste en France. Un annuaire qui ne
// répond pas faisait attendre chaque frappe jusqu'au bout du budget. Désormais, par instance : après deux échecs de suite
// (délai dépassé, erreur réseau, code d'erreur), l'annuaire est mis de côté 5 minutes ; on ne l'attend plus, mais un seul
// essai part en arrière-plan au plus une fois par minute, et sa réponse remplit le cache et le remet en service.
type Source = 'theses' | 'openalex';
export const PAUSE_PANNE_MS = 5 * 60_000, ESSAI_PANNE_MS = 60_000, ECHECS_PANNE = 2, DELAI_ESSAI_MS = 4000;
const sante: Record<Source, { echecs: number; reprise: number; essai: number }> = {
  theses: { echecs: 0, reprise: 0, essai: 0 }, openalex: { echecs: 0, reprise: 0, essai: 0 },
};
/** État d'un annuaire sur cette instance (tests et diagnostic). */
export const santeAnnuaire = (s: Source) => ({ ...sante[s], enPanne: sante[s].echecs >= ECHECS_PANNE && Date.now() < sante[s].reprise });
export function remettreAnnuaires() { for (const s of Object.values(sante)) { s.echecs = 0; s.reprise = 0; s.essai = 0; } cache.clear(); }
/** Temps et issue de chaque appel d'une saisie, pour l'en-tête Server-Timing (ok, cache, delai, erreur, panne, vide). */
export type Temps = { source: Source; ms: number; issue: string }[];

async function appeler(source: Source, cle: string, url: string, lire: (j: any) => Nom[], delai: number): Promise<Nom[] | null> {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'AuxAguets/1.0 (+https://auxaguets.org)', Accept: 'application/json' }, signal: AbortSignal.timeout(delai) });
    if (!r.ok) throw new Error('code ' + r.status);
    const noms = lire(await r.json());
    if (cache.size > 5000) cache.clear();
    cache.set(cle, { quand: Date.now(), noms });
    sante[source].echecs = 0; sante[source].reprise = 0;
    return noms;
  } catch (e) {
    const s = sante[source];
    s.echecs++;
    if (s.echecs >= ECHECS_PANNE) { s.reprise = Date.now() + PAUSE_PANNE_MS; console.warn(`[noms] ${source} ne répond pas (${(e as Error).name} ${(e as Error).message}), mis de côté 5 min`); }
    return null;
  }
}
async function annuaire(source: Source, cle: string, url: string, lire: (j: any) => Nom[], delai: number, temps?: Temps) {
  const t0 = Date.now();
  const noter = (issue: string) => { temps?.push({ source, ms: Date.now() - t0, issue }); };
  const c = cache.get(cle);
  if (c && Date.now() - c.quand < 3_600_000) { noter('cache'); return c.noms; }
  const s = sante[source];
  if (s.echecs >= ECHECS_PANNE && Date.now() < s.reprise) {
    // Annuaire en panne : on ne l'attend pas ; un essai en arrière-plan, au plus une fois par minute.
    if (Date.now() - s.essai > ESSAI_PANNE_MS) {
      s.essai = Date.now();
      const essai = appeler(source, cle, url, lire, DELAI_ESSAI_MS);
      try { const { waitUntil } = await import('@vercel/functions'); waitUntil(essai); } catch { /* hors Vercel */ }
    }
    noter('panne'); return [];
  }
  if (delai < 150) { noter('vide'); return []; }
  const r = await appeler(source, cle, url, lire, delai);
  noter(r ? 'ok' : 'echec');
  return r ?? [];
}
const premiers = (a: unknown, n = 1) => (Array.isArray(a) ? a : []).filter(Boolean).slice(0, n).join(', ');
// theses.fr ne cherche que des mots entiers : « agathe fara » ne trouvait Agathe Faranda qu'une fois le nom tapé en entier
// (retour de Nathan du 30/11/2026). Son moteur accepte une requête par champ avec joker : chaque mot complet doit être un nom
// ou un prénom, et le dernier, en cours de frappe, peut aussi en être le début.
export function requeteTheses(mots: string[]) {
  const propre = (w: string) => w.replace(/[^\p{L}\p{N}'-]/gu, '').replace(/'/g, ' ').trim().split(' ')[0];
  const m = mots.map(propre).filter(Boolean);
  if (!m.length) return '';
  const dernier = m.pop()!;
  return [...m.map(w => `(nom:${w} OR prenom:${w})`), `(nom:${dernier} OR prenom:${dernier} OR nom:${dernier}* OR prenom:${dernier}*)`].join(' AND ');
}
// Passe 3 (P3-22) : discipline et établissement gardés à part, pour remplacer l'établissement (celui des thèses, souvent
// ancien : Albane Geslin « Paris 10 », Vinciane Despret « Grenoble ») par l'affiliation la plus récente connue d'OpenAlex.
// 28/12/2026 : theses.fr répond en 0,1 à 0,65 s quand il répond (mesuré depuis la France) ; au-delà de 1,5 s, on n'attend plus.
export const DELAI_THESES_MS = 1500;
const theses = (q: string, delai: number, temps?: Temps) => annuaire('theses', 't:' + q, `https://theses.fr/api/v1/personnes/recherche/?q=${encodeURIComponent(q)}&debut=0&nombre=12`,
  j => (j.personnes ?? []).map((p: any) => ({
    nom: `${p.prenom ?? ''} ${p.nom ?? ''}`.trim(), source: 'theses' as const, avenir: 0, total: 0,
    discipline: premiers(p.disciplines), etablissement: premiers(p.etablissements),
    precision: [premiers(p.disciplines), premiers(p.etablissements)].filter(Boolean).join(', '),
  } as NomTheses)), Math.min(delai, DELAI_THESES_MS), temps);
const openalex = (q: string, delai: number, temps?: Temps) => {
  const cle = env('OPENALEX_KEY');
  return annuaire('openalex', 'o:' + q, `https://api.openalex.org/autocomplete/authors?q=${encodeURIComponent(q)}${cle ? '&api_key=' + encodeURIComponent(cle) : ''}`,
    j => (j.results ?? []).map((r: any) => ({ nom: String(r.display_name ?? ''), source: 'openalex' as const, avenir: 0, total: Number(r.works_count) || 0, precision: String(r.hint ?? '') })), delai, temps);
};

/** Deux graphies d'une même personne : même nom de famille, prénoms à une ou deux lettres près (« Marta », « Marthe »). */
function memePersonne(a: Nom, b: Nom) {
  const ka = normaliser(a.nom).split(' '), kb = normaliser(b.nom).split(' ');
  if (ka.length < 2 || kb.length < 2 || ka.length !== kb.length) return false;
  if (ka.slice(1).join(' ') !== kb.slice(1).join(' ')) return false;
  const pa = ka[0], pb = kb[0];
  if (pa === pb) return true;
  if (Math.min(pa.length, pb.length) < 4 || pa[0] !== pb[0]) return false;
  if (distanceDebut(pa, pb, 2) > 2 || Math.abs(pa.length - pb.length) > 2) return false;
  // Même rattachement : un mot porteur commun aux deux précisions (« Centre National de la Recherche Scientifique »).
  const ma = new Set(normaliser(a.precision).split(' ').filter(m => m.length >= 5));
  return normaliser(b.precision).split(' ').some(m => m.length >= 5 && ma.has(m));
}

/** Propositions pour la saisie brute (10 au plus), sans aucune lecture de la base : les noms de l'agenda et la discipline
 *  de la personne sont donnés par l'appelant. */
export async function proposerNoms(brut: string, agenda: Map<string, Nom>, discipline: Promise<string | undefined> | string | undefined, temps?: Temps) {
  const debut = Date.now();
  const reste = () => BUDGET_ANNUAIRES - (Date.now() - debut);
  const q = normaliser(brut);
  const mots = q.split(' ');
  // Chaque mot tapé commence un mot du nom (« corine pell » trouve Corine Pelluchon, pas « Pellerin Corinne » seul), à une
  // faute près pour un mot de 5 lettres et plus (« sylvie tisot » trouve Sylvie Tissot).
  // Une seule faute en tout, et un mot au moins tapé juste quand il y en a plusieurs : « christian gollier » ne doit pas
  // attirer « Christine Collière » (deux mots à une lettre près chacun).
  const colle = (nom: string) => {
    const k = normaliser(nom).split(' ');
    let fautes = 0;
    for (const m of mots) {
      if (k.some(w => w.startsWith(m))) continue;
      if (!k.some(w => commencePresque(w, m, SEUIL_FAUTE_NOM))) return false;
      fautes++;
    }
    return fautes <= 1 && (mots.length === 1 || fautes < mots.length);
  };
  // theses.fr par début de nom (requeteTheses), dès 3 lettres en tout. Passe 3 (P3-22) : si la recherche à plusieurs mots
  // ne donne rien, on relance theses.fr sur le seul nom en cours de frappe (« hune* »).
  const parDebut = async () => {
    if (q.length < 3 || !requeteTheses(mots)) return [] as NomTheses[];
    const r = await theses(requeteTheses(mots), reste(), temps) as NomTheses[];
    // 28/12/2026 : pas de relance si theses.fr n'a pas répondu du tout (elle attendrait encore le reste du budget).
    if (r.length || mots.length < 2 || sante.theses.echecs > 0) return r;
    const dernier = mots[mots.length - 1];
    return dernier.length >= 3 ? await theses(requeteTheses([dernier]), reste(), temps) as NomTheses[] : r;
  };
  const [th, oa] = await Promise.all([parDebut(), q.length >= 3 ? openalex(brut, reste(), temps) : Promise.resolve([] as Nom[])]);
  // Affiliation la plus récente : l'indice d'OpenAlex (dernier établissement connu) remplace l'établissement tiré des thèses
  // quand les deux existent. Pour les trois premiers noms de theses.fr sans jumeau dans la réponse d'OpenAlex, une recherche
  // par le nom complet (gardée une heure), dans le temps qui reste du budget ; l'homonyme le plus publié l'emporte.
  const affiliation = new Map<string, string>();
  const noter = (liste: Nom[]) => { for (const n of [...liste].sort((a, b) => b.total - a.total)) { const k = normaliser(n.nom); if (n.precision && !affiliation.has(k)) affiliation.set(k, n.precision); } };
  noter(oa);
  const aCompleter = [...new Map(th.filter(n => colle(n.nom) && !affiliation.has(normaliser(n.nom))).map(n => [normaliser(n.nom), n])).values()].slice(0, 3);
  const cherches = new Set(aCompleter.map(n => normaliser(n.nom)));
  if (aCompleter.length && reste() > 300) for (const r of await Promise.all(aCompleter.map(n => openalex(n.nom, reste(), temps)))) noter(r.filter(x => cherches.has(normaliser(x.nom))));
  for (const n of th) {
    const recent = affiliation.get(normaliser(n.nom));
    if (recent) n.precision = [n.discipline, recent].filter(Boolean).join(', ');
  }
  const vus = new Set<string>(); const sortie: Nom[] = [];
  // P4-07 (passe 4, 02/12/2026) : seuls les noms de personne plausibles passent (lib/nom-personne), avec majuscules exigées
  // pour les annuaires.
  const prendre = (n: Nom) => {
    const k = normaliser(n.nom); if (!n.nom || vus.has(k) || !colle(n.nom)) return;
    if (!estNomPersonne(n.nom, { strict: n.source !== 'agenda' })) return;
    // Initiale isolée sans point devant le nom (« Â Christian Gollier », reste d'encodage dans OpenAlex).
    if (/^\S\s/u.test(n.nom.trim())) return;
    const jumeau = sortie.find(x => memePersonne(x, n));
    if (jumeau) { if (!jumeau.precision && n.precision) jumeau.precision = n.precision; vus.add(k); return; }
    vus.add(k);
    // Un nom de l'agenda n'a souvent pas de précision : celle des annuaires (même nom exact) la complète.
    const precision = n.precision || affiliation.get(k) || th.find(x => normaliser(x.nom) === k && x.precision)?.precision || '';
    sortie.push({ nom: n.nom, precision, avenir: n.avenir, total: n.total, source: n.source });
  };
  const exact = (n: Nom) => { const k = normaliser(n.nom).split(' '); return mots.every(m => k.some(w => w.startsWith(m))); };
  // Les noms tapés juste d'abord ; ceux à une faute près seulement si rien ne colle exactement (« sylvie tisot »), pour
  // qu'une saisie juste n'attire pas d'homonymes approchés (« jean dupont » ne propose pas Jean-Noël Dumont).
  const passe = (garder: (n: Nom) => boolean) => {
    [...agenda.values()].filter(n => garder(n) && colle(n.nom)).sort((a, b) => b.avenir - a.avenir || b.total - a.total || a.nom.localeCompare(b.nom)).slice(0, 5).forEach(prendre);
    th.filter(garder).slice(0, 6).forEach(prendre);
    oa.filter(garder).sort((a, b) => b.total - a.total).slice(0, 6).forEach(prendre);
  };
  passe(exact);
  if (!sortie.length) passe(n => !exact(n));
  // P5-04 (passe 5, 02/12/2026) : les annuaires dont la précision nomme une autre discipline que celle de la personne, sans
  // aucun mot de la sienne, passent en fin de liste ; ceux de l'agenda et ceux sans précision gardent leur place.
  const disc = await discipline;
  const motsDisc = new Set(normaliser(disc ?? '').split(' ').filter(m => m.length >= 4));
  const ailleurs = (n: Nom) => motsDisc.size > 0 && n.source !== 'agenda' && !!n.precision && !normaliser(n.precision).split(' ').some(m => motsDisc.has(m));
  return [...sortie.filter(n => !ailleurs(n)), ...sortie.filter(ailleurs)].slice(0, 10);
}

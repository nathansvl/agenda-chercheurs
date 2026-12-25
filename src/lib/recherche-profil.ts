// Recherche libre tenue par le profil et par le sens (tests C2, E2, 15/12/2026).
//
// Constat de la passe C2 (7 testeurs) : la recherche était littérale. « contentieux climatique » ou « corpus oraux » (des
// sujets de la personne) répondaient « Aucun événement ne contient ces mots » quand leur pastille en montrait 15 ; « Lean »
// ramenait du Lean Six Sigma devant l'assistant de preuve d'un informaticien ; « carbone » mêlait la chimie et une
// intervenante nommée Carbone ; « Coq » ne trouvait rien et proposait de suivre des personnes nommées Le Coq ; « marché du
// carbone » donnait 0 alors que « tarification du carbone » était un sujet de la personne.
//
// Ce module se pose sur la recherche par mots (recherche.ts, inchangée : le classement et les raisons s'en servent) :
//  1. la requête est rapprochée des sujets de la personne : même texte, même texte sans la précision entre parenthèses
//     (« Coq » pour « Coq (assistant de preuve) »), pluriel près, ou l'une de ses traductions et formes (expansions) ;
//  2. un sujet reconnu apporte ses événements (ceux que compte sa pastille, où le tri a déjà mis ses traductions, ses
//     jugements et ses entrées par le sens : jamais moins que la pastille), ses expansions cherchées comme autant de
//     requêtes, et ses jugements mis en commun (hors sujet retirés, pertinents ajoutés) ;
//  3. une requête qui n'est pas un sujet mais partage un mot porteur avec l'un d'eux, ou lui ressemble par l'orthographe
//     (« mitophagie » et « autophagie »), ajoute, s'il y a peu de résultats, les événements de ce sujet, présentés comme
//     tels (« marché du carbone » : ceux de « tarification du carbone ») ;
//  4. chaque résultat est rangé « proche de tes sujets » ou « plus loin de tes sujets » selon son rang par le sens parmi
//     tout l'agenda pour les sujets et domaines de la personne : l'homonyme (Lean Six Sigma, anodes de carbone) passe après ;
//  5. un mot tapé en minuscules trouvé seulement dans les noms des intervenants (« Gerardina Carbone ») n'est plus un
//     résultat quand le même mot sert ailleurs de mot courant.
// Aucun modèle n'est appelé pendant la page (le modèle e5 ne tient pas dans une fonction Vercel, ETAT-DE-L-ART.md, « Tri par
// le sens ») : seules servent les empreintes déjà calculées des événements et des sujets.
import { rechercher, type TrieRecherche } from './recherche';
import { normaliser, rangSens, similarite, clesDeRepli, contexteDisciplines, dansLaListe, toucheInteret, trieBrut,
  type Donnees, type OptionsRecherche, type Sujet, type Trie } from './tri';
import type { Profil } from './profil';

/** Part de l'agenda (rang par le sens) sous laquelle un événement est « proche » d'un sujet ou d'un domaine de la personne. */
export const PROCHE_PROFIL = 0.04;
/** Rang au-dessous duquel un événement trouvé par une forme d'un seul mot d'un sujet (« Lean », « Coq ») est gardé. */
export const EXPANSION_SEULE = 0.02;

export type ResultatRecherche = TrieRecherche & { sens?: boolean; loinProfil?: boolean };
export type RechercheProfil = {
  liste: ResultatRecherche[];
  /** Sujet de la personne que la requête désigne (raisons, pastille), ou null. */
  sujet: Sujet | null;
  /** Sujet voisin par un mot ou par l'orthographe, dont les événements proches ont été ajoutés (requête hors sujets).
   *  G3 (passe C4, 25/12/2026) : seulement s'il en a ajouté au moins un ; sinon il est dans `voisinVide`. */
  voisin: Sujet | null;
  /** G3 : nombre d'événements ajoutés au titre du sujet voisin, et nombre trouvé par les mots seuls avant lui. */
  voisinN: number;
  directs: number;
  /** G3 : sujet voisin reconnu mais sans aucun événement à proposer (« Voici les événements de ton sujet » suivi de rien). */
  voisinVide: Sujet | null;
  /** G3 : mot porteur commun à la requête et au sujet voisin (« carbone »), pour proposer d'élargir la recherche. */
  porteur: string | null;
  /** Nombre de résultats rangés « plus loin de tes sujets » (à la fin de la liste). */
  loin: number;
};

const sansParentheses = (s: string) => s.replace(/\s*\([^)]*\)\s*/g, ' ').trim();
const VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'et', 'en', 'a', 'au', 'aux', 'un', 'une', 'sur', 'pour', 'par', 'the', 'of', 'and', 'in', 'on', 'for']);
/** Clé sans pluriel ni petits mots : « assistant de preuve » et « assistants de preuve » se rejoignent. */
const cleSouple = (s: string) => normaliser(s).split(' ').filter(m => m && !VIDES.has(m)).map(m => m.length > 3 ? m.replace(/(s|x)$/, '') : m).join(' ');
const tri3 = (s: string) => { const x = ` ${s} `; const r = new Set<string>(); for (let i = 0; i + 3 <= x.length; i++) r.add(x.slice(i, i + 3)); return r; };
const ressemblance = (a: string, b: string) => { const A = tri3(a), B = tri3(b); let n = 0; for (const t of A) if (B.has(t)) n++; return n / (A.size + B.size - n); };

/** Le sujet de la personne que la requête désigne (texte, texte sans parenthèses, pluriel, expansion), ou null. */
export function sujetDeRequete(q: string, sujets: Sujet[]): Sujet | null {
  const k = cleSouple(q);
  if (!k) return null;
  for (const passe of [0, 1, 2]) for (const s of sujets) {
    if (passe === 0 && cleSouple(s.mot) === k) return s;
    if (passe === 1 && cleSouple(sansParentheses(s.mot)) === k) return s;
    if (passe === 2 && !s.domaine) for (const t of s.affichage.keys()) if (cleSouple(t) === k || cleSouple(sansParentheses(t)) === k) return s;
  }
  return null;
}

/** Sujet voisin d'une requête qui n'en est pas un : un mot porteur commun (« marché du carbone », « tarification du carbone »),
 *  ou une forte ressemblance d'orthographe d'un mot savant (« mitophagie », « autophagie »). Domaines exclus (trop larges). */
export function sujetVoisin(q: string, sujets: Sujet[]): Sujet | null {
  const mots = cleSouple(q).split(' ').filter(m => m.length >= 5);
  if (!mots.length) return null;
  let meilleur: { s: Sujet; v: number } | null = null;
  for (const s of sujets) {
    if (s.domaine || !s.vec) continue;
    for (const t of [s.mot, ...s.affichage.values()]) {
      const ms = cleSouple(sansParentheses(t)).split(' ').filter(m => m.length >= 5);
      let v = 0;
      if (ms.some(m => mots.includes(m))) v = 1;
      else for (const a of mots) for (const b of ms) { const r = ressemblance(a, b); if (r >= 0.33 && a.length >= 8 && r > v) v = r; }
      if (v > 0 && (!meilleur || v > meilleur.v)) meilleur = { s, v };
    }
  }
  return meilleur?.s ?? null;
}

const textes = new WeakMap<object, string>();
/** Titre, résumé, mots-clés et étiquettes normalisés, bornés d'espaces (expression cherchée d'un seul tenant). */
const texteDe = (x: Donnees['prep'][number]) => {
  let t = textes.get(x);
  if (t === undefined) { t = ' ' + normaliser(`${x.e.titre} . ${x.e.resume} . ${x.e.themes.join(' . ')} . ${(x.e.etiquettes ?? []).join(' . ')}`) + ' '; textes.set(x, t); }
  return t;
};
const GENRES = new Set(['seminaire', 'seminaires', 'colloque', 'colloques', 'soutenance', 'soutenances', 'these', 'theses', 'hdr', 'conference',
  'conferences', 'journee', 'journees', 'atelier', 'ateliers', 'congres', 'appel', 'appels', 'workshop', 'workshops', 'seminar', 'seminars',
  'symposium', 'colloquium', 'lecture', 'lectures', 'defense', 'call', 'tagung', 'vortrag', 'ringvorlesung', 'kolloquium', 'seminario',
  'convegno', 'congreso', 'jornada', 'jornadas', 'giornata', 'exposition', 'projection', 'festival', 'ecole', 'ete']);
const lieuxMemo = new WeakMap<object, Set<string>>();
/** La requête est-elle une ville de l'agenda, ou faite seulement de genres d'événements ? */
export function estLieuOuGenre(d: Donnees, q: string) {
  const n = normaliser(q);
  const mots = n.split(' ').filter(m => m && !VIDES.has(m));
  if (mots.length && mots.every(m => GENRES.has(m))) return true;
  let villes = lieuxMemo.get(d.prep);
  if (!villes) { villes = new Set(d.prep.map(x => normaliser(x.e.ville ?? '')).filter(Boolean)); lieuxMemo.set(d.prep, villes); }
  return villes.has(n);
}
const racine5 = (m: string) => m.slice(0, Math.max(5, m.length - 3));
/** Sujets et domaines qui disent le contexte du profil pour une requête : ceux qui ne contiennent aucun mot tapé. */
export function sujetsDeContexte(q: string, sujets: Sujet[]): Sujet[] {
  const tapes = cleSouple(q).split(' ').filter(m => m.length >= 3).map(racine5);
  return sujets.filter(s => !cleSouple(s.mot).split(' ').some(m => tapes.some(t => m.startsWith(t) || t.startsWith(racine5(m)))));
}

/** Rang relatif (0 : le plus proche) de l'événement pour le plus proche des sujets et domaines de la personne. */
function procheDuProfil(d: Donnees, vecs: Float32Array[], x: Donnees['prep'][number]) {
  let best = 1;
  for (const v of vecs) { const s = similarite(v, x); if (s == null) continue; const r = rangSens(d, v, s) / d.prep.length; if (r < best) best = r; }
  return best;
}

/** Recherche de la page Agenda : la recherche par mots, tenue par les sujets, les jugements et le sens (voir l'en-tête).
 *  tries : l'agenda trié de la personne (raisons comprises), pour reprendre les événements d'un sujet tels que sa pastille. */
export function rechercherPourProfil(d: Donnees, p: Profil, q: string, opts: OptionsRecherche = {}, ctx: { sujets: Sujet[]; tries: Trie[] }, max = 80): RechercheProfil {
  const sujets = ctx.sujets ?? [];
  const sujet = sujetDeRequete(q, sujets);
  const parId = new Map(ctx.tries.map(e => [e.id, e]));
  const prepParId = new Map(d.prep.map(x => [x.e.id, x]));
  const res = new Map<string, ResultatRecherche>();
  const ajouter = (e: ResultatRecherche) => { if (!res.has(e.id)) res.set(e.id, e); };
  const filtre = (e: Trie) => (!opts.type || e.type === opts.type) && !(opts.gratuit && e.gratuit === false) && (opts.avecEcartes || d.avis.get(e.id) !== 'pas_pour_moi');

  // 1. Mots tapés. Un mot tapé en minuscules trouvé seulement dans les noms d'intervenants, alors qu'il sert ailleurs de mot
  //    courant, est un homonyme (« carbone » et Gerardina Carbone) : retiré.
  const mots = rechercher(d, p, q, opts, 200);
  const parMots = new Set(mots.map(e => e.id));
  const texteMeme = !!sujet && cleSouple(sujet.mot) === cleSouple(q);
  const enMinuscules = q === q.toLowerCase();
  const ailleurs = mots.some(e => e.trouve?.champ !== 'intervenants');
  for (const e of mots) {
    if (enMinuscules && ailleurs && e.trouve?.champ === 'intervenants' && /^\p{Lu}/u.test(e.trouve.mot)) continue;
    ajouter(e);
  }
  // 2. Sujet reconnu : ses événements (pastille), ses formes et traductions, ses jugements.
  let horsSujet = new Set<string>();
  if (sujet) {
    for (const e of ctx.tries) if (dansLaListe(e) && toucheInteret({ genre: 'mot', libelle: sujet.mot })(e) && filtre(e)) ajouter({ ...e });
    const vus = new Set([normaliser(q)]);
    for (const t of [sujet.mot, sansParentheses(sujet.mot), ...sujet.affichage.values()].slice(0, 16)) {
      const n = normaliser(t); if (vus.has(n) || n.length < 3) continue; vus.add(n);
      // Une forme d'un seul mot est ambiguë (« Lean » ramène le Lean Six Sigma, « Isabelle » des prénoms) : l'événement
      // qu'elle trouve doit être parmi les plus proches du sujet par le sens (mesuré : 3 % mêle encore des prénoms, d'où
      // EXPANSION_SEULE). Une forme de plusieurs mots n'est gardée que si elle est écrite d'un seul tenant dans l'événement
      // (la recherche par mots accepte des mots épars : « guerre de course » trouvait « guerres » et « course » séparés).
      const seul = t.trim().split(/\s+/).length < 2;
      if (seul && !sujet.vec) continue;
      for (const e of rechercher(d, p, t, opts, 60)) {
        if (res.has(e.id)) continue;
        const x = prepParId.get(e.id);
        if (!x) continue;
        if (seul ? procheDuProfil(d, [sujet.vec!], x) > EXPANSION_SEULE : !texteDe(x).includes(' ' + n + ' ')) continue;
        ajouter(e);
      }
    }
    const j = d.jugements;
    if (j && !sujet.domaine) {
      const cle = clesDeRepli(j, sujet, contexteDisciplines((p as any).discipline ?? '')).find(k => j.has(k));
      const verdicts = cle ? j.get(cle)! : null;
      if (verdicts) {
        horsSujet = new Set([...verdicts].filter(([, v]) => v.v === 'H').map(([id]) => id));
        for (const [id, v] of verdicts) {
          if (v.v !== 'P' || res.has(id)) continue;
          const x = d.prep.find(y => y.e.id === id); if (!x) continue;
          const t = parId.get(id) ?? trieBrut(d, p, x.e);
          if (filtre(t)) ajouter({ ...t, raisons: t.raisons.length ? t.raisons : [{ genre: 'mot', libelle: sujet.mot, ou: 'juge', juge: v.r, juge_en: v.re }] });
        }
      }
    }
  }
  // 3. Requête hors sujets, à peu de résultats : les événements du sujet voisin par un mot ou l'orthographe, tels que sa
  //    pastille (le tri les a confirmés). Mesuré le 15/12/2026 : les plus proches par le seul sens, sans cette confirmation,
  //    étaient presque tous hors sujet (soutenances sans résumé, colloquiums de physique pour « Coq »).
  const voisin = !sujet && res.size < 5 ? sujetVoisin(q, sujets) : null;
  const directs = res.size;
  if (voisin) {
    // F2 (C3, Z3-09) : « mitochondria » montrait, au titre de « dynamique mitochondriale », trois séminaires LBMC sans titre et
    // une conférence sur le cycle cellulaire, que ce sujet ne touchait que comme voisins. Seuls les événements que le sujet
    // voisin touche franchement (raison qui n'est pas « voisine ») sont proposés à sa place.
    for (const e of ctx.tries) if (dansLaListe(e) && toucheInteret({ genre: 'mot', libelle: voisin.mot })(e) && filtre(e) && !res.has(e.id)
      && e.raisons.some(r => r.genre === 'mot' && normaliser(r.libelle) === normaliser(voisin.mot) && !r.voisin)) ajouter({ ...e, sens: true });
  }
  // 4. Proche ou loin des sujets de la personne, par le rang dans l'agenda (les événements d'un sujet reconnu sont proches).
  // Les sujets qui contiennent un mot tapé sont mis de côté : leur empreinte porte ce mot, et tout événement qui le contient
  // leur ressemble (« tarification du carbone » rapprochait les anodes de carbone de l'économiste, mesuré le 15/12/2026).
  const vecs = sujetsDeContexte(q, sujets).map(s => s.vec).filter((v): v is Float32Array => !!v);
  const liste = [...res.values()].filter(e => !horsSujet.has(e.id));
  for (const e of liste) {
    const x = prepParId.get(e.id);
    if (!x || e.raisons.some(r => r.genre === 'personne')) continue;
    // Les événements du sujet reconnu (sa pastille) restent devant : le tri les a déjà retenus. Mesuré le 15/12/2026 : contre la
    // seule empreinte du sujet, « Penser le maritime | 4 : Santé en mer » passait loin d'« histoire maritime ».
    // De même, quand la requête est le texte même d'un sujet, ce qu'elle trouve par ses propres mots : c'est exactement ce qui
    // est demandé. Une forme courte (« Lean » pour « Lean (assistant de preuve) ») reste ambiguë et se range comme les autres.
    if (sujet && (toucheInteret({ genre: 'mot', libelle: sujet.mot })(e) || (texteMeme && parMots.has(e.id)))) continue;
    if (vecs.length) e.loinProfil = procheDuProfil(d, vecs, x) > PROCHE_PROFIL;
  }
  // Le rangement ne sert que si les résultats se partagent : tous loin (« Lyon », « colloque » chez qui n'en a pas fait un
  // sujet) ou tous proches, l'ordre de la recherche par mots reste.
  const nLoin = liste.filter(e => e.loinProfil).length;
  // Une ville (« Lyon », « Rouen ») ou un genre d'événement (« soutenance », « colloque ») n'a pas d'autre sens : l'ordre de la
  // recherche par mots reste (mesuré le 15/12/2026 : « Lyon » faisait passer un séminaire d'arithmétique devant).
  const partage = nLoin > 0 && nLoin < liste.length && !estLieuOuGenre(d, q);
  const rang = (e: ResultatRecherche) => (partage && e.loinProfil ? 2 : e.sens ? 1 : 0);
  const ordre = liste.map((e, i) => ({ e, i })).sort((a, b) => rang(a.e) - rang(b.e) || a.i - b.i).map(x => x.e).slice(0, max);
  if (!partage) for (const e of ordre) delete e.loinProfil;
  // G3 (passe C4, 25/12/2026, Z3-08, Z4-11, Z5) : « Voici les événements de ton sujet dynamique mitochondriale » était suivi
  // d'une liste vide (ou du seul résultat trouvé par les mots) : le sujet voisin était annoncé dès qu'il était reconnu, même
  // sans rien à proposer. On compte ce qu'il ajoute vraiment ; la page le dit, ou dit honnêtement qu'il n'y a rien.
  const voisinN = voisin ? ordre.filter(e => e.sens).length : 0;
  const motsQ = cleSouple(q).split(' ').filter(m => m.length >= 5);
  // Le mot tel qu'écrit dans le sujet (« carbone »), pas sa forme réduite ; seulement si la requête a d'autres mots.
  const porteur = voisin && motsQ.length > 1 ? (sansParentheses(voisin.mot).split(/\s+/).find(m => { const k = cleSouple(m); return k.length >= 5 && motsQ.includes(k); }) ?? null) : null;
  return { liste: ordre, sujet, voisin: voisinN ? voisin : null, voisinN, directs, voisinVide: voisin && !voisinN ? voisin : null, porteur, loin: partage ? ordre.filter(e => e.loinProfil).length : 0 };
}

// Taxonomie des sorties du Var et étiquetage par règles (09/12/2026 ; demande de Nathan : beaucoup de catégories et de
// thèmes, professionnels compris, pour que chacun cherche vraiment ce qu'il veut). Choix dans ETAT-DE-L-ART.md,
// « Thèmes et pertinence (Var) ».
//
// La taxonomie vit dans un fichier de données versionné, src/data/var-thematiques.json : trois niveaux (domaine > thème >
// sous-thème, code complet « musique.jazz.manouche »), avec des synonymes pour chaque entrée. On l'enrichit sans toucher au
// code. Ici : lecture, parenté des codes, et étiquetage d'une sortie par les synonymes trouvés dans son titre, ses
// catégories chez la source et son descriptif (themesParRegles). Quand aucun synonyme ne correspond, collecte/var-themes.ts
// rapproche la sortie de ses voisines par le sens (modèle local multilingual-e5-small, aucune API).
// Fonctions pures, sans dépendance réseau : le site, la collecte et les tests partagent ce fichier.
import taxo from '../data/var-thematiques.json' with { type: 'json' }; // attribut exigé par Node, qui importe ce fichier depuis collecte/var-importer.mjs
import communesJson from '../data/communes-var.json' with { type: 'json' };

type Brut = { code: string; nom: string; emoji?: string; syn: string[]; contexte?: boolean; types?: string[]; themes?: Brut[]; sous?: Brut[] };
export type Noeud = { code: string; nom: string; /** Émoji natif (11/12/2026) : celui du domaine ou du thème, hérité par un sous-thème. */ emoji: string; niveau: 1 | 2 | 3; parent: string | null; domaine: string; contexte: boolean;
  i: number; syn: string[]; motifs: RegExp[]; types: string[]; /** Tous les motifs en un seul, pour écarter vite un nœud absent. */ un: RegExp };

/** Texte sans accents, en minuscules, ponctuation réduite à des espaces (l'apostrophe et le tiret aussi). */
export const normaliser = (t: string) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[’'`]/g, ' ').replace(/[^a-z0-9&+# ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Motif d'un synonyme : mots entiers, pluriel simple accepté sur le dernier mot ; « mot* » = tout mot qui commence ainsi. */
export function motifDe(s: string): RegExp | null {
  const prefixe = s.trim().endsWith('*');
  const t = normaliser(s.replace(/\*\s*$/, ''));
  if (!t) return null;
  const mots = t.split(' ').map(m => m.replace(/[+#&]/g, x => '\\' + x));
  return new RegExp(`\\b${mots.join('\\s+')}${prefixe ? '\\w*' : '(?:s|x)?'}\\b`);
}

export const NOEUDS: Noeud[] = [];
for (const d of (taxo as unknown as { domaines: Brut[] }).domaines) {
  const ajouter = (b: Brut, code: string, niveau: 1 | 2 | 3, parent: string | null, contexte: boolean, emoji = b.emoji ?? '') => {
    const syn = [b.nom, ...b.syn];
    const motifs = syn.map(motifDe).filter((r): r is RegExp => !!r);
    NOEUDS.push({ i: NOEUDS.length, code, nom: b.nom, emoji, niveau, parent, domaine: d.code, contexte: !!b.contexte || contexte, syn,
      motifs, types: d.types ?? [], un: new RegExp(motifs.map(r => r.source).join('|')) });
  };
  ajouter(d, d.code, 1, null, false);
  for (const t of d.themes ?? []) {
    const ct = `${d.code}.${t.code}`;
    ajouter(t, ct, 2, d.code, false);
    for (const s of t.sous ?? []) ajouter(s, `${ct}.${s.code}`, 3, ct, !!t.contexte, s.emoji ?? t.emoji ?? '');
  }
}
export const NOEUD = new Map(NOEUDS.map(n => [n.code, n]));
// Index des premiers mots de chaque synonyme : un texte n'est confronté qu'aux nœuds dont un premier mot y figure
// (l'étiquetage de toutes les sorties tombe de 3 s à quelques dizaines de millisecondes).
const PAR_MOT = new Map<string, Set<Noeud>>(), PAR_PREFIXE = new Map<string, Set<Noeud>>();
for (const n of NOEUDS) for (const s of n.syn) {
  const prefixe = s.trim().endsWith('*');
  const m = normaliser(s.replace(/\*\s*$/, '')).split(' ')[0];
  if (!m) continue;
  const idx = prefixe && !normaliser(s.replace(/\*\s*$/, '')).includes(' ') ? PAR_PREFIXE : PAR_MOT;
  if (!idx.has(m)) idx.set(m, new Set());
  idx.get(m)!.add(n);
}
function candidats(t: string): Set<Noeud> {
  const r = new Set<Noeud>();
  for (const w of new Set(t.split(' '))) {
    if (!w) continue;
    for (const k of [w, w.replace(/(?:s|x)$/, '')]) PAR_MOT.get(k)?.forEach(n => r.add(n));
    for (let i = 1; i <= w.length; i++) PAR_PREFIXE.get(w.slice(0, i))?.forEach(n => r.add(n));
  }
  return r;
}
export const DOMAINES = NOEUDS.filter(n => n.niveau === 1);
/** Émoji d'un code (le sien, sinon celui de son parent le plus proche qui en a un). */
export const emojiDe = (code: string) => { for (let c = code; c; c = c.split('.').slice(0, -1).join('.')) { const e = NOEUD.get(c)?.emoji; if (e) return e; } return ''; };
export const enfantsDe = (code: string) => NOEUDS.filter(n => n.parent === code);
/** « musique.jazz.manouche » -> [« musique », « musique.jazz », « musique.jazz.manouche »] */
export const ancetres = (code: string) => code.split('.').map((_, i, a) => a.slice(0, i + 1).join('.'));
/** Le code `a` est-il `b` ou un de ses descendants ? */
export const sousDe = (a: string, b: string) => a === b || a.startsWith(b + '.');
/** « Concerts et musique › Jazz › Jazz manouche » */
export const chemin = (code: string) => ancetres(code).map(c => NOEUD.get(c)?.nom ?? c).join(' › ');
/** Domaines dont relève un type de sortie de la collecte (concert, exposition...). */
export const domainesDuType = (type?: string) => DOMAINES.filter(d => d.types.includes(type ?? '')).map(d => d.code);
export const grandDuType = (type?: string) => domainesDuType(type)[0] ?? '';

export type Entree = { titre: string; type?: string; resume?: string; categories?: string[] };

// Garde-fous de l'étiquetage (09/12/2026, rapports des testeurs V1 à V7 : « sport » sur une lettre au Père Noël,
// « escalade » sur Mario Kart, « astronomie » sur « Les Étoiles de Noël », « vin » sur un concert, « randonnée » sur un
// marché de La Londe-les-Maures...). Causes mesurées avec travail/pourquoi.ts, une règle par cause :
// 1. Noms de lieux lus comme des thèmes (« Maures », « les Plages », « sur Mer », « Vertical'Art », « Opéra national de
//    Paris ») : on les efface du texte avant de chercher.
const COMMUNES_MOTS: string[] = (communesJson as { communes: { nom: string }[] }).communes
  .map(c => normaliser(c.nom)).filter(n => n.includes(' ')).sort((a, b) => b.length - a.length);
const LIEUX_NEUTRES = [
  ...COMMUNES_MOTS, 'opera national de paris', 'opera de toulon', 'opera de marseille', 'palais garnier',
  'parc cravero', 'nature morte', 'dance theatre',
];
const LIEUX_RE = new RegExp(`\\b(?:${LIEUX_NEUTRES.join('|')})\\b`, 'g');
const neutraliser = (t: string) => t.replace(LIEUX_RE, ' ');
// 2. Catégories de la source qui ne disent rien du sujet : types schema.org (« SportsEvent » posé par un office de
//    tourisme sur un marché ou un concert), rubriques de portail. On les ignore.
const CATEGORIE_VIDE = /^(?:[A-Z][a-z]+(?:[A-Z][a-z]+)+|Market|Product|Visit|Exhibition|SORTIES|CULTURE|Culture|ÉVÉNEMENTS|En ville|En centre ville|Dans le village|Dans une zone piétonne|A proximité de commerces|A LA UNE.*|Animation|Associatif|Quartier Historique|Médiathèque|JEUNESSE|SENIORS|Initiation|découverte dans le cadre d'un événement|Initiation \/ découverte dans le cadre d'un événement)$/;
// 3. Expressions qui contiennent le mot d'un thème sans en relever : effacées pour les nœuds visés seulement.
const NEUTRES_PAR_NOEUD: [string, RegExp][] = [
  ['terroir', /\bmarches? (?:nordiques?|a pied|afghane|aquatique|populaire|solidaire|rose)\b/g],
  ['sport', /\b(?:tournois? (?:mario|de belote|de jeux|de cartes|de tarot|de poker)|concours de la plus belle)\b/g],
  ['nature.randonnee', /\bmarche de noel\b/g],
  ['musique.classique', /\bpiano voix\b/g],
  ['arts', /\bvertical art\b/g],
  ['sport.escalade', /\bvertical art\b(?=.*\b(?:mario|kart|jeux?|quiz|soiree|loto)\b)/g],
  ['nature', /\b(?:exposition|expo|concert|cinema|projection|spectacle|marche|seance) en plein air\b/g],
  ['langues', /\ben (?:francais|anglais|italien|espagnol|allemand)(?: (?:et |ou )?(?:en )?(?:francais|anglais|italien|espagnol|allemand))*\b/g],
  ['ateliers', /\b(?:par|de|avec|a) l atelier [a-z]+\b/g],
  ['scene.magie', /\bla magie (?:de|des|du|d)\b/g],
  ['musique.lyrique', /\bopera (?:national )?(?:de|d|du) (?!l |la |le )[a-z]+\b/g],
  // 24/12/2026 : une collecte de déchets (Retrace, Surfrider) est un nettoyage, pas une collecte de dons.
  ['solidarite.collectes', /\bcollectes? de dechets\b/g],
];
// 4. Thèmes qui ne valent que confirmés par le type de la sortie ou par un mot du domaine ailleurs dans le texte.
const EXIGE: [string, string[], RegExp][] = [
  ['sport', ['sport'], /\b(?:sport\w*|course|trail|match|tournoi sportif|competition sportive|marathon|cycl\w*|vtt|velo|natation|escalade|climbing|vertical art|rugby|football|basket|handball|tennis|petanque|athletisme|judo|karate|boxe|randonn\w*|marche nordique|patin\w*|ski|luge|roller|skate\w*|glisse|kayak|paddle|plongee|voile|regate\w*)\b/],
  ['nature.randonnee', ['nature', 'sport'], /\b(?:randonn\w*|rando|balade|promenade|sentier\w*|trek\w*|marche nordique|marche a pied|itineraire|pas a pas)\b/],
  ['sciences.astronomie', ['conference'], /\b(?:astronom\w*|telescope|planetari\w*|observation du ciel|ciel etoile|planetes?|galaxie\w*|cosmos|espace|eclipse)\b/],
  ['patrimoine.monuments', ['visite', 'conference'], /\b(?:visite\w*|patrimoine|histoire|historique|architecture|monument\w*|decouverte du|fortification\w*)\b/],
  ['musique', ['concert', 'festival', 'spectacle', 'fete', 'projection'], /\b(?:concerts?|musique\w*|musical\w*|chant\w*|chorale|groupe|orchestre|dj|live|recital|piano|jazz|rock|guitare|fanfare|bal)\b/],
  ['pro', ['rencontre'], /\b(?:professionnel\w*|entreprise\w*|emploi|recrutement|entrepreneu\w*|salon professionnel|b2b|networking|reseautage|afterwork|meetup|coworking|start ?up|reconversion|alternance)\b/],
  ['ateliers', ['atelier'], /\b(?:atelier|ateliers|stage|stages|cours|initiation|fabriqu\w*|creez|realisez|confection\w*)\b/],
  ['scene', ['spectacle', 'festival'], /\b(?:spectacle\w*|compagnie|scene|representation|piece|comedien\w*|danse\w*|cirque|theatre|marionnette\w*|contes?|humour\w*|one (?:man|woman) show|stand up|ballet|lac des cygnes|casse noisette|magicien\w*)\b/],
  ['terroir.vin', ['marche', 'visite', 'atelier', 'fete'], /\b(?:degustation\w*|oenolog\w*|vigneron\w*|vignoble\w*|cave\w*|cuvee\w*|domaine viticole|vendange\w*|accords? mets)\b/],
];
// 5. Titres qui écartent un domaine quoi qu'il arrive : le loto d'un club de basket n'est pas du basket.
const EXCLUS: [string, RegExp][] = [
  ['sport', /\b(?:lotos?|tombola|quine|repas|banquet|reveillon|vide greniers?|bourse aux|assemblee generale|soiree)\b/],
];
const exigeOk = (code: string, type: string, tout: string, titre = '') =>
  EXIGE.every(([p, types, r]) => !sousDe(code, p) || types.includes(type) || r.test(tout))
  && EXCLUS.every(([p, r]) => !sousDe(code, p) || !r.test(titre));
const sansNeutres = (code: string, t: string) => NEUTRES_PAR_NOEUD.reduce((x, [p, r]) => sousDe(code, p) ? x.replace(r, ' ') : x, t);
/** Nombre d'indices distincts parmi les textes trouvés : « vin » et « vins », « philosophie » trouvé par « Philosophie »
 *  et par « philosoph* », comptent pour un. */
function distincts(trouves: (string | undefined)[]) {
  const m = [...new Set(trouves.filter((x): x is string => !!x).map(x => x.replace(/(?:s|x)\b/g, '')))];
  return m.filter(x => !m.some(o => o !== x && o.includes(x))).length;
}

/** Codes d'une sortie par les règles. Un synonyme du titre (3 points) ou des catégories (2) suffit ; dans le descriptif,
 *  il en faut deux distincts du même nœud, ou un seul si le nœud relève du type de la sortie (un descriptif cite souvent
 *  ce que la sortie n'est pas : « après le concert, un repas »). Les catégories qui relèvent du sport ne comptent que pour
 *  une sortie de type sport. Un nœud « contexte » (Noël, histoire, gastronomie...) ne passe que par le titre ou les
 *  catégories, ou s'il est seul. Garde-fous ci-dessus : lieux effacés, catégories vides ignorées, expressions neutres,
 *  confirmation exigée. On garde les plus précis : un parent trouvé avec son enfant s'efface. Au plus 5 codes. */
export function themesParRegles(e: Entree): string[] {
  const titre0 = neutraliser(normaliser(e.titre));
  const cats0 = neutraliser(normaliser((e.categories ?? []).flatMap(c => c.split(/,\s*/))
    .filter(c => !c.startsWith('famille:') && !CATEGORIE_VIDE.test(c.trim())).join(' . ')));
  const desc0 = neutraliser(normaliser(e.resume ?? ''));
  const tout0 = `${titre0} . ${cats0} . ${desc0}`;
  const type = e.type ?? '';
  const doms = domainesDuType(type);
  const trouves: [string, number, number][] = [];
  for (const n of [...candidats(tout0)].sort((a, b) => a.i - b.i)) {
    if (!n.un.test(tout0)) continue;
    const titre = sansNeutres(n.code, titre0), cats = sansNeutres(n.code, cats0), desc = sansNeutres(n.code, desc0);
    let s = 0;
    if (n.motifs.some(r => r.test(titre))) s += 3;
    if (n.motifs.some(r => r.test(cats))) s += n.domaine === 'sport' && type !== 'sport' ? 0 : 2;
    const nDesc = distincts(n.motifs.map(r => r.exec(desc)?.[0]));
    // Un sous-thème (niveau 3) trouvé dans le seul descriptif demande deux indices distincts : « musiciens issus de
    // l'Orchestre philharmonique » ne fait pas un concert symphonique.
    if (nDesc >= 2) s += 2; else if (nDesc === 1 && n.niveau < 3) s += doms.includes(n.domaine) ? 2 : 1;
    if (s >= 2 && exigeOk(n.code, type, `${titre} . ${cats} . ${desc}`, titre)) trouves.push([n.code, s, n.niveau]);
  }
  const garde = trouves.filter(([c, s]) => !NOEUD.get(c)!.contexte || s >= 3 || trouves.length === 1);
  const codes = garde.map(x => x[0]);
  const precis = garde.filter(([c]) => !codes.some(o => o !== c && o.startsWith(c + '.')));
  return precis.sort((a, b) => b[1] - a[1] || b[2] - a[2]).slice(0, 5).map(x => x[0]);
}

/** Thèmes « par le sens » d'une sortie (collecte/var-themes.ts) gardés seulement s'ils passent les garde-fous : on ne
 *  rapproche pas une marche nordique d'un marché ni un spectacle de danse de l'astronomie. */
export function themesValides(codes: string[], e: Entree): string[] {
  const tout = neutraliser(normaliser([e.titre, (e.categories ?? []).join(' . '), e.resume ?? ''].join(' . ')));
  const titre = neutraliser(normaliser(e.titre));
  return codes.filter(c => NOEUD.has(c) && exigeOk(c, e.type ?? '', sansNeutres(c, tout), titre));
}

/** Recherche dans la taxonomie : nom ou synonyme qui commence par le texte tapé (ou dont un mot commence ainsi). */
export function chercherNoeuds(q: string, n = 10): { code: string; nom: string; chemin: string; par: string }[] {
  const t = normaliser(q);
  if (t.length < 2) return [];
  const res: { code: string; nom: string; chemin: string; par: string; r: number }[] = [];
  for (const x of NOEUDS) {
    let best = 99, par = '';
    for (const s of x.syn) {
      const k = normaliser(s.replace(/\*$/, ''));
      const r = k === t ? 0 : k.startsWith(t) ? 1 : k.split(' ').some(m => m.startsWith(t)) ? 2 : 99;
      if (r < best) { best = r; par = s.replace(/\*$/, ''); }
    }
    if (best < 99) res.push({ code: x.code, nom: x.nom, chemin: chemin(x.code), par: normaliser(par) === normaliser(x.nom) ? '' : par, r: best * 10 + x.niveau });
  }
  return res.sort((a, b) => a.r - b.r || a.nom.length - b.nom.length).slice(0, n).map(({ r: _r, ...x }) => x);
}

/** Épreuve sportive d'adulte (10/12/2026, tests W1 : « avec les enfants » sur un trail de 16 à 33 km, parce que son texte
 *  cite « le Défi du Père Noël ») : course ou randonnée de 10 km et plus, avec du dénivelé, trail, marathon, ultra. Elle
 *  n'est jamais « avec les enfants », sauf si son TITRE parle d'enfants (« trail des enfants », « course kids »). */
export function epreuveAdulte(e: { titre: string; resume?: string; type?: string }): boolean {
  const titre = normaliser(e.titre), t = normaliser(e.titre + ' . ' + (e.resume ?? ''));
  if (/\b(?:enfants?|kids?|jeunes?|famille|familial|ecoles?|minimes|benjamins|poussins)\b/.test(titre)) return false;
  const sportif = e.type === 'sport' || /\b(?:trail|course|marathon|ultra|semi marathon|cross|randonnee|rando|triathlon|duathlon|cyclo)\b/.test(titre);
  if (!sportif) return false;
  const km = Math.max(0, ...[...t.matchAll(/\b(\d{1,3})(?:[.,]\d+)?\s?km\b/g)].map(m => Number(m[1])));
  return km >= 10 || /\bdenivel/.test(t) || /\b(?:trail|marathon|ultra|triathlon)\b/.test(titre);
}

export type Public = { code: 'enfants' | 'tout' | 'adultes'; ageMin: number | null; ageMax: number | null };
/** Public d'une sortie : avec des enfants (âge si la source le donne), tout public par défaut, adultes si c'est dit. */
export function publicDe(e: Entree & { enfants?: boolean | null }): Public {
  if (epreuveAdulte(e)) return { code: 'tout', ageMin: null, ageMax: null };
  const cats = (e.categories ?? []).filter(c => !c.startsWith('famille:')).join(' ');
  const t = normaliser([e.titre, cats, e.resume ?? ''].join(' . '));
  let ageMin: number | null = null, ageMax: number | null = null;
  const entre = /\b(?:de|des enfants de|pour les) (\d{1,2}) (?:a) (\d{1,2}) ans\b/.exec(t) ?? /\b(\d{1,2}) (\d{1,2}) ans\b/.exec(t);
  const des = /\b(?:des|a partir de|partir de|plus de) (\d{1,2}) ans\b/.exec(t);
  if (entre && Number(entre[1]) < Number(entre[2]) && Number(entre[2]) <= 18) { ageMin = Number(entre[1]); ageMax = Number(entre[2]); }
  else if (des) ageMin = Number(des[1]);
  const adultes = /\b(?:reserve aux adultes|public adulte|pour adultes|interdit aux moins de|deconseille aux moins de \d|18 ans et plus|majeurs)\b/.test(t)
    || (ageMin != null && ageMin >= 16);
  if (adultes) return { code: 'adultes', ageMin, ageMax: null };
  const enfants = !!e.enfants || (e.categories ?? []).includes('famille:enfants')
    || /\b(?:jeune public|enfants?|en famille|familles?|familial|bebes?|tout petits|maternelle|ados?|adolescents|kids|goute|pere noel)\b/.test(normaliser(e.titre + ' ' + cats))
    || /\b(?:jeune public|pour les enfants|des enfants|en famille|des \d ans|a partir de \d ans)\b/.test(t)
    || (ageMax != null && ageMax <= 14);
  return { code: enfants ? 'enfants' : 'tout', ageMin: enfants ? ageMin : null, ageMax: enfants ? ageMax : null };
}

// Règles de sélection et d'affichage des faits des sorties du Var (V3, 28/12/2026, décision de Nathan : corriger les
// fiches incomplètes quel que soit le futur design). Un seul module, sans dépendance au gabarit, pour que la page actuelle,
// le mail du jeudi et la version d'essai de la refonte appliquent exactement les mêmes règles :
//   - exclusionVar     : ce qui n'est pas une sortie (appel à candidatures, programme du mois, annulé…), liste EXCLUSIONS ;
//   - heureCoherente   : l'heure affichée ne contredit jamais le texte de la fiche (Aire de Noël « 10 h » / « À 16h ») ;
//   - heurePlausible   : une heure à la minute près (« 14 h 48 », calcul d'une durée par la source) n'est pas affichée ;
//   - joursDits        : le jour de la semaine d'un marché ou d'une brocante en continu, quand la source l'écrit ;
//   - horaireDuJour    : les séances d'un jour (cinéma : « 14 h, 17 h 25, 20 h 15 ») quand la page les donne ;
//   - uneSeanceParSalle: au plus une séance de cinéma par salle et par jour dans une vue, les autres regroupées.
// Rien n'est deviné : une règle retire ou corrige d'après ce que la source écrit, jamais d'après une valeur supposée.
// Mesure avant et après : collecte/var-mesure-fiches.ts (détecteurs écrits à part de ces règles).

type Fiche = { titre: string; type: string; resume?: string; phrase?: string; lieu?: string; ville?: string; source?: string };

const sans = (t: string) => (t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Ce qui n'est pas une sortie, avec le motif affiché dans la mesure. Une règle par ligne, sur le titre seul (la source
 *  l'écrit en tête), pour qu'on puisse vérifier chaque cas à la main : `ESPACE=var npx tsx collecte/var-mesure-fiches.ts --detail`. */
export const EXCLUSIONS: { code: string; motif: string; re: RegExp }[] = [
  { code: 'X1', motif: 'appel à candidatures (on y participe, on n\'y va pas)', re: /\bappels? (a|à) (candidature|projet|b[ée]n[ée]vole|exposant|artiste|participation|inscription)/i },
  { code: 'X2', motif: 'inscription des exposants', re: /\binscriptions? (des )?exposants\b/i },
  { code: 'X3', motif: 'programme du mois (« Ce mois-ci au cinéma », « Janvier 2027 à la bibliothèque »)', re: /\bce mois-ci\b|^\s*(au )?programme (du mois|de (janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre))|^\s*(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre) \d{4} (a|à) la /i },
  { code: 'X4', motif: 'annulé', re: /^\s*annul[ée]e?s?\b|[-–(:]\s*annul[ée]e?s?\s*\)?\s*$/i },
  { code: 'X5', motif: 'permanence d\'un service (emploi, retraite)', re: /^\s*permanence\b/i },
  { code: 'X6', motif: 'webinaire (en ligne, pas une sortie)', re: /^\s*webinaires?\b/i },
  { code: 'X7', motif: 'fermeture annoncée', re: /^\s*fermetures?\b/i },
  // X8 et X9 : décision de Nathan du 28/12/2026. Exemple réel du 28/12 pour X8 : « Besoin d'informations sur votre future
  // retraite ? Venez rencontrer l'AGIRC ARRCO dans votre agence France Travail » (Saint-Raphaël). « Retraite aux flambeaux »
  // reste une sortie.
  { code: 'X8', motif: 'permanence ou réunion d\'une caisse de retraite (CARSAT, AGIRC-ARRCO), même sans le mot « permanence »', re: /\bcarsat\b|\bagirc\b|\barrco\b|\bassurance retraite\b|\bcaisses? de retraite\b|\b(votre|future|sa|ma|leur) retraite\b|\binfo(rmations?)? retraite\b|\bretraite\s*:\s*(permanence|rendez-vous|rdv|information)/i },
  // Exemples réels du 28/12 : « Concours de crèches et de couronnes de Noël » (Saint-Mandrier), « 28ème édition du concours
  // de décoration de sapins de Noël » (Ollioules), « Concours de crèches provençales » (Fuveau). On s'y inscrit, on n'y va
  // pas. Une exposition de crèches et les autres concours (pétanque, jumping, soupe) restent des sorties.
  { code: 'X9', motif: 'concours de crèches ou de décorations (on s\'y inscrit, on n\'y va pas)', re: /\bconcours (de la |de |des |du )?(plus belles? )?(cr[eè]ches?|d[ée]cor(ation)?s?|illuminations?|maisons? (d[ée]cor[ée]es|illumin[ée]es|fleuries)|balcons?|vitrines?|sapins?|couronnes?)\b/i },
];
/** Le code de la règle qui écarte cette fiche, ou '' si c'est bien une sortie. */
export const exclusionVar = (s: Pick<Fiche, 'titre'>) => EXCLUSIONS.find(x => x.re.test(s.titre ?? ''))?.code ?? '';

/** Heures écrites dans un texte (« à 16h », « De 10h à 12h30 », « 16 h 30 »). Une durée (« durée 1h10 », « (50 min) ») ou
 *  une heure de nuit (avant 6 h) n'en est pas une. */
export function heuresDuTexte(t: string): { heures: string[]; plages: [string, string][] } {
  const heures: string[] = [], plages: [string, string][] = [];
  const hm = (h: string, m?: string) => `${h.padStart(2, '0')}:${m ?? '00'}`;
  const re = /(\d{1,2})\s?[hH](?:\s?(\d{2})(?!\s?[hH\d]))?(?!\d)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(t ?? ''))) {
    const avant = sans((t ?? '').slice(Math.max(0, m.index - 12), m.index));
    if (/dur[ee]e\s*:?\s*\(?$|pendant\s*$|environ\s*$|\(\s*$/.test(avant)) continue;
    const h = Number(m[1]);
    if (h < 6 || h > 23 || Number(m[2] ?? 0) > 59) continue;
    heures.push(hm(m[1], m[2]));
  }
  const rp = /(\d{1,2})\s?h(?:\s?(\d{2}))?\s*(?:à|a|-|–|jusqu'à)\s*(\d{1,2})\s?h(?:\s?(\d{2}))?/gi;
  while ((m = rp.exec(t ?? ''))) plages.push([hm(m[1], m[2]), hm(m[3], m[4])]);
  return { heures: [...new Set(heures)].sort(), plages };
}
const minutes = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));

/** Heure à afficher (« HH:MM » ou '') et heure de fin, cohérentes avec le texte de la fiche.
 *  Cause mesurée le 28/12/2026 : le flux de Carqueiranne donne l'ouverture de l'Aire de Noël (10 h) comme heure de chaque
 *  journée, quand le texte dit « À 16h : Spectacle ». Règle : si le texte écrit des heures et qu'aucune ne tombe dans l'heure
 *  qui précède l'heure de la source (ouverture des portes à 19 h 30 pour 20 h) ni dans une plage écrite qui la contient,
 *  l'heure de la source est fausse : on affiche la première heure écrite dans le texte, sans heure de fin. */
export function heureCoherente(h0: string, h1: string, texte: string): { h0: string; h1: string; corrigee: boolean } {
  if (!h0) return { h0, h1, corrigee: false };
  const { heures, plages } = heuresDuTexte(texte);
  if (!heures.length) return { h0, h1, corrigee: false };
  const m0 = minutes(h0);
  const accord = heures.some(h => minutes(h) <= m0 && m0 - minutes(h) <= 60) || plages.some(([a, b]) => a <= h0 && h0 <= b);
  if (accord) return { h0, h1, corrigee: false };
  return { h0: heures[0], h1: '', corrigee: true };
}
/** Heure plausible : à 5 minutes près (« 14 h 48 », « 15 h 18 » sont des calculs de durée de la source, tests A10). */
export const heurePlausible = (h: string) => !h || Number(h.slice(3, 5)) % 5 === 0;

const NOMS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const MARCHE = /\bmarchés?(?![a-zà-ÿ])|brocante|vide[- ]?greniers?|\bpuces\b|braderie|vide[- ]?dressing/i;
/** Marché, brocante, puces : les sorties dont le jour de la semaine compte plus que la date. */
export const estMarche = (s: Pick<Fiche, 'titre'>) => MARCHE.test(s.titre ?? '');
/** Jours de la semaine écrits par la source pour une sortie qui revient (« Le mardi et le samedi », « Tous les jours »,
 *  « Du mardi au dimanche »), ou ''. Un jour suivi d'un chiffre est une date (« jeudi 7 janvier ») : ignoré. */
export function joursDuTexte(t: string): string {
  const x = sans(t ?? '');
  if (/\btous les jours\b|\bchaque jour\b|\bquotidien/.test(x)) return 'Tous les jours';
  const du = new RegExp(`\\bdu (${NOMS.join('|')}) au (${NOMS.join('|')})\\b(?!\\s*\\d)`).exec(x);
  if (du) return `Du ${du[1]} au ${du[2]}`;
  const vus = new Set<number>();
  const re = new RegExp(`\\b(${NOMS.join('|')})s?\\b(?!\\s*\\d)`, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(x))) vus.add(NOMS.indexOf(m[1]));
  const l = [...vus].sort((a, b) => a - b).map(i => NOMS[i]);
  if (!l.length) return '';
  return 'Le ' + (l.length === 1 ? l[0] : `${l.slice(0, -1).join(', le ')} et le ${l[l.length - 1]}`);
}
/** Jours de la semaine donnés par la source (DATAtourisme, appliesOnDay : faits.jours_semaine), en clair. */
export function joursDeListe(l: string[] | undefined): string {
  const j = NOMS.filter(n => (l ?? []).includes(n));
  if (!j.length) return '';
  if (j.length === 7) return 'Tous les jours';
  return 'Le ' + (j.length === 1 ? j[0] : `${j.slice(0, -1).join(', le ')} et le ${j[j.length - 1]}`);
}
/** Jours d'un marché ou d'une brocante en continu : ceux de la source, sinon ceux écrits dans le titre puis le texte, ''
 *  si personne ne les dit (la fiche ne les invente pas). */
export function joursDitsOrigine(s: Fiche & { continu?: boolean; joursSemaine?: string[] }): { dit: string; origine: 'texte' | 'source' | '' } {
  if (!s.continu || !estMarche(s)) return { dit: '', origine: '' };
  const texte = joursDuTexte(s.titre) || joursDuTexte(`${s.phrase ?? ''} ${s.resume ?? ''}`);
  if (texte) return { dit: texte, origine: 'texte' };
  const l = joursDeListe(s.joursSemaine);
  return l ? { dit: l, origine: 'source' } : { dit: '', origine: '' };
}
export const joursDits = (s: Fiche & { continu?: boolean; joursSemaine?: string[] }) => joursDitsOrigine(s).dit;
/** Jours donnés par la source mais copiés à l'identique sur trois marchés au moins d'une même commune (mesuré le 28/12/2026 :
 *  DATAtourisme donne « lundi » aux quatre marchés de Toulon, qui sont justement fermés le lundi) : saisie de gabarit, pas un
 *  fait. Ces jours-là ne sont pas affichés ; ceux écrits dans le texte de la fiche le restent. Rend les identifiants retirés. */
export function joursDeGabarit(l: { id: string; ville?: string; dit: string; origine: string }[]): Set<string> {
  const par = new Map<string, string[]>();
  for (const x of l) if (x.origine === 'source' && x.dit) { const k = `${sans(x.ville ?? '')}|${x.dit}`; par.set(k, [...(par.get(k) ?? []), x.id]); }
  return new Set([...par.values()].filter(ids => ids.length >= 3).flat());
}

const heureFr = (h: string) => { const [a, b] = h.split(':'); return `${Number(a)} h${b === '00' ? '' : ' ' + b}`; };
/** Séances d'un jour lues sur la page (faits.horaires de collecte/var_faits.py) : « 14 h, 17 h 25 et 20 h 15 », ou ''. */
export function horaireDuJour(s: { horaires?: Record<string, string[]> }, jour?: string) {
  const l = jour ? [...new Set(s.horaires?.[jour] ?? [])].sort() : [];
  if (!l.length) return '';
  const t = l.map(heureFr);
  return t.length === 1 ? t[0] : `${t.slice(0, -1).join(', ')} et ${t[t.length - 1]}`;
}

/** Séance de cinéma (un film dans une salle), pas une ciné-conférence ni une expo sur le cinéma. */
export const estSeanceCinema = (s: Pick<Fiche, 'type' | 'source' | 'lieu' | 'titre'>) =>
  s.type === 'projection' && (/^culture-/.test(s.source ?? '') || /cin[ée]ma/i.test(s.lieu ?? '')) && !/conf[ée]rence/i.test(s.titre);
/** La salle d'une séance : le nom du lieu avant la première virgule (« Cinémas Olbia »), sinon la commune. */
export const salleDe = (s: Pick<Fiche, 'lieu' | 'ville'>) => ((s.lieu ?? '').split(',')[0].trim() || s.ville || '').trim();
export type AutreFilm = { id: string; titre: string; lien: string; heure: string };
/** Au plus une séance de cinéma par salle dans une liste d'un jour (tests du 28/12, U11 : six films d'Hyères occupaient la
 *  moitié du week-end) : la première, donc la mieux rangée, reste ; les autres films de la même salle lui sont rattachés
 *  (`autresFilms`) et quittent la liste. L'ordre des autres sorties ne change pas. */
export function uneSeanceParSalle<T extends Fiche & { id: string; lien?: string; heure?: string; horaires?: Record<string, string[]> }>(l: T[], jour?: string): (T & { autresFilms?: AutreFilm[] })[] {
  const garde = new Map<string, T & { autresFilms?: AutreFilm[] }>();
  const out: (T & { autresFilms?: AutreFilm[] })[] = [];
  for (const s of l) {
    if (!estSeanceCinema(s)) { out.push(s); continue; }
    const k = sans(salleDe(s));
    const premier = garde.get(k);
    if (!premier) { const c = { ...s, autresFilms: [] as AutreFilm[] }; garde.set(k, c); out.push(c); continue; }
    premier.autresFilms!.push({ id: s.id, titre: s.titre, lien: s.lien ?? '', heure: horaireDuJour(s, jour) || s.heure || '' });
  }
  for (const c of garde.values()) if (!c.autresFilms!.length) delete c.autresFilms;
  return out;
}
/** « Et 5 autres films aux Cinémas Olbia ce jour-là » */
export const autresFilmsDit = (s: { autresFilms?: AutreFilm[]; lieu?: string; ville?: string }) => {
  const n = s.autresFilms?.length ?? 0;
  if (!n) return '';
  const salle = salleDe(s);
  return `Et ${n === 1 ? 'un autre film' : `${n} autres films`} ${salle ? `à « ${salle} »` : 'dans la même salle'} ce jour-là`;
};

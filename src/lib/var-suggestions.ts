// Suggestions de l'accueil du Var (11/12/2026, choix de Nathan : O3 « Le mur qui s'enchaîne » avec l'aperçu de O6 ;
// ETAT-DE-L-ART.md, « Accueil à intérêts précis (Var) »). Tout est calculé HORS LIGNE, à chaque collecte du Var
// (collecte/var-suggestions.ts, rangé dans l'instantané) : la page de l'accueil reçoit ces listes une fois et ne fait
// plus aucun appel pendant la saisie.
//   co    : thèmes posés ensemble sur les mêmes sorties à venir (par thème de niveau 2) ;
//   sens  : thèmes proches par le sens (modèle local e5), d'un autre domaine ; un petit thème (moins de 3 sorties) ne
//           garde un voisin que s'il a un second indice (sorties communes), sinon « Astronomie » donnait « Gastronomie » ;
//   noms  : artistes, groupes et lieux réels cités dans les sorties, bruit filtré.
// « Plus large ou plus précis », « Va avec plusieurs de vos choix » et « Un pont avec X » se déduisent de ces listes et
// des thèmes des sorties, dans la page. Fonctions pures, sans réseau : la collecte, le site et les tests les partagent.
import type { Evenement } from './tri';
import type { LigneSortie } from './instantane';

export type Suggestions = { version: 1; le: string; co: Record<string, string[]>; sens: Record<string, string[]>;
  /** [texte, 'nom' | 'lieu', identifiants des sorties qui le citent] */
  noms: [string, 'nom' | 'lieu', string[]][] };

export const niveau2 = (c: string) => c.split('.').slice(0, 2).join('.');

/** Nombre de sorties par code (ancêtres compris). */
export function comptes(sorties: (LigneSortie | undefined)[]) {
  const k = new Map<string, number>();
  for (const l of sorties) {
    const vus = new Set<string>();
    for (const c of l?.[7] ?? []) { const p = c.split('.'); for (let j = 1; j <= p.length; j++) vus.add(p.slice(0, j).join('.')); }
    vus.forEach(c => k.set(c, (k.get(c) ?? 0) + 1));
  }
  return k;
}

/** Cooccurrence des thèmes de niveau 2 sur les mêmes sorties : les 8 plus fréquents par thème. */
export function cooccurrences(sorties: (LigneSortie | undefined)[]): Record<string, string[]> {
  const co = new Map<string, Map<string, number>>();
  for (const l of sorties) {
    const cs = [...new Set((l?.[7] ?? []).filter(c => c.includes('.')).map(niveau2))];
    for (const a of cs) for (const b of cs) if (a !== b) { if (!co.has(a)) co.set(a, new Map()); co.get(a)!.set(b, (co.get(a)!.get(b) ?? 0) + 1); }
  }
  const r: Record<string, string[]> = {};
  for (const [a, m] of co) r[a] = [...m].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 8).map(x => x[0]);
  return r;
}

// Noms réels : le lieu (premier segment de l'adresse) et les suites de mots en capitales du titre. Filtres repris de la
// maquette (cadrage/var-accueil-precis/moteur.js), mesurés sur les sorties du 11/12/2026.
const GEN = /^(Place|Parvis|Centre|centre|Divers|Agence|Office|Hôtel de Ville|Salle des fêtes|Esplanade|Rue|Avenue|Boulevard|Quai|Port|Plage|Tente|Espace Culturel$|\d)/;
const STOP = new Set('Noël Concert Exposition Spectacle Festival Conférence Théâtre Jeune Public Atelier Visite Soirée Animations Musique Cinéma Culture Danse Marché Fête Les La Le Des De Du Et Var Toulon Hyères Provence Sacrée Musée Ciné Séance Concerts Rencontre Journée Vendredi Samedi Dimanche Lundi Mardi Mercredi Jeudi'.split(' '));
const LIEU_OK = /^(Musée|Château|Fort|Villa|Jardin|Théâtre|Galerie|Abbaye|Église|Eglise|Domaine|Maison|Chapelle|Phare|Opéra|Palais)/;
const NOM_KO = /(AOC|Côte|Noël|Noel|Noêl|Gala|Centre|Culturel|Salle|Nouvelle|SPECTACLE|EXPOSITION|Nationale|Port |Office|Tourisme|Fours|Saint |Sainte |Décor|Souvenirs|Escape|Magic|Patinoire|Crèche|Modes|Beauté|Prestige|Entre|LA |LES |OFFICE|Reggae|Rock|Tango|Club|Association|Collectif|Studio|Ste |Producteurs|Pays$|associations|Park |Pin |Chine de)/;
const MOTS = /(?:[A-ZÉ][a-zéèêëïîôûç'-]+|[A-Z]{2,})(?:\s+(?:de\s|d'|et\s|&\s)?(?:[A-ZÉ][a-zéèêëïîôûç'-]+|[A-Z]{2,})){1,3}/g;

export function nomsReels(evenements: Pick<Evenement, 'id' | 'titre' | 'lieu'>[]): Suggestions['noms'] {
  const m = new Map<string, Suggestions['noms'][number]>();
  const ajouter = (t: string, g: 'nom' | 'lieu', id: string) => {
    t = t.trim().replace(/[«»"“”]/g, '').replace(/^Salle de réception du /, '');
    if (t.length < 4 || t.length > 40) return;
    if (g === 'lieu' ? !LIEU_OK.test(t) : NOM_KO.test(t) || t.split(/\s+/).length > 5 || !/[a-zé]/.test(t)) return;
    const k = g + '|' + t;
    if (!m.has(k)) m.set(k, [t, g, []]);
    const ids = m.get(k)![2]; if (!ids.includes(id)) ids.push(id);
  };
  for (const e of evenements) {
    const l = String(e.lieu ?? '').split(',')[0].trim();
    if (l && !GEN.test(l) && l.split(' ').length <= 6) ajouter(l, 'lieu', e.id);
    for (const t of String(e.titre ?? '').replace(/\s+/g, ' ').match(MOTS) ?? []) {
      const w = t.split(/\s+/);
      if (STOP.has(w[0]) || w.every(x => STOP.has(x))) continue;
      ajouter(t, 'nom', e.id);
    }
  }
  return [...m.values()];
}

export const SEUIL_SENS = 0.86;
/** Voisins par le sens, d'un autre domaine et d'une autre famille : `proximite(a, c)` donne le cosinus des deux thèmes.
 *  Un thème de moins de 3 sorties (ou un voisin qui en a moins de 3) exige un second indice : des sorties communes. */
export function voisinsSens(codes: string[], k: Map<string, number>, co: Record<string, string[]>, proximite: (a: string, c: string) => number, max = 5) {
  const fam = (a: string, c: string) => a === c || a.startsWith(c + '.') || c.startsWith(a + '.') || niveau2(a) === niveau2(c);
  const r: Record<string, string[]> = {};
  for (const a of codes) {
    const l = codes.filter(c => (k.get(c) ?? 0) > 0 && !fam(a, c) && c.split('.')[0] !== a.split('.')[0])
      .map(c => [c, proximite(a, c)] as const).filter(([, s]) => s >= SEUIL_SENS)
      .filter(([c]) => ((k.get(a) ?? 0) >= 3 && (k.get(c) ?? 0) >= 3) || (co[niveau2(a)] ?? []).includes(niveau2(c)))
      .sort((x, y) => y[1] - x[1]).slice(0, max).map(x => x[0]);
    if (l.length) r[a] = l;
  }
  return r;
}

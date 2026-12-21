// Recherche dans le lexique d'autocomplétion (sujets et domaines), sortie de src/pages/api/lexique.ts le 14/12/2026 pour
// être mesurée sans serveur ni base (tests C1, D10 : tolérance aux fautes, sigles de rubrique).
import lexique from '../data/lexique.json';
// Champs entiers de chaque discipline absents des sources ouvertes en français (tests à l'aveugle du 01/12/2026 :
// « sociologie des organisations », « formation des enseignants », « droit de la consommation »…), écrits à la main.
import champs from '../data/lexique-champs.json';
import { normaliser } from './tri';
import { commencePresque, morceaux } from './tolerance';

type Brut = [string, string, number, string?];
type Terme = { t: string; l: string; p: number; b: string; k?: string; m?: string[] };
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

// Score : début de l'expression > début d'un mot ; un terme présent dans l'agenda passe devant.
// 14/12/2026 (tests C1, D10) : « presque » admet une faute de frappe dans un mot tapé de 7 lettres et plus (seconde passe
// seulement, quand la saisie exacte ne trouve rien : « gentrifiction » propose « gentrification »).
const SEUIL_FAUTE = 7;
// E11 (passe à l'aveugle C2, 15/12/2026) : « Coq » proposait d'abord coque, coqueluche, coquille d'œuf (Z7). Un terme qui
// contient chaque mot tapé en entier (« Coq (assistant de preuve) ») passe devant ceux où il n'est que le début d'un mot,
// à fréquence égale ; tant qu'aucun mot entier ne correspond (saisie en cours), rien ne change. Le bonus est petit pour les
// termes de l'agenda, pour que leur fréquence continue de compter (« arts », 16 événements, reste devant « art vidéo », 1).
const MOT_ENTIER = 30, MOT_ENTIER_AGENDA = 10;
function score(k: string, m: string[], q: string, mots: string[], presque = false, entier = MOT_ENTIER) {
  if (!mots.every(w => m.some(x => presque ? commencePresque(x, w, SEUIL_FAUTE) : x.startsWith(w)))) return -1;
  if (presque) return 20 - Math.min(15, k.length / 4);
  if (k === q) return 100 + entier;
  if (mots.every(w => m.includes(w))) return (k.startsWith(q) ? 60 : 30) - Math.min(20, k.length / 4) + entier;
  if (k.startsWith(q)) return 60 - Math.min(20, k.length / 4);
  return 30 - Math.min(20, k.length / 4);
}

export type TermesAgenda = { sujets: Map<string, { t: string; n: number }>; domaines: Map<string, { t: string; n: number }> };

/** Huit propositions au plus pour la saisie q (déjà normalisée), termes de l'agenda devant. */
export function proposerTermes(q: string, genre: 'sujets' | 'domaines', langue: string, ag: TermesAgenda): { t: string; n: number }[] {
  const mots = q.split(' ');
  const liste = indexer()[genre];
  const chercher = (presque: boolean) => {
    const vus = new Map<string, { t: string; n: number; s: number }>();
    for (const [k, v] of ag[genre]) {
      const s = score(k, k.split(' '), q, mots, presque, MOT_ENTIER_AGENDA);
      if (s >= 0) vus.set(k, { t: v.t, n: v.n, s: s + 40 + Math.min(20, v.n * 2) });
    }
    // Filtre rapide sur la clé de tri : le premier mot tel quel ; avec une faute, le plus long mot tapé (7 lettres et plus)
    // dont l'une des deux moitiés survit forcément intacte à une seule faute.
    const long = [...mots].sort((a, b) => b.length - a.length)[0];
    const [m1, m2] = morceaux(long);
    const filtre = presque ? (b: string) => b.includes(m1) || b.includes(m2) : (b: string) => b.includes(mots[0]);
    const trouves: { t: string; n: number; s: number; k: string }[] = [];
    for (const x of liste) {
      if (!filtre(x.b)) continue;
      const k = cleComplete(x);
      const s = score(k, motsDe(x), q, mots, presque);
      if (s < 0) continue;
      const deja = vus.get(k);
      if (deja) { deja.s += 5; continue; }
      trouves.push({ t: x.t, n: 0, s: s + x.p + (x.l === langue ? 8 : x.l === 'fr' || x.l === 'en' ? 0 : -5), k });
    }
    return [...vus.values(), ...trouves].sort((a, b) => b.s - a.s || a.t.localeCompare(b.t));
  };
  let tout = chercher(false);
  if (!tout.length && mots.some(w => w.length >= SEUIL_FAUTE)) tout = chercher(true);
  const termes: { t: string; n: number }[] = []; const pris = new Set<string>();
  // 14/12/2026 (tests C1, Y1) : « Droit public (SJPEG) » (rubrique d'une source, avec son sigle) à côté de « Droit public » :
  // un sigle en capitales entre parenthèses à la fin ne fait pas un autre terme ; la forme sans sigle est montrée.
  const sansSigle = (t: string) => t.replace(/\s*\([A-Z0-9]{2,10}\)\s*$/, '');
  for (const x of tout) {
    const t = sansSigle(x.t) || x.t;
    const k = normaliser(t); if (pris.has(k)) continue; pris.add(k); termes.push({ t, n: x.n }); if (termes.length >= 8) break;
  }
  return termes;
}

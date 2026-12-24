// Jours d'un événement dans la vue calendrier (VueCalendrier.astro), sortis du composant pour être testés sans page
// (tests/calendrier-cycles.test.ts).
import { estEcheance, type Trie } from './tri';

type Evt = Pick<Trie, 'date_debut' | 'date_fin' | 'seances' | 'type' | 'date_limite'>;

const ecartJours = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
export const finDe = (e: Evt) => (e.date_fin && e.date_fin > e.date_debut ? e.date_fin : e.date_debut);
/** Plus de deux semaines d'affilée sans séances connues (exposition, festival, cycle d'ateliers) : listé au-dessus de la
 *  grille, et placé dans la grille à son premier et à son dernier jour seulement. */
export const estLong = (e: Evt) => !estEcheance(e as Trie) && !e.seances.length && ecartJours(e.date_debut, finDe(e)) > 14;
/** L'événement a-t-il lieu ce jour-là (une date limite, une séance, un jour de sa période) ? */
export const aLieuLe = (e: Evt, iso: string) => estEcheance(e as Trie) ? e.date_limite === iso
  : e.seances.length ? e.seances.includes(iso) : iso >= e.date_debut && iso <= finDe(e);
/** Premier jour où l'événement a lieu à partir de `de` (inclus), ou undefined. Sert à ranger un événement dans un mois. */
export const premierDepuis = (e: Evt, de: string): string | undefined => {
  if (estEcheance(e as Trie)) return e.date_limite! >= de ? e.date_limite! : undefined;
  if (e.seances.length) return e.seances.find(s => s >= de);
  return finDe(e) >= de ? (e.date_debut > de ? e.date_debut : de) : undefined;
};
/** F14 (passe à l'aveugle C3, 24/12/2026) : « la case du 12 janvier est vide alors que la liste annonce ce jour-là un cycle
 *  d'histoire maritime » (Z2, « Workshops in Maritime History », 12 janvier au 13 avril sans séances connues). Un événement
 *  long n'était que dans l'encadré au-dessus de la grille. Il a désormais sa marque dans la case de son premier et de son
 *  dernier jour (« Début : », « Fin : ») ; les autres jours restent libres, pour ne pas remplir trois mois de cases. */
export const dansLaCase = (e: Evt, iso: string): 'debut' | 'fin' | 'jour' | null => {
  if (!estLong(e)) return aLieuLe(e, iso) ? 'jour' : null;
  return iso === e.date_debut ? 'debut' : iso === finDe(e) ? 'fin' : null;
};
/** Premier jour marqué dans la grille à partir de `de` (inclus) : « Prochain événement : … » désigne une case pleine
 *  (Z2 : « Prochain événement : jeudi 24 décembre », case vide, une série en cours). */
export const premiereCaseDepuis = (e: Evt, de: string): string | undefined => {
  if (!estLong(e)) return premierDepuis(e, de);
  return e.date_debut >= de ? e.date_debut : finDe(e) >= de ? finDe(e) : undefined;
};

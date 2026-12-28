// Sélection des sorties du Var, UNE seule pour la page et le mail du jeudi (10/12/2026, tests W1 à W7, P4 : le mail comptait
// 96 sorties samedi, la page 82, et ne les rangeait pas dans le même ordre). Avant, chacun avait sa recette : la page
// mettait les sorties étalées sur trois jours ou plus dans « Expos et + » et ne répétait pas le dimanche une sortie déjà au
// samedi ; le mail gardait tout. Désormais la page (src/pages/var/index.astro) et le mail (src/lib/var-mail-semaine.ts)
// appellent selectionVar ; l'ordre vient de la seule fonction de tri, classer (src/lib/var-pertinence.ts), jamais recopiée.
//
// Les filtres d'un toucher du profil (Gratuit, Pour les enfants) s'appliquent APRÈS la sélection : la page les applique dans
// le navigateur (on les retire d'un toucher), le mail avec passeProfil. Les deux voient donc exactement les mêmes sorties,
// dans le même ordre (filtrer une liste rangée garde son ordre).
import { type SortieVue, type Sorties, sortiesVar, duJour, weekEnd, ajouter, jourSemaine } from './var-sorties';
import { classer, PLAFOND_TRAJET, type Score } from './var-pertinence';
import { momentsDuJour, type ProfilVar } from './var-profil';
import { uneSeanceParSalle, type AutreFilm } from './var-regles-fiches';

export type Rangee = SortieVue & { score: Score; autresFilms?: AutreFilm[] };
/** Horizon de l'agenda (jours) : la page et le mail lisent le même, sinon une sortie longue change de rubrique. */
export const HORIZON = 21;
/** Sous ce nombre de sorties, un week-end lointain est dit « en train de se remplir » (les offices publient tard). */
export const SEUIL_MAIGRE = 30;

/** Les sorties qui passent les filtres d'un toucher du profil (le jour se règle à part). Aucun filtre de trajet. */
export const passeProfil = (p: Pick<ProfilVar, 'seulEnfants' | 'gratuit'>) => (s: SortieVue) =>
  (!p.seulEnfants || s.enfants) && (!p.gratuit || s.gratuit === true);

/** Sortie étalée : trois jours de suite ou plus (ou en continu). Elle va une fois dans « Expos et + », pas chaque jour. */
export const etalee = (s: SortieVue) => s.continu || (s.jours.length >= 3
  && (new Date(s.jours[s.jours.length - 1]).getTime() - new Date(s.jours[0]).getTime()) / 864e5 === s.jours.length - 1);
/** Une sortie par titre (casse ignorée) : la première, donc la mieux rangée. */
export const unique = <T extends SortieVue>(l: T[]) => { const v = new Set<string>(); return l.filter(s => { const k = s.titre.toLowerCase(); return !v.has(k) && !!v.add(k); }); };

export type WeekEndVar = { sam: string; dim: string; samL: Rangee[]; dimL: Rangee[]; deuxJours: Set<string>; total: number };
export type Selection = {
  r: Sorties; jour: string;
  /** Ce week-end (en cours le samedi et le dimanche) et le suivant. */
  we: WeekEndVar; suivant: WeekEndVar;
  /** Les jours de la bande (aujourd'hui et les 15 suivants) ; les jours des deux week-ends n'ont pas de liste (leur bloc). */
  parJour: { j: string; we: '' | 'courant' | 'suivant'; l: Rangee[] }[];
  enCeMoment: Rangee[];
};

/** Toute la sélection de l'agenda pour un profil. `r` : sorties déjà lues (sinon lues ici, depuis le départ du profil). */
export function selectionVar(p: ProfilVar, r: Sorties = sortiesVar(HORIZON, p.depart)): Selection {
  const jour = r.jour;
  // C6 (passe 3, 14/12/2026) : les moments se lisent pour le jour de la liste (« en soirée » coché pour la semaine ne vaut
  // plus le samedi) ; les sorties étalées sur plusieurs jours (expos, marchés) n'ont pas de créneau.
  // V3 (28/12/2026, U11) : dans la liste d'un jour, au plus une séance de cinéma par salle, les autres films rattachés à
  // elle (src/lib/var-regles-fiches.ts, uneSeanceParSalle). Appliqué après le tri, donc le film gardé est le mieux rangé.
  const range = (l: SortieVue[], j?: string) => {
    const r = classer(l, { ...p, moments: j ? momentsDuJour(p, jourSemaine(j)) : [] }) as Rangee[];
    return j ? uneSeanceParSalle(r, j) as Rangee[] : r;
  };
  // Temps de route choisi (P2) : en deçà d'une heure, les sorties plus loin ne sont pas montrées (trajet inconnu gardé),
  // dans la page comme dans le mail ; à une heure (défaut), rien n'est caché, les plus lointaines viennent après.
  const max = (p as { trajetMax?: number }).trajetMax ?? PLAFOND_TRAJET;
  const liste = max < PLAFOND_TRAJET ? r.liste.filter(s => s.trajet == null || s.trajet <= max) : r.liste;
  const datees = liste.filter(s => !etalee(s));
  const weekEndDe = (sam: string): WeekEndVar => {
    const dim = ajouter(sam, 1);
    const samL = sam >= jour ? unique(range(duJour(datees, sam), sam)) : [];
    const deja = new Set(samL.map(s => s.titre.toLowerCase()));
    // Une sortie du samedi et du dimanche n'apparaît que le samedi, « samedi et dimanche ».
    const dimL = unique(range(duJour(datees, dim), dim)).filter(s => !deja.has(s.titre.toLowerCase()));
    const deuxJours = new Set(samL.filter(s => s.jours.includes(dim)).map(s => s.id));
    return { sam, dim, samL, dimL, deuxJours, total: samL.length + dimL.length };
  };
  const [sam] = weekEnd(jour);
  const we = weekEndDe(sam);
  const suivant = weekEndDe(ajouter(sam, 7));
  const quelWe = (j: string): '' | 'courant' | 'suivant' => j === we.sam || j === we.dim ? 'courant' : j === suivant.sam || j === suivant.dim ? 'suivant' : '';
  const parJour = Array.from({ length: 16 }, (_, k) => ajouter(jour, k)).map(j => {
    const w = quelWe(j);
    return { j, we: w, l: w ? [] : unique(range(duJour(datees, j), j)) };
  });
  const enCeMoment = unique(range(liste.filter(etalee)));
  return { r, jour, we, suivant, parJour, enCeMoment };
}

/** AFF02 (revue du 14/12/2026) : état d'un bloc de la page des sorties tel que le script (appliquer() et titres() de
 *  src/pages/var/index.astro) le mettra au chargement, calculé par le serveur pour que le premier appliquer() ne change
 *  rien. Avant, la page arrivait avec toutes les sorties de chaque jour puis le script en cachait la plupart : saut de mise
 *  en page de 0,35 à 0,69 (CLS). Mêmes règles que le script : filtres Gratuit et Pour les enfants du profil, 6 sorties par
 *  jour (4 pour un bloc « petit »), titre et filet « Puis le reste du jour » d'après les sorties visibles. */
export type EtatBloc = { cachees: Set<string>; reste: string | null; n: number; plus: string; ordre: string };
export function etatBloc(l: (SortieVue & { score?: Score })[], p: Pick<ProfilVar, 'gratuit' | 'enfants' | 'seulEnfants'>, o: { limite?: number; de?: string; trie?: boolean } = {}): EtatBloc {
  const limite = o.limite ?? 6;
  const seulEnfants = p.enfants === true && p.seulEnfants === true;
  const bonnes = l.filter(s => (!seulEnfants || s.enfants) && (!p.gratuit || s.gratuit === true));
  const vis = bonnes.slice(0, limite);
  const montrees = new Set(vis.map(s => s.id));
  const cachees = new Set(l.filter(s => !montrees.has(s.id)).map(s => s.id));
  const bon = (s: { score?: Score }) => s.score?.classe === 'pour';
  let reste: string | null = null, ordre = '';
  if (o.trie && vis.length) {
    const i = vis.findIndex(s => !bon(s));
    if (bon(vis[0])) { ordre = "Ce qui vous ressemble d'abord"; if (i > 0) reste = vis[i].id; }
    else ordre = 'Peu de choses pour vos goûts ce jour-là. Voici le reste.';
  }
  const r = bonnes.length - vis.length;
  const de = o.de ? ' ' + o.de : '';
  const plus = r <= 0 ? '' : r === 1 ? 'Voir l’autre sortie' + de : `Voir les ${r} autres sorties${de}`;
  return { cachees, reste, n: bonnes.length, plus, ordre };
}

// E5 (passe à l'aveugle C2, 15/12/2026, lot du 21/12) : « Pour toi : tarification du carbone ; économie de l'eau ; évaluation
// des politiques agricoles » sur un séminaire qui ne traite d'aucun des trois, « contrôle juridictionnel » sur un colloque
// d'histoire constitutionnelle américaine. « Cela me fait douter des autres lignes » (Z3).
// Cause mesurée (travail/tr/rejouer.ts, 7 profils C2) : la fiche nommait tout sujet qui avait servi au tri, y compris ceux
// portés par un jugement « voisin » (V, dont la raison dit elle-même « sans focus eau », « sans volet agricole ») et ceux que
// seul le sens rapproche (aucun mot commun). Ces indices restent dans le tri (ils classent et comptent) ; ils ne sont plus
// présentés comme le sujet de l'événement.
// Règle unique, reprise par la fiche (Evenement.astro) et par les mesures : un sujet est nommé « pour toi » seulement s'il est
// écrit dans l'événement (titre, résumé, mots-clés de la source, étiquettes tirées du contenu) ou jugé pertinent (P) pour ce
// sujet. Les autres raisons restent lisibles dans la fiche dépliée, avec leur nature (« Proche par le sens », raison du jugement).
import type { Raison, Trie } from './tri';

/** La raison prouve-t-elle que l'événement porte sur ce sujet ? */
export const raisonProuvee = (r: Raison) => r.genre === 'mot' && r.ou !== 'sens'
  && !(r.ou === 'juge' && (r.jv ? r.jv !== 'P' : !!r.voisin));

/** Raisons par sujet que la fiche peut nommer, la plus forte en tête (ordre du tri) : celles qui le prouvent, non voisines
 *  d'abord ; à défaut, les voisines prouvées. Jamais un sujet rapproché par le seul sens ou par un jugement voisin. */
export function raisonsNommees(e: Pick<Trie, 'raisons'>): Raison[] {
  const prouvees = e.raisons.filter(raisonProuvee);
  const fortes = prouvees.filter(r => !r.voisin);
  return fortes.length ? fortes : prouvees;
}

/** Libellés des sujets nommés « pour toi », sans doublon. */
export const sujetsCites = (e: Pick<Trie, 'raisons'>) => [...new Set(raisonsNommees(e).map(r => r.libelle))];

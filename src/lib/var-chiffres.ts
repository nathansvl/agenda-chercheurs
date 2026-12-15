// L'agenda du Var en chiffres (15/12/2026, demande de Nathan : « le nombre de sorties à venir, comme sur Aux aguets
// chercheurs » ; choix par QCM : le Var seulement, sur 30 jours). Même logique que les chiffres de l'accueil des chercheurs
// (src/lib/chiffres-accueil.ts) : rien d'écrit en dur, tout est compté dans l'instantané du Var (aucune lecture de Neon),
// donc à jour à chaque instantané, et arrondi vers le bas par la même fonction (« plus de 200 »).
//
// Ce qui compte comme une sortie des 30 prochains jours : les sorties que l'agenda peut montrer (sortiesVar : non masquées,
// pas complètes, pas finies), datées au moins un jour entre aujourd'hui et J+29 (date de début, séance ou jour d'une sortie
// courte en cours), plus les expositions et sorties longues qui OUVRENT dans ces 30 jours. Celles qui ont ouvert avant
// (exposition depuis septembre) ne sont pas « à venir » et ne comptent pas. Une même sortie publiée par deux sources (même
// titre, même commune, même premier jour) ne compte qu'une fois. L'instantané du Var est déjà borné au Var et alentour
// (espace var, collecte à 75 min de route au plus), comme l'agenda.
import { sortiesVar, ajouter, aujourdhuiParis } from './var-sorties';
import { instantaneMemePerime } from './instantane';

/** Fenêtre comptée, aujourd'hui compris. */
export const JOURS_CHIFFRES = 30;

export type ChiffresVar = {
  sorties: number;     // sorties des 30 prochains jours (règle ci-dessus)
  communes: number;    // communes distinctes où elles ont lieu
  jour: string;        // jour de Paris du calcul
  genereLe: string;    // instantané lu
};

const simple = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[-\s']+/g, ' ').trim();

let cache: { cle: string; c: ChiffresVar | null } | null = null;

/** Les chiffres du jour, recalculés seulement quand le jour ou l'instantané change. null sans instantané ou sans sortie. */
export function chiffresVar(): ChiffresVar | null {
  const jour = aujourdhuiParis();
  const genereLe = instantaneMemePerime('var')?.genere_le ?? '';
  const cle = `${jour}|${genereLe}`;
  if (cache?.cle === cle) return cache.c;
  let c: ChiffresVar | null = null;
  if (genereLe) {
    const limite = ajouter(jour, JOURS_CHIFFRES - 1);
    const r = sortiesVar(JOURS_CHIFFRES - 1);
    const vues = new Set<string>(), communes = new Set<string>();
    for (const s of r.liste) {
      const datee = !s.continu && s.jours.some(j => j >= jour && j <= limite);
      const ouvre = s.continu && s.debut >= jour && s.debut <= limite;
      if (!datee && !ouvre) continue;
      vues.add(`${simple(s.titre)}|${simple(s.ville)}|${s.continu ? s.debut : s.jours[0]}`);
      if (s.ville) communes.add(simple(s.ville));
    }
    if (vues.size) c = { sorties: vues.size, communes: communes.size, jour, genereLe };
  }
  cache = { cle, c };
  return c;
}

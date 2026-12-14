// Contenu du mail de la semaine (rubriques et décision d'envoi), seule définition, reprise par l'envoi réel (envoi/semaine.ts)
// et par l'aperçu des réglages (src/pages/api/apercu-mail.ts). LOG06 (revue du 14/12/2026) : l'aperçu recopiait l'envoi à
// la main et en avait perdu les ponts (« ailleurs ») et la règle « pas de mail sans nouveauté » ; LOG05 : les appels masqués
// d'office sur le site (fermés dans moins de 2 jours) partaient dans « À préparer », et même en tête.
import { horsDAtteinte, enregistres, appelMasque, jourPlus, type Trie, type Donnees } from '../src/lib/tri';
import type { Profil } from '../src/lib/profil';

export const MAX_NOUVEAUX = 6;

export type ContenuSemaine = {
  /** Faux : rien de neuf, aucun mail ne part (l'envoi note seulement le passage). */
  part: boolean;
  rendezVous: Trie[]; nouveaux: Trie[]; aPreparer: Trie[];
  /** Événements notés comme envoyés (ceux qui ne doivent plus revenir dans un prochain mail). */
  ids: string[];
};

/** jour : date du passage (AAAA-MM-JJ) ; minutesParis : heure de Paris en minutes ; deja : événements d'un mail déjà parti
 *  (vide pour l'aperçu, qui montre le mail tel qu'il partirait sans tenir compte des précédents). */
export function contenuMailSemaine(tous: Trie[], donnees: Donnees, profil: Profil, deja: Set<string>, jour: string, minutesParis: number): ContenuSemaine {
  const vus = new Set<string>();
  const prendre = (liste: Trie[], n: number) => { const r = liste.filter(e => !vus.has(e.id)).slice(0, n); r.forEach(e => vus.add(e.id)); return r; };
  const estEcheance = (e: Trie) => !!e.date_limite && (e.type === 'appel' || e.type === 'financement');
  // Ordre : ce que tu as choisi cette semaine, les personnes suivies, les nouveautés proches, les ponts, les échéances.
  // P9-20 (passe 9, 03/12/2026) : ce qui a commencé à l'heure du mail n'entre nulle part ; les enregistrés à venir dans les
  // 30 jours entrent tous (10 au plus), qu'ils aient déjà été envoyés ou non.
  const commence = (e: Trie) => !estEcheance(e) && (e.prochaine < jour || (e.prochaine === jour && horsDAtteinte(e, jour, minutesParis)));
  const fin30 = jourPlus(jour, 30);
  // Les enregistrés viennent de la liste « Enregistrés » du site (enregistres) : un événement enregistré hors de ses sujets n'est pas dans le tri.
  const gardes = prendre(enregistres(donnees, profil, tous).filter(e => !commence(e) && e.prochaine < fin30).sort((a, b) => a.prochaine.localeCompare(b.prochaine)), 10);
  const suivies = prendre(tous.filter(e => !deja.has(e.id) && !commence(e) && e.raisons.some(r => r.genre === 'personne')), 10);
  // 02/12/2026 (jugement de pertinence) : les sujets voisins seulement s'il reste de la place après les pertinents, et
  // jamais seuls : un mail ne part pas pour des voisins uniquement.
  const nouveauxDe = (l: Trie[]) => l.filter(e => e.zone === 'proche' && !deja.has(e.id) && !estEcheance(e) && !e.avis && e.prochaine > jour).sort((a, b) => b.score - a.score);
  const pertinents = prendre(nouveauxDe(tous.filter(e => !e.voisin)), MAX_NOUVEAUX);
  const voisinsMail = pertinents.length ? prendre(nouveauxDe(tous.filter(e => e.voisin)), MAX_NOUVEAUX - pertinents.length) : [];
  const parDate = (a: Trie, b: Trie) => a.prochaine.localeCompare(b.prochaine);
  const principaux = [...pertinents.sort(parDate), ...voisinsMail.sort(parDate)];
  const ailleurs = prendre(tous.filter(e => e.zone === 'ailleurs' && !deja.has(e.id)), profil.curiosite === 2 ? 3 : profil.curiosite === 1 ? 2 : 0);
  // LOG05 : un appel masqué d'office sur le site (appelMasque) ne part pas non plus dans le mail.
  const echeances = prendre(tous.filter(e => estEcheance(e) && !appelMasque(e) && e.zone !== 'loin' && !deja.has(e.id))
    .sort((a, b) => Number(!!a.voisin) - Number(!!b.voisin) || (a.date_limite ?? '').localeCompare(b.date_limite ?? '')), 4);
  const part = !!(suivies.length || pertinents.length || echeances.some(e => !e.voisin) || ailleurs.length);
  return {
    part,
    rendezVous: [...gardes, ...suivies], nouveaux: [...principaux, ...ailleurs], aPreparer: echeances,
    ids: [...suivies, ...principaux, ...echeances, ...ailleurs].map(e => e.id),
  };
}

/** Ligne « complète ton profil » : laboratoire, poste ou départ manquant, et encart pas refermé ni rempli. */
export const profilIncomplet = (profil: Profil) => !profil.labos?.length || !profil.postes?.length || !profil.depart_libelle;

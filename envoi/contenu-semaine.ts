// Contenu du mail de la semaine (rubriques et décision d'envoi), seule définition, reprise par l'envoi réel (envoi/semaine.ts)
// et par l'aperçu des réglages (src/pages/api/apercu-mail.ts). LOG06 (revue du 14/12/2026) : l'aperçu recopiait l'envoi à
// la main et en avait perdu les ponts (« ailleurs ») et la règle « pas de mail sans nouveauté » ; LOG05 : les appels masqués
// d'office sur le site (fermés dans moins de 2 jours) partaient dans « À préparer », et même en tête.
import { horsDAtteinte, dansTrajet, enregistres, appelMasque, appelLoinAuCoeur, sansTitreExpose, jourPlus, type Trie, type Donnees } from '../src/lib/tri';
import { fuseauDe, versUtc } from '../src/lib/agenda-ics';
import type { Profil } from '../src/lib/profil';

export const MAX_NOUVEAUX = 6;

/** F11 (passe C3, Z7-12, 24/12/2026) : « le séminaire en ligne du 8 janvier est annoncé à 11 h sans préciser que c'est l'heure
 *  locale : l'agenda indique 17 h à Paris ». L'heure collectée est celle du lieu (R04). Le mail la donne désormais à l'heure
 *  de Paris quand le lieu est dans un autre fuseau (heure_paris, et jour_paris si le jour change), et ne donne aucune heure
 *  quand le fuseau est introuvable (fuseau_inconnu), comme la fiche du site : jamais une heure fausse. */
export type HeureMail = { heure_paris?: string; jour_paris?: string; fuseau_inconnu?: boolean };
export function heureMail(e: Pick<Trie, 'pays' | 'ville' | 'lat' | 'lon' | 'lien' | 'heure_debut' | 'prochaine'>): HeureMail {
  if (!/^\d{1,2}:\d{2}/.test(e.heure_debut ?? '')) return {};
  const tz = fuseauDe(e);
  if (!tz) return { fuseau_inconnu: true };
  if (tz === 'Europe/Paris') return {};
  const d = versUtc(e.prochaine, e.heure_debut.slice(0, 5), tz);
  const heure = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
  const jour = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(d);
  // Même heure qu'à Paris (Londres en été n'est pas Paris, Berlin l'est) : rien à préciser.
  if (heure === e.heure_debut.slice(0, 5).padStart(5, '0') && jour === e.prochaine.slice(0, 10)) return {};
  return { heure_paris: heure, ...(jour !== e.prochaine.slice(0, 10) ? { jour_paris: jour } : {}) };
}
const avecHeure = <T extends Trie>(e: T): T & HeureMail => ({ ...e, ...heureMail(e) });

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
  // E10 (passe à l'aveugle C2, 15/12/2026) : « Strasbourg (4 h 40, cortèges de métiers) n'a rien à y faire » (Z2), Turin (Z4,
  // Z6). Les nouveautés venaient de toute la zone « proche » du site, trajet exceptionnel et visio lointaine compris. Le mail
  // ne garde que ce qui tient dans le trajet habituel ou se suit en ligne ; au-delà, seulement un choix « au cœur » du
  // classement (le site, lui, continue de tout montrer, marqué « Trajet exceptionnel »).
  const minutes = (e: Trie) => e.minutesMax ?? e.minutes;
  const aPortee = (e: Trie) => e.en_ligne || (minutes(e) != null && dansTrajet(minutes(e)!, profil.temps_max_min)) || (!!e.choix && !e.voisin);
  // E10 : « J'attendrais d'un mail du lundi d'abord ce qui se passe dans la semaine ou les quinze jours » (Z3). Ce qui a lieu
  // dans les 14 jours passe devant, dans le choix comme dans l'ordre du mail ; le reste suit par intérêt, puis par date.
  const quinzaine = jourPlus(jour, 14);
  const bientot = (e: Trie) => e.prochaine <= quinzaine;
  const nouveauxDe = (l: Trie[]) => l.filter(e => e.zone === 'proche' && aPortee(e) && !deja.has(e.id) && !estEcheance(e) && !e.avis && e.prochaine > jour)
    // F7 (C3, Z3) : « 4 sur 6 sont des séminaires LBMC sans titre » : à date proche égale, une séance qui dit son sujet passe
    // devant celle qui ne donne que la série et l'orateur (sansTitreExpose).
    .sort((a, b) => Number(bientot(b)) - Number(bientot(a)) || Number(sansTitreExpose(a)) - Number(sansTitreExpose(b)) || b.score - a.score);
  const pertinents = prendre(nouveauxDe(tous.filter(e => !e.voisin)), MAX_NOUVEAUX);
  const voisinsMail = pertinents.length ? prendre(nouveauxDe(tous.filter(e => e.voisin)), MAX_NOUVEAUX - pertinents.length) : [];
  const parDate = (a: Trie, b: Trie) => a.prochaine.localeCompare(b.prochaine);
  const choisis = [...pertinents.sort(parDate), ...voisinsMail.sort(parDate)];
  const principaux = [...choisis.filter(bientot), ...choisis.filter(e => !bientot(e))];
  const ailleurs = prendre(tous.filter(e => e.zone === 'ailleurs' && !deja.has(e.id)), profil.curiosite === 2 ? 3 : profil.curiosite === 1 ? 2 : 0);
  // LOG05 : un appel masqué d'office sur le site (appelMasque) ne part pas non plus dans le mail.
  // F11 (C3, Z4-10) : « l'appel AAEA du 13 janvier, au cœur de mes sujets, est absent » du mail : un appel lointain que le site
  // montre dans « À préparer » (appelLoinAuCoeur, l'appel ne demande aucun déplacement) y part aussi.
  const echeances = prendre(tous.filter(e => estEcheance(e) && !appelMasque(e) && (e.zone !== 'loin' || appelLoinAuCoeur(e)) && !deja.has(e.id))
    .sort((a, b) => Number(!!a.voisin) - Number(!!b.voisin) || (a.date_limite ?? '').localeCompare(b.date_limite ?? '')), 4);
  const part = !!(suivies.length || pertinents.length || echeances.some(e => !e.voisin) || ailleurs.length);
  return {
    part,
    rendezVous: [...gardes, ...suivies].map(avecHeure), nouveaux: [...principaux, ...ailleurs].map(avecHeure), aPreparer: echeances,
    ids: [...suivies, ...principaux, ...echeances, ...ailleurs].map(e => e.id),
  };
}

/** Ligne « complète ton profil » : laboratoire, poste ou départ manquant, et encart pas refermé ni rempli. */
export const profilIncomplet = (profil: Profil) => !profil.labos?.length || !profil.postes?.length || !profil.depart_libelle;

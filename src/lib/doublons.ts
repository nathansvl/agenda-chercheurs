// E13 (passe à l'aveugle C2, 21/12/2026) : un même événement sous deux fiches (« Penser le maritime | 5 » avec et sans
// sous-titre, un appel reçu par Calenda et par Fabula, par H-Net et par la liste H-Announce, une séance de cinéma sous deux
// identifiants). L'import ne compare que les titres égaux ou les événements datés du même jour ; les appels de deux sources
// et les titres préfixés (« CfP: », « H-Announce: », « [Announcement] ») passaient. Ici, une seule règle sur toute la base à
// venir (collecte/doublons.ts), qui sert à chaque vue (agenda, mail, recherche, calendrier) puisque la fiche en trop est
// masquée en base.
//
// Deux fiches sont le même événement quand :
//  - appel : même date limite, et titre proche (préfixes retirés) ou même adresse ; villes compatibles si les deux sont dites ;
//  - autre : même jour de début, même endroit (même ville, ou l'une en ligne ou sans ville), heures compatibles (une heure
//    d'écart au plus, ou l'une inconnue), et titre proche ou même adresse avec le même titre.
// Jamais deux séances d'un même séminaire : elles n'ont pas le même jour (le regroupement des séances reste dans tri.ts).
// Jamais deux œuvres (un même film dans deux salles) : il faut alors la même adresse, ou le même lieu à la même heure.
import { titresProches, villesCompatibles, heuresCompatibles, motsTitre } from './nettoyage';

export type Candidat = {
  id: string; titre: string; type: string; source: string; lien: string; date_debut: string; date_limite: string | null;
  ville: string; lieu: string; heure_debut: string; en_ligne: boolean; oeuvre?: string | null;
  texte?: number; resume?: number; ajoute_le?: string;
  /** F9 (passe C3, 24/12/2026) : point du lieu, pour deux villes voisines (Nancy et Vandœuvre-lès-Nancy). */
  lat?: number | null; lon?: number | null;
};

const appel = (e: Candidat) => e.type === 'appel' || e.type === 'financement';
// Échéance d'un appel : sa date limite, sinon sa date (ical-europe et quelques listes y rangent l'échéance d'un « CfP »).
const echeance = (e: Candidat) => e.date_limite || e.date_debut || '';
/** Adresse sans protocole, www, paramètres ni barre finale ; les pages d'accueil d'un portail ne comptent pas. */
export function adresseCanonique(u: string): string {
  const x = String(u || '').trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\/index\.(html?|php)$/, '');
  return x.includes('/') ? x : '';
}
/** Titre sans les préfixes des listes et des agrégateurs (« H-Announce: », « CfP – », « Appel à communications : »). */
export function titreNu(t: string): string {
  return String(t ?? '')
    .replace(/^\s*h-[\w-]+\s*:\s*/i, '')
    .replace(/^\s*(?:appel\s+[àa]\s+(?:communications?|contributions?|propositions?|articles?|candidatures?|textes?|participation)|call\s+for\s+(?:papers|proposals|abstracts|contributions|participants|panels|applications)|cfp|cfa|ausschreibung|convocatoria|invito\s+a\s+presentare)\s*[:\-–—]\s*/i, '')
    .replace(/\s*\[(?:announcement|cfp|event|conference)\]\s*$/i, '')
    .replace(/\s*\|\s*open-access\b.*$/i, '')
    .trim();
}
const lieuMots = (s: string) => new Set(motsTitre(s));
function memesLieux(a: Candidat, b: Candidat) {
  const x = lieuMots(a.lieu), y = lieuMots(b.lieu);
  if (!x.size || !y.size) return false;
  let n = 0; for (const m of x) if (y.has(m)) n++;
  return n >= Math.min(2, Math.min(x.size, y.size));
}

// F9 (passe C3, 24/12/2026, Z7) : le colloquium du Loria avec Emily M. Bender deux fois, à Nancy et à Vandœuvre-lès-Nancy
// (même page, même heure) : deux communes voisines ne sont pas deux endroits. Points connus à 15 km au plus : même endroit.
const VOISINES_KM = 15;
function pointsVoisins(a: Candidat, b: Candidat) {
  if (a.lat == null || b.lat == null || a.lon == null || b.lon == null) return false;
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h)) <= VOISINES_KM;
}
const minutes = (h: string) => { const m = /^(\d{1,2})[:h](\d{2})?/.exec(String(h ?? '').trim()); return m ? +m[1] * 60 + +(m[2] ?? 0) : null; };

function recouvrement(a: string, b: string) {
  const x = new Set(motsTitre(a)), y = new Set(motsTitre(b));
  if (!x.size || !y.size) return 0;
  let n = 0; for (const m of x) if (y.has(m)) n++;
  return n / Math.min(x.size, y.size) * (Math.min(x.size, y.size) >= 2 ? 1 : 0);
}

/** Les deux fiches désignent-elles le même événement ? */
export function memeEvenement(a: Candidat, b: Candidat): boolean {
  if (a.id === b.id || appel(a) !== appel(b)) return false;
  const ca = adresseCanonique(a.lien), cb = adresseCanonique(b.lien);
  const memeAdresse = !!ca && ca === cb;
  const ta = titreNu(a.titre), tb = titreNu(b.titre);
  const proches = titresProches(ta, tb);
  if (appel(a)) {
    if (!echeance(a) || echeance(a) !== echeance(b)) return false;
    if (a.ville && b.ville && !villesCompatibles(a.ville, b.ville)) return false;
    // Une même page peut annoncer plusieurs appels (page d'une association, d'une liste) : la même adresse ne suffit qu'avec
    // des titres qui se recouvrent au moins de moitié.
    return proches || (memeAdresse && recouvrement(ta, tb) >= 0.5);
  }
  if (a.date_debut !== b.date_debut) return false;
  // F9 (Z1) : « Pour un statut juridique des déplacés environnementaux et climatiques » le 8 janvier à 14 h 30, une fois à
  // Saint-Étienne avec l'adresse (CERCRID), une fois à Lyon sans adresse (ville par défaut de l'agenda de la MSH). Une fiche
  // sans lieu écrit ne dit pas où : à la même heure exacte et sous le même titre (5 mots porteurs au moins), c'est le même
  // événement que la fiche qui donne l'adresse.
  const sansLieu = (x: Candidat) => !String(x.lieu ?? '').trim();
  const memeHeure = minutes(a.heure_debut) != null && minutes(a.heure_debut) === minutes(b.heure_debut);
  const villeIncertaine = sansLieu(a) !== sansLieu(b) && memeHeure && proches && Math.min(motsTitre(ta).length, motsTitre(tb).length) >= 5;
  if (!(a.en_ligne || b.en_ligne || villesCompatibles(a.ville, b.ville) || pointsVoisins(a, b) || villeIncertaine)) return false;
  if (!heuresCompatibles(a.heure_debut, b.heure_debut)) return false;
  // Œuvres (062) : un même film peut passer le même jour dans deux salles de la même ville.
  if (a.oeuvre || b.oeuvre || a.source.startsWith('culture') || b.source.startsWith('culture')) {
    const memeHeure = !!a.heure_debut && a.heure_debut === b.heure_debut;
    return proches && (memeAdresse || (memesLieux(a, b) && (memeHeure || !a.heure_debut || !b.heure_debut)));
  }
  return proches || (memeAdresse && titresProches(a.titre, b.titre));
}

// Fiche gardée : celle qui en dit le plus (lieu, heure, texte de la source), puis la source la plus sûre, puis la plus ancienne.
const RANG_SOURCE: Record<string, number> = { calenda: 3, sciencesconf: 3, hsozkult: 3, fabula: 3, 'univ-droit': 3, theses: 3, hnet: 2, 'ical-europe': 2, 'agendas-france': 2, 'labos-rnsr': 2, 'agenda-surveille': 2, localist: 2, researchseminars: 2, 'academie-medecine': 2, echosciences: 2, 'recherche-web': 1, 'recherche-themes': 1, 'listes-diffusion': 0 };
export function valeur(e: Candidat): number {
  // F9 (passe C3) : un lieu écrit (salle, adresse) passe devant une ville seule, qui peut n'être que celle de l'agenda.
  return (e.lieu || e.ville || e.en_ligne ? 2 : 0) + (String(e.lieu ?? '').trim() ? 1 : 0) + (e.heure_debut ? 1 : 0) + ((e.texte ?? 0) > 0 ? 2 : 0) + Math.min(1, (e.resume ?? 0) / 1000)
    + 0.5 * (RANG_SOURCE[e.source] ?? (e.source.startsWith('culture') ? 2 : 1)) + (titreNu(e.titre) === e.titre.trim() ? 1 : 0)
    // Le titre le plus complet (« Penser le maritime | 5 : Les rites de mort… » plutôt que « Penser le maritime | 5 »).
    + 2 * Math.min(1, motsTitre(titreNu(e.titre)).length / 10);
}

/** Familles de doublons : pour chaque fiche en trop, l'identifiant de la fiche gardée.
 *  Un titre chapeau (« Rural History 2027 (EURHO, Koper) ») ressemble à plusieurs fiches qui ne se ressemblent pas entre
 *  elles (les panels d'un même congrès) : il n'est fusionné avec aucune. Et une famille ne s'agrandit que d'une fiche qui
 *  ressemble à toutes ses fiches (jamais de chaîne A~B, B~C qui fondrait A et C). */
export function trouverDoublons(liste: Candidat[]): Map<string, string> {
  const parCle = new Map<string, Candidat[]>();
  for (const e of liste) {
    const k = appel(e) ? (echeance(e) ? 'a' + echeance(e) : '') : 'e' + e.date_debut;
    if (!k) continue;
    const l = parCle.get(k); if (l) l.push(e); else parCle.set(k, [e]);
  }
  const res = new Map<string, string>();
  for (const l of parCle.values()) {
    if (l.length < 2) continue;
    const voisins = new Map<number, Set<number>>();
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) if (memeEvenement(l[i], l[j])) {
      (voisins.get(i) ?? voisins.set(i, new Set()).get(i)!).add(j);
      (voisins.get(j) ?? voisins.set(j, new Set()).get(j)!).add(i);
    }
    if (!voisins.size) continue;
    const lie = (i: number, j: number) => voisins.get(i)?.has(j) ?? false;
    const chapeau = new Set<number>();
    for (const [i, v] of voisins) { const vs = [...v]; if (vs.some((a, x) => vs.slice(x + 1).some(b => !lie(a, b)))) chapeau.add(i); }
    const pris = new Set<number>();
    // Les fiches les plus riches d'abord : chacune ouvre sa famille et y prend ses voisins compatibles entre eux.
    const ordre = [...voisins.keys()].filter(i => !chapeau.has(i)).sort((a, b) => valeur(l[b]) - valeur(l[a]) || String(l[a].ajoute_le ?? '').localeCompare(String(l[b].ajoute_le ?? '')) || l[a].id.localeCompare(l[b].id));
    for (const i of ordre) {
      if (pris.has(i)) continue;
      pris.add(i);
      const famille = [i];
      for (const j of ordre) if (!pris.has(j) && famille.every(k => lie(k, j))) { famille.push(j); pris.add(j); res.set(l[j].id, l[i].id); }
    }
  }
  return res;
}

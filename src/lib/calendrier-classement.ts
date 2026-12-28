// Calendrier du lot de classement (28/12/2026, choix de Nathan : P1 en lot une semaine sur deux, environ 13 $ par mois).
// cadrage/k16-classement/mesure-et-ordre.md, section P1.
//
// P1 éteint (CLASSEMENT_NOTATION absent ou autre que « on ») : rien ne change, un lot de l'ancien classement (20 choix) part
// dès que le précédent a plus de 6,5 jours, à n'importe quelle heure.
//
// P1 allumé : le lot (Opus note les 600 candidats de chaque profil) part le dimanche à partir de 14 h (heure de Paris), avant
// un « lundi P1 », pour être relevé avant le mail de 7 h ; la tâche classement passe toutes les heures (Vercel Cron) et un lot
// met environ une heure (relevés du 02 au 22/12). Fenêtre : du dimanche 14 h au lundi 5 h, un seul lot par fenêtre.
// Les lundis P1 tombent tous les 14 jours à partir du 4 janvier 2027 (premier lot le dimanche 3 janvier 2027, après le
// 1er janvier : il reste environ 20 $ de crédit jusque-là). Les autres semaines, aucun lot : les notes P1 de la semaine
// précédente restent en place (le classement n'a pas de date de péremption, seulement l'empreinte du profil), sans rien
// payer ; les événements arrivés depuis sont rangés par les règles (A2), comme aujourd'hui entre deux lots. Un profil
// modifié est reclassé tout de suite par l'appel direct, avec l'ancienne méthode (0,46 $).
// Rattrapage : si aucun lot n'est parti depuis 15 jours (fenêtre manquée, tâche en panne), le lot part au passage suivant.

export const P1_PREMIER_LUNDI = '2027-01-04';
const JOUR = 86_400_000;
const FENETRE_DEBUT_H = 14;   // dimanche, heure de Paris
const FENETRE_FIN_H = 5;      // lundi, heure de Paris
const RATTRAPAGE_JOURS = 15;
const ANCIEN_INTERVALLE_JOURS = 6.5;

/** Date (AAAA-MM-JJ), jour de la semaine (0 = dimanche) et heure décimale à Paris. */
export function aParis(t: Date) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
  const p = Object.fromEntries(f.formatToParts(t).map(x => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  return { date, jour: new Date(`${date}T00:00:00Z`).getUTCDay(), heure: Number(p.hour) + Number(p.minute) / 60 };
}
const plusJours = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * JOUR).toISOString().slice(0, 10);
/** Un lundi P1 : le 4 janvier 2027, puis tous les 14 jours. */
export const estLundiP1 = (date: string) => {
  const d = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${P1_PREMIER_LUNDI}T00:00:00Z`)) / JOUR);
  return d >= 0 && d % 14 === 0 && new Date(`${date}T00:00:00Z`).getUTCDay() === 1;
};
/** Prochain lundi P1 à partir de cette date (comprise). */
export function prochainLundiP1(date: string) {
  let d = date < P1_PREMIER_LUNDI ? P1_PREMIER_LUNDI : date;
  for (let i = 0; i < 14 && !estLundiP1(d); i++) d = plusJours(d, 1);
  return d;
}

export type LotDu = { du: boolean; p1: boolean; motif: string };
/** Le lot de la semaine doit-il partir à ce passage, et avec quelle méthode ? */
export function lotDeLaSemaine(maintenant: Date, dernierLot: Date | null, notation: boolean, forcer = false): LotDu {
  const age = dernierLot ? (maintenant.getTime() - dernierLot.getTime()) / JOUR : Infinity;
  if (!notation) {
    const du = forcer || age > ANCIEN_INTERVALLE_JOURS;
    return { du, p1: false, motif: du ? 'lot hebdomadaire (ancien classement)' : 'lot de la semaine déjà parti' };
  }
  if (forcer) return { du: true, p1: true, motif: 'lot P1 forcé' };
  const { date, jour, heure } = aParis(maintenant);
  // Heures écoulées depuis le début de la fenêtre (dimanche 14 h), si l'on est dedans.
  let depuis: number | null = null, lundi = '';
  if (jour === 0 && heure >= FENETRE_DEBUT_H) { depuis = heure - FENETRE_DEBUT_H; lundi = plusJours(date, 1); }
  else if (jour === 1 && heure < FENETRE_FIN_H) { depuis = 24 - FENETRE_DEBUT_H + heure; lundi = date; }
  if (depuis != null && estLundiP1(lundi)) {
    const dejaParti = dernierLot != null && maintenant.getTime() - dernierLot.getTime() < depuis * 3_600_000;
    return dejaParti ? { du: false, p1: true, motif: `lot P1 du ${lundi} déjà parti` } : { du: true, p1: true, motif: `lot P1 pour le mail du lundi ${lundi}` };
  }
  // Rattrapage, jamais avant la première fenêtre P1 (dimanche 3 janvier 2027, 14 h).
  const premiere = Date.parse(`${plusJours(P1_PREMIER_LUNDI, -1)}T${String(FENETRE_DEBUT_H).padStart(2, '0')}:00:00+01:00`);
  if (maintenant.getTime() >= premiere && age > RATTRAPAGE_JOURS) return { du: true, p1: true, motif: `rattrapage : aucun lot depuis ${Math.floor(age)} jours` };
  return { du: false, p1: true, motif: `prochain lot P1 le dimanche ${plusJours(prochainLundiP1(plusJours(date, jour === 1 ? 1 : 0)), -1)} à partir de 14 h` };
}

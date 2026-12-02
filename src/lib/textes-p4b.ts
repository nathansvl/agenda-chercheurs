// Textes de la passe 4 (02/12/2026) lus par public/profil.js, ajoutés à l'objet T des formulaires du profil (réglages et
// accueil pas à pas) : P4-07 (texte qui n'est pas un nom), P4-10 (personne suivie à 0, jour du mail), P4-17 (échec calme),
// P4-23 (langue enregistrée seule), P4-05 (total à venir en précision).
import type { Profil } from './profil';
type T = (cle: string, vars?: Record<string, string | number>) => string;

export const textesP4b = (t: T, langue: string, p: Pick<Profil, 'jour_mail' | 'recevoir_mail'> | null) => ({
  auto_echec: t('p4b.auto_echec'),
  pas_un_nom: t('p4b.pas_un_nom'), vers_sujets: t('p4b.vers_sujets'), sujet_ajoute: t('p4b.sujet_ajoute'),
  veille_1: t('p4b.veille_1'), veille_n: t('p4b.veille_n'), veille_1_sans_mail: t('p4b.veille_1_sans_mail'), veille_n_sans_mail: t('p4b.veille_n_sans_mail'),
  // Jour du mail de la semaine (lundi par défaut) ; vide si la personne ne reçoit pas de mail.
  jour_mail: p?.recevoir_mail === false ? '' : new Intl.DateTimeFormat(langue, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, p?.jour_mail || 1))),
  langue_rechargement: t('p4b.langue_rechargement'),
  nom_avenir_tout: t('p4b.nom_avenir_tout'),
  // P5-04 (passe 5) : interventions à venir toutes au-delà du trajet ; dernière intervention connue d'une personne à 0.
  nom_hors_trajet: t('p5.nom_hors_trajet'), nom_derniere: t('p5.nom_derniere'),
  // P6-06 (passe 6) : texte tapé resté dans le champ sans être ajouté ; propositions en route.
  pas_ajoute: t('p6.pas_ajoute'), cherche: t('p6.cherche'),
});

/** P4-10 : la même phrase, rendue par le serveur (sans JavaScript). */
export const phraseVeille = (t: T, langue: string, p: Pick<Profil, 'jour_mail' | 'recevoir_mail'> | null, n = 1) => {
  const x = textesP4b(t, langue, p);
  return x.jour_mail ? t(n === 1 ? 'p4b.veille_1' : 'p4b.veille_n', { jour: x.jour_mail }) : t(n === 1 ? 'p4b.veille_1_sans_mail' : 'p4b.veille_n_sans_mail');
};

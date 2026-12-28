// Textes lus par public/profil.js (étiquettes, compteurs, commune retenue), partagés par les réglages et l'accueil pas à pas.
import { domainesLarges, statutSource } from './discipline-large';
type T = (cle: string, vars?: Record<string, string | number>) => string;

export const textesProfil = (t: T, sujets: boolean) => ({
  liste: t('compte.liste'), loin: t('compte.loin'), masques: t('compte.masques'), zero: t('compte.zero'), zero_brouillon: t('compte.zero_brouillon'),
  voisins: t('compte.voisins'), voisins_aucun: t('compte.voisins_aucun'), ajouter: t('etiq_saisie.ajouter'), retirer: t('etiq_saisie.retirer'),
  ajoute: t('etiq_saisie.ajoute'), retire: t('etiq_saisie.retire'), deja: t('etiq_saisie.deja'), vide: t('etiq_saisie.liste_vide'),
  nom_avenir: t('compte.nom_avenir'), nom_passe: t('compte.nom_passe'), nom_inconnu: t('compte.nom_inconnu'), nom_vague: t('profil.nom_vague'),
  calcul: t('compte.calcul'), non_enregistre: t('profil.non_enregistre'), enregistrement: t(sujets ? 'profil.enregistrement_sujets' : 'profil.enregistrement'),
  lieu_retenu: t('profil.lieu_retenu'), lieu_introuvable: t('profil.depart_introuvable'), lieu_cherche: t('profil.lieu_cherche'),
  ajouter_voisin: t('vide.ajouter_sujet'), noms_connus: t('compte.noms_connus'), noms_annuaires: t('compte.noms_annuaires'), nom_travaux: t('compte.nom_travaux'), nom_travail_1: t('compte.nom_travail_1'),
  suivre_libre: t('etiq_saisie.suivre_libre'), nom_libre: t('compte.nom_libre'), dans_agenda: t('etiq_saisie.dans_agenda'), zero_court: t('compte.zero_court'), deux_points: t('ponct.deux_points'),
  masques_court: t('compte.masques_court'), masques_aide: t('compte.masques_aide'), tel_quel: t('etiq_saisie.tel_quel'),
  // K11 (28/12/2026) : un mot à plusieurs sens les propose avant d'être gardé (public/profil.js, sensDe).
  sens_titre: t('i28.sens_titre'), sens_seul: t('i28.sens_seul'),
  lieu_choix: t('profil.lieu_choix'), lieu_a_choisir: t('profil.lieu_a_choisir'),
  // C1 et C2 (11/12/2026) : suggestions de sujets avec leur provenance.
  inspi_conseil: t('inspi.conseil'), inspi_titre: t('inspi.titre'), inspi_plusieurs: t('inspi.plusieurs'), inspi_souvent: t('inspi.souvent'),
  inspi_sens: t('inspi.sens'), inspi_large: t('inspi.large'), inspi_precis: t('inspi.precis'), inspi_pont: t('inspi.pont'), inspi_partage: t('inspi.partage'),
  inspi_vers: t('inspi.vers'), inspi_ajouter: t('inspi.ajouter'),
  auto_en_cours: t('profil.auto_en_cours'), auto_ok: t('profil.auto_ok'), auto_echec: t('profil.auto_echec'), depart_requis: t('profil.depart_requis'), nom_cite: t('compte.nom_cite'),
  // 15/12/2026 : domaine repris comme sujet quand les sujets sont vides (src/lib/discipline-large.ts, public/profil.js).
  ...(sujets ? { dom_pourquoi: t('dom.pourquoi'), dom_large: t('dom.large'), dom_reprendre: t('dom.reprendre'), dom_ajouter: t('dom.ajouter'), dom_marque: t('i28.dom_marque'), dom_liste: t('i28.dom_liste'), dom_deplacer: t('i28.dom_deplacer'), dom_larges: domainesLarges(), dom_statut: statutSource } : {}),
});

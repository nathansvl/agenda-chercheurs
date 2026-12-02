// P4-07 (passe 4, 02/12/2026) : « Suivre pigeons », « Suivre Environmental Protection Agency », « Suivre laboratoire LARHRA »,
// et des annuaires qui proposaient comme personnes des titres de recensions (« Recensión de Dominique MÉDA, Université
// Paris Dauphine-PSL »), des listes d'auteurs (« Isabelle Ferreras, Julie Battilana, Dominique Méda ») ou des laboratoires
// (« Philippe Martin Comptrasec »). Cause : tout texte devenait un nom à suivre, sans contrôle de forme.
// Un nom de personne plausible : 2 à 4 mots (particules en plus), sans virgule ni chiffre, sans mot d'institution ou de
// publication, sans sigle final. Même règle dans le navigateur (public/profil.js, estNomPersonne).
import { normaliser } from './tri';

// Mots qui désignent une institution, une publication ou un genre de texte, jamais une personne (normalisés, cinq langues).
export const MOTS_NON_PERSONNE = new Set([
  'recension', 'recensions', 'review', 'reviews', 'rezension', 'resena', 'recensione', 'compte', 'rendu', 'comptes', 'rendus',
  'laboratoire', 'laboratoires', 'laboratory', 'lab', 'labo', 'societe', 'society', 'gesellschaft', 'sociedad', 'societa',
  'association', 'associations', 'asociacion', 'associazione', 'verein', 'universite', 'university', 'universidad', 'universita',
  'universitat', 'institut', 'institute', 'instituto', 'istituto', 'centre', 'center', 'centro', 'zentrum', 'agence', 'agences',
  'agency', 'agencies', 'agencia', 'agenzia', 'umr', 'cnrs', 'ehess', 'inserm', 'inrae', 'ecole', 'school', 'escuela', 'scuola',
  'fondation', 'foundation', 'fundacion', 'fondazione', 'stiftung', 'groupe', 'group', 'equipe', 'team', 'departement',
  'department', 'faculte', 'faculty', 'facultad', 'maison', 'musee', 'museum', 'museo', 'bibliotheque', 'library', 'revue',
  'journal', 'editions', 'press', 'presses', 'comite', 'committee', 'conseil', 'council', 'ministere', 'ministry', 'commission',
  'reseau', 'network', 'programme', 'program', 'projet', 'project', 'seminaire', 'seminar', 'colloque', 'conference',
  'protection', 'environmental', 'environnement', 'legislation', 'comparee', 'comparative', 'avec', 'with', 'pour', 'for', 'sur', 'dans', 'and', 'the', 'of', 'et', 'les', 'aux', 'au', 'une', 'un',
  // Laboratoires dont le nom s'écrit parfois comme un mot ordinaire.
  'comptrasec', 'larhra', 'cresppa', 'irhis', 'ihrim', 'cercrid', 'triangle', 'afs',
]);
// Particules d'un nom de famille : permises en minuscules, non comptées dans les 2 à 4 mots.
const PARTICULES = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'van', 'von', 'der', 'den', 'da', 'di', 'del', 'della', 'dos', 'das',
  'ben', 'bin', 'ibn', 'al', 'el', 'ter', 'ten', 'y', 'zu']);

/** Vrai si le texte a la forme d'un nom de personne. `strict` (réponses des annuaires) exige en plus la majuscule initiale
 *  de chaque mot qui n'est pas une particule ; un texte tapé, lui, peut être tout en minuscules (« albane geslin »). */
export function estNomPersonne(texte: string, o: { strict?: boolean } = {}): boolean {
  const brut = String(texte ?? '').trim().replace(/\s+/g, ' ');
  if (!brut || brut.length > 60) return false;
  if (/[,;:()\[\]/@&+|"«»“”0-9]/.test(brut)) return false;
  // Seuls lettres, espaces, traits d'union, apostrophes et points (initiales « C. Pelluchon »).
  if (!/^[\p{L}\s.'’-]+$/u.test(brut)) return false;
  const mots = brut.split(' ');
  const porteurs = mots.filter(m => !PARTICULES.has(normaliser(m)));
  if (porteurs.length < 2 || porteurs.length > 4) return false;
  if (mots.some(m => MOTS_NON_PERSONNE.has(normaliser(m)))) return false;
  // Une initiale (« C. ») ne peut pas être le dernier mot : c'est le nom de famille qui vient en dernier.
  const dernier = porteurs[porteurs.length - 1];
  if (/^\p{L}\.?$/u.test(dernier)) return false;
  // Sigle final (« Philippe Martin COMPTRASEC ») : tout en capitales, 3 lettres ou plus, après deux mots au moins.
  // « Dominique MÉDA » (nom en capitales des annuaires) reste un nom.
  const sigle = (m: string) => m.length >= 3 && m === m.toLocaleUpperCase('fr') && /\p{Lu}/u.test(m);
  if (porteurs.length >= 3 && sigle(dernier)) return false;
  // Un mot tout en capitales sans voyelle est un sigle, où qu'il soit (« LRDH »).
  if (porteurs.some(m => sigle(m) && !/[AEIOUYÀÂÄÉÈÊËÎÏÔÖÙÛÜ]/u.test(m))) return false;
  if (o.strict && porteurs.some(m => !/^\p{Lu}/u.test(m))) return false;
  return true;
}

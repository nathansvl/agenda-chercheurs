// Domaine repris comme sujet (15/12/2026, src/lib/discipline-large.ts) : un domaine d'un seul mot générique, ou rangé au
// niveau d'un champ entier, est « trop large » (proposé sans être coché) ; un domaine précis ou inconnu de la table est
// repris d'office. Aucune base, aucun réseau. Usage : npx tsx tests/discipline-large.test.ts
import { domaineLarge, domainesLarges, normaliserDomaine, sansStatut } from '../src/lib/discipline-large';
import { textesProfil } from '../src/lib/textes-profil';
import { traduire, LANGUES } from '../src/i18n';

let echecs = 0;
const ok = (cond: boolean, nom: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + nom); };

for (const d of ['Droit', 'Histoire', 'Sociologie', 'Law', 'History', 'Geschichte', 'Philosophie', 'Économie', 'Sciences humaines et sociales'])
  ok(domaineLarge(d), `large : ${d}`);
for (const d of ['Economic history', 'Droit public', 'Histoire contemporaine', 'Sociologie du travail', 'Égyptologie', 'droit de l\'environnement', 'Études animales', ''])
  ok(!domaineLarge(d), `précis : ${d || '(vide)'}`);
ok(normaliserDomaine('  Économie ') === 'economie', 'normalisation sans accents ni espaces');
// La normalisation du navigateur (public/profil.js, norm) doit donner les mêmes clés que la liste envoyée.
const normNavigateur = (s: string) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
ok(domainesLarges().every(k => normNavigateur(k) === k), 'liste déjà au format du navigateur');
ok(domainesLarges().length > 100 && domainesLarges().length < 400, `taille de la liste (${domainesLarges().length})`);
// Textes dans les 5 langues, sans clé brute.
for (const l of LANGUES) {
  const T = textesProfil(traduire(l), true) as Record<string, unknown>;
  ok(['dom_pourquoi', 'dom_large', 'dom_reprendre', 'dom_ajouter'].every(k => typeof T[k] === 'string' && !(T[k] as string).startsWith('dom.')), `textes ${l}`);
  ok(String(T.dom_large).includes('{x}') && String(T.dom_ajouter).includes('{x}'), `variable {x} ${l}`);
}
ok(!('dom_larges' in textesProfil(traduire('fr'), false)), 'liste absente hors écran des sujets');

// Statut tapé dans le domaine (18/12/2026) : retiré avant toute reprise en sujet.
for (const [d, att] of [['Doctorante en droit', 'droit'], ['Doctorante', ''], ['doctorant·e en histoire', 'histoire'], ['MCF', ''],
  ['Maître de conférences en sociologie', 'sociologie'], ['PhD student in economic history', 'economic history'], ['Post-doc, géographie', 'géographie'],
  ['Doctorante contractuelle en droit public', 'droit public'], ['ATER', ''], ['Enseignante-chercheuse en sciences de l\'éducation', 'sciences de l\'éducation'],
  ['Droit public', 'Droit public'], ['Economic history', 'Economic history'], ['Études animales', 'Études animales'], ['Ateliers d\'écriture', 'Ateliers d\'écriture'],
  ['Masterclass', 'Masterclass'], ['Histoire des étudiants', 'Histoire des étudiants'], ['Professeur d\'histoire', 'histoire']] as const)
  ok(sansStatut(d) === att, `sans statut : « ${d} » → « ${att} » (obtenu « ${sansStatut(d)} »)`);
const T0 = textesProfil(traduire('fr'), true) as Record<string, unknown>;
ok(typeof T0.dom_statut === 'string' && new RegExp(T0.dom_statut as string, 'iu').test('Doctorante en droit'), 'motif envoyé au navigateur');

console.log(echecs ? `${echecs} échec(s)` : 'tout est bon');
process.exit(echecs ? 1 : 0);

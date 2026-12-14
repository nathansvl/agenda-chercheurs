// 14/12/2026 : mention « formation continue » lue dans le texte recopié de la source (faits seulement).
//   node tests/formation-continue.test.mjs
import { mentionFormationContinue as m } from '../collecte/formation-continue.mjs';
const oui = ['Colloque validé au titre de la formation continue des avocats.', 'Journée homologuée pour la formation continue.',
  'Cette conférence est éligible à la formation continue (6 h).', '6 heures validées au titre de la formation continue',
  'Donne droit à 7 h de formation continue.', 'Séminaire ouvert à la formation continue des magistrats'];
const non = ["Professionnels hors formation continue : 150 € TTC", "Service de formation continue de l'université",
  'Professionnels en formation continue : 200 €', "Cette journée n'est pas validée au titre de la formation continue.", 'Formation continue', ''];
let echecs = 0;
for (const t of oui) if (!m(t)) { echecs++; console.log('ÉCHEC (attendu oui) ' + t); }
for (const t of non) if (m(t)) { echecs++; console.log('ÉCHEC (attendu non) ' + t); }
console.log(echecs ? `${echecs} échec(s)` : `ok : ${oui.length + non.length} cas`);
process.exit(echecs ? 1 : 0);

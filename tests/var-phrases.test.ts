// Contrôle des phrases rédigées par un modèle pour les sorties du Var (10/12/2026, collecte/var-phrases.ts) : chaque nom
// propre, nombre et mot rare doit être dans la page, aucun qualificatif promotionnel, une seule phrase de 160 signes au plus.
// Lancer : npx tsx tests/var-phrases.test.ts
import { controler, lireReponse } from '../collecte/var-phrases';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };

const page = `Tiwayo et Betsy Rose
Tiwayo sort de l’ombre avec Outsider, un album puissant et habité, produit par Adrián Quesada cofondateur de Black Pumas.
Surnommé « The Young Old », le chanteur et compositeur parisien signe un retour à la croisée de la soul et du blues.
Née au Texas, Betsy Rose propose un répertoire entre smooth soul et neo soul. Concert à 20h30, 12 à 16 €.`;

const bon = controler('Concert soul et blues de Tiwayo, qui présente son album Outsider, avec Betsy Rose en première partie de neo soul.', page);
ok(!bon.ok, `« première partie » n'est pas dans la page : refusée (${bon.motif})`);
const bon2 = controler('Concert de Tiwayo, chanteur parisien entre soul et blues, qui présente son album Outsider, avec Betsy Rose et sa neo soul.', page);
ok(bon2.ok, `phrase fidèle acceptée (${bon2.motif})`);
ok(controler('Concert de Tiwayo à 21h, entre soul et blues.', page).motif.startsWith('nombre'), 'heure inventée (21) : refusée');
ok(controler('Concert de Tiwayo, entre soul et blues, avec Ray Charles en invité.', page).motif.startsWith('nom propre'), 'nom propre inventé : refusée');
ok(controler('Un concert magnifique de Tiwayo entre soul et blues.', page).motif.startsWith('qualificatif'), 'qualificatif promotionnel : refusée');
ok(controler('Un concert puissant de Tiwayo entre soul et blues.', page).motif.startsWith('qualificatif'), 'qualificatif de la page (puissant) : refusé quand même');
ok(controler('Concert de Tiwayo entre soul et blues !', page).ok === false, 'point d\'exclamation : refusée');
ok(controler('Concert de Tiwayo entre soul et blues. Betsy Rose ouvre la soirée.', page).ok === false, 'deux phrases : refusée');
ok(controler('Concert de Tiwayo entre soul et blues, en plein air sur la plage.', page).motif.startsWith('mot absent'), 'fait inventé (plein air, plage) : refusée');
ok(controler('', page).ok === false, 'réponse vide : rien');
ok(controler('x'.repeat(170), page).ok === false, 'trop longue : refusée');
const sansPoint = controler('Concert de Tiwayo, chanteur parisien entre soul et blues', page);
ok(sansPoint.ok && sansPoint.phrase.endsWith('.'), 'point final ajouté');
ok(controler('Concert de Tiwayo, chanteur parisien entre soul et blues, pour enfants.', page).ok === false, 'public inventé (enfants) : refusée');

const r = lireReponse('voici : {"p":[{"i":"1","t":"Une phrase."},{"i":"2","t":""}]}');
ok(r.get('1') === 'Une phrase.' && r.get('2') === '', 'réponse JSON lue');

console.log(`\n${echecs} écart(s)`);
process.exit(echecs ? 1 : 0);

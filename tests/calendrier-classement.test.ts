// Calendrier du lot de classement (28/12/2026) : P1 une semaine sur deux, le dimanche à partir de 14 h (Paris) avant un lundi
// P1 (4 janvier 2027 puis tous les 14 jours), jamais avant le 1er janvier 2027 ; ancien lot hebdomadaire si P1 est éteint.
// Base Neon tenue éveillée le lundi jusqu'à 20 h (collecte/neon-eveil.mjs). Sans base ni API.
// Usage : npx tsx tests/calendrier-classement.test.ts
import './fixtures/espace-chercheurs.mjs';  // espace nommé (28/12/2026)
import { lotDeLaSemaine, estLundiP1, prochainLundiP1 } from '../src/lib/calendrier-classement';
// @ts-ignore : module JavaScript de la collecte
import { minutesAEveiller } from '../collecte/neon-eveil.mjs';
let ok = 0, ko = 0;
const v = (c: boolean, m: string) => { if (c) { ok++; console.log('OK', m); } else { ko++; console.log('ÉCHEC', m); } };
const T = (s: string) => new Date(s);

v(estLundiP1('2027-01-04') && estLundiP1('2027-01-18') && estLundiP1('2027-02-01'), 'lundis P1 : 4 et 18 janvier, 1er février 2027');
v(!estLundiP1('2027-01-11') && !estLundiP1('2026-12-21') && !estLundiP1('2027-01-05'), 'pas P1 : 11 janvier, 21 décembre, un mardi');
v(prochainLundiP1('2026-12-28') === '2027-01-04' && prochainLundiP1('2027-01-05') === '2027-01-18', 'prochain lundi P1');
v(estLundiP1('2027-03-29') && estLundiP1('2027-11-08') && !estLundiP1('2027-11-01'), 'changements d\'heure sans décalage (29 mars, 8 novembre 2027)');

// P1 éteint : le comportement d'avant (lot dès 6,5 jours), à toute heure.
const lot22 = T('2026-12-22T08:31:50Z');
v(!lotDeLaSemaine(T('2026-12-28T20:00:00Z'), lot22, false).du, 'éteint : 6,5 jours non passés le 28/12 au soir');
v(lotDeLaSemaine(T('2026-12-29T09:00:00Z'), lot22, false).du && !lotDeLaSemaine(T('2026-12-29T09:00:00Z'), lot22, false).p1, 'éteint : ancien lot le 29/12');
v(lotDeLaSemaine(T('2026-12-23T09:00:00Z'), lot22, false, true).du, 'éteint : --forcer-semaine');

// P1 allumé : rien avant la fenêtre du dimanche 3 janvier 2027, 14 h (le crédit restant de décembre n'est pas touché).
for (const t of ['2026-12-29T09:00:00Z', '2026-12-31T22:00:00Z', '2027-01-02T12:00:00Z', '2027-01-03T12:59:00Z'])
  v(!lotDeLaSemaine(T(t), lot22, true).du, `allumé : pas de lot le ${t}`);
const r = lotDeLaSemaine(T('2027-01-03T13:00:00Z'), lot22, true);
v(r.du && r.p1, `allumé : lot P1 le dimanche 3 janvier 2027 à 14 h (${r.motif})`);
v(lotDeLaSemaine(T('2027-01-04T03:30:00Z'), lot22, true).du, 'allumé : encore dû lundi 4 h 30 si la fenêtre a été manquée jusque-là');
v(!lotDeLaSemaine(T('2027-01-04T04:30:00Z'), lot22, true).du, 'allumé : plus de lot après lundi 5 h (mail à 7 h)');
const lot3 = T('2027-01-03T13:10:00Z');
v(!lotDeLaSemaine(T('2027-01-03T15:00:00Z'), lot3, true).du, 'allumé : un seul lot par fenêtre');
for (const t of ['2027-01-10T13:30:00Z', '2027-01-11T02:00:00Z', '2027-01-13T10:00:00Z'])
  v(!lotDeLaSemaine(T(t), lot3, true).du, `allumé : semaine sans lot (notes P1 gardées), ${t}`);
v(lotDeLaSemaine(T('2027-01-17T14:00:00Z'), lot3, true).du, 'allumé : lot P1 le dimanche 17 janvier');
v(lotDeLaSemaine(T('2027-01-31T14:00:00Z'), T('2027-01-17T13:05:00Z'), true).du, 'allumé : lot P1 le dimanche 31 janvier (trois lots en janvier)');
// Heure d'été : le dimanche 11 avril 2027 14 h à Paris = 12 h UTC.
v(!lotDeLaSemaine(T('2027-04-11T11:30:00Z'), T('2027-03-28T12:05:00Z'), true).du && lotDeLaSemaine(T('2027-04-11T12:05:00Z'), T('2027-03-28T12:05:00Z'), true).du, 'heure d\'été : fenêtre à 14 h de Paris');
// Rattrapage : aucun lot depuis plus de 15 jours.
v(lotDeLaSemaine(T('2027-01-19T10:00:00Z'), lot22, true).du, 'allumé : rattrapage après 15 jours sans lot');
v(!lotDeLaSemaine(T('2027-01-12T10:00:00Z'), lot3, true).du, 'allumé : pas de rattrapage à 9 jours');

// Neon : lundi seulement, jusqu'à 20 h de Paris, 285 min au plus par passage.
v(minutesAEveiller(T('2027-01-04T06:03:00Z')) === 285, 'neon : lundi 7 h 03, 285 min');
v(minutesAEveiller(T('2027-01-04T16:00:00Z')) === 180, 'neon : lundi 17 h, 180 min jusqu\'à 20 h');
v(minutesAEveiller(T('2027-01-04T19:00:00Z')) === 0 && minutesAEveiller(T('2027-01-05T06:03:00Z')) === 0 && minutesAEveiller(T('2027-01-03T10:00:00Z')) === 0, 'neon : rien après 20 h, ni le mardi, ni le dimanche');
v(minutesAEveiller(T('2027-07-05T17:30:00Z')) === 30, 'neon : heure d\'été, 19 h 30 à Paris, 30 min');

console.log(`\n${ok} OK, ${ko} échec(s)`);
if (ko) process.exit(1);

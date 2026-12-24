// F9 (passe C3 du 24/12/2026, Z2-10) : un cycle et sa séance comptés deux fois. Cas réels du 24/12.
// Usage : npx tsx tests/c3-cycles.test.ts
import { finaliser } from '../src/lib/tri';
import { appliquerClassement } from '../src/lib/classement';
import { profilVide } from '../src/lib/profil';
let echecs = 0;
const ok = (v: unknown, nom: string) => { console.log((v ? 'ok    ' : 'ÉCHEC ') + nom); if (!v) echecs++; };
const t = (x: Record<string, unknown>): any => ({ type: 'seminaire', heure_debut: '', heure_fin: '', date_fin: null, ville: '', lieu: '', lat: null, lon: null,
  en_ligne: false, zone: 'proche', minutes: 30, score: 3, raisons: [], lien: 'https://exemple.org/' + x.id, source: 'listes-diffusion', prochaine: x.date_debut, ...x });
const p = { ...profilVide('test'), temps_max_min: 180 } as any;
const ids = (l: any[]) => l.map(e => e.id);

// Z2-10 : la fiche du cycle, étalée sur trois mois et sans heure, et ses séances en ligne.
const cycle = t({ id: 'hnet-20173432', source: 'hnet', titre: 'Workshops in Maritime History for Early Career Scholars', date_debut: '2027-01-12', date_fin: '2027-04-13' });
const s1 = t({ id: 'listes-3010752b42bb', titre: 'Workshops in Maritime History for Early Career Scholars : TESTING THE WATERS: RECONSTRUCTING EIGHTEENTH CENTURY INTRA-ASIAN MARITIME TRADE NETWORKS', date_debut: '2027-02-09', en_ligne: true });
const s2 = t({ id: 'listes-7773e53df5b0', titre: 'Workshops in Maritime History for Early Career Scholars : IT’S A GAME! BOARD GAMES AND THE MODELLING OF MARITIME HISTORY', date_debut: '2027-03-09', en_ligne: true });
const s3 = t({ id: 'listes-4b1eb207ed51', titre: 'Workshops in Maritime History for Early Career Scholars : IN-PORT GENDERED RADICALISM MADE GRAPHIC', date_debut: '2027-04-13', en_ligne: true });
const r1 = finaliser([cycle, s1, s2, s3], [], p, {});
ok(!ids(r1).includes('hnet-20173432'), 'Z2-10 : la fiche du cycle est retirée');
ok(['listes-3010752b42bb', 'listes-7773e53df5b0', 'listes-4b1eb207ed51'].every(i => ids(r1).includes(i)), 'Z2-10 : les trois séances restent visibles');
ok((r1.find(e => e.id === 'listes-3010752b42bb') as any)?.fusionnes?.includes('hnet-20173432'), 'Z2-10 : le cycle est rattaché à sa prochaine séance');

// Le choix d'Opus qui visait la fiche retirée ne la fait pas revenir (cause réelle de Z2-10).
const cl = { cree_le: '2026-12-24', empreinte: 'x', vus: ['hnet-20173432', 'listes-3010752b42bb'], items: [
  { id: 'hnet-20173432', rang: 1, bande: 'coeur', pourquoi: '' }, { id: 'listes-3010752b42bb', rang: 2, bande: 'coeur', pourquoi: '' }] } as any;
const a1 = appliquerClassement(r1, [cycle, ...r1], cl);
ok(!ids(a1).includes('hnet-20173432'), 'Z2-10 : le classement ne réintroduit pas la fiche regroupée');
ok(ids(a1).filter(i => i === 'listes-3010752b42bb').length === 1, 'Z2-10 : la séance n’apparaît qu’une fois');

// « Démocratie et capitalisme aux États-Unis » le 31/03 à 14 h 30, un seul jour : une séance, pas le cycle.
const d0 = t({ id: 'listes-fd9314335f87', titre: 'Démocratie et capitalisme aux États-Unis', date_debut: '2027-03-31', heure_debut: '14:30', ville: 'Aubervilliers' });
const d1 = t({ id: 'listes-c776acb6c848', titre: 'Démocratie et capitalisme aux États-Unis : Emancipation as Capital Destruction: Money, Debt and Reconstruction', date_debut: '2027-01-20', heure_debut: '14:30', ville: 'Aubervilliers' });
const d2 = t({ id: 'listes-172426112e37', titre: 'Démocratie et capitalisme aux États-Unis : Écrire les États-Unis : une histoire par les acteurs ?', date_debut: '2027-02-03', heure_debut: '14:30', ville: 'Aubervilliers' });
const r2 = finaliser([d0, d1, d2], [], p, {});
ok(ids(r2).length === 3, 'Démocratie et capitalisme : les trois séances restent (comme avant le 24/12)');

// Une fiche-cycle d'une autre ville ne retire pas la séance d'ici.
const c2 = t({ id: 'c', titre: 'Rencontres internationales de la recherche maritime', date_debut: '2027-01-10', date_fin: '2027-06-01', ville: 'Brest' });
const c2s = t({ id: 'cs', titre: 'Rencontres internationales de la recherche maritime : les ports', date_debut: '2027-02-10', ville: 'Marseille' });
ok(ids(finaliser([c2, c2s], [], p, {})).length === 2, 'cycle à Brest, séance à Marseille : les deux restent');

console.log(echecs ? `\n${echecs} échec(s)` : '\nTous les cas passent.');
process.exit(echecs ? 1 : 0);

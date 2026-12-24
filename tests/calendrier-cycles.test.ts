// F14 (passe à l'aveugle C3, 24/12/2026) : un cycle de plusieurs semaines sans séances connues n'avait aucune marque dans la
// grille du calendrier (Z2 : « Workshops in Maritime History », 12 janvier au 13 avril, case du 12 vide). Il est marqué
// dans la case de son premier et de son dernier jour, et « Prochain événement » désigne une case pleine.
// Sans base ni réseau.   npx tsx tests/calendrier-cycles.test.ts (code de sortie 1 en cas d'échec)
import { dansLaCase, estLong, premiereCaseDepuis, premierDepuis } from '../src/lib/calendrier';

const ok = (c: unknown, m: string, d?: unknown) => { console.log(`${c ? 'OK ' : 'ÉCHEC'} ${m}${!c && d !== undefined ? ' : ' + JSON.stringify(d) : ''}`); if (!c) process.exitCode = 1; };
const ev = (x: Record<string, unknown>) => ({ type: 'atelier', date_debut: '2027-01-12', date_fin: null, seances: [], date_limite: null, ...x }) as any;

const cycle = ev({ date_debut: '2027-01-12', date_fin: '2027-04-13' });
ok(estLong(cycle), 'F14 : trois mois sans séances, c\'est un événement long');
ok(dansLaCase(cycle, '2027-01-12') === 'debut', 'F14 : marqué « début » le 12 janvier', dansLaCase(cycle, '2027-01-12'));
ok(dansLaCase(cycle, '2027-04-13') === 'fin', 'F14 : marqué « fin » le 13 avril', dansLaCase(cycle, '2027-04-13'));
ok(dansLaCase(cycle, '2027-02-20') === null, 'F14 : les jours du milieu restent libres');
ok(premierDepuis(cycle, '2027-02-01') === '2027-02-01', 'F14 : il reste rangé dans chaque mois qu\'il couvre (encadré du haut)');
ok(premiereCaseDepuis(cycle, '2026-12-24') === '2027-01-12', 'F14 : prochaine case pleine avant le début : son premier jour');
ok(premiereCaseDepuis(cycle, '2027-02-01') === '2027-04-13', 'F14 : commencé, sa prochaine case pleine est sa fin', premiereCaseDepuis(cycle, '2027-02-01'));
ok(premiereCaseDepuis(cycle, '2027-04-14') === undefined, 'F14 : fini, plus de case');

const seances = ev({ date_debut: '2026-09-17', date_fin: '2027-02-11', seances: ['2027-01-21', '2027-02-11'] });
ok(!estLong(seances) && dansLaCase(seances, '2027-01-21') === 'jour' && dansLaCase(seances, '2027-01-22') === null, 'F14 : un cycle à séances connues garde ses séances, inchangé');
const court = ev({ date_debut: '2027-01-12', date_fin: '2027-01-14' });
ok(['2027-01-12', '2027-01-13', '2027-01-14'].every(j => dansLaCase(court, j) === 'jour'), 'F14 : un colloque de trois jours garde ses trois cases, inchangé');
const appel = ev({ type: 'appel', date_limite: '2027-01-20', date_debut: '2027-06-01', date_fin: '2027-09-30' });
ok(!estLong(appel) && dansLaCase(appel, '2027-01-20') === 'jour' && dansLaCase(appel, '2027-06-01') === null, 'F14 : un appel reste à sa date limite, inchangé');

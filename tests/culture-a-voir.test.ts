// 15/12/2026 (culture, migration 062) : rubrique « À voir aussi » (aVoirAussi, src/lib/tri.ts). Trois œuvres par semaine au
// plus, une carte par œuvre, ciné-débat avec intervenant d'abord, exposition seulement à l'ouverture ou dans ses deux
// dernières semaines, jamais d'œuvre « loin » ni hors sujet.   npx tsx tests/culture-a-voir.test.ts
import { aVoirAussi, estOeuvre, type Trie } from '../src/lib/tri';
const AJD = '2030-03-04'; // un lundi
let n = 0;
const ev = (p: Partial<Trie> & { id: string }): Trie => ({
  titre: p.id, type: 'projection', date_debut: p.prochaine ?? AJD, date_fin: null, prochaine: p.prochaine ?? AJD, zone: 'proche',
  raisons: [], score: 1, minutes: 20, minutesMax: 20, exceptionnel: false, cercle: '', avis: null, oeuvre: `film:o${++n}`, ...p,
} as unknown as Trie);
let echecs = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) echecs++; console.log((cond ? 'ok     ' : 'ÉCHEC  ') + msg); };

const semaine = [
  ev({ id: 'f1', prochaine: '2030-03-05' }), ev({ id: 'f2', prochaine: '2030-03-05', voisin: true }),
  ev({ id: 'f3', prochaine: '2030-03-06' }), ev({ id: 'f4', prochaine: '2030-03-07' }),
  ev({ id: 'd1', prochaine: '2030-03-08', oeuvre: 'debat:c01:x:2030-03-08', intervenants: 'Jeanne Martin, historienne' }),
];
const r1 = aVoirAussi(semaine, AJD).map(e => e.id);
ok(r1.length === 3, `3 par semaine au plus (${r1.join(', ')})`);
ok(r1[0] === 'd1', 'le ciné-débat nommé passe devant');
ok(!r1.includes('f2'), 'le voisin passe après les pertinents');

const meme = [ev({ id: 'a', oeuvre: 'film:le-film', prochaine: '2030-03-05' }), ev({ id: 'b', oeuvre: 'film:le-film', prochaine: '2030-03-06' })];
ok(aVoirAussi(meme, AJD).length === 1, 'une seule carte par œuvre (deux salles)');

const deux = [...Array(4)].map((_, i) => ev({ id: 's1-' + i, prochaine: '2030-03-05' })).concat([...Array(4)].map((_, i) => ev({ id: 's2-' + i, prochaine: '2030-03-12' })));
ok(aVoirAussi(deux, AJD).length === 6, 'plafond compté par semaine (3 + 3)');

const expos = [
  ev({ id: 'ouvre', type: 'exposition', date_debut: '2030-03-08', prochaine: '2030-03-08', date_fin: '2030-06-30', oeuvre: 'expo:a:c12' }),
  ev({ id: 'milieu', type: 'exposition', date_debut: '2030-01-10', prochaine: AJD, date_fin: '2030-06-30', oeuvre: 'expo:b:c12' }),
  ev({ id: 'finit', type: 'exposition', date_debut: '2029-12-01', prochaine: AJD, date_fin: '2030-03-15', oeuvre: 'expo:c:c12' }),
];
const r3 = aVoirAussi(expos, AJD).map(e => e.id);
ok(r3.includes('ouvre') && r3.includes('finit') && !r3.includes('milieu'), `exposition à l'ouverture ou en fin seulement (${r3.join(', ')})`);

const exclus = [ev({ id: 'loin', zone: 'loin' }), ev({ id: 'hors', horsListe: true } as any), ev({ id: 'conf', oeuvre: null, type: 'conference' })];
ok(aVoirAussi(exclus, AJD).length === 0, 'ni lointain, ni hors liste, ni événement ordinaire');
ok(estOeuvre(ev({ id: 'x' })) && !estOeuvre(ev({ id: 'y', oeuvre: null })), 'estOeuvre');
const film = [ev({ id: 'deb', titre: "Soirée d'ouverture: La Chine est encore loin", oeuvre: 'debat:c08:x:2030-03-05', prochaine: '2030-03-05', intervenants: 'Prénom Nom' } as any),
  ev({ id: 'seance', titre: 'La Chine est encore loin', oeuvre: 'film:la-chine-est-encore-loin', prochaine: '2030-03-20' } as any)];
ok(aVoirAussi(film, AJD).map(e => e.id).join() === 'deb', 'même film en débat et en séance : une seule carte');
process.exit(echecs ? 1 : 0);

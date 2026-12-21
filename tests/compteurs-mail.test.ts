// Passe à l'aveugle C2 (21/12/2026), lot E9, E10, E11 : compteurs de l'agenda et des réglages tirés de la même liste, nombre
// d'un pont égal à ce que la liste en montre, suggestion « Coq » devant « coque », mail de la semaine dans le trajet habituel
// et quinzaine d'abord. Données fabriquées (aucune base, aucun réseau).   npx tsx tests/compteurs-mail.test.ts
import { listeDeLaPage, nombrePourToi, pontsDuTexte, champsDe, jourPlus, type Trie, type Donnees, type Evenement } from '../src/lib/tri';
import { contenuMailSemaine } from '../envoi/contenu-semaine';
import { proposerTermes } from '../src/lib/lexique-recherche';
import type { Profil } from '../src/lib/profil';

let echecs = 0;
const ok = (cond: boolean, msg: string) => { if (!cond) echecs++; console.log((cond ? 'ok     ' : 'ÉCHEC  ') + msg); };
const AJD = '2030-03-04';
const ev = (p: Partial<Trie> & { id: string }): Trie => ({
  titre: p.id, type: 'seminaire', date_debut: p.prochaine ?? '2030-03-20', date_fin: null, prochaine: p.prochaine ?? '2030-03-20', zone: 'proche',
  raisons: [{ genre: 'mot', libelle: 'droit' }], score: 1, minutes: 60, minutesMax: 60, exceptionnel: false, cercle: '', avis: null,
  heure_debut: '', en_ligne: false, ville: 'Lyon', ...p,
} as unknown as Trie);

// E9 : un choix du classement sans raison de règle compte comme dans l'agenda (Z2 : « Penser le maritime 6 » montré, pas compté).
const liste = [ev({ id: 'a' }), ev({ id: 'choix-sans-raison', raisons: [], choix: 'coeur' } as any), ev({ id: 'loin', zone: 'loin' })];
ok(nombrePourToi(liste) === 2, `nombrePourToi compte les choix sans raison (${nombrePourToi(liste)}, attendu 2)`);
// E9 : la page et les compteurs retirent les mêmes événements (fini aujourd'hui, hors d'atteinte).
const page = listeDeLaPage([ev({ id: 'ce-matin', prochaine: AJD, heure_debut: '08:00' } as any), ev({ id: 'plus-tard' })], AJD, 14 * 60);
ok(page.map(e => e.id).join() === 'plus-tard', `listeDeLaPage retire l'événement du jour hors d'atteinte (${page.map(e => e.id)})`);

// E11 : les ponts présents dans le texte d'un événement entré par un sujet sont retrouvés (pastille du pont = liste).
const evt = { id: 'x', titre: 'Justice environnementale et territoires', resume: '', etiquettes: [], themes: [], disciplines: [], intervenants: '', lieu: '', ville: '' } as unknown as Evenement;
const d = { prep: [{ e: evt, champs: champsDe(evt), vec: null }], avis: new Map(), trains: null, jugements: new Map(),
  ponts: [{ mot_source: 'droit de l\'environnement', discipline: 'droit', equivalent: 'justice environnementale' },
    { mot_source: 'droit de l\'environnement', discipline: 'droit', equivalent: 'Justice environnementale' },
    { mot_source: 'droit', discipline: 'droit', equivalent: 'politiques publiques' }] } as unknown as Donnees;
const pts = pontsDuTexte(d, 'x');
ok(pts.length === 1 && pts[0].equivalent === 'justice environnementale', `pontsDuTexte : un seul pont, sans doublon de casse (${pts.map(p => p.equivalent)})`);

// E11 : « coq » propose d'abord l'assistant de preuve, pas la coque ni la coqueluche ; « art » garde « arts » devant les rares.
const vide = { sujets: new Map(), domaines: new Map() };
const coq = proposerTermes('coq', 'sujets', 'fr', vide).map(x => x.t);
ok(/^coq\b/i.test(coq[0] ?? '') && !/coque/i.test(coq[0]), `« coq » : ${coq.slice(0, 3).join(', ')}`);
ok(coq.indexOf('coqueluche') === -1 || coq.indexOf('coqueluche') > 1, 'coqueluche jamais dans les deux premiers');
const ag = { sujets: new Map([['art', { t: 'art', n: 20 }], ['arts', { t: 'arts', n: 16 }], ['art video', { t: 'art vidéo', n: 1 }]]), domaines: new Map() };
const art = proposerTermes('art', 'sujets', 'fr', ag).map(x => x.t);
ok(art.indexOf('arts') >= 0 && art.indexOf('arts') < art.indexOf('art vidéo'), `« art » : arts devant art vidéo (${art.slice(0, 4).join(', ')})`);

// E10 : mail de la semaine. Trajet habituel 2 h : Strasbourg à 4 h 40 (règles seules) n'entre pas, la visio et le choix
// « au cœur » d'Opus restent ; ce qui a lieu dans les 14 jours passe devant.
const profil = { temps_max_min: 120, curiosite: 0 } as unknown as Profil;
const dm = { prep: [], avis: new Map(), ponts: [], trains: null, jugements: new Map() } as unknown as Donnees;
const tous = [
  ev({ id: 'strasbourg', minutes: 280, minutesMax: 280, score: 9, prochaine: '2030-04-08' }),
  ev({ id: 'turin-visio', minutes: 225, minutesMax: 225, score: 8, prochaine: '2030-03-05', visio: true } as any),
  ev({ id: 'en-ligne', en_ligne: true, minutes: null, minutesMax: null, score: 3, prochaine: '2030-05-01' } as any),
  ev({ id: 'choix-loin', minutes: 170, minutesMax: 170, score: 2, choix: 'coeur', prochaine: '2030-06-01' } as any),
  ev({ id: 'proche-tard', minutes: 30, minutesMax: 30, score: 7, prochaine: '2030-05-20' }),
  ev({ id: 'proche-bientot', minutes: 30, minutesMax: 30, score: 1, prochaine: jourPlus(AJD, 10) }),
];
const m = contenuMailSemaine(tous, dm, profil, new Set(), AJD, 8 * 60).nouveaux.map(e => e.id);
ok(!m.includes('strasbourg') && !m.includes('turin-visio'), `hors trajet habituel absent du mail (${m.join(', ')})`);
ok(m.includes('en-ligne') && m.includes('choix-loin') && m.includes('proche-tard'), 'en ligne, choix au cœur et proche gardés');
ok(m[0] === 'proche-bientot', 'la quinzaine passe en tête');

console.log(echecs ? `\n${echecs} échec(s)` : '\nTout est bon');
process.exit(echecs ? 1 : 0);

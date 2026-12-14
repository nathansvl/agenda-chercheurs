// Suggestions de sujets (C1, C2, src/lib/suggestions.ts) : chaque terme proposé ramène au moins un événement à venir par la
// même correspondance que la liste, rien de déjà choisi ou retiré n'est reproposé, et les formats ou institutions ne sont
// jamais proposés. Données fabriquées (aucune base, aucun réseau). Usage : npx tsx tests/suggestions.test.ts
import { champsDe, construireSujet, correspond, type Donnees, type Evenement } from '../src/lib/tri';
import { suggerer, centrer, cos } from '../src/lib/suggestions';

let echecs = 0;
const ok = (cond: boolean, nom: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + nom); };

let n = 0;
const ev = (titre: string, etiquettes: string[], themes: string[] = [], source = 's' + (n % 3)): Evenement => ({
  id: 'e' + (++n), titre, type: 'seminaire', date_debut: '2027-01-10', heure_debut: '', heure_fin: '', date_fin: null, date_limite: null,
  lieu: '', ville: 'Lyon', pays: 'FR', lat: null, lon: null, en_ligne: false, intervenants: '', resume: `Une séance sur ${etiquettes.join(', ')}.`,
  themes, disciplines: [], acces: '', lien: '', verifie_le: null, etiquettes, langue: 'fr', seances: [], prix: '', gratuit: null, jauge: '',
  visio: null, source,
});
const evs: Evenement[] = [];
for (let i = 0; i < 6; i++) evs.push(ev('Droit de l\'eau et rivières ' + i, ['droit de l\'eau', 'water law', 'gestion de l\'eau', 'water management', 'droit de l\'environnement', 'environmental law', 'séminaire'], ['Centre de droit public']));
for (let i = 0; i < 5; i++) evs.push(ev('Gestion de l\'eau en Méditerranée ' + i, ['gestion de l\'eau', 'water management', 'hydrologie', 'hydrology', 'climat', 'climate']));
for (let i = 0; i < 8; i++) evs.push(ev('Droit de l\'environnement ' + i, ['droit de l\'environnement', 'environmental law', 'justice environnementale', 'environmental justice', 'climat', 'climate']));
for (let i = 0; i < 40; i++) evs.push(ev('Histoire médiévale ' + i, ['histoire médiévale', 'manuscrits', 'Moyen Âge']));
// Les étiquettes vont par paires français-anglais, comme celles de l'étiquetage (traductionsDe s'appuie sur cet ordre).
// Un agenda d'une taille réaliste : un terme posé sur plus de 4 % des événements n'est jamais proposé (trop général).
const mots = ['botanique', 'numismatique', 'papyrologie', 'cartographie', 'phonologie', 'sismologie', 'héraldique', 'épigraphie', 'ornithologie', 'glaciologie'];
for (let i = 0; i < 400; i++) evs.push(ev('Séance ' + mots[i % 10] + ' ' + i, [mots[i % 10] + ' comparée', 'comparative ' + mots[i % 10], mots[(i + 3) % 10], mots[(i + 3) % 10] + ' studies']));
for (let i = 0; i < 3; i++) evs.push(ev('Un terme d\'une seule source ' + i, ['droit de l\'eau', 'cycle Hydros'], [], 'unique'));
// Retouches du 14/12/2026 : un anniversaire, un lieu sans rapport et un terme anglais posés sur les mêmes événements.
for (let i = 0; i < 4; i++) evs.push(ev('Droit de l\'eau et crise ' + i, ['droit de l\'eau', 'water law', '550e anniversaire', 'Climate Crisis', 'amérique centrale']));
const prep = evs.map(e => ({ e, champs: champsDe(e), vec: null }));
const d: Donnees = { prep, avis: new Map(), ponts: [], trains: null, jugements: new Map() };

const sujets = [construireSujet('droit de l\'eau')];
const g = suggerer(d, { sujets, domaines: [], disciplines: 'droit public', langue: 'fr' });
const tous = g.flatMap(x => x.items.map(i => ({ ...i, cle: x.cle })));
console.log(g.map(x => `${x.cle} : ${x.items.map(i => `${i.t} (${i.n})`).join(', ')}`).join('\n'));
ok(tous.length > 0, 'au moins une suggestion pour « droit de l\'eau »');
ok(tous.every(i => i.n > 0), 'chaque suggestion annonce au moins un événement');
ok(tous.every(i => i.n === prep.filter(x => correspond(construireSujet(i.t), x.champs)).length), 'le nombre annoncé est celui de la correspondance de la liste');
ok(tous.some(i => /gestion de l.eau/i.test(i.t)), '« gestion de l\'eau » proposée (mêmes événements)');
ok(!tous.some(i => /^droit de l.eau$/i.test(i.t)), 'le sujet déjà choisi n\'est pas reproposé');
ok(!tous.some(i => /séminaire|centre de droit/i.test(i.t)), 'ni format ni institution');
ok(!tous.some(i => /hydros/i.test(i.t)), 'un terme d\'une seule source n\'est pas proposé');
ok(new Set(tous.map(i => i.t.toLowerCase())).size === tous.length, 'aucune suggestion en double');
ok(!(tous.some(i => /gestion de l.eau/i.test(i.t)) && tous.some(i => /water management/i.test(i.t))), 'un terme et sa traduction ne sont pas proposés tous les deux');
ok(g.every(x => x.pour === '' || x.pour === 'droit de l\'eau'), 'chaque groupe dit de quel sujet il part');

const g2 = suggerer(d, { sujets, domaines: [], disciplines: 'droit public', langue: 'fr', refuses: ['gestion de l\'eau'] });
ok(!g2.flatMap(x => x.items).some(i => /gestion de l.eau/i.test(i.t)), 'un terme retiré pendant la saisie n\'est plus proposé');

const g3 = suggerer(d, { sujets: [construireSujet('droit de l\'eau'), construireSujet('droit de l\'environnement')], domaines: [], disciplines: '', langue: 'fr', dernier: 'droit de l\'environnement' });
ok(g3.some(x => x.cle === 'plusieurs'), 'deux sujets : un groupe « va avec plusieurs de tes sujets »');
ok(g3.filter(x => x.cle !== 'plusieurs').every(x => x.pour === 'droit de l\'environnement'), 'les suggestions partent du dernier sujet ajouté');

const g4 = suggerer(d, { sujets, domaines: [], disciplines: '', langue: 'fr', ponts: [
  { mot_source: 'droit de l\'eau', discipline: 'histoire', equivalent: 'histoire médiévale' },
  { mot_source: 'droit de l\'eau', discipline: 'chimie', equivalent: 'polymères fluorés' }] });
const ponts = g4.find(x => x.cle === 'pont')?.items ?? [];
ok(ponts.some(i => i.t === 'histoire médiévale' && i.note === 'histoire'), 'un pont qui mène à des événements est proposé, avec sa discipline');
ok(!g4.flatMap(x => x.items).some(i => /polymères/i.test(i.t)), 'un pont qui ne ramène rien n\'est jamais proposé');

ok(suggerer(d, { sujets: [], domaines: [], disciplines: '', langue: 'fr' }).length === 0, 'rien sans sujet ni domaine');
ok(suggerer(d, { sujets, domaines: [], disciplines: '', langue: 'fr' }, 3).flatMap(x => x.items).length <= 3, 'le plafond du nombre de suggestions est respecté');

const a = new Float32Array([1, 0, 0]), b = new Float32Array([0.9, 0.1, 0]), m = new Float32Array([0.95, 0.05, 0]);
ok(cos(centrer(a, m), centrer(b, m)) < cos(a, b), 'le centrage écarte deux empreintes que la moyenne rapprochait');

const fr = suggerer(d, { sujets, domaines: [], disciplines: 'droit public', langue: 'fr' }).flatMap(x => x.items);
const en = suggerer(d, { sujets, domaines: [], disciplines: 'droit public', langue: 'en' }).flatMap(x => x.items);
ok(!fr.concat(en).some(i => /anniversaire/i.test(i.t)), 'un anniversaire n\'est jamais proposé');
ok(!fr.concat(en).some(i => /amérique centrale/i.test(i.t)), 'un lieu qu\'aucun sujet n\'évoque n\'est pas proposé');
ok(!fr.some(i => /climate crisis/i.test(i.t)), 'un terme anglais sans forme française n\'est pas proposé en français');
ok(en.some(i => /climate crisis/i.test(i.t)), 'il reste proposé dans l\'interface anglaise');
const g5 = suggerer(d, { sujets: [construireSujet('Amérique centrale et droit de l\'eau')], domaines: [], disciplines: '', langue: 'fr' }).flatMap(x => x.items);
ok(!g5.some(i => /anniversaire/i.test(i.t)), 'pas d\'anniversaire non plus quand le sujet nomme un lieu');

process.exit(echecs ? 1 : 0);

// Recherche tenue par le profil et par le sens (tests C2, E2, 15/12/2026 ; src/lib/recherche-profil.ts). Données fabriquées,
// empreintes à 3 dimensions (aucune base, aucun réseau, aucun modèle). Usage : npx tsx tests/recherche-profil.test.ts
import { champsDe, construireSujet, trieBrut, type Donnees, type Evenement, type Sujet, type Trie } from '../src/lib/tri';
import { profilVide } from '../src/lib/profil';
import { rechercherPourProfil, sujetDeRequete, sujetVoisin, estLieuOuGenre } from '../src/lib/recherche-profil';

let echecs = 0;
const ok = (cond: boolean, nom: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + nom); };

let n = 0;
const ev = (titre: string, o: Partial<Evenement> = {}): Evenement => ({
  id: 'e' + (++n), titre, type: 'seminaire', date_debut: '2027-01-' + String(10 + (n % 15)).padStart(2, '0'), heure_debut: '', heure_fin: '', date_fin: null,
  date_limite: null, lieu: '', ville: 'Paris', pays: 'FR', lat: null, lon: null, en_ligne: false, intervenants: '', resume: '', themes: [], disciplines: [],
  acces: '', lien: '', verifie_le: null, etiquettes: [], langue: 'fr', seances: [], prix: '', gratuit: null, jauge: '', visio: null, source: 's', ...o,
});
// Trois directions de sens : informatique formelle (x), gestion d'entreprise (y), économie de l'environnement (z).
const INFO = [127, 0, 0], GESTION = [0, 127, 0], ECO = [0, 0, 127];
const evs: { e: Evenement; v: number[] }[] = [
  { e: ev('Vers un compilateur certifié pour PlusCal avec Lean 4'), v: INFO },
  { e: ev('Workshop Lean Six Sigma Green Belt'), v: GESTION },
  { e: ev('Lean management dans les hôpitaux'), v: GESTION },
  { e: ev('Le carbone bleu et les décisions publiques'), v: ECO },
  { e: ev('Anodes de carbone pour batteries'), v: GESTION },
  { e: ev('Séminaire de chimie', { intervenants: 'Gerardina Carbone' }), v: GESTION },
  { e: ev('Prix du CO2 et politique climatique européenne'), v: ECO },
  { e: ev('Les quotas d\'émission en Europe'), v: ECO },
  { e: ev('Séminaire d\'économie publique à Lyon', { ville: 'Lyon' }), v: ECO },
  { e: ev('Rencontre de gestion à Lyon', { ville: 'Lyon' }), v: GESTION },
  { e: ev('Proof engineering with Lean and mathlib'), v: [120, 10, 0] },
];
// Du bruit, pour que les rangs par le sens aient un sens (la proximité se mesure parmi tout l'agenda).
for (let i = 0; i < 60; i++) evs.push({ e: ev('Séance de gestion ' + i), v: [10, 100, 40] });
const prep = evs.map(({ e, v }) => ({ e, champs: champsDe(e), vec: Int8Array.from(v) }));
const d: Donnees = { prep, avis: new Map(), ponts: [], trains: null, jugements: new Map() };
const p: any = { ...profilVide('test'), discipline: 'Informatique', mots: [] };
const vec = (v: number[]) => Float32Array.from(v, x => x / 127);
const sujet = (mot: string, exp: string[], v: number[]): Sujet => { const s = construireSujet(mot, exp); s.vec = vec(v); return s; };

// Agenda trié de la personne : la pastille de « tarification du carbone » compte deux événements sans le mot cherché.
const tarif = sujet('tarification du carbone', ['carbon pricing', 'carbon market', 'marché du carbone', 'emissions trading'], ECO);
const coq = sujet('Coq (assistant de preuve)', ['Coq', 'Rocq'], INFO);
const lean = sujet('Lean (assistant de preuve)', ['Lean', 'Lean 4'], INFO);
const preuve = sujet('assistants de preuve', ['proof assistant', 'Lean'], INFO);
const tries: Trie[] = prep.map(x => trieBrut(d, p, x.e));
const raison = (e: Trie, mot: string) => { e.raisons = [{ genre: 'mot', libelle: mot, ou: 'titre', terme: mot }]; };
raison(tries[6], 'tarification du carbone'); raison(tries[7], 'tarification du carbone');
const ctx = { sujets: [tarif, coq, lean, preuve], tries };
const ids = (l: { id: string }[]) => l.map(x => x.id);

// 1. Une requête qui est un sujet rend au moins ce que montre sa pastille.
const r1 = rechercherPourProfil(d, p, 'tarification du carbone', {}, ctx);
ok(r1.sujet === tarif, '« tarification du carbone » désigne le sujet');
ok([tries[6].id, tries[7].id].every(id => ids(r1.liste).includes(id)), 'la recherche d\'un sujet rend au moins sa pastille (2 événements sans le mot)');
// 2. Une traduction ou une forme du sujet le désigne aussi.
ok(sujetDeRequete('carbon market', ctx.sujets) === tarif, '« carbon market » désigne « tarification du carbone » (expansion)');
ok(sujetDeRequete('Emissions Trading', ctx.sujets) === tarif, 'casse sans effet');
ok(sujetDeRequete('Coq', ctx.sujets) === coq, '« Coq » désigne « Coq (assistant de preuve) » (texte sans la précision)');
ok(sujetDeRequete('assistant de preuve', ctx.sujets) === preuve, '« assistant de preuve » désigne « assistants de preuve » (pluriel)');
ok(sujetDeRequete('chimie', ctx.sujets) === null, 'un mot sans rapport ne désigne aucun sujet');
const r2 = rechercherPourProfil(d, p, 'carbon market', {}, ctx);
ok(r2.liste.length >= 2, '« carbon market » ne donne plus 0 (événements du sujet)');
// 3. Requête hors sujets qui partage un mot porteur : les événements du sujet voisin.
ok(sujetVoisin('marché du CO2 carbone', ctx.sujets) === tarif, 'sujet voisin par un mot porteur commun');
ok(sujetVoisin('autophagie', [sujet('autophagie mitochondriale', [], ECO)]) !== null, 'sujet voisin par un mot commun (même racine)');
ok(sujetVoisin('mitophagie', [sujet('autophagie', [], ECO)]) !== null, 'sujet voisin par l\'orthographe d\'un mot savant (« mitophagie », « autophagie »)');
ok(sujetVoisin('Lyon', ctx.sujets) === null, 'pas de sujet voisin pour un mot court sans rapport');
// 4. Homonyme : « Lean » chez un informaticien, l'assistant de preuve devant, le Lean Six Sigma « plus loin ».
const r4 = rechercherPourProfil(d, p, 'Lean', {}, { sujets: [coq, preuve, sujet('vérification formelle', [], INFO)], tries });
const i4 = ids(r4.liste);
ok(i4[0] === prep[0].e.id || i4[0] === prep[10].e.id, '« Lean » : l\'assistant de preuve d\'abord');
ok(r4.liste.filter(e => /Six Sigma|management/.test(e.titre)).every(e => e.loinProfil), '« Lean » : Lean Six Sigma et Lean management rangés « plus loin de tes sujets »');
ok(r4.liste.findIndex(e => e.loinProfil) > r4.liste.findIndex(e => !e.loinProfil), 'les résultats loin du profil viennent après');
// 5. Un nom de personne n'est pas un résultat quand le mot tapé est un mot courant ailleurs.
const r5 = rechercherPourProfil(d, p, 'carbone', {}, { sujets: [sujet('économie de l\'environnement', [], ECO)], tries });
ok(!r5.liste.some(e => e.intervenants.includes('Carbone')), '« carbone » ne ramène plus l\'intervenante Gerardina Carbone');
ok(r5.liste.find(e => /Anodes/.test(e.titre))?.loinProfil === true, '« carbone » : les anodes de carbone loin d\'une économiste');
ok(!r5.liste.find(e => /carbone bleu/.test(e.titre))?.loinProfil, '« carbone » : le carbone bleu proche');
const r5b = rechercherPourProfil(d, p, 'Carbone', {}, { sujets: [], tries });
ok(r5b.liste.some(e => e.intervenants.includes('Carbone')), 'tapé avec une capitale, le nom reste cherché');
// 6. Une ville ou un genre d'événement garde l'ordre de la recherche par mots.
ok(estLieuOuGenre(d, 'Lyon') && estLieuOuGenre(d, 'soutenance') && estLieuOuGenre(d, 'Colloque'), 'ville et genre reconnus');
ok(!estLieuOuGenre(d, 'Lean'), '« Lean » n\'est ni une ville ni un genre');
const r6 = rechercherPourProfil(d, p, 'Lyon', {}, { sujets: [tarif], tries });
ok(r6.liste.every(e => !e.loinProfil) && r6.liste.length === 2, '« Lyon » : rien de relégué, mêmes résultats');
// 7. Une forme d'un seul mot loin du sujet par le sens n'entre pas (« Lean » ramènerait le Lean Six Sigma).
const r7 = rechercherPourProfil(d, p, 'proof assistant', {}, ctx);
ok(r7.sujet === preuve, '« proof assistant » désigne « assistants de preuve »');
ok(!r7.liste.some(e => /Six Sigma|management/.test(e.titre)), 'la forme « Lean » ne fait pas entrer le Lean Six Sigma');
ok(r7.liste.some(e => /PlusCal|mathlib/.test(e.titre)), 'la forme « Lean » fait entrer ce qui est proche du sujet');
// 8. Sans sujet ni empreinte, la recherche par mots reste la même.
const r8 = rechercherPourProfil(d, p, 'Lean', {}, { sujets: [], tries });
ok(r8.liste.length === 4 && r8.liste.every(e => !e.loinProfil), 'sans sujets : la recherche par mots telle quelle');

process.exit(echecs ? 1 : 0);

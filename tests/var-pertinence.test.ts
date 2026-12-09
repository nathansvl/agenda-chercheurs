// Pertinence, taxonomie et lexique du Var (09/12/2026, retours R2 et suivants). Sans réseau ni base.
//  1. règle de score : une sortie parfaite à 45 min passe devant une sortie hors intérêts à 10 min ; à pertinence égale,
//     la plus proche d'abord ; intérêt fin, domaine, parent, passion (titre, thème, descriptif), enfants et âges ;
//  2. taxonomie : trois niveaux, codes uniques, synonymes partout, branche Professionnel complète ;
//  3. lexique : plus de 10 000 termes, chaque code connu, recherches d'exemple (jazz, céram, kite, startup, vigne, astro) ;
//  4. étiquetage par règles sur des cas écrits à la main.
// Lancer : npx tsx tests/var-pertinence.test.ts   (code de sortie 1 au moindre écart)
import { scoreSortie, classer, themesDePassion, agesRecoupent, POIDS_PERTINENCE } from '../src/lib/var-pertinence';
import { NOEUDS, NOEUD, DOMAINES, themesParRegles, sousDe } from '../src/lib/var-themes';
import { chercherInterets, codesDuTerme, COMPTES_SOURCES } from '../src/lib/var-lexique';
import lex from '../src/data/var-lexique.json';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };
const S = (x: Partial<Parameters<typeof scoreSortie>[0]>) => ({ titre: 'Sortie', resume: '', type: 'fete', themes: [], public: 'tout', ages: null, trajet: 20, ...x });
const sans = { interets: [], passions: [], enfants: null };

// 1. Règle de score
const jazz = { interets: ['musique.jazz'], passions: [], enfants: null };
const parfaite = S({ titre: 'Soirée jazz manouche', themes: ['musique.jazz.manouche'], type: 'concert', trajet: 45 });
const horsSujet = S({ titre: 'Loto du comité des fêtes', themes: ['jeux.lotos'], trajet: 10 });
ok(scoreSortie(parfaite, jazz).cle > scoreSortie(horsSujet, jazz).cle, `parfaite à 45 min (${scoreSortie(parfaite, jazz).cle}) devant hors intérêts à 10 min (${scoreSortie(horsSujet, jazz).cle})`);
ok(classer([horsSujet, parfaite], jazz)[0] === undefined || classer([horsSujet, parfaite], jazz)[0].titre === parfaite.titre, 'classer : la parfaite en tête');
const proche = S({ titre: 'Concert de jazz', themes: ['musique.jazz'], trajet: 10 });
const loin = S({ titre: 'Concert de jazz au port', themes: ['musique.jazz'], trajet: 40 });
ok(classer([loin, proche], jazz)[0].trajet === 10, 'pertinence égale : la plus proche d\'abord');
ok(classer([S({ trajet: 50 }), S({ trajet: 5 })], sans)[0].trajet === 5, 'sans intérêt : du plus proche au plus loin');
const inconnu = S({ titre: 'Jazz au château', themes: ['musique.jazz'], trajet: null });
ok(scoreSortie(inconnu, jazz).cle === POIDS_PERTINENCE * 3 - 30, 'trajet inconnu compté 30 min');
ok(scoreSortie(parfaite, jazz).pourquoi.includes('jazz'), `raison dite : ${scoreSortie(parfaite, jazz).pourquoi.join(', ')}`);
ok(scoreSortie(S({ themes: ['musique.jazz.manouche'] }), { ...sans, interets: ['musique'] }).p === 2, 'intérêt de niveau domaine : 2 points');
ok(scoreSortie(S({ themes: ['musique.jazz'] }), { ...sans, interets: ['musique.jazz.manouche'] }).p === 1, 'sortie plus générale que l\'intérêt : 1 point');
ok(scoreSortie(S({ type: 'concert', themes: [] }), { ...sans, interets: ['musique'] }).p === 1, 'sortie sans thème, type du domaine : 1 point');
ok(scoreSortie(S({ titre: 'Initiation au kitesurf' }), { ...sans, passions: ['kitesurf'] }).p === 3, 'passion dans le titre : 3 points');
ok(scoreSortie(S({ titre: 'Glisse en baie', themes: ['mer.glisse'] }), { ...sans, passions: ['kitesurf'] }).p === 3, 'passion rattachée par le lexique (kitesurf -> glisse) : 3 points');
ok(scoreSortie(S({ titre: 'Fête du port', resume: 'Démonstration de kitesurf sur la plage' }), { ...sans, passions: ['kitesurf'] }).p === 2, 'passion dans le descriptif : 2 points');
ok(scoreSortie(S({ titre: 'Concert classique', themes: ['musique.classique'] }), { ...sans, passions: ['kitesurf'] }).p === 0, 'passion sans rapport : 0');
ok(scoreSortie(S({ titre: 'Rencontre jazzmen' }), { ...sans, passions: ['jazz'] }).p === 0, 'mot entier : « jazz » ne trouve pas « jazzmen »');
const enf = S({ public: 'enfants', ages: [3, 6] });
ok(scoreSortie(enf, { ...sans, enfants: true }).p === 1, 'avec des enfants : 1 point');
ok(scoreSortie(enf, { ...sans, enfants: true, ages: ['8-12'] }).p === 0, 'âges qui ne se recoupent pas : 0');
ok(scoreSortie(enf, { ...sans, enfants: false }).p === -2, 'sans enfants : la sortie pour enfants descend (-2)');

// 1 bis. Cas tirés des rapports des testeurs V1 à V7 (09/12/2026)
{
  // V1, kiné passionné de mer : la conférence sur la mer passe devant une fête de Noël et un concours pour enfants.
  const kine = { interets: ['sport', 'mer', 'nature', 'sciences.sciences-mer', 'mer.vie-marine'], passions: [], enfants: false };
  const conf = S({ titre: 'Conférence - Toulon Marseille, deux peuples de la mer', type: 'conference', themes: ['idees.conferences', 'patrimoine.histoire.maritime', 'mer'], trajet: 20 });
  const lettre = S({ titre: 'Concours de la plus belle lettre au Père Noël', themes: ['fetes.noel.pere-noel'], public: 'enfants', trajet: 15 });
  const noel = S({ titre: 'Noël à La Londe', themes: ['fetes.noel', 'fetes.village'], trajet: 15 });
  const ordre = classer([lettre, noel, conf], kine).map(x => x.titre);
  ok(ordre[0] === conf.titre && ordre[2] === lettre.titre, `V1 : conférence mer d'abord, concours pour enfants en dernier (${ordre.join(' | ')})`);
  ok(!scoreSortie(noel, kine).pourquoi.length, 'V1 : aucune raison « pour vous » sur une fête de Noël');
  // V4, Toulonnaise qui aime l'électro : la soirée DJ passe devant le marché de Noël plus proche.
  const ines = { interets: ['musique', 'arts', 'musique.electro', 'fetes.soirees'], passions: ['indie folk'], enfants: false };
  const dj = S({ titre: 'Soirée DJ', type: 'concert', themes: ['musique.electro.dj', 'fetes.soirees'], trajet: 30 });
  const marche = S({ titre: 'Marché de Noël', type: 'marche', themes: ['terroir.noel', 'fetes.noel', 'musique'], trajet: 5 });
  ok(classer([marche, dj], ines)[0].titre === dj.titre, 'V4 : électro devant le marché de Noël à 5 min');
  // V2, randonneur curieux d'astronomie : la conférence sur les étoiles passe devant le village de Noël d'un château.
  const bernard = { interets: ['patrimoine', 'nature', 'sciences.astronomie'], passions: [], enfants: false };
  const etoiles = S({ titre: 'Conférence – Vie et mort des étoiles', type: 'conference', themes: ['idees.conferences', 'sciences.astronomie'], trajet: 40 });
  const village = S({ titre: 'Village de Noël au Château', type: 'marche', themes: ['terroir.noel', 'fetes.noel'], trajet: 15 });
  ok(classer([village, etoiles], bernard)[0].titre === etoiles.titre, 'V2 : conférence sur les étoiles devant le village de Noël');
  // V5, parent d'une enfant de 3 ans : le conte du matin passe devant la marche nordique et la pièce du soir à 30 €.
  const thomas = { interets: ['nature', 'scene', 'scene.conte'], passions: [], enfants: true, ages: ['0-3'] };
  const conte = S({ titre: 'Contes musicaux de la Forêt', type: 'spectacle', themes: ['scene.conte.contes'], public: 'enfants', heure: '11 h', prix: '10 €', trajet: 5 });
  const marcheN = S({ titre: 'Challenge Marche Nordique', type: 'sport', themes: ['nature.randonnee.nordique'], heure: '8 h', trajet: 5 });
  const piece = S({ titre: 'Théâtre/Marionnettes - Nocturne', type: 'spectacle', themes: ['scene.conte.marionnettes'], public: 'enfants', heure: '19 h', prix: 'Plein tarif 30 €', trajet: 10 });
  const o5 = classer([marcheN, piece, conte], thomas).map(x => x.titre);
  ok(o5[0] === conte.titre && o5.indexOf(piece.titre) > 0 && o5.indexOf(marcheN.titre) > 0, `V5 : le conte d'abord (${o5.join(' | ')})`);
}
ok(agesRecoupent(['4-7'], [6, 10]) && !agesRecoupent(['13-'], [3, 6]) && agesRecoupent([], [3, 6]), 'âges : recoupement');
ok(themesDePassion('poterie').some(c => sousDe('arts.metiers-art.ceramique', c)), `poterie -> ${themesDePassion('poterie').join(',')}`);
ok(themesDePassion('Django Reinhardt').length === 0, 'texte libre inconnu : aucun thème, cherché tel quel dans le texte');

{
  // Plus d'une heure de route : après les sorties proches, même plus pertinente (V2 et V5, 09/12/2026).
  const jazz2 = { interets: ['musique.jazz'], passions: [], enfants: null };
  const loinJ = S({ titre: 'Festival de jazz', themes: ['musique.jazz'], trajet: 95 });
  const pres = S({ titre: 'Expo', themes: [], trajet: 20 });
  ok(classer([loinJ, pres], jazz2)[0].titre === 'Expo', 'à plus d\'une heure : après les sorties proches');
}

// 2. Taxonomie
const niveaux = [1, 2, 3].map(n => NOEUDS.filter(x => x.niveau === n).length);
ok(NOEUDS.length >= 300, `taxonomie : ${NOEUDS.length} nœuds (${niveaux.join(' / ')} par niveau)`);
ok(new Set(NOEUDS.map(x => x.code)).size === NOEUDS.length, 'codes uniques');
ok(NOEUDS.every(x => x.syn.length > 0), 'chaque nœud a des synonymes');
ok(NOEUDS.every(x => !x.parent || NOEUD.has(x.parent)), 'chaque parent existe');
const pro = NOEUDS.filter(x => x.domaine === 'pro' && x.niveau === 2).map(x => x.code.split('.')[1]);
for (const t of ['salons', 'reseautage', 'conferences', 'formation', 'emploi', 'entrepreneuriat', 'numerique', 'agriculture', 'btp', 'tourisme', 'sante-social', 'artisanat', 'commerce', 'associations', 'institutions'])
  ok(pro.includes(t), `Professionnel > ${NOEUD.get('pro.' + t)?.nom ?? t}`);
ok(DOMAINES.length >= 20, `${DOMAINES.length} grands domaines`);

// 3. Lexique
const F = lex as unknown as { codes: string[]; termes: [string, number[], string][] };
ok(F.termes.length >= 10000, `lexique : ${F.termes.length} termes (${Object.entries(COMPTES_SOURCES).map(([k, v]) => `${k} ${v}`).join(', ')})`);
ok(F.codes.every(c => NOEUD.has(c)), 'chaque code du lexique existe dans la taxonomie');
const ex = (q: string, attendu: string) => {
  const r = chercherInterets(q, 30);
  const tout = [...r.noeuds.map(x => x.nom), ...r.termes.map(x => x.t)].map(x => x.toLowerCase());
  ok(tout.some(x => x.includes(attendu)), `« ${q} » propose « ${attendu} » (${tout.slice(0, 4).join(' ; ')})`);
};
ex('jazz', 'jazz manouche'); ex('céram', 'céramique'); ex('kite', 'kitesurf'); ex('startup', 'start-up'); ex('vigne', 'viticulture'); ex('astro', 'astronomie');
ok(codesDuTerme('jazz manouche').includes('musique.jazz.manouche'), 'jazz manouche -> Concerts et musique › Jazz › Jazz manouche');

// 4. Étiquetage par règles
const tags = (titre: string, type = 'fete', resume = '', categories: string[] = []) => themesParRegles({ titre, type, resume, categories });
ok(tags('Concert de jazz manouche', 'concert').includes('musique.jazz.manouche'), 'jazz manouche étiqueté au sous-thème');
ok(tags('Marché provençal', 'marche').every(t => !t.startsWith('nature.randonnee')), 'marché sans « randonnée » (marche / marché)');
ok(tags('Salon de l\'emploi et de la formation', 'rencontre').some(t => t.startsWith('pro.')), 'salon de l\'emploi : branche Professionnel');
ok(tags('Trail de Noël', 'sport').includes('sport.course.trail') || tags('Trail de Noël', 'sport').some(t => t.startsWith('sport.')), 'trail : sport');

console.log(echecs ? `\n${echecs} ÉCHEC(S)` : '\nTout est bon.');
process.exit(echecs ? 1 : 0);

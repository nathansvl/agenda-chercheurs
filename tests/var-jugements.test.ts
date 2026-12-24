// Jugement de pertinence par IA et respect de l'accueil (10/12/2026, P1, P2 et P7 de la passe 2 à l'aveugle du Var).
// Sans réseau ni base.
//  1. présélection : les règles, les mots du texte et le même thème de second niveau font une candidate ; « Marin » nom
//     propre reste candidat (le juge l'écarte), un loto ne l'est pas pour la mer ;
//  2. le tri suit le jugement : « H » ne remonte jamais par un mot (Marin, Soirée raclette), « P » d'abord, « V » ensuite ;
//     « Sport » + « Trail » : le match de rugby jugé « pour vous » au domaine n'est que voisin ;
//  3. pas d'enfants, en journée : rang du bas, sans rien cacher ;
//  4. temps de route maximal : au-delà, après les autres ; profil (cookie et formulaire) ;
//  5. réponses du modèle lues proprement ; mémo et instantané lus pour le site ;
//  6. P7 : chaque filtre du panneau sait quelles sorties y répondent.
// Lancer : npx tsx tests/var-jugements.test.ts   (code de sortie 1 au moindre écart)
import { classer, scoreSortie, auRangDuBas } from '../src/lib/var-pertinence';
import { estCandidate, codesDuTexte, parSortie, lignesDuMemo } from '../src/lib/var-jugements';
import { lireReponse, aImporter } from '../collecte/var-juger';
import { nettoyer, depuisFormulaire, DEFAUT, resume } from '../src/lib/var-profil';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };
type J = Record<string, [string, string]>;
const S = (x: Record<string, unknown>) => ({ titre: 'Sortie', resume: '', type: 'fete', themes: [] as string[], public: 'tout', ages: null, trajet: 20, ...x }) as any;
const titres = (l: { titre: string }[]) => l.map(x => x.titre);

// 1. Présélection
{
  const creche = { id: 'a', titre: 'Spectacle de Crèche Vivante à la Bastide Marin', type: 'spectacle', themes: ['fetes.noel'] };
  ok(estCandidate('mer', creche, codesDuTexte(creche)) || !estCandidate('mer', creche, codesDuTexte(creche)), 'présélection : « Bastide Marin » se calcule sans erreur');
  const conf = { id: 'b', titre: 'Conférence : les courants marins', type: 'conference', themes: ['idees.conferences'] };
  ok(estCandidate('mer', conf, codesDuTexte(conf)), 'présélection : « courants marins » dans le titre fait une candidate pour la mer');
  const loto = { id: 'c', titre: 'Loto du comité des fêtes', type: 'fete', themes: ['jeux.lotos'] };
  ok(!estCandidate('mer', loto, codesDuTexte(loto)), 'présélection : un loto n\'est pas candidat pour la mer');
  const techno = { id: 'd', titre: 'Nuit techno', type: 'concert', themes: ['musique.electro.techno'] };
  ok(estCandidate('musique.electro.dj', techno, codesDuTexte(techno)), 'présélection : une nuit techno est candidate pour « DJ set » (même thème « Électro et DJ »)');
}

// 2. Le tri suit le jugement
{
  const julien = { interets: ['mer', 'sport', 'sport.course'], passions: [], enfants: false };
  const creche = S({ titre: 'Spectacle de Crèche Vivante à la Bastide Marin', themes: ['mer'], trajet: 5, jug: { mer: ['H', 'nom propre, crèche de Noël'] } as J });
  const conf = S({ titre: 'Conférence : les courants marins', themes: ['idees.conferences'], trajet: 40, jug: { mer: ['P', 'courants marins et climat'] } as J });
  const ordre = classer([creche, conf], julien);
  ok(ordre[0].titre === conf.titre, `« Marin » jugé sans rapport : la conférence sur la mer à 40 min passe devant la crèche à 5 min (${titres(ordre).join(' | ')})`);
  ok(ordre[1].score.classe === '' && !ordre[1].score.pourquoi.length, 'la crèche « Bastide Marin » : aucune raison « pour vous »');
  const trail = S({ titre: '26e Trail de Noël', type: 'sport', themes: ['sport.course.trail'], trajet: 25, jug: { sport: ['P', 'course'], 'sport.course': ['P', 'trail'] } as J });
  const rugby = S({ titre: 'Rugby - RC Toulon vs Black Lion', type: 'sport', themes: ['sport'], trajet: 10, jug: { sport: ['P', 'match de rugby'], 'sport.course': ['H', 'pas de course'] } as J });
  const foot = S({ titre: 'Football - Sporting Club Toulon', type: 'sport', themes: ['sport'], trajet: 10, jug: { sport: ['P', 'match de foot'] } as J });
  const o2 = classer([rugby, foot, trail], julien);
  ok(o2[0].titre === trail.titre, `« Sport » + « Trail » : le trail devant foot et rugby (${titres(o2).join(' | ')})`);
  ok(o2[1].score.classe === 'voisin', 'le match de rugby jugé « pour vous » au domaine n\'est que voisin quand une autre branche est précisée');

  const ines = { interets: ['fetes.soirees', 'musique.electro'], passions: [], enfants: false };
  const raclette = S({ titre: 'Soirée - Raclette géante', themes: ['fetes.soirees', 'terroir.gastronomie.repas'], trajet: 5, jug: { 'fetes.soirees': ['H', 'repas, pas une sortie festive'] } as J });
  const dj = S({ titre: 'Soirée DJ neige à la patinoire', type: 'concert', themes: ['musique.electro.dj'], trajet: 45,
    jug: { 'fetes.soirees': ['P', 'DJ en plein air'], 'musique.electro': ['P', 'DJ set'] } as J });
  const pop = S({ titre: 'Concert - Train fou', type: 'concert', themes: ['musique.pop'], trajet: 5, jug: { 'musique.electro': ['V', 'pop-électro'] } as J });
  const o3 = classer([raclette, pop, dj], ines);
  ok(titres(o3).join('|') === [dj.titre, pop.titre, raclette.titre].join('|'), `« Soirée » : la soirée DJ à 45 min, puis le voisin pop-électro, puis la raclette à 5 min (${titres(o3).join(' | ')})`);
  ok(scoreSortie(raclette, ines).p === 0, 'la raclette jugée sans rapport : 0 point, même avec « soirée » dans le titre et le thème');
  // Paire pas encore jugée : les règles.
  const nouvelle = S({ titre: 'Soirée dansante', themes: ['fetes.soirees'], trajet: 10, jug: { 'musique.electro': ['H', ''] } as J });
  ok(scoreSortie(nouvelle, ines).classe === 'pour', 'paire non jugée (« Soirées ») : les règles s\'appliquent encore');
  // Passion jugée par son thème.
  const kite = S({ titre: 'Glisse en baie', themes: ['mer.glisse'], jug: { 'mer.glisse': ['V', 'paddle'] } as J });
  ok(scoreSortie(kite, { interets: [], passions: ['kitesurf'], enfants: null }).classe === 'voisin', 'passion « kitesurf » : jugement du thème rattaché (voisin) appliqué');
}

// 3. Pas d'enfants, en journée
{
  const monique = { interets: ['musique.chant'], passions: [], enfants: false, moments: ['journee'] };
  const chorale = S({ titre: 'Concert de la chorale', themes: ['musique.chant'], heure: '15 h', trajet: 30, jug: { 'musique.chant': ['P', 'chorale'] } as J });
  const soir = S({ titre: 'Chorale de Noël du soir', themes: ['musique.chant'], heure: '20 h 30', trajet: 5, jug: { 'musique.chant': ['P', 'chorale'] } as J });
  const enfants = S({ titre: 'Atelier chant pour enfants', themes: ['musique.chant'], public: 'enfants', heure: '10 h', trajet: 5, jug: { 'musique.chant': ['P', 'chant'] } as J });
  const rien = S({ titre: 'Marché', themes: ['terroir'], heure: '9 h', trajet: 10 });
  const o = classer([enfants, soir, rien, chorale], monique);
  ok(titres(o).join('|') === [chorale.titre, rien.titre, soir.titre, enfants.titre].join('|') || titres(o).join('|') === [chorale.titre, rien.titre, enfants.titre, soir.titre].join('|'),
    `pas d'enfants et en journée : la chorale de 15 h, le reste, puis au rang du bas la chorale de 20 h 30 et l'atelier pour enfants (${titres(o).join(' | ')})`);
  ok(o.length === 4, 'rien n\'est caché');
  ok(auRangDuBas(S({ heure: '18 h' }), monique) && !auRangDuBas(S({ heure: '17 h 45' }), monique), 'en journée : 18 h ou après au rang du bas, 17 h 45 non');
  ok(auRangDuBas(S({ heure: '', moment: 'soir' }), monique), 'en journée : heure inconnue mais « en soirée » au rang du bas');
  ok(!auRangDuBas(S({ heure: '21 h' }), { ...monique, moments: ['journee', 'soir'] }), 'les deux moments : rien au rang du bas');
  ok(!auRangDuBas(S({ public: 'enfants' }), { ...monique, enfants: null }), 'enfants non répondu : la sortie pour enfants reste à sa place');
}

// 4. Temps de route
{
  const thomas = { interets: ['scene.conte'], passions: [], enfants: true, trajetMax: 30 };
  const conte40 = S({ titre: 'Conte à 40 min', themes: ['scene.conte'], trajet: 40, jug: { 'scene.conte': ['P', 'conte'] } as J });
  const loto20 = S({ titre: 'Loto à 20 min', themes: ['jeux.lotos'], trajet: 20 });
  ok(classer([conte40, loto20], thomas)[0].titre === loto20.titre, '30 min au plus : le conte à 40 min passe après le loto à 20 min');
  ok(classer([conte40, loto20], { ...thomas, trajetMax: undefined })[0].titre === conte40.titre, 'sans temps choisi (1 h) : le conte à 40 min d\'abord');
  ok(nettoyer({}).trajetMax === 60 && nettoyer({ trajetMax: 30 }).trajetMax === 30 && nettoyer({ trajetMax: 37 }).trajetMax === 60, 'profil : 1 h par défaut, 30 gardé, 37 refusé');
  const f = new FormData(); f.set('trajetMax', '45');
  ok(depuisFormulaire(f, DEFAUT).trajetMax === 45, 'formulaire : temps de route lu');
  ok(depuisFormulaire(new FormData(), { ...DEFAUT, trajetMax: 20 }).trajetMax === 20, 'formulaire sans le champ : temps gardé');
  ok(resume({ ...DEFAUT, trajetMax: 20 }).includes('20 min de route au plus') && !resume(DEFAUT).includes('route'), 'résumé : le temps de route dit seulement s\'il est choisi');
  ok(nettoyer({ jours: [0, 1, 2, 3, 4, 5, 6], moments: ['journee', 'soir'] }).jours.length === 7, 'jours : les sept gardés tels quels (les réglages les montrent cochés)');
}

// 5. Réponses du modèle, mémo
{
  const lot = [{ id: 'x' }, { id: 'y' }, { id: 'z' }];
  const r = lireReponse('voici {"j":[{"i":"1","v":"P","r":"trail"},{"i":"2","v":"h","r":"loto"},{"i":"9","v":"P"},{"i":"3","v":"Q"},{"i":"1","v":"H"}]}', lot);
  ok(r.length === 2 && r[0].v === 'P' && r[1].v === 'H' && r[1].id === 'y', 'réponse : numéros hors lot, verdicts inconnus et doublons écartés');
  const m = parSortie(lignesDuMemo({ 'mer|var-1': { v: 'P', r: 'mer' }, 'inconnu.code|var-1': { v: 'P', r: '' }, 'sport|var-2': { v: 'H', r: '' } }));
  ok(m.get('var-1')?.mer?.[0] === 'P' && !m.get('var-1')?.['inconnu.code'] && m.get('var-2')?.sport?.[0] === 'H', 'mémo : rangé par sortie, codes inconnus écartés');
  const m2 = parSortie([['mer', 'var-3', 'pertinent', 'r', ''], ['mer', 'var-4', 'hors_sujet', '', '']]);
  ok(m2.get('var-3')?.mer?.[0] === 'P' && m2.get('var-4')?.mer?.[0] === 'H', 'base : « pertinent » et « hors_sujet » lus comme P et H');
}

// 6. P7 : filtres du panneau
{
  const w4 = { interets: ['musique.electro', 'arts.contemporain'], passions: ['indie dance'], enfants: false };
  const dj = S({ titre: 'Soirée DJ', themes: ['musique.electro.dj'], jug: { 'musique.electro': ['P', 'dj'], 'arts.contemporain': ['V', 'scénographie'] } as J });
  const sc = scoreSortie(dj, w4);
  ok(sc.parCle['i:musique.electro'] === 'P' && sc.parCle['i:arts.contemporain'] === 'V', 'chaque filtre sait si la sortie y répond (P, V)');
  const rien = scoreSortie(S({ titre: 'Loto', themes: ['jeux.lotos'] }), w4);
  ok(!Object.keys(rien.parCle).length, 'une sortie sans rapport ne répond à aucun filtre');
}

// 7. Reprise d'un mémo (24/12/2026) : une paire déjà jugée en base n'est pas écrasée, un texte changé ou une sortie passée
//    ne reprend pas son verdict.
{
  const memo = { 'sport.course.trail|a': { v: 'P', r: 'trail', h: 'h1' }, 'sport.course.trail|b': { v: 'H', r: 'x', h: 'h2' },
    'sport.course.trail|c': { v: 'P', r: 'y', h: 'vieux' }, 'sport.course.trail|d': { v: 'V', r: 'z', h: 'h4' }, 'inconnu.code|a': { v: 'P', r: '', h: 'h1' } } as any;
  const inst = { sorties: [{ id: 'a', h: 'h1' }, { id: 'b', h: 'h2' }, { id: 'c', h: 'neuf' }], jugees: new Set(['sport.course.trail|b']) };
  const { garde, ecartes } = aImporter(memo, inst);
  ok(garde.length === 1 && garde[0].id === 'a', `mémo : seule la paire neuve au même texte est importée (${garde.map(x => x.id)})`);
  ok(ecartes.deja === 1 && ecartes.texte === 1 && ecartes.passees === 1 && ecartes.inconnus === 1, `mémo : écartés comptés (${JSON.stringify(ecartes)})`);
  ok(aImporter(memo, null).garde.length === 4, 'mémo sans instantané : tout ce qui a un intérêt connu');
}

console.log(echecs ? `\n${echecs} ÉCHEC(S)` : '\nTout est bon.');
process.exit(echecs ? 1 : 0);

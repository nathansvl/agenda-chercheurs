// Course à pied, trail et trek dans le Var (24/12/2026) : les sorties de running.life (collecte/var_reperage/running.py)
// sont rangées sous le bon intérêt, et un profil trail, route ou trek les voit dans le bon ordre. Sans réseau ni base.
// Cause corrigée (mesurée le 24/12 sur l'instantané du Var) : « Course sur route », la catégorie que running.py pose sur
// toute course qui n'est pas un trail, était un synonyme du seul parent sport.course ; l'Ekiden de Toulon, le Semi des
// Hameaux de Pierrefeu ou La Foulée Flayoscaise n'avaient donc que sport.course, et un profil « Courses sur route » les
// comptait comme « plus générales que l'intérêt » (1 point au lieu de 3). « foulée » au singulier manquait aussi.
// Lancer : npx tsx tests/var-courses.test.ts   (code de sortie 1 au moindre écart)
import { themesParRegles } from '../src/lib/var-themes';
import { scoreSortie, classer } from '../src/lib/var-pertinence';

let echecs = 0;
const ok = (cond: unknown, quoi: string) => { if (!cond) echecs++; console.log((cond ? 'ok    ' : 'ÉCHEC ') + quoi); };
const ROUTE = ['Course sur route', 'Course à pied'], TRAIL = ['Trail', 'Course à pied'];
const course = (titre: string, categories: string[]) => themesParRegles({ titre, type: 'sport', categories });

// 1. Étiquetage par règles des courses de running.life (titres et catégories réels du 24/12/2026)
for (const t of ['Ekiden de Toulon', 'La Foulée Flayoscaise', 'Semi des Hameaux de Pierrefeu', "L'Ayguadoise", 'Bol d’Or Run']) {
  const th = course(t, ROUTE);
  ok(th.includes('sport.course.route') && !th.includes('sport.course'), `${t} : sport.course.route (${th.join(', ')})`);
}
for (const t of ['Trail des Grizzlys', 'La montée du Faron', 'Trail Man - Bras']) {
  const th = course(t, TRAIL);
  ok(th.includes('sport.course.trail') && !th.includes('sport.course.route'), `${t} : sport.course.trail (${th.join(', ')})`);
}
ok(course('Semi Marathon de Hyères', ROUTE).includes('sport.course.route'), 'Semi Marathon de Hyères : toujours sur route');
// Garde-fou : « foulée » ne fait pas une course d'une sortie qui n'est pas du sport.
ok(!themesParRegles({ titre: 'Dans la foulée de Cézanne, visite guidée', type: 'visite' }).some(c => c.startsWith('sport')), 'visite « dans la foulée de » : pas de sport');

// 2. Ordre pour trois profils du Var (cookie aa_var, sans compte)
const S = (titre: string, themes: string[], type = 'sport') => ({ titre, resume: '', type, themes, public: 'tout', ages: null, trajet: 25 });
const sans = { passions: [], enfants: false };
const ekiden = S('Ekiden de Toulon', course('Ekiden de Toulon', ROUTE));
const grizzlys = S('Trail des Grizzlys', course('Trail des Grizzlys', TRAIL));
const rando = S('Randonnée au sommet des Barres de Cuers', ['nature.randonnee'], 'nature');
const trek = S('Traversée du massif des Maures en deux jours, nuit en bivouac', themesParRegles({ titre: 'Traversée du massif des Maures en deux jours, nuit en bivouac', type: 'nature' }), 'nature');
const loto = S('Loto du comité des fêtes', ['jeux.lotos'], 'fete');
const route = { ...sans, interets: ['sport.course.route'] }, trailP = { ...sans, interets: ['sport.course.trail'] }, trekP = { ...sans, interets: ['nature.randonnee.trek'] };
ok(scoreSortie(ekiden, route).p === 3, `route : l'Ekiden vaut 3 points (${scoreSortie(ekiden, route).p})`);
ok(classer([loto, grizzlys, ekiden], route)[0].titre === ekiden.titre, 'route : l\'Ekiden en tête');
ok(classer([loto, ekiden, grizzlys], trailP)[0].titre === grizzlys.titre, 'trail : le trail en tête, devant la course sur route');
ok(scoreSortie(ekiden, trailP).p < scoreSortie(grizzlys, trailP).p, 'trail : une course sur route compte moins qu\'un trail');
ok(trek.themes.includes('nature.randonnee.trek'), `trek : bivouac et traversée rangés en trek (${trek.themes.join(', ')})`);
const o = classer([loto, ekiden, rando, trek], trekP).map(x => x.titre);
ok(o[0] === trek.titre && o[1] === rando.titre, `trek : le trek, puis la randonnée, avant le reste (${o.join(' | ')})`);

console.log(echecs ? `\n${echecs} échec(s)` : '\ntout est bon');
process.exit(echecs ? 1 : 0);

// Accueil à intérêts précis du Var (14/12/2026) : données du mur, comptage des cinq, refus doux, émojis, moteur du mur.
// Usage : npx tsx tests/var-accueil.test.ts (code de sortie 1 au moindre écart ; lit l'instantané local, jamais la base :
// sans instantané récent, les contrôles qui demandent des sorties sont sautés et le dit).
import { readFileSync } from 'node:fs';
import { donneesMur, nombrePrecis, aCompleter, termesGeneraux, choixDuProfil, MIN_PRECIS } from '../src/lib/var-accueil';
import { emojiInteret, interetsAvecEmojis } from '../src/lib/var-emojis';
import { NOEUDS, DOMAINES, emojiDe } from '../src/lib/var-themes';

let echecs = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'ok    ' : 'ÉCHEC ') + m); if (!c) echecs++; };

// Comptage : les domaines ne comptent pas, thèmes, sous-thèmes et textes comptent.
ok(MIN_PRECIS === 5, 'minimum de cinq');
ok(nombrePrecis({ interets: ['musique', 'mer'], passions: [] }) === 0, 'deux domaines : 0 intérêt précis');
ok(nombrePrecis({ interets: ['musique.jazz', 'mer'], passions: ['Brassens'] }) === 2, 'un thème, un domaine, un texte : 2');
ok(aCompleter({ interets: ['musique.jazz'], passions: [] }), 'un seul intérêt précis : à compléter');
ok(!aCompleter({ interets: ['musique.jazz', 'mer.plongee'], passions: ['Brassens', 'kitesurf', 'vigne'] }), 'cinq : rien à compléter');
// Une seule règle de comptage (14/12/2026) : src/lib/var-precis.js, embarquée dans la page et importée par le serveur.
const VP = (globalThis as any).VarPrecis;
ok(!!VP && VP.MIN === MIN_PRECIS, 'var-precis.js chargé côté serveur, même minimum');
ok(nombrePrecis({ interets: ['musique.jazz', 'pas.un.code', 'mer'], passions: ['vigne'] }) === 2, 'un code inconnu ne compte pas');
for (const p of [{ interets: ['musique', 'musique.jazz', 'mer.plongee'], passions: ['Brassens'] }, { interets: ['sport', 'mer'], passions: [] }])
  ok(nombrePrecis(p) === VP.nombre(p.interets, p.passions), `serveur et page comptent pareil (${p.interets.join(', ')})`);
ok(readFileSync('src/components/var/MurInterets.astro', 'utf8').includes("var-precis.js?raw"), 'la page embarque var-precis.js');

// Refus doux : les mots trop généraux mènent à leur domaine, jamais un thème précis.
const G = termesGeneraux();
ok(G['musique'] === 'musique', '« musique » est trop général');
ok(!('jazz' in G) && !('theatre' in G), '« jazz » et « théâtre » (thèmes) ne sont pas refusés');

// Émojis : un par domaine et par thème ; un sous-thème hérite.
ok(DOMAINES.every(d => !!emojiDe(d.code)), `les ${DOMAINES.length} domaines ont un émoji`);
ok(NOEUDS.filter(n => n.niveau === 2).every(n => !!emojiDe(n.code)), 'tous les thèmes ont un émoji');
const sous = NOEUDS.find(n => n.niveau === 3)!;
ok(emojiDe(sous.code) === emojiDe(sous.code.split('.').slice(0, 2).join('.')), `sous-thème ${sous.code} : émoji de son thème`);
ok(emojiInteret('musique.jazz') === emojiInteret('Jazz'), 'émoji par code ou par nom');
ok(interetsAvecEmojis({ interets: ['musique.jazz'], passions: [] }).startsWith(emojiDe('musique.jazz') + ' jazz'), 'intro du mail avec émoji');

// Profil existant -> choix du mur
const ch = choixDuProfil({ interets: ['musique', 'musique.jazz'], passions: ['Brassens'] });
ok(ch.length === 3 && ch.some(c => c.domaine) && ch.some(c => c.passion), 'choixDuProfil : domaine, thème et texte');

// Données du mur et moteur
const D = donneesMur();
ok(D.dom.length === DOMAINES.length, 'portes : les 24 domaines');
const json = JSON.stringify(D);
ok(json.length < 200_000, `données embarquées : ${Math.round(json.length / 1024)} Ko (moins de 200)`);
// eslint-disable-next-line no-new-func
new Function(readFileSync('public/var-mur-moteur.js', 'utf8'))();
const M = (globalThis as any).VarMur.creer(JSON.parse(json));
ok(M.compte === VP.compte, 'moteur du mur : même fonction de comptage que le serveur');
ok(M.nombre([{ t: 'Musique', code: 'musique', domaine: true }, { t: 'Jazz', code: 'musique.jazz' }]) === 1, 'moteur : un domaine ne compte pas');
ok(M.general('Musique') === 'musique' && !M.general('jazz'), 'moteur : refus doux de « Musique », pas de « jazz »');
ok(M.precisDe('mer', 8).length > 0, 'moteur : une porte ouvre des thèmes précis');
if (D.so.length) {
  const choix = [{ t: 'Jazz', code: 'musique.jazz' }, { t: 'Plongée', code: 'mer.plongee' }];
  const t0 = performance.now();
  const ins = M.inspirer(choix); const ap = M.apercu(choix); M.ouverture(choix);
  const ms = performance.now() - t0;
  ok(ins.length > 0 && ins.every((g: any) => g.items.every((i: any) => !!i.note)), 'suggestions : chacune dit d\'où elle vient');
  ok(ap.total > 0, `aperçu : ${ap.total} sorties`);
  ok(ms < 50, `un toucher en ${ms.toFixed(1)} ms (moins de 50)`);
} else console.log('saut  aucune sortie dans l\'instantané local (absent ou de plus de 36 h)');

console.log(echecs ? `${echecs} échec(s)` : 'tout est bon');
process.exit(echecs ? 1 : 0);

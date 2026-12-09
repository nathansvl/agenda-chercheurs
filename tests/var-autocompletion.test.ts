// Autocomplétion des centres d'intérêt du Var : recherches citées par les testeurs V1 à V7 (09/12/2026).
// Usage : npx tsx tests/var-autocompletion.test.ts (code de sortie 1 au moindre écart ; aucune lecture de la base).
import { chercherInterets } from '../src/lib/var-lexique';

let echecs = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'ok    ' : 'ÉCHEC ') + m); if (!c) echecs++; };
/** Les propositions dans l'ordre où la route les reçoit : thèmes de la taxonomie, puis termes du lexique. */
const props = (q: string) => { const r = chercherInterets(q, 30); return [...r.noeuds.map(x => ({ t: x.nom, code: x.code })), ...r.termes.map(x => ({ t: x.t, code: x.codes.join(' ') }))]; };
const noms = (q: string) => props(q).map(x => x.t.toLowerCase());
const codes = (q: string) => chercherInterets(q, 30).noeuds.map(x => x.code);

// Bruit savant
ok(!noms('formation').some(t => /formation des mots|galaxies/.test(t)), '« formation » ne propose ni « formation des mots » ni les galaxies');
ok(noms('formation').slice(0, 3).includes('formation'), '« formation » propose le thème Formation');
// Mot entier
ok(!noms('indie').some(t => /indien/.test(t)), '« indie » ne propose plus « pop indienne » ni « théâtre indien »');
ok(noms('indie').some(t => t.startsWith('indie ')), '« indie » propose « indie folk »');
// Festival : les festivals d'abord, pas la gastronomie
const fest = chercherInterets('festival', 30);
ok(fest.noeuds.length > 0 && !fest.noeuds[0].code.startsWith('terroir'), `« festival » : premier thème hors gastronomie (${fest.noeuds[0]?.code})`);
ok(!fest.termes.some(x => x.k === 'festival'), '« festival » : le terme du lexique rangé sous la gastronomie s\'efface');
// Synonymes
const attendus: [string, string][] = [
  ['cétacés', 'mer.vie-marine'], ['dauphins', 'mer.vie-marine'], ['baleines', 'mer.vie-marine'], ['biologie marine', 'mer.vie-marine'],
  ['meetup', 'pro.reseautage'], ['afterwork', 'pro.reseautage'], ['after work', 'pro.reseautage'], ['coworking', 'pro.reseautage'],
  ['réseautage', 'pro.reseautage'], ['aquagym', 'sport.nautique'], ['électro', 'musique.electro'], ['electro', 'musique.electro'],
  ['spectacle jeunesse', 'scene.jeune-public'],
];
for (const [q, c] of attendus) ok(codes(q).includes(c), `« ${q} » propose ${c}`);
ok(codes('soirée').some(c => c.startsWith('soirees') || c.includes('soir')), '« soirée » propose les soirées');
// Plusieurs mots sans correspondance exacte : le mot porteur
ok(codes('conférence océan').includes('mer'), '« conférence océan » retombe sur la mer');

console.log(echecs ? `\n${echecs} échec(s)` : '\nTout est bon.');
process.exit(echecs ? 1 : 0);

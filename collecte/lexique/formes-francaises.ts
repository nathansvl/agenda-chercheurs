// Formes françaises du lexique (14/12/2026, suggestions de sujets), lues par src/lib/suggestions.ts pour proposer « océan »
// plutôt que « ocean » dans l'interface française, et ne pas y proposer « Territory » ni « Print Culture ».
//   - formes : clé normalisée -> forme écrite, pour les termes que le lexique connaît en français (HAL, CNU, Wikidata) ;
//   - mots : vocabulaire français, mot par mot, avec sa forme écrite (accents). Les libellés français de Wikidata comptent
//     des titres restés en anglais (« Clean Water Act ») : un mot n'en fait partie que s'il apparaît dans des formes qui
//     portent une marque du français (accent, mot outil), au moins 1,2 fois pour 100 emplois dans les formes anglaises
//     (mesuré : « law » 0,1, « management » 1,1 écartés ; « global » 1,9, « public » 2,3, « international » 3,5 gardés).
// Le lexique complet (7 Mo, 188 000 clés) coûtait 0,5 s de normalisation au premier appel ; ce fichier n'en garde que l'utile.
// Usage : npx tsx collecte/lexique/formes-francaises.ts (à relancer après collecte/lexique/construire.mjs).
import fs from 'node:fs';
import { normaliser } from '../../src/lib/tri';
const lex = JSON.parse(fs.readFileSync('src/data/lexique.json', 'utf8'));
const champs = JSON.parse(fs.readFileSync('src/data/lexique-champs.json', 'utf8'));
const MARQUE = /[éèêàâîôûùçœ]|\b(de|des|du|la|le|les|et|en|aux|au|d|l)\b/i;
const formes = new Map<string, string>();
// Les sujets d'abord, écrits comme dans une phrase (« travail », « Maghreb ») ; les domaines portent une majuscule de titre.
for (const [liste, titre] of [[champs.sujets, false], [lex.sujets, false], [champs.domaines, true], [lex.domaines, true]] as const) for (const [t, l] of liste ?? []) {
  if (l !== 'fr' || typeof t !== 'string') continue;
  const k = normaliser(t);
  if (k && !formes.has(k)) formes.set(k, titre ? t.charAt(0).toLocaleLowerCase('fr') + t.slice(1) : t);
}
const fr = new Map<string, Map<string, number>>(), en = new Map<string, number>();
for (const liste of [champs.sujets, lex.sujets, champs.domaines, lex.domaines]) for (const [t, l] of liste ?? []) {
  if (typeof t !== 'string') continue;
  if (l === 'fr') {
    if (!MARQUE.test(t.replace(/['’]/g, ' '))) continue;
    for (const m of t.matchAll(/[\p{L}\p{N}]+/gu)) {
      const n = normaliser(m[0]); if (!n || n.includes(' ')) continue;
      const w = m[0] === m[0].toUpperCase() && m[0].length > 1 ? m[0] : m[0].charAt(0).toLocaleLowerCase('fr') + m[0].slice(1);
      const c = fr.get(n) ?? new Map<string, number>(); c.set(w, (c.get(w) ?? 0) + 1); fr.set(n, c);
    }
  } else if (l === 'en') for (const n of new Set(normaliser(t).split(' '))) en.set(n, (en.get(n) ?? 0) + 1);
}
const mots: [string, string][] = [];
for (const [n, c] of fr) {
  const total = [...c.values()].reduce((a, b) => a + b, 0);
  if (total / ((en.get(n) ?? 0) + 1) < 0.012) continue;
  mots.push([n, [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]]);
}
mots.sort((a, b) => a[0].localeCompare(b[0]));
fs.writeFileSync('src/data/lexique-fr.json', JSON.stringify({ formes: [...formes].sort((a, b) => a[0].localeCompare(b[0])), mots }));
console.log(formes.size, 'formes françaises,', mots.length, 'mots');

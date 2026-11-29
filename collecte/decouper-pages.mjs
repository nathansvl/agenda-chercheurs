// Découpe pages.json en lots (30/11/2026) : un seul agent pour 248 pages n'en lisait qu'une partie, et toutes étaient
// marquées analysées. Chaque lot va dans <racine>/lot-NN/zone-sources/pages.json, avec la liste de ses adresses.
//   node collecte/decouper-pages.mjs <pages.json> <racine> [taille=10]
import fs from 'node:fs';
import path from 'node:path';
const [, , fichier, racine, t] = process.argv;
const taille = Number(t) || 10;
const tout = JSON.parse(fs.readFileSync(fichier, 'utf8'));
let n = 0;
for (let i = 0; i < tout.pages.length; i += taille) {
  const d = path.join(racine, 'lot-' + String(++n).padStart(2, '0'), 'zone-sources');
  fs.mkdirSync(d, { recursive: true });
  const pages = tout.pages.slice(i, i + taille);
  fs.writeFileSync(path.join(d, 'pages.json'), JSON.stringify({ ...tout, pages }, null, 1));
  fs.writeFileSync(path.join(d, 'urls.json'), JSON.stringify(pages.map(p => p.url)));
}
console.log(`${tout.pages.length} pages en ${n} lots de ${taille} au plus.`);

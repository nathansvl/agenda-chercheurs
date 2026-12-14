// SEC01 (revue du 14/12/2026) : aucune adresse d'inscrit réel dans les fichiers suivis par git (le dépôt est public). Deux
// adresses de vraies personnes étaient restées dans un test du 08/12. À lancer avant un commit qui touche aux tests ou aux
// exemples. Lecture seule : une requête (transaction read only) sur auth."user", aucune adresse affichée en clair.
// Usage : node --env-file=.env.local tests/adresses-depot.test.mjs (code de sortie 1 si une adresse est trouvée).
import pg from 'pg';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// Adresses publiques assumées : l'administrateur du site (src/lib/rapport-usage.ts), les adresses du projet.
const PERMISES = new Set(['nathan.srvl@gmail.com', 'auxaguets.collecte@gmail.com']);
const racine = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();
const c = new pg.Client({ connectionString: process.env.DATABASE_URL_UNPOOLED });
await c.connect();
await c.query('begin transaction read only');
const inscrits = (await c.query(`select lower(email) e from auth."user" where not app.est_compte_test(email)`)).rows
  .map(r => r.e).filter(e => e && !PERMISES.has(e));
await c.query('rollback'); await c.end();

const fichiers = execFileSync('git', ['ls-files', '-z'], { cwd: racine, encoding: 'utf8' }).split('\0').filter(Boolean);
let trouves = 0;
for (const f of fichiers) {
  let texte;
  try { const b = fs.readFileSync(path.join(racine, f)); if (b.length > 20e6 || b.includes(0)) continue; texte = b.toString('utf8').toLowerCase(); } catch { continue; }
  for (const e of inscrits) if (texte.includes(e)) {
    trouves++;
    const [loc, dom] = e.split('@');
    console.log(`ÉCHEC adresse d'inscrit dans ${f} : ${loc.slice(0, 2)}…@${dom}`);
  }
}
console.log(`${trouves ? 'ÉCHEC' : 'OK '} ${inscrits.length} adresses d'inscrits cherchées dans ${fichiers.length} fichiers suivis : ${trouves} trouvée(s)`);
if (trouves) process.exitCode = 1;

// Empreinte du code qui calcule la préparation du tri rangée dans l'instantané (08/12/2026, preCalculer de src/lib/tri.ts) :
// écrite par collecte/instantane.ts, comparée au build par collecte/instantane-telecharger.mjs. Fins de ligne ignorées.
import fs from 'node:fs';
import crypto from 'node:crypto';
export const FICHIERS_PRE = ['src/lib/tri.ts'];
export const empreinteCode = () => crypto.createHash('sha1')
  .update(FICHIERS_PRE.map(f => fs.readFileSync(f, 'utf8').replace(/\r/g, '')).join('\n')).digest('hex').slice(0, 16);

// Agenda préparé au build (14/12/2026, src/lib/etat-prepare.ts) : empreinte de tout le code et de toutes les données qui
// peuvent changer la préparation (src/lib et src/data, fichiers triés, fins de ligne ignorées). Écrite dans l'état par
// collecte/etat-prepare.ts et posée dans le bundle par astro.config.mjs (define) : un état préparé par un autre code est ignoré.
import path from 'node:path';
const DOSSIERS_ETAT = ['src/lib', 'src/data'];
function fichiers(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap(x => x.isDirectory() ? fichiers(path.join(d, x.name)) : [path.join(d, x.name)]);
}
export const empreinteEtat = () => {
  const h = crypto.createHash('sha1');
  for (const f of DOSSIERS_ETAT.flatMap(fichiers).map(f => f.replace(/\\/g, '/')).sort()) {
    h.update(f + '\n');
    const b = fs.readFileSync(f);
    h.update(/\.(ts|js|mjs|json|astro|txt|css|svg)$/.test(f) ? b.toString('utf8').replace(/\r/g, '') : b);
  }
  return h.digest('hex').slice(0, 16);
};

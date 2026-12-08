// Empreinte du code qui calcule la préparation du tri rangée dans l'instantané (08/12/2026, preCalculer de src/lib/tri.ts) :
// écrite par collecte/instantane.ts, comparée au build par collecte/instantane-telecharger.mjs. Fins de ligne ignorées.
import fs from 'node:fs';
import crypto from 'node:crypto';
export const FICHIERS_PRE = ['src/lib/tri.ts'];
export const empreinteCode = () => crypto.createHash('sha1')
  .update(FICHIERS_PRE.map(f => fs.readFileSync(f, 'utf8').replace(/\r/g, '')).join('\n')).digest('hex').slice(0, 16);

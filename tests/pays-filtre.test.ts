// 14/12/2026 : filtre « En France » ou « À l'étranger » (idée du responsable d'univ-droit). Une visio suit le pays de l'événement ;
// un pays inconnu n'est d'aucun côté.   npx tsx tests/pays-filtre.test.ts
import { cotePays } from '../src/lib/lieux';
const cas: [{ pays?: string | null; en_ligne?: boolean }, string][] = [
  [{ pays: 'FR' }, 'france'], [{ pays: 'fr' }, 'france'], [{ pays: 'BE' }, 'etranger'], [{ pays: 'CA', en_ligne: true }, 'etranger'],
  [{ pays: 'FR', en_ligne: true }, 'france'], [{ pays: '' }, ''], [{ pays: null }, ''], [{}, '']];
let echecs = 0;
for (const [e, attendu] of cas) {
  const r = cotePays(e);
  if (r !== attendu) echecs++;
  console.log((r === attendu ? 'ok    ' : 'ÉCHEC ') + JSON.stringify(e) + ' => ' + JSON.stringify(r));
}
process.exit(echecs ? 1 : 0);

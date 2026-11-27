// Le point de départ retenu est la bonne commune, jamais une rue ni un homonyme lointain.
import { chercherLieu } from '../src/lib/lieux';
const attendus: [string, string][] = [['Saint-Étienne Châteaucreux', 'Saint-Étienne'], ['Paris Sorbonne', 'Paris'], ['Lyon Part-Dieu', 'Lyon'],
  ['Lyon Guillotière', 'Lyon'], ['Clermont-Ferrand', 'Clermont-Ferrand'], ['Grenoble', 'Grenoble'], ['Saint-Étienne', 'Saint-Étienne'], ['Oxford', 'Oxford'], ['Bruxelles', 'Bruxelles']];
let echecs = 0;
for (const [q, ville] of attendus) {
  const r = await chercherLieu(q);
  const ok = !!r && r.libelle.startsWith(ville);
  if (!ok) echecs++;
  console.log((ok ? 'ok    ' : 'ÉCHEC ') + q + ' => ' + JSON.stringify(r));
}
process.exit(echecs ? 1 : 0);

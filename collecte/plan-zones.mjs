// Liste des zones à explorer pour ce passage, au format d'une matrice GitHub Actions.
// Usage : node collecte/plan-zones.mjs [auto|base|tout|<zone1>;<zone2>]
//  auto : première semaine du mois, les mensuelles, plus les trimestrielles en janvier, avril, juillet et octobre ; sinon rien.
//  base : les mensuelles et l'international ; tout : toutes les zones ; sinon la liste donnée, séparée par des points-virgules.
import fs from 'node:fs';
const Z = JSON.parse(fs.readFileSync(new URL('./zones.json', import.meta.url), 'utf8'));
const mode = (process.argv[2] || 'auto').trim();
const d = new Date();
let zones = [];
if (mode === 'tout') zones = [...Z.mensuelles, ...Z.trimestrielles, ...Z.international];
else if (mode === 'base') zones = [...Z.mensuelles, ...Z.international];
else if (mode === 'auto') {
  if (d.getUTCDate() <= 7) {
    zones = [...Z.mensuelles, ...Z.international];
    if ([0, 3, 6, 9].includes(d.getUTCMonth())) zones.push(...Z.trimestrielles);
  }
} else zones = mode.split(';').map(s => s.trim()).filter(Boolean);
process.stdout.write(JSON.stringify(zones));

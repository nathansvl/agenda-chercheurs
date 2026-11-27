// Liste des zones à explorer pour ce passage, au format d'une matrice GitHub Actions.
// Usage : node collecte/plan-zones.mjs [auto|base|tout|<zone1>;<zone2>]
//  auto : première semaine du mois, les mensuelles et un tiers des trimestrielles et du monde (chacune revient tous les trois mois) ; sinon rien.
//  base : les mensuelles et l'international ; tout : toutes les zones ; sinon la liste donnée, séparée par des points-virgules.
import fs from 'node:fs';
const Z = JSON.parse(fs.readFileSync(new URL('./zones.json', import.meta.url), 'utf8'));
const mode = (process.argv[2] || 'auto').trim();
const d = new Date();
let zones = [];
if (mode === 'tout') zones = [...Z.mensuelles, ...Z.trimestrielles, ...Z.monde, ...Z.international];
else if (mode === 'base') zones = [...Z.mensuelles, ...Z.international];
else if (mode === 'auto') {
  if (d.getUTCDate() <= 7) {
    zones = [...Z.mensuelles, ...Z.international];
    // Lissage du coût (choix de Nathan du 27/11/2026) : chaque mois un tiers des villes trimestrielles et du monde, chacune revient tous les trois mois.
    zones.push(...[...Z.trimestrielles, ...Z.monde].filter((_, i) => i % 3 === d.getUTCMonth() % 3));
  }
} else if (mode === 'nouvelles') zones = [...Z.trimestrielles, ...Z.monde, ...Z.mensuelles.filter(z => z.includes(',')), ...Z.international];
else zones = mode.split(';').map(s => s.trim()).filter(Boolean);
process.stdout.write(JSON.stringify(zones));

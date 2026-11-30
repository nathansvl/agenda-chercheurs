// Carte du monde pour /sources (30/11/2026) : Natural Earth 1:50m (domaine public, via world-atlas), projection Equal Earth,
// sans l'Antarctique, un <path id="FR"> par pays (code ISO 3166-1 alpha-2). Coordonnées arrondies au dixième de pixel.
import fs from 'node:fs';
import { feature } from 'topojson-client';
import { geoEqualEarth, geoPath } from 'd3-geo';
import pays from 'i18n-iso-countries';
const lire = n => { const t = JSON.parse(fs.readFileSync(`node_modules/world-atlas/countries-${n}.json`, 'utf8')); return feature(t, t.objects.countries).features; };
// 1:110m pour tous les pays qui y figurent ; 1:50m seulement pour ceux qui en sont absents (Malte, Luxembourg, Andorre...).
const p110 = lire('110m'), p50 = lire('50m');
const ids110 = new Set(p110.map(f => f.id).filter(Boolean)), noms110 = new Set(p110.map(f => f.properties.name));
const geo = { features: [...p110, ...p50.filter(f => !(f.id && ids110.has(f.id)) && !noms110.has(f.properties.name))] };
const L = 1000, H = 487;
const proj = geoEqualEarth().fitExtent([[4, 4], [L - 4, H - 4]], { type: 'FeatureCollection', features: geo.features.filter(f => f.properties.name !== 'Antarctica') });
const chemin = geoPath(proj);
const arrondi = d => d.replace(/-?\d+\.\d+/g, x => String(Math.round(parseFloat(x))));
const parCode = new Map();
const sans = [];
for (const f of geo.features) {
  if (f.properties.name === 'Antarctica') continue;
  let code = f.id ? pays.numericToAlpha2(String(f.id).padStart(3, '0')) : null;
  if (!code) { const k = { Kosovo: 'XK', 'N. Cyprus': 'CY', Somaliland: 'SO' }[f.properties.name]; code = k ?? null; }
  if (!code) { sans.push(f.properties.name); continue; }
  const d = chemin(f); if (!d) continue;
  parCode.set(code, (parCode.get(code) ?? '') + arrondi(d));
}
const paths = [...parCode].map(([c, d]) => `<path id="${c}" d="${d}"/>`).join('');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${L} ${H}">${paths}</svg>`;
fs.writeFileSync('carte-monde.svg', svg);
console.log(parCode.size, 'pays,', Math.round(svg.length / 1024), 'Ko ; sans code :', sans.join(', '));

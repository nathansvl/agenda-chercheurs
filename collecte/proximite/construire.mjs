// Proximité entre disciplines pour le tri A2 (02/12/2026). Hiérarchie OpenAlex (4 domaines, 26 champs, 252 sous-champs) et
// co-attribution des sous-champs (part des travaux d'un sous-champ qui portent aussi un sujet d'un autre sous-champ), plus
// une empreinte sémantique e5-small de chaque sous-champ (son nom et les noms de ses sujets), calculée en local.
// Gratuit : environ 280 appels à OpenAlex sans clé (0,0001 $ chacun, sous le budget gratuit de 0,10 $ par jour), modèle
// local. Choix et mesures : ETAT-DE-L-ART.md, « Tri A2 ». Rien de personnel.
// Usage (depuis chercheurs/) : node collecte/proximite/construire.mjs   -> src/data/proximite-openalex.json
// À refaire au plus une fois par trimestre (OpenAlex met ses sujets à jour rarement).
import fs from 'node:fs';
import path from 'node:path';
import { empreintes, versOctets } from '../empreintes/modele.mjs';

const BASE = 'https://api.openalex.org';
const CACHE = path.resolve('collecte/proximite/.cache.json');
const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};
async function lire(url) {
  if (cache[url]) return cache[url];
  for (let essai = 0; essai < 4; essai++) {
    const r = await fetch(BASE + url, { headers: { 'user-agent': 'aux-aguets-tri (https://auxaguets.org)' } });
    if (r.ok) { const j = await r.json(); cache[url] = j; fs.writeFileSync(CACHE, JSON.stringify(cache)); return j; }
    await new Promise(f => setTimeout(f, 2000 * (essai + 1)));
  }
  throw new Error('OpenAlex ne répond pas : ' + url);
}
const num = u => Number(String(u).split('/').pop());

// 1. Sous-champs, champs, domaines.
const sc = (await lire('/subfields?per-page=200&page=1&select=id,display_name,field,domain')).results
  .concat((await lire('/subfields?per-page=200&page=2&select=id,display_name,field,domain')).results);
console.log('sous-champs', sc.length);

// 2. Sujets (4 516) : leurs noms décrivent chaque sous-champ mieux que son seul nom (« Law » ne dit rien du droit de l'animal).
const sujets = new Map();
// Pagination par numéro de page (le curseur demande une clé).
for (let page = 1; page <= 30; page++) {
  const j = await lire(`/topics?per-page=200&page=${page}&select=display_name,subfield,works_count`);
  for (const t of j.results) { const k = num(t.subfield.id); if (!sujets.has(k)) sujets.set(k, []); sujets.get(k).push([t.display_name, t.works_count]); }
  if (j.results.length < 200) break;
}
console.log('sujets', [...sujets.values()].reduce((a, l) => a + l.length, 0));

// 3. Co-attribution : pour chaque sous-champ (sujet principal), part de ses travaux qui portent aussi un sujet de chaque autre.
const co = {};
for (const s of sc) {
  const id = num(s.id);
  const j = await lire(`/works?filter=primary_topic.subfield.id:${id}&group_by=topics.subfield.id`);
  const tot = j.group_by.find(g => num(g.key) === id)?.count || j.meta.count || 1;
  co[id] = Object.fromEntries(j.group_by.filter(g => num(g.key) !== id).map(g => [num(g.key), +(g.count / tot).toFixed(4)]).filter(x => x[1] >= 0.01));
}

// 4. Empreintes : « query: » pour le nom seul (comparé aux événements, qui sont des passages), « passage: » pour le nom et
// les principaux sujets (comparé aux domaines déclarés, qui sont des requêtes).
const nom = s => s.display_name;
const texteLong = s => `${s.display_name}. ${(sujets.get(num(s.id)) ?? []).sort((a, b) => b[1] - a[1]).slice(0, 25).map(x => x[0]).join(', ')}`;
const vq = await empreintes(sc.map(nom), 'sujet');
const vp = await empreintes(sc.map(texteLong), 'evenement');
const sortie = {
  genere_le: new Date().toISOString(), source: 'OpenAlex (CC0), hiérarchie des sujets et co-attribution', modele: 'e5-small',
  sous_champs: sc.map((s, i) => ({ id: num(s.id), nom: s.display_name, champ: num(s.field.id), champ_nom: s.field.display_name, domaine: num(s.domain.id),
    q: versOctets(vq[i]).toString('base64'), p: versOctets(vp[i]).toString('base64') })),
  co,
};
fs.writeFileSync(path.resolve('src/data/proximite-openalex.json'), JSON.stringify(sortie));
console.log('écrit src/data/proximite-openalex.json', (fs.statSync('src/data/proximite-openalex.json').size / 1024).toFixed(0), 'Ko');

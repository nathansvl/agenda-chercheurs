// Construit le lexique d'autocomplétion (domaines et sujets de recherche, en français et en anglais) à partir de
// sources ouvertes : référentiel des domaines HAL (Licence ouverte), concepts et thèmes OpenAlex (CC0), libellés
// français de Wikidata (CC0). Écrit src/data/lexique.json. À relancer de loin en loin : node collecte/lexique/construire.mjs
import { writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
const UA = { 'User-Agent': 'aux-aguets-lexique/1.0 (https://auxaguets.org)' };
const CACHE = 'collecte/lexique/.cache';
mkdirSync(CACHE, { recursive: true });
const attendre = ms => new Promise(r => setTimeout(r, ms));
async function lire(url, essais = 5) {
  for (let i = 0; i < essais; i++) {
    try {
      const r = await fetch(url, { headers: UA });
      if (r.ok) return await r.json();
      if (r.status === 429 || r.status >= 500) { await attendre(2000 * (i + 1)); continue; }
      throw new Error(r.status + ' ' + url);
    } catch (e) { if (i === essais - 1) throw e; await attendre(2000 * (i + 1)); }
  }
  throw new Error('trop de refus : ' + url);
}
const enCache = async (nom, f) => {
  const p = `${CACHE}/${nom}.json`;
  if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'));
  const x = await f(); writeFileSync(p, JSON.stringify(x)); return x;
};
const propre = s => String(s || '').replace(/\s+/g, ' ').trim();

// 1. Domaines HAL (fr et en) : le dernier segment de « Chimie/Chimie analytique ».
const hal = await enCache('hal', async () => (await lire('https://api.archives-ouvertes.fr/ref/domain/?q=*:*&rows=2000&fl=code_s,fr_domain_s,en_domain_s,level_i&wt=json')).response.docs);
console.log('HAL', hal.length);

// 2. Domaines, champs et sous-champs OpenAlex (en).
const sousChamps = await enCache('subfields', async () => (await lire('https://api.openalex.org/subfields?per-page=200&select=display_name,works_count')).results
  .concat((await lire('https://api.openalex.org/subfields?per-page=200&page=2&select=display_name,works_count')).results));
const champs = await enCache('fields', async () => (await lire('https://api.openalex.org/fields?per-page=50&select=display_name,works_count')).results);
console.log('OpenAlex champs', champs.length, 'sous-champs', sousChamps.length);

// 3. Thèmes OpenAlex et leurs mots-clés (en).
const themes = await enCache('topics', async () => {
  const tout = [];
  for (let page = 1; ; page++) {
    const j = await lire(`https://api.openalex.org/topics?per-page=200&page=${page}&select=display_name,keywords,works_count`);
    tout.push(...j.results.map(t => ({ n: t.display_name, w: t.works_count, k: (t.keywords || []).map(k => k.display_name) })));
    process.stdout.write(`
thèmes ${tout.length}`);
    if (j.results.length < 200) break;
  }
  console.log(); return tout;
});

// 4. Concepts OpenAlex (en), avec leur identifiant Wikidata.
// Sans clé, OpenAlex ne pagine que les 10 000 premiers résultats : on découpe par niveau puis par tranche de citations.
async function tranche(filtre) {
  const j = await lire(`https://api.openalex.org/concepts?per-page=1&filter=${filtre}&select=id`);
  return j.meta.count;
}
const concepts = await enCache('concepts', async () => {
  const tout = [];
  const parcourir = async (niveau, de, a) => {
    const filtre = `level:${niveau},works_count:${de}-${a}`;
    const n = await tranche(filtre);
    if (n > 9800 && a - de > 1) { const m = Math.floor(Math.sqrt(de * a)); await parcourir(niveau, de, m); await parcourir(niveau, m + 1, a); return; }
    for (let page = 1; (page - 1) * 200 < n; page++) {
      const j = await lire(`https://api.openalex.org/concepts?per-page=200&page=${page}&filter=${filtre}&select=display_name,level,works_count,wikidata`);
      tout.push(...j.results.map(c => ({ n: c.display_name, l: c.level, w: c.works_count, q: (c.wikidata || '').split('/').pop() })));
      process.stdout.write(`
concepts ${tout.length}`);
    }
  };
  for (let niveau = 0; niveau <= 5; niveau++) await parcourir(niveau, 500, 1e9);
  console.log(); return tout;
});

// 5. Libellés français des concepts, par Wikidata (50 identifiants par requête).
const SEUIL = 500; // concepts cités par moins de 500 travaux : trop rares pour une autocomplétion
const retenus = concepts.filter(c => c.w >= SEUIL && /^Q\d+$/.test(c.q));
const fr = await enCache('wikidata-fr', async () => {
  // 4 requêtes à la fois, et une sauvegarde partielle pour reprendre après une coupure.
  const partiel = `${CACHE}/wikidata-fr-partiel.json`;
  const lab = existsSync(partiel) ? JSON.parse(readFileSync(partiel, 'utf8')) : {};
  const faits = new Set(Object.keys(lab.__faits || {})); lab.__faits ||= {};
  const ids = [...new Set(retenus.map(c => c.q))];
  const lots = []; for (let i = 0; i < ids.length; i += 50) lots.push(ids.slice(i, i + 50));
  let n = 0;
  const ouvrier = async () => {
    for (let lot; (lot = lots.shift());) {
      const cle = lot[0];
      if (faits.has(cle)) { n++; continue; }
      let j;
      try { j = await lire(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&maxlag=5&props=labels&languages=fr&ids=${lot.join('|')}`); }
      catch (e) { lots.push(lot); await attendre(15000); continue; }
      if (!j || j.error) { lots.push(lot); await attendre(15000); continue; }
      for (const [q, e] of Object.entries(j.entities || {})) if (e.labels?.fr) lab[q] = e.labels.fr.value;
      lab.__faits[cle] = 1; n++;
      if (n % 40 === 0) { writeFileSync(partiel, JSON.stringify(lab)); process.stdout.write(`wikidata ${n * 50}/${ids.length}\n`); }
    }
  };
  await Promise.all([ouvrier(), ouvrier(), ouvrier()]);
  delete lab.__faits;
  console.log(); return lab;
});

// Assemblage : [libellé, langue, poids]. Poids = log10 du nombre de travaux, pour classer les propositions.
const poids = w => Math.round(Math.log10(Math.max(10, w || 10)) * 10) / 10;
const domaines = new Map(), sujets = new Map();
const mettre = (m, libelle, langue, p) => {
  // Codes arXiv des libellés HAL (« [cs.SI] ») retirés ; glossaires, listes et pages d'homonymie de Wikidata écartés.
  libelle = propre(String(libelle || '').replace(/\s*\[[a-z-]+(\.[A-Za-z-]+)?\]\s*$/, ''));
  if (/^(glossaire|liste|catégorie|portail|chronologie)( |$)|homonymie|^wikip/i.test(libelle)) return;
  if (libelle.length < 2 || libelle.length > 80 || /^\d+$/.test(libelle)) return;
  // Les noms Wikidata en minuscules gardent leur casse ; un libellé anglais tout en capitales initiales est adouci.
  const cle = libelle.toLowerCase() + '|' + langue;
  const x = m.get(cle);
  if (!x || x[2] < p) m.set(cle, [libelle, langue, p]);
};
for (const d of hal) {
  const f = String(d.fr_domain_s || '').split('/').pop(), e = String(d.en_domain_s || '').split('/').pop();
  mettre(domaines, f, 'fr', d.level_i === 0 ? 9 : 7); mettre(domaines, e, 'en', d.level_i === 0 ? 9 : 7);
}
// Intitulés des sections du CNU et disciplines courantes en français (collecte/lexique/cnu.json, liste tenue à la main).
for (const d of JSON.parse(readFileSync('collecte/lexique/cnu.json', 'utf8'))) { mettre(domaines, d, 'fr', 9); mettre(sujets, d, 'fr', 4); }
for (const c of champs) mettre(domaines, c.display_name, 'en', poids(c.works_count));
for (const c of sousChamps) mettre(domaines, c.display_name, 'en', poids(c.works_count) - 0.5);
for (const c of retenus) {
  const p = poids(c.w);
  const cible = c.l <= 1 ? domaines : sujets;
  mettre(cible, c.n, 'en', p);
  if (fr[c.q] && !/^Q\d+$/.test(fr[c.q])) mettre(cible, fr[c.q], 'fr', p);
}
for (const t of themes) {
  mettre(sujets, t.n, 'en', poids(t.w) - 1);
  for (const k of t.k) mettre(sujets, k, 'en', poids(t.w) - 1.5);
}
// R42 (30/11/2026) : chaque terme porte en 4e case sa clé normalisée, pour que src/pages/api/lexique.ts n'ait rien à
// calculer au premier appel d'une instance. Copie exacte de normaliser() de src/lib/tri.ts : à modifier avec elle.
const normaliser = s => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const trier = m => [...m.values()].sort((a, b) => b[2] - a[2] || a[0].localeCompare(b[0])).map(([t, l, p]) => [t, l, p, normaliser(t)]);
const sortie = { source: 'HAL (Licence ouverte), OpenAlex (CC0), Wikidata (CC0), sections du CNU', construit: new Date().toISOString().slice(0, 10), domaines: trier(domaines), sujets: trier(sujets) };
mkdirSync('src/data', { recursive: true });
writeFileSync('src/data/lexique.json', JSON.stringify(sortie));
console.log('domaines', sortie.domaines.length, 'sujets', sortie.sujets.length,
  'dont fr', sortie.sujets.filter(x => x[1] === 'fr').length);

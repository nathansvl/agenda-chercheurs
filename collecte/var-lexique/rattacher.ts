// Lexique d'autocomplétion des centres d'intérêt du Var, étape 2 : rattacher chaque terme brut (sources.py) à la
// taxonomie (src/data/var-thematiques.json), puis écrire src/data/var-lexique.json.
//
// Règle (mesurée le 09/12/2026, ETAT-DE-L-ART.md, « Lexique des centres d'intérêt (Var) ») :
//   1. Le départ vient de la source : classe Wikidata (instrument -> musique, race de chien -> chiens et chats), domaine
//      ROME, division NAF. Les termes du lexique des chercheurs partent de « sciences ».
//   2. Un nom ou un synonyme de la taxonomie écrit dans le terme le précise : « basket-ball en fauteuil roulant » ->
//      sport.collectifs.basket, « Émailleur en céramique » -> arts.metiers-art.ceramique (en plus de son départ ROME). On
//      garde le nœud le plus profond, deux codes au plus (le départ précisé, et une branche voisine si le terme la nomme).
//   3. Le rapprochement par le sens avec e5 (modèle local) a été mesuré et ÉCARTÉ pour ce rattachement : sur 250 termes,
//      environ un sur deux des déplacements qu'il proposait était faux (banjo -> fanfares, Fender Precision Bass -> piano,
//      commissaire de police -> brocantes, crèche d'enfants -> crèches provençales). Détail : travail/essai-lexique-e5.txt.
//   Un terme sans rattachement précis garde son départ ; choisi par quelqu'un, il compte aussi par son texte (titre, descriptif).
// Usage : npx tsx collecte/var-lexique/rattacher.ts [--essai N]
import fs from 'node:fs';
import { NOEUDS, normaliser, sousDe } from '../../src/lib/var-themes';

const bruts: [string, string, string][] = JSON.parse(fs.readFileSync('collecte/var-lexique/.cache/termes-bruts.json', 'utf8'));
const essai = process.argv.includes('--essai') ? Number(process.argv[process.argv.indexOf('--essai') + 1] || 300) : 0;
const DEPART_CHERCHEURS = 'sciences';
// Mots trop courants pour rattacher seuls un terme à une autre branche (« Directrice d'information », « Plan social »).
const FAIBLES = new Set(['marche', 'cours', 'jeu', 'jeux', 'fete', 'art', 'arts', 'atelier', 'ateliers', 'stage', 'visite', 'soiree', 'soirees',
  'salon', 'foire', 'festival', 'repas', 'match', 'creation', 'formation', 'emploi', 'commerce', 'service', 'vente', 'musique', 'sport', 'sports',
  'fabrication', 'installation', 'estimation', 'bois', 'dessin', 'reparation', 'information', 'marine', 'numerique', 'sante', 'medical',
  'industrie', 'industriel', 'plasticien', 'collection', 'collections', 'textile', 'enquete', 'gestion', 'transition', 'pro', 'web', 'data']);

const stats: Record<string, number> = { depart: 0, precise: 0, voisin: 0 };
const sortie: [string, string[], string][] = [];
const liste = essai ? bruts.filter((_, i) => i % Math.max(1, Math.floor(bruts.length / essai)) === 0) : bruts;
for (const [terme, source, dep] of liste) {
  const depart = dep || DEPART_CHERCHEURS;
  const t = normaliser(terme);
  const trouves = NOEUDS.filter(n => n.niveau > 1 && n.syn.some((s, i) => {
    const k = normaliser(s.replace(/\*$/, ''));
    const dehors = !sousDe(n.code, depart);
    // Hors de la branche de départ : un mot entier d'au moins 5 lettres, pas un préfixe (« installation* »), pas un mot faible.
    if (k.length < 3 || (dehors && (FAIBLES.has(k) || FAIBLES.has(k.split(' ')[0]) || k.length < 5 || s.endsWith('*')))) return false;
    return n.motifs[i]?.test(t);
  }));
  const plusProfond = (l: typeof trouves) => l.sort((a, b) => b.niveau - a.niveau)[0];
  const dedans = plusProfond(trouves.filter(n => sousDe(n.code, depart)));
  const dehors = plusProfond(trouves.filter(n => !sousDe(n.code, depart) && !sousDe(depart, n.code)));
  const codes = [dedans?.code ?? depart];
  if (dehors) codes.push(dehors.code);
  stats[dehors ? 'voisin' : dedans ? 'precise' : 'depart']++;
  if (essai && (dedans || dehors)) console.log(`${source.padEnd(10)} ${terme.slice(0, 45).padEnd(45)} ${depart} -> ${codes.join(' + ')}`);
  sortie.push([terme, codes, source]);
}
console.log(stats);
if (!essai) {
  const codes = [...new Set(sortie.flatMap(s => s[1]))].sort();
  const idx = new Map(codes.map((c, i) => [c, i]));
  const lettre: Record<string, string> = { wikidata: 'w', rome: 'r', naf: 'n', chercheurs: 'c' };
  const par: Record<string, number> = {};
  for (const s of sortie) par[s[2]] = (par[s[2]] ?? 0) + 1;
  const fichier = {
    _note: "Lexique des centres d'intérêt du Var (autocomplétion du profil). Construit par collecte/var-lexique/sources.py puis rattacher.ts. termes : [terme, indices des codes dans codes, source]. Sources : w Wikidata (CC0), r ROME de France Travail (Licence ouverte 2.0), n NAF rév. 2 de l'Insee (Licence ouverte 2.0), c lexique des chercheurs (HAL Licence ouverte, OpenAlex CC0, Wikidata CC0).",
    construit: new Date().toISOString().slice(0, 10), par, rattachement: stats, codes,
    termes: sortie.map(([t, c, s]) => [t, c.map(x => idx.get(x)!), lettre[s]]),
  };
  fs.writeFileSync('src/data/var-lexique.json', JSON.stringify(fichier));
  console.log(`écrit src/data/var-lexique.json : ${sortie.length} termes, ${(fs.statSync('src/data/var-lexique.json').size / 1e6).toFixed(2)} Mo`, par);
}

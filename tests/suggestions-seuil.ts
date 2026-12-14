// Réglage du seuil de cohérence (COHERENCE) : cosinus sujet-terme sur des paires jugées bonnes ou mauvaises à la main.
import fs from 'node:fs';
import { decoder } from '../src/lib/instantane';
import { champsDe, construireSujet, normaliser, cleSujet, type Donnees } from '../src/lib/tri';
import { indexer, empreinte, empreinteTerme, cos, evenementsDe } from '../src/lib/suggestions';
const inst = decoder(fs.readFileSync('instantane/agenda.bin.gz'));
const prep = inst.evenements.map(e => ({ e, champs: champsDe(e), vec: inst.vecteurs.get(e.id) ?? null }));
const d: Donnees = { prep, avis: new Map(), ponts: [], trains: null, jugements: new Map() };
const D = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const vec = (mot: string) => { const b = D.vecteurs[cleSujet(mot)]; if (!b) return null; const o = Buffer.from(b, 'base64'); return Float32Array.from(new Int8Array(o.buffer, o.byteOffset, o.length), v => v / 127); };
const ix = indexer(d);
const G = new Float32Array(384); let n = 0;
for (const x of prep) if (x.vec) { n++; for (let i = 0; i < 384; i++) G[i] += x.vec[i] / 127; }
for (let i = 0; i < 384; i++) G[i] /= n;
const centre = (a: Float32Array) => { const r = new Float32Array(a.length); let l = 0; for (let i = 0; i < a.length; i++) { r[i] = a[i] - G[i]; l += r[i] * r[i]; } l = Math.sqrt(l); for (let i = 0; i < a.length; i++) r[i] /= l; return r; };
const paires: [string, string, boolean][] = [
  ['zones humides','Physical Chemistry',false],['zones humides','Soft Matter',false],['tourbières','probability',false],['catalyse','pensée politique',false],
  ['phénoménologie','botanique',false],['précarité','maladie d’Alzheimer',false],['sociologie du travail','dynamiques sportives',false],['histoire du livre','études irlandaises',false],
  ['droit des contrats','Climate Crisis',false],['Impressionismus','Intimacy',false],['relations interspécifiques','guerre',false],['bibliothèques universitaires','Syndicalisme',false],
  ['démocratie','prévention de la radicalisation',false],['histoire','soins infirmiers',false],['mobilités','futur',false],['transition touristique','frontières',false],
  ['philosophie politique','éthique',true],['éthique du care','philosophie morale',true],['droit de l\'environnement','pollution',true],['gentrification','études urbaines',true],
  ['guerre d\'Algérie','Maghreb',true],['décolonisation','colonisation',true],['populisme','démocratie',true],['politiques urbaines','action publique',true],
  ['sociolinguistique','plurilinguisme',true],['spectroscopie','Astrophysique',true],['chimie des matériaux','chemical engineering',true],['plateformes numériques','pratiques numériques',true],
  ['responsabilité civile','réparation',true],['Archéologie','Antiquité',true],['movimientos sociales','Amérique latine',true],['dialectologie','traductologie',true]];
const res: [number, boolean, string][] = [];
for (const [s, t, ok] of paires) {
  const su = construireSujet(s); su.vec = vec(s);
  const v = empreinte(su, evenementsDe(d, su, '')); const w0 = empreinteTerme(d, ix, normaliser(t)); const w = w0 ? w0 : null;
  if (!v || !w) { console.log('manque', s, t, !!v, !!w); continue; }
  res.push([cos(centre(v), w), ok, `${s} / ${t} ${su.vec ? '(vec)' : '(moy)'}`]);
}
res.sort((a, b) => b[0] - a[0]);
for (const [c, ok, l] of res) console.log(c.toFixed(3), ok ? 'BON ' : 'MAUV', l);

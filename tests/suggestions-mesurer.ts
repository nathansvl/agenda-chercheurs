// Mesure des suggestions de sujets (C1, C2) sur les profils réels, hors ligne : instantané local et profils lus en lecture
// seule (travail hors dépôt). Usage : npx tsx tests/suggestions-mesurer.ts <profils.json> [--detail] [--json sortie.json] [--sens avant|hors|voisins]
import fs from 'node:fs';
import { decoder } from '../src/lib/instantane';
import { champsDe, construireSujet, domainesDe, normaliser, cleSujet, type Donnees, type Jugements } from '../src/lib/tri';
import { disciplinesDe } from '../src/lib/ponts';
import { suggerer, regler } from '../src/lib/suggestions';

const [fichier] = process.argv.slice(2).filter(a => !a.startsWith('--'));
if (process.argv.includes('--sens')) regler(process.argv[process.argv.indexOf('--sens') + 1] as any);
const sortie = process.argv.includes('--json') ? process.argv[process.argv.indexOf('--json') + 1] : '';
const inst = decoder(fs.readFileSync('instantane/agenda.bin.gz'));
const t0 = performance.now();
const prep = inst.evenements.map(e => ({ e, champs: champsDe(e), vec: inst.vecteurs.get(e.id) ?? null }));
const jugements: Jugements = new Map();
for (const [k, id, v, r, re] of inst.jugements ?? []) { let m = jugements.get(k); if (!m) jugements.set(k, m = new Map()); m.set(id, { v: v as 'P', r, re }); }
const d: Donnees = { prep, avis: new Map(), ponts: [], trains: null, jugements };
console.log(`préparation : ${Math.round(performance.now() - t0)} ms, ${prep.length} événements`);
const D = JSON.parse(fs.readFileSync(fichier, 'utf8'));
const vec = (mot: string) => { const b = D.vecteurs[cleSujet(mot)]; if (!b) return null; const o = Buffer.from(b, 'base64'); return Float32Array.from(new Int8Array(o.buffer, o.byteOffset, o.length), v => v / 127); };
const res: any[] = [];
const temps: number[] = [];
for (const p of D.profils) {
  if (!p.sujets.length && !p.discipline) continue;
  const sujets = p.sujets.map((s: any) => { const x = construireSujet(s.mot, s.expansions, s.proches); if (x.vec === undefined) x.vec = vec(s.mot); return x; });
  const domaines = domainesDe(disciplinesDe(p.discipline), p.sujets.map((s: any) => s.mot));
  const cles = new Set(p.sujets.map((s: any) => normaliser(s.mot)));
  const ponts = D.ponts.filter((x: any) => cles.has(normaliser(x.mot_source)));
  // Trois moments : premier sujet seul (ou domaine seul), deux sujets, profil complet.
  const etapes = [
    { nom: 'premier', s: sujets.slice(0, 1), dom: sujets.length ? [] : domaines },
    ...(sujets.length >= 2 ? [{ nom: 'deux', s: sujets.slice(0, 2), dom: domaines }] : []),
    { nom: 'complet', s: sujets, dom: domaines },
  ];
  for (const et of etapes) {
    const a = performance.now();
    const g = suggerer(d, { sujets: et.s, domaines: et.dom, disciplines: p.discipline, langue: p.langue || 'fr', ponts });
    const ms = performance.now() - a; temps.push(ms);
    res.push({ id: p.id, etape: et.nom, discipline: p.discipline, sujets: et.s.map((x: any) => x.mot), ms: Math.round(ms), groupes: g });
  }
}
temps.sort((a, b) => a - b);
console.log(`appels : ${temps.length}, médiane ${Math.round(temps[temps.length >> 1])} ms, 90 % ${Math.round(temps[Math.floor(temps.length * 0.9)])} ms, max ${Math.round(temps[temps.length - 1])} ms`);
const vides = res.filter(r => !r.groupes.length).length;
console.log(`sans aucune suggestion : ${vides} sur ${res.length}`);
if (process.argv.includes('--detail')) for (const r of res) {
  console.log(`\n${r.id} [${r.etape}] ${r.discipline || '(sans domaine)'} | ${r.sujets.join(' ; ')} (${r.ms} ms)`);
  for (const g of r.groupes) console.log(`  ${g.cle}${g.pour ? ' (' + g.pour + ')' : ''} : ${g.items.map((i: any) => `${i.t} [${i.n}]${i.note ? ' {' + i.note + '}' : ''}`).join(' | ')}`);
}
if (sortie) fs.writeFileSync(sortie, JSON.stringify(res, null, 1));

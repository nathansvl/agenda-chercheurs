// Suggestions de l'accueil du Var, calculées hors ligne à chaque collecte (11/12/2026 ; règles dans
// src/lib/var-suggestions.ts). Appelé par collecte/instantane.ts après l'étiquetage des sorties ; aucune base, aucune API.
// Voisins par le sens : modèle local multilingual-e5-small (collecte/empreintes, installé à part) ; un thème est
// représenté par sa description plus la moyenne des sorties qui le portent. Sans modèle, les voisins de l'instantané
// précédent sont repris tels quels.
//
// Usage (réécrit un instantané en place) : npx tsx collecte/var-suggestions.ts [instantane/agenda-var.bin.gz] [--essai]
import fs from 'node:fs';
import { decoder, encoder, type LigneSortie } from '../src/lib/instantane';
import { NOEUDS, NOEUD } from '../src/lib/var-themes';
import { comptes, cooccurrences, nomsReels, voisinsSens, type Suggestions } from '../src/lib/var-suggestions';
import type { Evenement } from '../src/lib/tri';

type Modele = { empreintes: (t: string[], genre: 'sujet' | 'evenement') => Promise<Float32Array[]>; texteEvenement: (e: Evenement) => string };
async function chargerModele(): Promise<Modele | null> {
  try { return await import('./empreintes/modele.mjs') as unknown as Modele; } catch (e) { console.log(`suggestions : modèle local absent (${(e as Error).message.slice(0, 80)})`); return null; }
}
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

export async function calculerSuggestions(evenements: Evenement[], sorties: (LigneSortie | undefined)[], prec?: Suggestions | null): Promise<Suggestions> {
  const k = comptes(sorties);
  const co = cooccurrences(sorties);
  const noms = nomsReels(evenements);
  const codes = NOEUDS.filter(n => n.niveau > 1).map(n => n.code);
  let sens: Record<string, string[]> = prec?.sens ?? {};
  const modele = await chargerModele();
  if (modele) {
    const vEv = await modele.empreintes(evenements.map(modele.texteEvenement), 'evenement');
    const desc = await modele.empreintes(codes.map(c => { const n = NOEUD.get(c)!; return `${n.nom} (${NOEUD.get(n.parent!)!.nom}) : ${n.syn.slice(1, 9).map(s => s.replace('*', '')).join(', ')}`; }), 'sujet');
    const C = new Map<string, Float32Array>();
    codes.forEach((c, i) => {
      const v = Float32Array.from(desc[i]);
      const ix = sorties.map((l, j) => (l?.[7] ?? []).some(t => t === c || t.startsWith(c + '.')) ? j : -1).filter(j => j >= 0);
      if (ix.length) for (const j of ix) vEv[j].forEach((x, d) => { v[d] += x / ix.length; });
      const n = Math.sqrt(dot(v, v)); C.set(c, v.map(x => x / n));
    });
    sens = voisinsSens(codes, k, co, (a, c) => dot(C.get(a)!, C.get(c)!));
  }
  const s: Suggestions = { version: 1, le: new Date().toISOString(), co, sens, noms };
  console.log(`suggestions : ${Object.keys(co).length} thèmes en cooccurrence, ${Object.keys(sens).length} avec voisins par le sens${modele ? '' : ' (repris)'}, ${noms.length} noms réels`);
  return s;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('collecte/var-suggestions.ts')) {
  const f = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'instantane/agenda-var.bin.gz';
  const inst = decoder(fs.readFileSync(f));
  if (!inst.sorties) { console.error(`${f} : pas de champ sorties`); process.exit(1); }
  const s = await calculerSuggestions(inst.evenements, inst.sorties, inst.suggestions);
  if (process.argv.includes('--essai')) {
    const nm = (c: string) => NOEUD.get(c)?.nom ?? c;
    for (const c of ['musique.jazz', 'mer.plongee', 'terroir.vin', 'sciences.astronomie', 'animaux.sauvages', 'patrimoine.histoire']) console.log(nm(c), '→ sens :', (s.sens[c] ?? []).map(nm).join(', '), '| co :', (s.co[c] ?? []).slice(0, 4).map(nm).join(', '));
    console.log('noms :', s.noms.slice(0, 40).map(n => n[0]).join(' | '));
  }
  const { vecteurs, version, dim, ids_vecteurs, ...reste } = inst as any;
  fs.writeFileSync(f + '.tmp', encoder({ ...reste, suggestions: s }, vecteurs)); fs.renameSync(f + '.tmp', f);
  console.log(`réécrit : ${f}`);
}

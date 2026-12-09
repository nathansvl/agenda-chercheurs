// Thèmes fins et public des sorties du Var, rangés dans l'instantané (09/12/2026 ; vocabulaire et règles dans
// src/lib/var-themes.ts, choix dans ETAT-DE-L-ART.md, « Thèmes et pertinence (Var) »).
//
// 1. Règles sur le titre, les catégories de la source et le descriptif (themesParRegles).
// 2. Sans aucun thème par les règles : rapprochement par le sens avec le modèle local multilingual-e5-small (celui des
//    chercheurs, collecte/empreintes/modele.mjs, installé à part) : le thème dont la description est la plus proche du texte
//    de la sortie, s'il dépasse SEUIL et devance le suivant de MARGE, et s'il s'accorde avec le type de la sortie. Gratuit, local.
// 3. Public (avec des enfants et tranche d'âge si la source la donne, tout public, adultes) par règles (publicDe).
// Le modèle est facultatif : s'il n'est pas installé, une sortie garde les thèmes « par le sens » de l'instantané précédent
// (même titre), sinon les règles seules. Aucune base, aucune API.
//
// Usage (sur un instantané déjà écrit, réécrit en place) : npx tsx collecte/var-themes.ts [instantane/agenda-var.bin.gz] [--essai]
import fs from 'node:fs';
import { decoder, encoder, type Instantane, type LigneSortie } from '../src/lib/instantane';
import { NOEUD, themesParRegles, publicDe, grandDuType } from '../src/lib/var-themes';
import type { Evenement } from '../src/lib/tri';

export const SEUIL = 0.9, PART = 0.6, K = 5;
const TYPE_GRANDS: Record<string, string[]> = {
  concert: ['musique'], spectacle: ['scene', 'musique'], exposition: ['arts', 'patrimoine', 'nature'], conference: ['idees', 'patrimoine', 'nature', 'arts'],
  visite: ['patrimoine', 'nature', 'arts'], marche: ['terroir', 'fetes'], fete: ['fetes', 'terroir', 'musique'], festival: ['musique', 'scene', 'fetes', 'cinema'],
  sport: ['sport', 'nature'], nature: ['nature', 'sport'], atelier: ['ateliers', 'arts', 'nature'], projection: ['cinema'], rencontre: ['idees', 'arts'],
};
const texte = (e: Evenement) => [e.titre, (e.themes ?? []).join(', '), String(e.resume ?? '').replace(/\s+/g, ' ').slice(0, 400)].filter(Boolean).join('. ');

type Modele = { empreintes: (t: string[], genre: 'sujet' | 'evenement') => Promise<Float32Array[]> };
async function chargerModele(): Promise<Modele | null> {
  try { return await import('./empreintes/modele.mjs') as unknown as Modele; } catch (e) { console.log(`modèle local absent (${(e as Error).message.slice(0, 80)}) : règles seules`); return null; }
}
const cos = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** Ajoute à chaque ligne de sortie [.., thèmes, public, âges, origine] (src/lib/instantane.ts, LigneSortie). */
export async function etiqueterSorties(evenements: Evenement[], sorties: LigneSortie[], prec?: Instantane | null, { essai = false } = {}) {
  const ancien = new Map<string, LigneSortie>();
  if (prec?.sorties) prec.sorties.forEach((l, i) => { const e = prec.evenements[i]; if (e && l[10] === 's') ancien.set(e.titre, l); });
  const themes: string[][] = [], origine: ('r' | 's' | '')[] = [];
  const aRapprocher: number[] = [];
  evenements.forEach((e, i) => {
    const cats = [...(e.themes ?? []), ...(e.etiquettes ?? []).filter(t => t.startsWith('famille:'))];
    const t = themesParRegles({ titre: e.titre, type: e.type, resume: e.resume, categories: cats });
    // Codes de la branche Professionnel posés par la source (var-importer.mjs, « theme:pro.… ») : gardés en plus des règles.
    for (const x of e.etiquettes ?? []) {
      const code = x.startsWith('theme:pro') ? x.slice(6) : '';
      if (code && NOEUD.has(code) && !t.includes(code)) t.push(code);
    }
    themes[i] = t; origine[i] = t.length ? 'r' : '';
    if (!t.length) aRapprocher.push(i);
  });
  const modele = aRapprocher.length ? await chargerModele() : null;
  let nSens = 0;
  if (modele) {
    // Rapprochement par les voisines : une sortie sans thème prend celui des sorties déjà étiquetées par les règles dont le
    // texte est le plus proche (k = 5), si la plus proche est très proche et que les voisines s'accordent. Mesuré le
    // 09/12/2026 : comparer la sortie aux descriptions des thèmes (requête contre passage) donnait des scores serrés
    // (0,80 à 0,89 pour tout) et versait presque toutes les expositions dans « Photographie ».
    const etiq = evenements.map((_, i) => i).filter(i => origine[i] === 'r');
    const v = await modele.empreintes(evenements.map(texte), 'evenement');
    aRapprocher.forEach(i => {
      const e = evenements[i];
      const permis = TYPE_GRANDS[e.type] ?? null;
      const proches = etiq.map(j => ({ j, s: cos(v[i], v[j]) })).sort((a, b) => b.s - a.s).slice(0, K);
      const voix = new Map<string, number>();
      for (const p of proches) for (const t of themes[p.j]) if (!permis || permis.includes(NOEUD.get(t)!.domaine)) voix.set(t, (voix.get(t) ?? 0) + p.s);
      const total = proches.reduce((x, p) => x + p.s, 0);
      const [best] = [...voix].sort((a, b) => b[1] - a[1]);
      const ok = !!best && proches[0].s >= SEUIL && best[1] / total >= PART;
      if (essai) console.log(`${proches[0]?.s.toFixed(3)} ${best ? (best[1] / total).toFixed(2) : '-'} ${ok ? 'OUI' : 'non'} [${e.type}] ${e.titre.slice(0, 60)} => ${best ? NOEUD.get(best[0])!.nom : '-'} (${proches.slice(0, 2).map(p => evenements[p.j].titre.slice(0, 30)).join(' | ')})`);
      if (ok) { themes[i] = [best[0]]; origine[i] = 's'; nSens++; }
    });
  } else {
    for (const i of aRapprocher) { const l = ancien.get(evenements[i].titre); if (l?.[7]?.length) { themes[i] = l[7]; origine[i] = 's'; nSens++; } }
  }
  evenements.forEach((e, i) => {
    const cats = [...(e.themes ?? []), ...(e.etiquettes ?? []).filter(t => t.startsWith('famille:'))];
    const p = publicDe({ titre: e.titre, type: e.type, resume: e.resume, categories: cats, enfants: sorties[i]?.[4] });
    const l = sorties[i];
    l.length = 7;
    l.push(themes[i], p.code, p.ageMin == null && p.ageMax == null ? null : [p.ageMin, p.ageMax], origine[i]);
  });
  const sans = themes.filter(t => !t.length).length;
  console.log(`thèmes : ${evenements.length - aRapprocher.length} par les règles, ${nSens} par le sens, ${sans} sans thème (grand thème du type : ${grandDuType('concert') ? 'oui' : ''})`);
  return { nRegles: evenements.length - aRapprocher.length, nSens, sans };
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('collecte/var-themes.ts')) {
  const f = process.argv.slice(2).find(a => !a.startsWith('--')) ?? 'instantane/agenda-var.bin.gz';
  const inst = decoder(fs.readFileSync(f));
  if (!inst.sorties) { console.error(`${f} : pas de champ sorties (instantané des chercheurs ?)`); process.exit(1); }
  await etiqueterSorties(inst.evenements, inst.sorties, null, { essai: process.argv.includes('--essai') });
  const { vecteurs, version, dim, ids_vecteurs, ...reste } = inst as any;
  const gz = encoder(reste, vecteurs);
  if (decoder(gz).evenements.length !== inst.evenements.length) throw new Error('relecture incohérente');
  fs.writeFileSync(f + '.tmp', gz); fs.renameSync(f + '.tmp', f);
  console.log(`réécrit : ${f}`);
}

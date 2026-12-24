// Jugement de pertinence des sorties du Var par IA, mis en commun (10/12/2026, P1 de la passe 2 à l'aveugle du Var ; même
// architecture que collecte/juger.ts des chercheurs ; choix dans ETAT-DE-L-ART.md, « Jugement de pertinence (Var) »).
// Pour chaque centre d'intérêt du catalogue du Var (389 codes de src/data/var-thematiques.json) et chaque sortie que les
// règles élargies rapprochent (src/lib/var-jugements.ts, pairesAJuger), un modèle (VAR_JUGE_MODELE, Opus 5.5 par défaut, Sonnet 5.5 en repli) dit « P » (pour vous), « V » (voisin) ou
// « H » (sans rapport), avec une raison courte. Rien de personnel : l'intérêt est une clé du catalogue, pas un profil.
// Une paire jugée ne repart jamais (sauf si le texte de la sortie change, en mode mémo).
//
// Sorties lues dans l'instantané du Var (fichier local, aucun événement relu dans Neon).
// Modes :
//  --max            première passe en session sur le forfait Max de Nathan (claude -p par collecte/claude-isole.sh, sans
//                   clé d'API, BUDGET_IA=off) ; jugements dans le mémo (--memo, travail/var-jugements-memo.json), et en
//                   base avec --base-ecrire si la migration 055 est appliquée.
//  --api            tâche quotidienne (collecte-var.yml) : seulement les paires nouvelles (absentes de l'instantané et de la
//                   base), sur l'API, plafond par passage (--plafond : 1 $ par jour ; 25 $ au plus, pour la première passe complète avec --premiere-passe) dans le plafond mensuel de l'espace
//                   (collecte/budget.mjs, poste « tous-var-jugements ») ; écrit dans app.jugements_var. Rien si la table
//                   n'existe pas encore.
//  --importer-memo f  écrit le mémo de la première passe dans app.jugements_var (après validation de la migration 055) ;
//                   depuis le 24/12/2026, sans écraser une paire déjà en base ni reprendre un verdict d'un texte changé.
//  --simuler        compte les paires et estime le coût, sans appel.
// Usage : npx tsx collecte/var-juger.ts --max|--api|--simuler [--instantane instantane/agenda-var.bin.gz] [--memo f]
//         [--lot 40] [--paralleles 4] [--plafond 0.2] [--n 0] [--interets "a;b"] [--base-ecrire]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decoder, sortiesDe } from '../src/lib/instantane';
import { NOEUD, chemin, themesParRegles, themesValides } from '../src/lib/var-themes';
import { pairesAJuger, type SortieACandidater, type Verdict } from '../src/lib/var-jugements';

// Juge choisi par Nathan le 10/12/2026 : Opus 5.5 (côté chercheurs, Haiku seul n'avait rien changé chez les testeurs à
// l'aveugle, le saut est venu d'Opus). Repli réglable : VAR_JUGE_MODELE=claude-sonnet-5-5. Le prix doit figurer dans
// collecte/budget.mjs (PRIX) et dans PRIX_EST ci-dessous.
export const MODELE = process.env.VAR_JUGE_MODELE || 'claude-opus-5-5';
// Prix par million de jetons, pour l'estimation et l'arrêt au plafond (la dépense notée vient de budget.coutUsage).
const PRIX_EST: Record<string, [number, number]> = { 'claude-sonnet-5-5': [2, 10], 'claude-opus-5-5': [4, 20], 'claude-haiku-5-5': [0.1, 0.5] };
const [PE, PS] = PRIX_EST[MODELE] || [4, 20];
// Sortie : 40 jetons par sortie jugée, plus 300 par appel pour la réflexion courte (Opus 5.5 réfléchit toujours, effort low).
const coutLot = (n: number) => ((900 + 130 * n) * PE + (340 + 40 * n) * PS) / 1e6;

export const CONSIGNE = `Tu aides les habitants du Var, autour d'Hyères et de Toulon, à choisir leurs sorties. On te donne UN centre d'intérêt tiré d'un catalogue (son nom, sa place dans le catalogue, des mots qui le désignent) et une liste de sorties (concerts, spectacles, visites, marchés, sports, ateliers, conférences, réunions professionnelles). Pour chaque sortie, juge si elle plaira à quelqu'un qui a coché ce centre d'intérêt, POUR cet intérêt-là.

Verdicts :
- "P" (pour vous) : l'intérêt est au cœur de ce qu'on fait, voit ou écoute pendant la sortie. Exemples : un trail ou une course pour « Course à pied et trail » ; un concert de musique électronique ou un DJ set pour « Électro et DJ » ; la visite d'un fort ou de remparts pour « Forts et fortifications » ; une chorale pour « Chorales et chant » ; une dégustation chez un vigneron pour « Vin et œnologie » ; un spectacle pour tout-petits pour « Tout-petits ».
- "V" (voisin) : même univers, sans être le cœur : l'intérêt y tient une place réelle mais secondaire, ou la sortie est d'un genre très proche (une marche nordique pour « Course à pied et trail » ; un concert pop avec des synthétiseurs pour « Électro et DJ » ; un marché de Noël avec une dégustation de vin pour « Vin et œnologie »).
- "H" (sans rapport) : tout le reste, en particulier :
  - le mot de l'intérêt apparaît dans un autre sens ou comme nom propre : « Marin » nom de famille ou de lieu (Bastide Marin) n'est pas la mer ; « Soirée » dans le titre d'une veillée de contes, d'un repas, d'une exposition photo ou d'une raclette ne fait pas une sortie nocturne festive pour « Soirées et sorties nocturnes » (un concert du soir, une soirée dansante ou DJ, un bar musical, oui) ; « étoiles » de Noël ne sont pas l'astronomie ;
  - simple mention en passant (un stand parmi cent, une animation d'un marché, « après le concert, un repas ») ;
  - seul un thème de saison commun (Noël, fête de village, marché, Téléthon) ;
  - une sortie faite pour les enfants (atelier, conte, spectacle jeune public) ne vaut pour un intérêt d'adulte que si cet intérêt en est vraiment le sujet.
Pour un DOMAINE entier (premier niveau du catalogue, sans « › » dans sa place, ex. « Sport », « Concerts et musique ») : "P" si la sortie relève franchement de ce domaine (un match à regarder compte pour « Sport », tout concert pour « Concerts et musique ») ; "V" si elle n'en touche qu'une partie secondaire ; "H" sinon.
Sois exigeant : dans le doute entre P et V, choisis V ; dans le doute entre V et H, choisis H. Juge sur le titre d'abord, puis la phrase et le résumé.

Films, spectacles et expositions (champ "oeuvre", parfois un "synopsis" de la salle) : "P" si l'intérêt est le sujet, le genre ou la discipline au cœur de l'œuvre (un documentaire sur la mer pour un intérêt marin, une pièce de danse contemporaine pour « Danse contemporaine », une exposition de photographie pour « Photographie ») ; "V" s'il y tient une place réelle mais secondaire ; "H" s'il n'est qu'un décor, un mot du titre ou une formule publicitaire du synopsis.

Pour chaque sortie, une raison très courte (6 à 12 mots), concrète, qui dit ce que la sortie propose par rapport à l'intérêt, sans répéter le verdict ni le nom de l'intérêt.
Réponds UNIQUEMENT par un objet JSON {"j":[{"i":"<numéro>","v":"P|V|H","r":"..."}, ...]}, un élément par sortie, sans aucun autre texte.`;

type SortieJ = SortieACandidater & { h: string; oeuvre?: string | null };
/** Synopsis des œuvres (texte_source, migration 062), lus dans Neon pour les seules œuvres à juger. */
export const SYNOPSIS = new Map<string, string>();
const GENRE_OEUVRE: Record<string, string> = { film: 'film', expo: 'exposition', scene: 'spectacle', debat: 'ciné-débat ou séance spéciale' };
export function message(code: string, lot: SortieJ[]) {
  const n = NOEUD.get(code)!;
  const syn = n.syn.filter(s => s !== n.nom).map(s => s.replace(/\*$/, '')).slice(0, 10);
  const liste = lot.map((s, k) => ({ i: String(k + 1), titre: s.titre, type: s.type,
    phrase: s.phrase || undefined, resume: String(s.resume ?? '').replace(/\s+/g, ' ').trim().slice(0, 400) || undefined,
    ...(s.oeuvre ? { oeuvre: GENRE_OEUVRE[s.oeuvre.split(':')[0]] ?? 'œuvre', synopsis: s.resume ? undefined : SYNOPSIS.get(s.id)?.slice(0, 600) || undefined } : {}) }));
  return `CENTRE D'INTÉRÊT : « ${n.nom} »\nPlace dans le catalogue : ${chemin(code)}${n.niveau === 1 ? ' (domaine entier)' : ''}\nMots qui le désignent : ${syn.join(', ') || n.nom}\n\nSorties :\n${JSON.stringify(liste)}`;
}
export type Jugement = { id: string; v: Verdict; r: string };
export function lireReponse(txt: string, lot: { id: string }[]): Jugement[] {
  const deb = txt.indexOf('{'), fin = txt.lastIndexOf('}');
  if (deb < 0 || fin < deb) return [];
  const j = JSON.parse(txt.slice(deb, fin + 1));
  const res: Jugement[] = [];
  for (const x of j.j ?? []) {
    const s = lot[Number(x.i) - 1];
    const v = String(x.v ?? '').trim().toUpperCase();
    if (!s || !['P', 'V', 'H'].includes(v) || res.some(y => y.id === s.id)) continue;
    res.push({ id: s.id, v: v as Verdict, r: String(x.r ?? '').replace(/\s+/g, ' ').trim().slice(0, 160) });
  }
  return res;
}
const empreinte = (s: { titre: string; resume?: string; phrase?: string }) =>
  crypto.createHash('sha1').update([s.titre, s.phrase ?? '', s.resume ?? ''].join('\n')).digest('hex').slice(0, 12);

/** Sorties de l'instantané, avec les thèmes que le site leur donne (règles du jour, comme src/lib/var-sorties.ts). */
export function sortiesInstantane(f: string): { sorties: SortieJ[]; jugees: Set<string> } {
  const inst = decoder(fs.readFileSync(f));
  const S = sortiesDe(inst);
  const sorties = inst.evenements.map(e => {
    const x = S.get(e.id);
    const cats = [...(e.themes ?? []), ...(e.etiquettes ?? []).filter(t => t.startsWith('famille:'))];
    const entree = { titre: e.titre, type: e.type, resume: e.resume ?? '', categories: cats };
    const themes = x?.origine === 's' ? themesValides(x.themes, entree) : themesParRegles(entree);
    for (const t of e.etiquettes ?? []) if (t.startsWith('theme:pro') && NOEUD.has(t.slice(6)) && !themes.includes(t.slice(6))) themes.push(t.slice(6));
    const s = { id: e.id, titre: e.titre.trim(), type: e.type, resume: e.resume ?? '', phrase: x?.phrase ?? '', themes };
    return { ...s, h: empreinte(s), oeuvre: e.oeuvre ?? null };
  });
  return { sorties, jugees: new Set((inst.jugements ?? []).map(j => j[0] + '|' + j[1])) };
}

/** Jugements d'un mémo à importer (24/12/2026, reprise du 15/12) : seulement les sorties encore à venir, au même texte
 *  qu'au jugement (empreinte h), et seulement les paires que la base n'a pas déjà (jugées depuis par la tâche quotidienne :
 *  on ne les écrase pas avec un verdict plus ancien). Sans instantané : tout le mémo, comme avant. */
export function aImporter(memo: Record<string, { v: Verdict; r: string; h: string }>, inst: { sorties: { id: string; h: string }[]; jugees: Set<string> } | null) {
  const h = inst ? new Map(inst.sorties.map(s => [s.id, s.h])) : null;
  const garde: { code: string; id: string; v: Verdict; r: string }[] = [];
  const ecartes = { passees: 0, deja: 0, texte: 0, inconnus: 0 };
  for (const [k, x] of Object.entries(memo)) {
    const i = k.indexOf('|'), code = k.slice(0, i), id = k.slice(i + 1);
    if (!NOEUD.has(code)) { ecartes.inconnus++; continue; }
    if (h && !h.has(id)) { ecartes.passees++; continue; }
    if (inst?.jugees.has(k)) { ecartes.deja++; continue; }
    if (h && x.h && h.get(id) !== x.h) { ecartes.texte++; continue; }
    garde.push({ code, id, v: x.v, r: x.r });
  }
  return { garde, ecartes };
}

// ---------------------------------------------------------------- appels
const ICI = path.dirname(fileURLToPath(import.meta.url));
type Reponse = { jugements: Jugement[]; cout: number };
function appelMax(contenu: string, lot: SortieJ[]): Promise<Reponse> {
  return new Promise((ok, ko) => {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v != null && k !== 'ANTHROPIC_API_KEY') env[k] = v;
    env.BUDGET_IA = 'off';
    const p = spawn('bash', [path.join(ICI, 'claude-isole.sh'), '-p', '--model', MODELE, '--output-format', 'json', '--tools', '',
      '--strict-mcp-config', '--no-session-persistence', '--setting-sources', 'project', '--system-prompt', CONSIGNE], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    // 15/12/2026 : sous Windows, tuer bash laisse claude.exe tenir les tuyaux et l'appel ne se ferme jamais : arbre entier.
    const minuterie = setTimeout(() => { if (process.platform === 'win32' && p.pid) spawn('taskkill', ['/T', '/F', '/PID', String(p.pid)]); else p.kill(); }, 300_000);
    p.on('close', () => {
      clearTimeout(minuterie);
      try {
        const j = JSON.parse(out);
        if (j.is_error) return ko(new Error(String(j.result).slice(0, 200)));
        ok({ jugements: lireReponse(String(j.result), lot), cout: Number(j.total_cost_usd) || 0 });
      } catch (e) { ko(new Error(`réponse illisible : ${(e as Error).message} ${err.slice(0, 200)} ${out.slice(0, 200)}`)); }
    });
    p.stdin.end(contenu);
  });
}

// ---------------------------------------------------------------- programme
type Memo = Record<string, { v: Verdict; r: string; h: string; le: string }>;
const NOMS: Record<Verdict, string> = { P: 'pertinent', V: 'voisin', H: 'hors_sujet' };

const estPrincipal = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (estPrincipal) {
  const a = process.argv.slice(2);
  const opt = (n: string, d?: string) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : d; };
  const MAX = a.includes('--max'), API = a.includes('--api'), SIMULER = a.includes('--simuler');
  const IMPORTER = opt('--importer-memo');
  const INST = opt('--instantane', 'instantane/agenda-var.bin.gz')!;
  const MEMO_F = opt('--memo', 'travail/var-jugements-memo.json')!;
  const LOT = Math.max(1, Number(opt('--lot', '40')));
  const PARALLELES = Math.max(1, Number(opt('--paralleles', MAX ? '4' : '2')));
  const PLAFOND = Math.min(25, Math.max(0, Number(opt('--plafond', '1')) || 0)); // 25 $ au plus, même pour la première passe complète
  // Première passe complète, autorisée par Nathan le 10/12/2026 au-delà du plafond mensuel de l'espace : seul le plafond du
  // passage (--plafond) compte, et la dépense est notée sur un poste « …-hors-plafond » que budget.mjs ne compte pas dans le
  // total du mois (le plafond des autres postes reste intact).
  const PREMIERE = a.includes('--premiere-passe');
  const POSTE = PREMIERE ? 'jugements-premiere-passe-hors-plafond' : 'jugements';
  const N = Number(opt('--n', '0'));
  const FILTRE = opt('--interets')?.split(';').map(x => x.trim()).filter(Boolean);
  process.env.ESPACE ||= 'var';

  const { connexion } = await import('./budget.mjs');
  const relier = async () => {
    const c = connexion(); c.on('error', () => { /* coupure signalée à la requête suivante */ });
    await c.connect();
    await c.query(`select set_config('app.espace', $1, false)`, [process.env.ESPACE]);
    return c;
  };
  const tableExiste = async (c: import('pg').Client) => !!(await c.query(`select to_regclass('app.jugements_var') t`)).rows[0].t;
  const ecrire = async (c: import('pg').Client, l: { code: string; id: string; v: Verdict; r: string }[]) => {
    for (let k = 0; k < l.length; k += 500) {
      const part = l.slice(k, k + 500);
      const vals = part.map((_, i) => `($${i * 4 + 1}, $${i * 4 + 2}, $${i * 4 + 3}, $${i * 4 + 4}, '${MODELE}')`).join(', ');
      await c.query(`insert into app.jugements_var (interet, evenement_id, verdict, raison, modele) values ${vals}
        on conflict (interet, evenement_id) do update set verdict = excluded.verdict, raison = excluded.raison, modele = excluded.modele, juge_le = now()`,
        part.flatMap(x => [x.code, x.id, NOMS[x.v], x.r]));
    }
  };

  if (IMPORTER) {
    const memo: Memo = JSON.parse(fs.readFileSync(IMPORTER, 'utf8'));
    const c = await relier();
    if (!(await tableExiste(c))) { console.log('app.jugements_var absente : appliquer d\'abord la migration 055.'); await c.end(); process.exit(1); }
    // Seulement les sorties encore à venir (dans l'instantané local), au même texte, et les paires que la base n'a pas déjà
    // (aImporter) : les sorties passées seraient effacées par le ménage de l'instantané, une paire jugée depuis le reste.
    const { garde: l, ecartes } = aImporter(memo, fs.existsSync(INST) ? sortiesInstantane(INST) : null);
    await ecrire(c, l);
    await c.end();
    console.log(`importé : ${l.length} jugements dans app.jugements_var ; écartés : ${ecartes.passees} de sorties passées, ${ecartes.deja} déjà en base, ${ecartes.texte} au texte changé, ${ecartes.inconnus} d'intérêts inconnus.`);
    process.exit(0);
  }
  if (!MAX && !API && !SIMULER) { console.error('usage : var-juger.ts --max|--api|--simuler|--importer-memo f'); process.exit(1); }
  if (!fs.existsSync(INST)) { console.log(`instantané absent (${INST}) : rien à juger.`); process.exit(0); }

  const { sorties, jugees } = sortiesInstantane(INST);
  let memo: Memo = {};
  try { memo = JSON.parse(fs.readFileSync(MEMO_F, 'utf8')); } catch { /* premier passage */ }
  // 15/12/2026 (culture, 062) : un seul jugement par œuvre (même film dans deux salles, même spectacle d'une semaine à
  // l'autre) : un seul événement de l'œuvre part au juge, les autres reçoivent son verdict.
  const oeuvreDe = new Map<string, string>(), parOeuvre = new Map<string, string[]>();
  for (const x of sorties) if (x.oeuvre) { oeuvreDe.set(x.id, x.oeuvre); parOeuvre.set(x.oeuvre, [...(parOeuvre.get(x.oeuvre) ?? []), x.id]); }
  const verdictOeuvre = new Map<string, { v: Verdict; r: string }>();
  const LETTRE: Record<string, Verdict> = { P: 'P', V: 'V', H: 'H' };
  for (const j of decoder(fs.readFileSync(INST)).jugements ?? []) { const o = oeuvreDe.get(j[1]); if (o && LETTRE[j[2]]) verdictOeuvre.set(j[0] + '|' + o, { v: LETTRE[j[2]], r: j[3] }); }
  for (const [k, x] of Object.entries(memo)) { const i = k.indexOf('|'), o = oeuvreDe.get(k.slice(i + 1)); if (o) verdictOeuvre.set(k.slice(0, i) + '|' + o, { v: x.v, r: x.r }); }
  const recopies: { code: string; id: string; v: Verdict; r: string }[] = [];
  const garderMemo0 = () => { fs.mkdirSync(path.dirname(MEMO_F), { recursive: true }); fs.writeFileSync(MEMO_F + '.tmp', JSON.stringify(memo)); fs.renameSync(MEMO_F + '.tmp', MEMO_F); };
  // Paires déjà jugées : celles de l'instantané (base), plus, sur Max, celles du mémo au même texte.
  let c: import('pg').Client | null = null, table = false;
  if (API) {
    c = await relier();
    table = await tableExiste(c);
    if (!table) { console.log('app.jugements_var absente (migration 055 non appliquée) : aucun jugement, la tâche continue.'); await c.end(); process.exit(0); }
  }
  // Synopsis des œuvres (Neon, quelques centaines de Ko au plus ; jamais dans l'instantané) : ils servent à la présélection
  // des centres d'intérêt et au juge, comme le résumé d'une sortie ordinaire.
  const aSynopsis = sorties.filter(x => x.oeuvre).map(x => x.id);
  if (aSynopsis.length) {
    const cs = c ?? await relier();
    try {
      const r = await cs.query(`select id, texte_source from app.evenements where id = any($1) and texte_source <> ''`, [aSynopsis]);
      for (const x of r.rows) SYNOPSIS.set(x.id, String(x.texte_source).replace(/\s+/g, ' ').trim());
      console.log(`${aSynopsis.length} œuvres, ${r.rowCount} avec synopsis.`);
    } catch (e) { console.log(`synopsis illisibles (${(e as Error).message.slice(0, 100)}) : œuvres jugées sur le titre.`); }
    finally { if (!c) await cs.end(); }
  }
  const pourTri = sorties.map(x => x.oeuvre && !x.resume && SYNOPSIS.has(x.id) ? { ...x, resume: SYNOPSIS.get(x.id)!.slice(0, 600) } : x);
  const groupes = pairesAJuger(pourTri);
  let total = 0;
  for (const l of groupes.values()) total += l.length;
  const aFaire: { code: string; lot: SortieJ[] }[] = [];
  let nPaires = 0;
  for (const [code, l0] of groupes) {
    if (FILTRE && !FILTRE.includes(code)) continue;
    const l1 = (l0 as SortieJ[]).filter(s => !jugees.has(code + '|' + s.id) && !(memo[code + '|' + s.id]?.h === s.h));
    const l: SortieJ[] = [], vues = new Set<string>();
    for (const s of l1) {
      const o = s.oeuvre;
      if (!o) { l.push(s); continue; }
      const v = verdictOeuvre.get(code + '|' + o);
      if (v) { recopies.push({ code, id: s.id, ...v }); continue; }
      if (!vues.has(o)) { vues.add(o); l.push(s); }
    }
    for (let k = 0; k < l.length; k += LOT) aFaire.push({ code, lot: l.slice(k, k + LOT) });
    nPaires += l.length;
  }
  const taches = N > 0 ? aFaire.slice(0, N) : aFaire;
  // Jetons mesurés (count_tokens et réponses de l'essai) : consigne 900 par appel, environ 130 d'entrée et 35 de sortie par
  // sortie jugée (40 comptés, par prudence), sans réflexion (thinking between_tools).
  const estime = taches.reduce((x, t) => x + coutLot(t.lot.length), 0);
  console.log(`paires : ${total} présélectionnées pour ${groupes.size} intérêts et ${sorties.length} sorties ; ${nPaires} à juger en ${aFaire.length} appels${taches.length < aFaire.length ? ` (${taches.length} ce passage)` : ''} ; coût API estimé ${estime.toFixed(3)} $ (${MODELE}).`);
  if (recopies.length) console.log(`${recopies.length} jugements recopiés d'une œuvre déjà jugée (aucun appel).`);
  if (!SIMULER && recopies.length && (API || a.includes('--base-ecrire'))) {
    if (!c) c = await relier();
    if (await tableExiste(c)) await ecrire(c, recopies);
  }
  if (!SIMULER) for (const x of recopies) { const s = sorties.find(y => y.id === x.id); if (s) memo[x.code + '|' + x.id] = { v: x.v, r: x.r, h: s.h, le: new Date().toISOString().slice(0, 10) }; }
  if (SIMULER || !taches.length) { if (MAX && recopies.length) garderMemo0(); if (c) await c.end(); process.exit(0); }

  let ia: import('@anthropic-ai/sdk').default | null = null;
  let budget: typeof import('./budget.mjs') | null = null;
  let disponible = Infinity;
  if (API) {
    budget = await import('./budget.mjs');
    disponible = process.env.BUDGET_IA === 'off' || PREMIERE ? PLAFOND : Math.min(PLAFOND, await budget.reste(c!, 'jugements'));
    if (PREMIERE) console.log(`première passe complète : plafond du passage ${PLAFOND} $, hors plafond mensuel (poste ${POSTE}).`);
    if (disponible <= 0) { console.log('plafond du mois atteint : aucun jugement ce passage.'); await c!.end(); process.exit(0); }
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    ia = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 120_000, maxRetries: 2 });
  }
  const garderMemo = () => { fs.mkdirSync(path.dirname(MEMO_F), { recursive: true }); fs.writeFileSync(MEMO_F + '.tmp', JSON.stringify(memo)); fs.renameSync(MEMO_F + '.tmp', MEMO_F); };
  let depense = 0, faits = 0, echecs = 0, arret = '', suivant = 0;
  const comptes = { P: 0, V: 0, H: 0 };
  const nouveaux: { code: string; id: string; v: Verdict; r: string }[] = [];
  const t0 = Date.now();
  async function ouvrier() {
    while (!arret && suivant < taches.length) {
      const t = taches[suivant++];
      if (API && depense + coutLot(t.lot.length) > disponible) { arret = `plafond du passage atteint (${depense.toFixed(4)} $ sur ${disponible.toFixed(2)} $)`; break; }
      const contenu = message(t.code, t.lot);
      let r: Reponse;
      try {
        if (MAX) r = await appelMax(contenu, t.lot);
        else {
          const x = await ia!.messages.create({ model: MODELE, max_tokens: 6000, output_config: { effort: 'low' }, ...(MODELE === 'claude-sonnet-5-5' ? { thinking: { type: 'between_tools' } } : {}), system: CONSIGNE, messages: [{ role: 'user', content: contenu }] } as any);
          const cout = budget!.coutUsage(x.usage, MODELE);
          if (process.env.BUDGET_IA !== 'off') await budget!.noter(c!, POSTE, cout);
          if (x.stop_reason === 'refusal') throw new Error('refus du modèle');
          r = { jugements: lireReponse(x.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join(''), t.lot), cout };
        }
      } catch (e) {
        const m = (e as Error).message; echecs++;
        console.log(`${t.code} : échec (${m.slice(0, 160)})`);
        if (/limit|quota|credit|429|overloaded/i.test(m)) arret = 'limite du modèle atteinte';
        continue;
      }
      depense += r.cout;
      const le = new Date().toISOString().slice(0, 10);
      for (const j of r.jugements) {
        const s = t.lot.find(x => x.id === j.id)!;
        memo[t.code + '|' + j.id] = { v: j.v, r: j.r, h: s.h, le };
        nouveaux.push({ code: t.code, id: j.id, v: j.v, r: j.r });
        comptes[j.v]++;
        // Les autres événements de la même œuvre reçoivent le même verdict.
        for (const id of (s.oeuvre ? parOeuvre.get(s.oeuvre) ?? [] : [])) {
          if (id === j.id) continue;
          const y = sorties.find(z => z.id === id);
          if (y) memo[t.code + '|' + id] = { v: j.v, r: j.r, h: y.h, le };
          nouveaux.push({ code: t.code, id, v: j.v, r: j.r });
        }
      }
      faits++;
      if (MAX) garderMemo();
      if (faits % 20 === 0) console.log(`${faits}/${taches.length} appels, ${nouveaux.length} jugements (P ${comptes.P}, V ${comptes.V}, H ${comptes.H}), ${Math.round((Date.now() - t0) / 1000)} s`);
    }
  }
  await Promise.all(Array.from({ length: PARALLELES }, ouvrier));
  if (MAX) garderMemo();
  if (nouveaux.length && (API || a.includes('--base-ecrire'))) {
    if (!c) c = await relier();
    if (await tableExiste(c)) { await ecrire(c, nouveaux); console.log(`base : ${nouveaux.length} jugements écrits.`); }
    else console.log('base : app.jugements_var absente (migration 055 non appliquée), jugements gardés dans le mémo seulement.');
  }
  if (c) await c.end();
  const parMille = nouveaux.length ? depense / nouveaux.length * 1000 : 0;
  console.log(`jugés : ${nouveaux.length} (P ${comptes.P}, V ${comptes.V}, H ${comptes.H}) en ${faits} appels, ${echecs} échecs, ${Math.round((Date.now() - t0) / 1000)} s ; `
    + (MAX ? `forfait Max (équivalent annoncé ${depense.toFixed(3)} $, non dépensé)` : `${depense.toFixed(4)} $ (coût réel : ${parMille.toFixed(4)} $ pour 1 000 paires)`)
    + (arret ? ` ; arrêt : ${arret}` : '') + '.');
}

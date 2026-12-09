// Phrase de présentation des sorties du Var rédigée par un modèle (10/12/2026, choix de Nathan par QCM : une phrase par
// sortie, celle de la source quand elle existe, sinon une phrase écrite par un modèle d'après la page seule, et contrôlée).
//
// collecte/var_collecte.py pose déjà la phrase de la source (var_fiches.phrase_source, origine « source »). Pour les autres
// sorties, il laisse dans le fichier un champ `texte_page` (titre puis texte de la fiche, 3 000 signes au plus). Ce script :
//  1. reprend une phrase déjà rédigée : mémo du cache GitHub (cache-http-var/phrases.json, par identifiant et empreinte du
//     texte), sinon la base (colonne phrase de la migration 054, si elle existe) ;
//  2. fait rédiger les autres par Haiku 5.5 (une phrase française de 160 signes au plus, d'après le titre et le texte seuls) ;
//  3. contrôle chaque phrase contre la page (controler()) : chaque nom propre, chaque nombre et chaque mot rare doit s'y
//     trouver, aucun qualificatif promotionnel, une seule phrase. Une phrase refusée n'est pas gardée : rien plutôt que faux ;
//  4. réécrit le fichier (phrase, phrase_origine « modele ») sans le champ texte_page, que l'importeur n'écrit jamais.
//
// Moteurs :
//  --moteur api : tâche quotidienne (collecte-var.yml), sur l'API, seulement les sorties nouvelles sans phrase ; plafond
//                 par passage (--plafond, 0,20 $) dans le plafond mensuel commun de l'espace (collecte/budget.mjs, poste
//                 « tous-var-phrases ») ; coût réel noté dans app.depenses_ia.
//  --moteur max : passage en session sur le forfait Max de Nathan (claude -p par collecte/claude-isole.sh, sans clé d'API,
//                 BUDGET_IA=off) ; rien n'est noté. Avec --base-ecrire, les phrases vont dans la base (054 appliquée).
//  --moteur aucun : seulement reprendre les phrases connues (défaut sans clé d'API).
// Le Lavandou et Bormes (robots d'IA refusés) n'ont jamais de texte_page : rien ne part au modèle.
//
// Usage : npx tsx collecte/var-phrases.ts var.json [--moteur api|max|aucun] [--memo cache-http-var/phrases.json]
//         [--plafond 0.2] [--n 0] [--lot 8] [--base] [--base-ecrire] [--sortie rapport.json]
//   --sortie : mode essai, le fichier d'entrée n'est pas réécrit ; le rapport (phrase, origine, page, refus) va dans ce fichier.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const MODELE = 'claude-haiku-5-5';
export const PHRASE_MAX = 160;

export const CONSIGNE = `Tu rédiges, pour un agenda des sorties autour d'Hyères, UNE phrase en français qui dit ce qu'est chaque sortie.
Règles absolues :
- une seule phrase, 160 signes au plus, terminée par un point ;
- uniquement ce que dit le texte donné : genre de la sortie, artistes, œuvre, thème, contenu, public visé s'il est dit ;
- aucun fait absent du texte (ni date, ni heure, ni lieu, ni prix, ni nom, ni chiffre qui n'y figure pas) ;
- aucun qualificatif promotionnel ou d'appréciation (incontournable, magique, exceptionnel, unique, superbe, magnifique, inoubliable, puissant, envoûtant...), ni « venez », ni point d'exclamation ;
- ni date, ni heure, ni jour, ni lieu, ni prix : ils sont déjà affichés à côté ;
- aucun ordre ni enchaînement (avant, après, puis, suivi de) qui ne soit écrit tel quel, aucune précision ajoutée au genre (« son et lumière » pour une projection, « festif » pour un dîner) ;
- dans le doute sur un fait, laisse-le de côté : une phrase courte et sûre vaut mieux qu'une phrase complète et douteuse ;
- recopie les noms propres exactement comme dans le texte ;
- ne commence pas par le titre recopié tel quel ;
- si le texte ne dit pas ce qu'est la sortie (seulement des horaires, un lieu, un organisateur), réponds une chaîne vide.
Réponds seulement par un objet JSON : {"p":[{"i":"1","t":"phrase"}, ...]}, une entrée par sortie, dans l'ordre.`;

// ---------------------------------------------------------------- contrôle
const sansAcc = (s: string) => s.replace(/œ/g, 'oe').replace(/Œ/g, 'Oe').replace(/æ/g, 'ae').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘]/g, "'");
const mots = (s: string) => sansAcc(s).toLowerCase().match(/[a-z]+/g) ?? [];
// Qualificatifs promotionnels ou d'appréciation : jamais dans une phrase de modèle (même s'ils sont dans la page, ce sont
// des jugements de l'organisateur, pas des faits).
const PROMO = new Set(`incontournable incontournables magique magiques exceptionnel exceptionnelle exceptionnels exceptionnelles
inoubliable inoubliables unique uniques superbe superbes magnifique magnifiques sublime sublimes formidable formidables
extraordinaire extraordinaires merveilleux merveilleuse merveilleuses envoutant envoutante envoutants envoutantes puissant puissante
puissants puissantes genial geniale geniaux geniales spectaculaire spectaculaires convivial conviviale conviviaux conviviales
passionnant passionnante passionnants passionnantes captivant captivante captivants captivantes emouvant emouvante emouvants
emouvantes talentueux talentueuse talentueuses celebre celebres renomme renommee renommes renommees prestigieux prestigieuse
prestigieuses virtuose virtuoses brillant brillante brillants brillantes venez ratez manquez incroyable incroyables
remarquable remarquables delicieux delicieuse savoureux savoureuse feerique feeriques enchanteur enchanteresse ideal ideale
parfait parfaite immanquable immanquables`.split(/\s+/));
// Mots que le modèle peut employer sans qu'ils soient dans la page : grammaire et verbes de présentation neutres (aucun ne
// porte un fait : ni moment, ni public, ni prix, ni lieu).
const NEUTRES = new Set(`avec dans pour entre sous vers chez autour sans cette celui celle ceux celles leurs leur elle elles ils
nous vous dont aussi ainsi plus moins tout tous toute toutes mais donc comme selon
propose proposent presente presentent invite invitent consacre consacree consacres consacrees programme occasion faire fait font
decouvrir decouverte decouvertes travers melant mele melent reunit reunissent rassemble rassemblent accompagne accompagnes
accompagnee accompagnees interprete interpretent anime animee animes animees autre autres
plusieurs chaque leurs sont etre avoir ayant entre sein part parts
partir mettre met mettent explore explorent evoque evoquent raconte racontent retrace retracent revisite revisitent
signe signent porte portent offre offrent permet permettent invitation rencontre autour notamment travers dela`.split(/\s+/));
const DEBUTS = new Set(['le', 'la', 'les', 'l', 'un', 'une', 'des', 'ce', 'cet', 'cette', 'ces', 'au', 'aux', 'du', 'en', 'dans', 'pour', 'avec', 'entre', 'autour', 'a', 'sur', 'son', 'sa', 'ses', 'leur', 'leurs']);
const racine = (m: string) => (m.length <= 5 ? m : m.slice(0, 5));
// Formes fléchies des mots neutres (« proposés », « présentée ») : même racine.
const NEUTRES_RAC = new Set([...NEUTRES].filter(m => m.length >= 6).map(racine));

export type Controle = { ok: boolean; phrase: string; motif: string };
/** Contrôle d'une phrase de modèle contre le texte de la page (titre compris). Refus au moindre écart : rien plutôt que faux. */
export function controler(brute: string, page: string): Controle {
  let p = String(brute ?? '').replace(/\s+/g, ' ').trim().replace(/^["«\s]+|["»\s]+$/g, '').trim();
  const non = (motif: string): Controle => ({ ok: false, phrase: p, motif });
  if (!p) return non('vide');
  if (!/[.…]$/.test(p)) p += '.';
  if (p.length > PHRASE_MAX) return non(`trop longue (${p.length} signes)`);
  if (p.length < 25 || p.split(' ').length < 5) return non('trop courte');
  if (/[!?]/.test(p)) return non('exclamation ou question');
  if (/[.…;]\s+\S/.test(p.slice(0, -1))) return non('plus d\'une phrase');
  if (/https?:|www\.|@/.test(p)) return non('lien ou adresse');
  const pm = mots(p);
  const promo = pm.find(m => PROMO.has(m));
  if (promo) return non(`qualificatif promotionnel (${promo})`);
  if (/ne (manquez|ratez) pas/i.test(sansAcc(p))) return non('formule promotionnelle');
  const src = sansAcc(page).toLowerCase();
  const motsSrc = new Set(mots(page));
  const racinesSrc = new Set([...motsSrc].map(racine));
  // Nombres : chacun doit être écrit dans la page (« 20h30 » donne 20 et 30).
  const nbSrc = new Set(src.match(/\d+/g) ?? []);
  for (const n of p.match(/\d+/g) ?? []) if (!nbSrc.has(n) && !nbSrc.has(String(Number(n)))) return non(`nombre absent de la page (${n})`);
  // Noms propres (majuscule ailleurs qu'en tête, ou en tête s'il n'est pas un mot courant) : chacun de leurs mots doit être
  // dans la page, tel quel aux accents et à la casse près.
  const jetons = sansAcc(p).match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
  for (let k = 0; k < jetons.length; k++) {
    const j = jetons[k];
    if (!/^[A-Z]/.test(j)) continue;
    for (const m of j.toLowerCase().split(/['-]/).filter(x => x.length > 1)) {
      if (k === 0 && (DEBUTS.has(m) || racinesSrc.has(racine(m)))) continue;
      if (!motsSrc.has(m)) return non(`nom propre absent de la page (${j})`);
    }
  }
  // Mots rares : tout mot de 4 lettres ou plus, hors grammaire et verbes neutres, doit avoir sa racine dans la page.
  for (const m of pm) {
    if (m.length < 4 || NEUTRES.has(m) || NEUTRES_RAC.has(racine(m))) continue;
    if (!motsSrc.has(m) && !racinesSrc.has(racine(m))) return non(`mot absent de la page (${m})`);
  }
  return { ok: true, phrase: p, motif: '' };
}

/** Lit la réponse JSON du modèle : texte par numéro (1, 2...). */
export function lireReponse(txt: string): Map<string, string> {
  const m = new Map<string, string>();
  const deb = txt.indexOf('{'), fin = txt.lastIndexOf('}');
  if (deb < 0 || fin < deb) return m;
  const j = JSON.parse(txt.slice(deb, fin + 1));
  for (const x of j.p ?? []) if (x && x.i != null) m.set(String(x.i), String(x.t ?? ''));
  return m;
}

export function message(lot: { titre: string; texte_page: string }[]) {
  return 'Sorties :\n' + JSON.stringify(lot.map((e, k) => ({ i: String(k + 1), texte: e.texte_page })));
}

const empreinte = (t: string) => crypto.createHash('sha1').update(t).digest('hex').slice(0, 16);

// ---------------------------------------------------------------- appels
type Reponse = { textes: Map<string, string>; cout: number };
const ICI = path.dirname(fileURLToPath(import.meta.url));

/** Forfait Max : claude -p local, environnement minimal (claude-isole.sh), sans clé d'API, sans outils ni serveur MCP. */
function appelMax(contenu: string): Promise<Reponse> {
  return new Promise((ok, ko) => {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v != null && k !== 'ANTHROPIC_API_KEY') env[k] = v;
    env.BUDGET_IA = 'off';
    const p = spawn('bash', [path.join(ICI, 'claude-isole.sh'), '-p', '--model', MODELE, '--output-format', 'json', '--tools', '',
      '--strict-mcp-config', '--no-session-persistence', '--setting-sources', 'project', '--system-prompt', CONSIGNE], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    const minuterie = setTimeout(() => p.kill(), 300_000);
    p.on('close', () => {
      clearTimeout(minuterie);
      try {
        const j = JSON.parse(out);
        if (j.is_error) return ko(new Error(String(j.result).slice(0, 200)));
        ok({ textes: lireReponse(String(j.result)), cout: Number(j.total_cost_usd) || 0 });
      } catch (e) { ko(new Error(`réponse illisible : ${(e as Error).message} ${err.slice(0, 200)} ${out.slice(0, 200)}`)); }
    });
    p.stdin.end(contenu);
  });
}

// ---------------------------------------------------------------- programme
type Sortie = { id: string; titre: string; lien: string; source: string; phrase?: string; phrase_origine?: string; texte_page?: string };
type Memo = Record<string, { t: string; h: string; le: string }>;

const estPrincipal = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (estPrincipal) {
  const a = process.argv.slice(2);
  const opt = (n: string, d?: string) => { const i = a.indexOf(n); return i >= 0 ? a[i + 1] : d; };
  const fichier = a[0];
  if (!fichier || fichier.startsWith('--')) { console.error('usage : var-phrases.ts sortie.json [--moteur api|max|aucun] ...'); process.exit(1); }
  const MOTEUR = opt('--moteur', process.env.ANTHROPIC_API_KEY ? 'api' : 'aucun')!;
  if (!['api', 'max', 'aucun'].includes(MOTEUR)) { console.error(`moteur inconnu : ${MOTEUR}`); process.exit(1); }
  const memoF = opt('--memo', 'cache-http-var/phrases.json')!;
  const PLAFOND = Number(opt('--plafond', '0.2'));
  const N = Number(opt('--n', '0'));
  const LOT = Math.max(1, Number(opt('--lot', '8')));
  const SORTIE = opt('--sortie');
  const brut = JSON.parse(fs.readFileSync(fichier, 'utf8'));
  const liste: Sortie[] = Array.isArray(brut) ? brut : brut.evenements;
  let memo: Memo = {};
  try { memo = JSON.parse(fs.readFileSync(memoF, 'utf8')); } catch { /* premier passage */ }

  // Base (migration 054) : phrases déjà rédigées, et écriture en mode --base-ecrire. Rien si les colonnes manquent.
  let c: import('pg').Client | null = null;
  let aPhrase = false;
  if (a.includes('--base') || a.includes('--base-ecrire') || MOTEUR === 'api') {
    const { connexion } = await import('./budget.mjs');
    c = connexion();
    await c.connect();
    await c.query(`select set_config('app.espace', $1, false)`, [process.env.ESPACE || 'var']);
    aPhrase = (await c.query(`select count(*)::int n from information_schema.columns where table_schema = 'app' and table_name = 'evenements' and column_name = 'phrase_origine'`)).rows[0].n > 0;
  }
  const candidats = liste.filter(e => !e.phrase && e.texte_page);
  const enBase = new Map<string, string>();
  if (c && aPhrase && candidats.length) {
    for (const x of (await c.query(`select id, phrase from evenements where phrase_origine = 'modele' and phrase <> '' and id = any($1)`, [candidats.map(e => e.id)])).rows) enBase.set(x.id, x.phrase);
  }
  const rapport: { id: string; titre: string; lien: string; source: string; origine: string; phrase: string; refus?: string; brute?: string }[] = [];
  const aFaire: Sortie[] = [];
  let repris = 0;
  for (const e of candidats) {
    const h = empreinte(e.texte_page!);
    const m = memo[e.id];
    const connue = m && m.h === h ? m.t : enBase.get(e.id);
    if (connue) { e.phrase = connue; e.phrase_origine = 'modele'; repris++; continue; }
    aFaire.push(e);
  }
  const limite = N > 0 ? aFaire.slice(0, N) : aFaire;
  // 10/12/2026 : sur le forfait Max, la rédaction dure plus d'une heure et Neon coupe la connexion restée inactive
  // (« terminating connection due to administrator command », le passage plantait et perdait tout). On la ferme
  // pendant la rédaction et on la rouvre pour écrire ; le mémo est aussi enregistré après chaque lot.
  const relier = async () => {
    const { connexion } = await import('./budget.mjs');
    const n = connexion(); n.on('error', () => { /* coupure signalée à la requête suivante */ });
    await n.connect();
    await n.query(`select set_config('app.espace', $1, false)`, [process.env.ESPACE || 'var']);
    return n;
  };
  if (c && MOTEUR === 'max') { await c.end(); c = null; }
  const garderMemo = () => {
    fs.mkdirSync(path.dirname(memoF), { recursive: true });
    fs.writeFileSync(memoF, JSON.stringify(memo));
  };
  console.log(`phrases : ${liste.filter(e => e.phrase_origine === 'source').length} de la source, ${repris} reprises (mémo ou base), ${limite.length} à rédiger (${MOTEUR}).`);

  let budget: typeof import('./budget.mjs') | null = null;
  let ia: import('@anthropic-ai/sdk').default | null = null;
  let disponible = Infinity;
  if (MOTEUR === 'api' && limite.length) {
    budget = await import('./budget.mjs');
    disponible = process.env.BUDGET_IA === 'off' ? PLAFOND : Math.min(PLAFOND, await budget.reste(c!, 'phrases'));
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    ia = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 120_000, maxRetries: 2 });
  }
  let depense = 0, ecrites = 0, refusees = 0, arret = '';
  if (MOTEUR !== 'aucun') for (let k = 0; k < limite.length; k += LOT) {
    // Un lot coûte environ 0,002 $ (8 sorties, 6 000 jetons d'entrée) : on s'arrête avant d'entamer le plafond.
    if (MOTEUR === 'api' && depense + 0.005 > disponible) { arret = `plafond du passage atteint (${depense.toFixed(4)} $ sur ${disponible.toFixed(2)} $)`; break; }
    const lot = limite.slice(k, k + LOT);
    const contenu = message(lot.map(e => ({ titre: e.titre, texte_page: e.texte_page! })));
    let rep: Reponse;
    try {
      if (MOTEUR === 'max') rep = await appelMax(contenu);
      else {
        const r = await ia!.messages.create({ model: MODELE, max_tokens: 4000, output_config: { effort: 'low' }, system: CONSIGNE, messages: [{ role: 'user', content: contenu }] });
        const cout = budget!.coutUsage(r.usage, MODELE);
        if (process.env.BUDGET_IA !== 'off') await budget!.noter(c!, 'phrases', cout);
        if (r.stop_reason === 'refusal') throw new Error('refus du modèle');
        rep = { textes: lireReponse(r.content.filter(b => b.type === 'text').map(b => (b as { text: string }).text).join('')), cout };
      }
    } catch (e) {
      const msg = (e as Error).message;
      console.log(`lot ${k / LOT + 1} : échec (${msg.slice(0, 160)})`);
      if (/limit|quota|credit|429|overloaded/i.test(msg)) { arret = 'limite du modèle atteinte'; break; }
      continue;
    }
    depense += rep.cout;
    lot.forEach((e, i) => {
      const brute = rep.textes.get(String(i + 1)) ?? '';
      const v = controler(brute, e.texte_page!);
      if (v.ok) {
        e.phrase = v.phrase; e.phrase_origine = 'modele'; ecrites++;
        memo[e.id] = { t: v.phrase, h: empreinte(e.texte_page!), le: new Date().toISOString().slice(0, 10) };
      } else if (brute.trim()) refusees++;
      rapport.push({ id: e.id, titre: e.titre, lien: e.lien, source: e.source, origine: v.ok ? 'modele' : '', phrase: v.ok ? v.phrase : '',
        ...(v.ok ? {} : { refus: v.motif, brute }) });
    });
    garderMemo();
  }
  if (!c && aPhrase && a.includes('--base-ecrire') && !SORTIE) c = await relier();
  if (c && aPhrase && a.includes('--base-ecrire') && !SORTIE) {
    let n = 0;
    for (const e of limite) if (e.phrase_origine === 'modele' && e.phrase) n += (await c.query(`update evenements set phrase = $2, phrase_origine = 'modele' where id = $1 and phrase = ''`, [e.id, e.phrase])).rowCount ?? 0;
    console.log(`base : ${n} phrases écrites.`);
  } else if (a.includes('--base-ecrire') && !aPhrase) console.log('base : colonnes de la migration 054 absentes, rien écrit (les phrases restent dans le fichier et le mémo).');
  if (c) await c.end();
  console.log(`phrases rédigées : ${ecrites} gardées, ${refusees} refusées au contrôle${MOTEUR === 'api' ? `, ${depense.toFixed(4)} $` : MOTEUR === 'max' ? ` (forfait Max, équivalent API ${depense.toFixed(4)} $, non dépensé)` : ''}${arret ? ` ; arrêt : ${arret}` : ''}.`);
  if (SORTIE) {
    for (const e of liste) if (e.phrase_origine === 'source' && rapport.length < 10000 && a.includes('--avec-source')) rapport.push({ id: e.id, titre: e.titre, lien: e.lien, source: e.source, origine: 'source', phrase: e.phrase! });
    fs.writeFileSync(SORTIE, JSON.stringify(rapport, null, 1));
    console.log(`rapport d'essai écrit dans ${SORTIE} (fichier d'entrée inchangé).`);
  } else {
    for (const e of liste) delete e.texte_page;
    fs.writeFileSync(fichier, JSON.stringify(brut, null, 1));
    fs.mkdirSync(path.dirname(memoF), { recursive: true });
    // Mémo borné aux sorties du fichier (les passées tombent d'elles-mêmes).
    const ids = new Set(liste.map(e => e.id));
    fs.writeFileSync(memoF, JSON.stringify(Object.fromEntries(Object.entries(memo).filter(([id]) => ids.has(id)))));
  }
}

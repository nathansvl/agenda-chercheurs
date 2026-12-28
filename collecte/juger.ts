// Jugement de pertinence par IA, mis en commun (01/12/2026, choix de Nathan après la passe 3 à l'aveugle ; état de l'art
// dans ETAT-DE-L-ART.md, « Jugement de pertinence par IA, mis en commun »).
// Pour chaque sujet (avec les disciplines déclarées avec lui) et chaque domaine saisis sur le site (textes seuls, par
// app.sujets_a_juger : ni compte ni nombre de
// comptes), le sens présélectionne les événements candidats : les N plus proches de l'empreinte du sujet, plus ceux que les
// règles mot à mot trouvent (bornés). Un modèle juge chaque paire comme un spécialiste du sujet : pertinent, voisin ou hors
// sujet, avec une raison courte. Le jugement est stocké une fois (app.jugements, 036) et sert à tous les comptes qui ont ce
// sujet ; une paire déjà jugée ne repart jamais.
//
// Lectures minimales dans Neon : les événements et leurs empreintes viennent de l'instantané (fichier local, écrit par
// collecte/instantane.ts juste avant), avec les jugements déjà faits ; Neon ne donne que les textes des sujets, leurs
// empreintes (quelques dizaines de Ko) et les jugements écrits depuis l'instantané. Écritures groupées (un INSERT par appel).
//
// Deux modes :
//  --max  : passage en session sur le forfait Max de Nathan (claude -p local, par collecte/claude-isole.sh, sans clé d'API,
//           BUDGET_IA=off) ; sert à la première passe sur toute la base. Rien n'est noté dans app.depenses_ia.
//  --api  : tâche automatique quotidienne (collecte.yml), Haiku sur l'API, dans le plafond mensuel commun (collecte/budget.mjs,
//           famille « jugements », la réserve des traductions reste intacte) et un plafond par passage (--plafond, 1 $).
//  --api --lots : même chose par l'API Message Batches, à moitié prix (07/12/2026) : chaque passage relève d'abord les lots
//           terminés (app.jugements_lots, migration 047), puis envoie en un lot les paires qui restent ; le coût estimé du lot
//           passe le même plafond par passage et le même plafond mensuel, le coût réel est noté au relevé.
// 07/12/2026, décision de Nathan (QCM) : 250 candidats par le sens et par sujet (400 pour un domaine) au lieu de 50 : rappel
// de la présélection d'Opus mesuré de 83,0 à 85,4 % (89,7 % avec la présélection à 600), saturé au-delà de 250
// (travail/rappel/, ETAT-DE-L-ART.md « Rappel de la présélection »).
// Usage : npx tsx collecte/juger.ts --max|--api [--lots] [--nouveaux] [--instantane f] [--n 250] [--lot 40] [--paralleles 4] [--plafond 1]
//         [--sujets "a;b"] [--textes "a;b" --disciplines "d1 ; d2"] [--modele m] [--simuler]
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { construireSujet, sujetDansTitreOuEtiquettes, normaliser, motTropGeneral, classer, chargerDonnees, similarite, cleSujet, cleJugement, contexteDisciplines, MODELE_SENS, type Evenement, type Donnees, type Sujet } from '../src/lib/tri';
import { instantane } from '../src/lib/instantane';
import { profilVide, TYPES } from '../src/lib/profil';
import { poserEspace } from './espace-tache.mjs';

export const MODELE_JUGE = 'claude-haiku-5-5';
/** Candidats par le sens et par sujet (un domaine : 1,6 fois plus). 50 jusqu'au 07/12/2026. */
export const N_CANDIDATS = 250;
/** Coût estimé d'une paire en lot (moitié prix), pour borner un lot avant l'envoi : 106 jetons lus et 101 écrits par paire,
 *  1 436 et 90 par appel (journaux des passages API de décembre), lots de 30, prix Haiku 5.5 divisés par deux ; arrondi à 50 µ$. */
const ESTIME_PAIRE_LOT = 50e-6;


// ---------- Présélection ----------
// Candidats d'un sujet : les n événements les plus proches de son empreinte (sens), plus ceux que le tri actuel ferait entrer
// pour ce seul sujet (règles mot à mot, traductions, termes proches, familles, sens), au plus r, les plus proches d'abord.
// Ainsi, presque tout ce que le tri montrerait est jugé, et le sens rattrape ce que les mots ratent. Pas de point de départ :
// aucun événement n'est écarté pour son trajet ici (le trajet reste l'affaire du tri de chaque personne).
export type SujetAJuger = { texte: string; domaine: boolean; disciplines?: string; expansions: string[]; proches: string[]; vec: Int8Array | null };
export function candidats(d: Donnees, s0: SujetAJuger, n: number, r = 150) {
  const s: Sujet = { ...construireSujet(s0.texte, s0.domaine ? [] : s0.expansions, s0.domaine ? [] : s0.proches), ...(s0.domaine ? { domaine: true } : {}) };
  s.vec = s0.vec ? Float32Array.from(s0.vec, v => v / 127) : null;
  const sim = new Map(d.prep.map(x => [x.e.id, similarite(s.vec, x) ?? -1]));
  const p = { ...profilVide('juger'), types: [...TYPES], curiosite: 0, ...(s0.domaine ? { discipline: s0.texte } : { mots: [s0.texte] }) };
  const parTri = classer(d, p, [s], { avecEcartes: true, jugementsExacts: true }).filter(e => e.raisons.some(x => x.genre === 'mot'))
    .map(e => e.id).sort((a, b) => sim.get(b)! - sim.get(a)!).slice(0, r);
  const parSens = s.vec ? d.prep.map(x => x.e.id).sort((a, b) => sim.get(b)! - sim.get(a)!).slice(0, n) : [];
  // P4-02 (passe 4, 02/12/2026) : tout événement dont le titre ou les étiquettes contiennent le sujet (ou un équivalent, ou
  // un terme proche) en entier est candidat, quels que soient son rang par le sens et la décision des règles.
  const parTexte = s.domaine ? [] : d.prep.filter(x => sujetDansTitreOuEtiquettes(s, x.champs)).map(x => x.e.id).sort((a, b) => sim.get(b)! - sim.get(a)!).slice(0, r);
  // P5-01 (passe 5, 02/12/2026) : le séminaire POENA « violences de genre et féminismes » (rang 134 par le sens pour
  // « histoire des femmes et du genre ») et « Les États-Unis à l'épreuve du trumpisme » (rang 86 pour « droit américain »)
  // n'étaient jamais jugés : ni dans les 50 plus proches, ni trouvés en entier par les mots. Est aussi candidat un événement
  // parmi les PROCHES_RANG plus proches dont le titre contient un mot porteur du sujet ou d'un de ses équivalents (hors nom
  // de discipline et mots trop généraux), au plus r.
  const PROCHES_RANG = 200;
  const parId = new Map(d.prep.map(x => [x.e.id, x]));
  const mots = new Set((s.domaine ? [] : [s0.texte, ...s0.expansions]).flatMap(t => normaliser(t).split(' ')).filter(m => m.length >= 5 && !TETES.has(m) && !motTropGeneral(m)));
  const parMot = mots.size ? parSens0(PROCHES_RANG).filter(id => { const x = parId.get(id)!; const t = ` ${x.champs.titre} `; return [...mots].some(m => t.includes(` ${m} `)); }).slice(0, r) : [];
  return [...new Set([...parSens, ...parTri, ...parTexte, ...parMot])].sort((a, b) => sim.get(b)! - sim.get(a)!);
  function parSens0(k: number) { return s.vec ? d.prep.map(x => x.e.id).sort((a, b) => sim.get(b)! - sim.get(a)!).slice(0, k) : []; }
}
// Noms de discipline : « droit des États-Unis » rapproche par « États-Unis », pas par « droit ».
const TETES = new Set(['droit', 'droits', 'histoire', 'sociologie', 'philosophie', 'anthropologie', 'history', 'sociology', 'philosophy', 'anthropology', 'recht', 'rechts', 'derecho', 'diritto', 'storia', 'geschichte', 'historia', 'studies', 'etudes', 'sciences', 'science']);
/** Données du tri tirées de l'instantané seul (aucune lecture dans Neon : client factice). */
export async function donneesInstantane() {
  const vide = { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as pg.PoolClient;
  return chargerDonnees(vide, profilVide('juger'));
}

// ---------- Consigne ----------
// Les exemples négatifs viennent de la passe 3 à l'aveugle (01/12/2026) : ce qu'un spécialiste avait jugé hors sujet.
export const CONSIGNE = `Tu es un chercheur spécialiste. On te donne UN sujet de recherche (ou un DOMAINE, c'est-à-dire une discipline) et une liste d'événements scientifiques (séminaires, colloques, journées d'étude, soutenances, appels à contributions, conférences). Pour chaque événement, juge s'il intéresserait un chercheur dont c'est précisément le sujet de recherche.

Verdicts :
- "P" (pertinent) : l'événement traite directement du sujet : le sujet, une de ses questions ou un de ses cas est au cœur de l'événement (titre ou programme). Un spécialiste voudrait le savoir et pourrait y aller pour son travail. Une traduction ou un synonyme exact du sujet compte (epistemology = épistémologie).
- "V" (voisin) : l'événement porte sur un champ immédiatement adjacent, ou traite du sujet comme une partie réelle mais secondaire, dans le même sens du mot et la même famille de disciplines. Un spécialiste pourrait y trouver de l'intérêt pour élargir, sans que ce soit son sujet.
- "H" (hors sujet) : tout le reste, en particulier :
  - le mot du sujet apparaît dans un autre sens, ou dans une autre discipline où il ne désigne pas la même chose ;
  - simple mention en passant, mot-clé posé par le site, rubrique générale ;
  - seul un thème très large est commun (« animal », « ville », « travail », « numérique », « droit », « histoire »).
  Exemples jugés hors sujet par des spécialistes : pour « faune urbaine » (animaux en ville), un séminaire de littérature sur le loup, les rennes de Sibérie, la génétique végétale, une journée d'écologie générale ou d'écologie des rivières ; pour « épistémologie » (philosophie de la connaissance et des sciences), un atelier de didactique des langues ou de sociolinguistique qui discute « l'épistémologie de la discipline », un colloque sur l'athéisme ou sur les savoirs de l'entraînement sportif ; pour « sociologie du travail », un séminaire d'économie industrielle ; pour « droit des obligations », un colloque sur les obligations financières ; pour « didactique », un colloque de lettres sans enseignement ; pour « plateformes numériques » (travail de plateforme), des études kurdes ou du folklore numérisé ; pour « droit comparé » (droit public), la procédure civile ou la procédure pénale internationale.
Un sujet court s'entend dans le sens où il est un champ de recherche (« épistémologie » = philosophie des sciences et de la connaissance ; « faune urbaine » = animaux sauvages ou commensaux des villes et relations avec les citadins).
Pour un DOMAINE : "P" si l'événement est un événement de recherche de cette discipline (ses chercheurs, ses objets, ses méthodes) ; "V" s'il en touche une sous-partie à la frontière d'une autre discipline ; "H" sinon, même si le nom de la discipline apparaît.
Sois exigeant : dans le doute entre P et V, choisis V ; dans le doute entre V et H, choisis H. Juge sur le titre d'abord, puis le résumé ; les mots-clés du site sont souvent trop larges.

Œuvres culturelles (champ "oeuvre" : film, exposition, spectacle, ciné-débat ; parfois un "synopsis" de la salle ou du musée) : une fiction, un film grand public, une exposition ou un spectacle grand public n'est "P" que si le sujet en est le cœur documenté (documentaire consacré au sujet, exposition consacrée au sujet, ciné-débat animé par un chercheur du domaine) ; sinon, au mieux "V" quand le sujet y tient une place réelle et identifiable. "H" quand le sujet n'est qu'un décor ou une toile de fond (« sur fond de guerre d'Algérie » dans une comédie), un mot du titre (« La Loi », « Le Procès », « Anatomie d'une chute »), un langage promotionnel (« une réflexion sur le pouvoir », « un film profondément politique »), des animaux d'un film d'animation pour enfants, ou une très grande exposition générale (« Napoléon », « Égypte ») face à un sujet précis. Une retransmission d'opéra ou de ballet au cinéma n'est jamais "P" hors musicologie ou histoire des arts du spectacle. Un ciné-débat est jugé sur le thème du débat et sur ses intervenants autant que sur le film.

Pour chaque événement, une raison très courte (8 à 14 mots), concrète, qui dit ce que l'événement traite par rapport au sujet, sans répéter le verdict ; en français ("r") et en anglais ("e").
Réponds UNIQUEMENT par un objet JSON {"j":[{"i":"<numéro>","v":"P|V|H","r":"...","e":"..."}, ...]}, un élément par événement, sans aucun autre texte.`;

/** Synopsis des œuvres (texte_source, 062), lus dans Neon pour les seules œuvres à juger : jamais dans l'instantané. */
export const SYNOPSIS = new Map<string, string>();
const GENRE_OEUVRE: Record<string, string> = { film: 'film', expo: 'exposition', scene: 'spectacle', debat: 'ciné-débat ou séance spéciale' };
export function message(texte: string, domaine: boolean, evs: Evenement[], disciplines = '') {
  const liste = evs.map((e, i) => ({
    i: String(i + 1), titre: e.titre, type: e.type,
    resume: String(e.resume ?? '').replace(/\s+/g, ' ').trim().slice(0, 450),
    mots_cles: (e.themes ?? []).slice(0, 8), disciplines: (e as any).disciplines ?? undefined,
    ...(e.oeuvre ? { oeuvre: GENRE_OEUVRE[e.oeuvre.split(':')[0]] ?? 'œuvre', synopsis: SYNOPSIS.get(e.id)?.slice(0, 700) || undefined,
      intervenants: (e.intervenants ?? '').trim() || undefined } : {}),
  }));
  const ctx = !domaine && disciplines.trim() ? `, pour un chercheur dont la discipline est : ${disciplines.trim()}. Le sujet s'entend dans le sens de cette discipline ; un événement d'une autre discipline est au mieux voisin` : '';
  return `${domaine ? 'DOMAINE' : 'SUJET'} : « ${texte} »${ctx}\n\nÉvénements :\n${JSON.stringify(liste)}`;
}
export type Verdict = 'pertinent' | 'voisin' | 'hors_sujet';
const VERDICTS: Record<string, Verdict> = { P: 'pertinent', V: 'voisin', H: 'hors_sujet', X: 'hors_sujet' };
export function lireReponse(txt: string, evs: Evenement[]) {
  const deb = txt.indexOf('{'), fin = txt.lastIndexOf('}');
  const j = JSON.parse(txt.slice(deb, fin + 1));
  const res: { id: string; verdict: Verdict; raison: string; raison_en: string }[] = [];
  for (const x of j.j ?? []) {
    const e = evs[Number(x.i) - 1]; const v = VERDICTS[String(x.v ?? '').trim().toUpperCase()];
    if (!e || !v || res.some(y => y.id === e.id)) continue;
    res.push({ id: e.id, verdict: v, raison: String(x.r ?? '').trim().slice(0, 160), raison_en: String(x.e ?? '').trim().slice(0, 160) });
  }
  return res;
}

// ---------- Appels ----------
const ICI = path.dirname(fileURLToPath(import.meta.url));
type Sortie = { res: ReturnType<typeof lireReponse>; cout: number; jetons: { entree: number; sortie: number } };
/** Forfait Max : claude -p local, environnement minimal (claude-isole.sh), sans clé d'API, sans outils ni serveur MCP. */
export function appelMax(modele: string, contenu: string, evs: Evenement[]): Promise<Sortie> {
  return new Promise((ok, ko) => {
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v != null && k !== 'ANTHROPIC_API_KEY') env[k] = v;
    env.BUDGET_IA = 'off';
    const p = spawn('bash', [path.join(ICI, 'claude-isole.sh'), '-p', '--model', modele, '--output-format', 'json', '--tools', '',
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
        ok({ res: lireReponse(String(j.result), evs), cout: Number(j.total_cost_usd) || 0, jetons: { entree: 0, sortie: Number(j.usage?.output_tokens) || 0 } });
      } catch (e) { ko(new Error(`réponse illisible : ${(e as Error).message} ${err.slice(0, 200)} ${out.slice(0, 200)}`)); }
    });
    p.stdin.end(contenu);
  });
}

// ---------- Programme ----------
const estPrincipal = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (estPrincipal) {
  const opt = (n: string, d?: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
  const MAX = process.argv.includes('--max'), API = process.argv.includes('--api'), SIMULER = process.argv.includes('--simuler');
  const SEULES_OEUVRES = process.argv.includes('--oeuvres');
  if (MAX === API) { console.error('usage : juger.ts --max|--api [options]'); process.exit(1); }
  const N = Number(opt('--n', String(N_CANDIDATS))), R = Number(opt('--regles', '150')), LOT = Number(opt('--lot', MAX ? '40' : '30'));
  const PARALLELES = Number(opt('--paralleles', MAX ? '4' : '2')), PLAFOND = Number(opt('--plafond', process.env.JUGER_PLAFOND_USD ?? '1'));
  const MODELE = opt('--modele', MODELE_JUGE)!;
  const seulement = opt('--sujets')?.split(';').map(x => x.trim()).filter(Boolean);

  // L'instantané local (instantane/agenda.bin.gz, ou INSTANTANE_FICHIER) : événements à venir, empreintes, jugements déjà faits.
  const inst = instantane();
  if (!inst) throw new Error('instantané absent, invalide ou périmé : lancer collecte/instantane.ts avant');
  if (inst.modele !== MODELE_SENS) throw new Error(`instantané au modèle ${inst.modele}, attendu ${MODELE_SENS}`);
  const d = await donneesInstantane();
  const parId = new Map(d.prep.map(x => [x.e.id, x.e]));

  const url = process.env.JUGER_URL
    || `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP ?? '')}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
  const c = new pg.Client({ connectionString: url });
  await c.connect(); await poserEspace(c);
  await c.query('set search_path to app, public');
  if (!(await c.query("select pg_try_advisory_lock(hashtext('aux-aguets:juger')) ok")).rows[0].ok) { console.log('Jugement déjà en cours ailleurs : rien à faire.'); await c.end(); process.exit(0); }
  const octetsLus = () => ((c as any).connection?.stream?.bytesRead ?? 0) as number;

  // Sujets et domaines (textes seuls), et leurs empreintes.
  let sujets = (await c.query('select texte, domaine, disciplines, expansions, proches from sujets_a_juger()')).rows as { texte: string; domaine: boolean; disciplines: string; expansions: string[]; proches: string[] }[];
  if (seulement) sujets = sujets.filter(s => seulement.some(x => cleSujet(x) === cleSujet(s.texte)));
  // --textes "a;b" : sujets à juger en plus, absents de la base (mesures : profil d'un testeur dont le compte est supprimé).
  for (const t of opt('--textes')?.split(';').map(x => x.trim()).filter(Boolean) ?? []) sujets.push({ texte: t, domaine: false, disciplines: opt('--disciplines') ?? '', expansions: [], proches: [] });
  sujets = sujets.filter(s => cleSujet(s.texte).length >= 2 && cleSujet(s.texte).length <= 120);
  const vecs = new Map<string, Int8Array>((await c.query(`select cle, vecteur from empreintes where genre = 'sujet' and modele = $1 and cle = any($2)`,
    [MODELE_SENS, [...new Set(sujets.map(s => cleSujet(s.texte)))]])).rows.map(r => [r.cle, new Int8Array(r.vecteur.buffer.slice(r.vecteur.byteOffset, r.vecteur.byteOffset + r.vecteur.byteLength))]));
  // Déjà jugés : ceux de l'instantané, plus ceux écrits depuis.
  const deja = new Set<string>((inst.jugements ?? []).map(j => j[0] + '\u0000' + j[1]));
  const depuis = inst.jugements_depuis;
  const r0 = await c.query(depuis ? `select sujet, evenement_id, verdict, raison, raison_en from jugements where juge_le > $1::timestamptz`
    : `select sujet, evenement_id, verdict, raison, raison_en from jugements`, depuis ? [depuis] : []);
  for (const x of r0.rows) deja.add(x.sujet + '\u0000' + x.evenement_id);
  // 15/12/2026 (culture, 062) : un seul jugement par œuvre. Les événements d'une même œuvre (même film dans plusieurs salles,
  // ou d'une semaine à l'autre) reçoivent le verdict déjà rendu pour l'un d'eux, sans appel.
  const oeuvreDe = new Map<string, string>(), parOeuvre = new Map<string, string[]>();
  for (const x of d.prep) if (x.e.oeuvre) { oeuvreDe.set(x.e.id, x.e.oeuvre); parOeuvre.set(x.e.oeuvre, [...(parOeuvre.get(x.e.oeuvre) ?? []), x.e.id]); }
  const V: Record<string, Verdict> = { P: 'pertinent', V: 'voisin', H: 'hors_sujet', pertinent: 'pertinent', voisin: 'voisin', hors_sujet: 'hors_sujet' };
  const verdictOeuvre = new Map<string, { verdict: Verdict; raison: string; raison_en: string }>();
  const noterOeuvre = (cle: string, id: string, v: string, r: string, re: string) => { const o = oeuvreDe.get(id); if (o && V[v]) verdictOeuvre.set(cle + '\u0000' + o, { verdict: V[v], raison: r ?? '', raison_en: re ?? '' }); };
  for (const j of inst.jugements ?? []) noterOeuvre(j[0], j[1], j[2], j[3], j[4]);
  for (const x of r0.rows) noterOeuvre(x.sujet, x.evenement_id, x.verdict, x.raison, x.raison_en);
  let ecrits = 0, cout = 0, appels = 0, echecs = 0, arret = '';
  const t0 = Date.now();
  async function ecrire(cle: string, res0: ReturnType<typeof lireReponse>) {
    // Même verdict pour tous les événements de la même œuvre.
    const res = [...res0];
    for (const x of res0) {
      const o = oeuvreDe.get(x.id);
      if (!o) continue;
      verdictOeuvre.set(cle + '\u0000' + o, x);
      for (const id of parOeuvre.get(o) ?? []) if (id !== x.id && !res.some(y => y.id === id)) { res.push({ ...x, id }); deja.add(cle + '\u0000' + id); }
    }
    if (!res.length) return;
    await c.query(`insert into jugements (sujet, evenement_id, verdict, raison, raison_en, modele)
      select $1, x.id, x.verdict, x.raison, x.raison_en, $2 from jsonb_to_recordset($3::jsonb) as x(id text, verdict text, raison text, raison_en text)
      on conflict (sujet, evenement_id) do update set verdict = excluded.verdict, raison = excluded.raison, raison_en = excluded.raison_en, modele = excluded.modele, juge_le = now()`,
      [cle, MODELE, JSON.stringify(res)]);
    ecrits += res.length;
  }

  const LOTS = API && process.argv.includes('--lots');
  let budget: typeof import('./budget.mjs') | null = null;
  let ia: import('@anthropic-ai/sdk').default | null = null;
  if (API) {
    budget = await import('./budget.mjs');
    budget.tolererLimiteConsole();
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    ia = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 120_000, maxRetries: 2 });
  }
  // --lots : relevé des lots terminés, puis les paires encore en lot ne repartent pas.
  let releves = 0, coutReleve = 0;
  if (LOTS && !SIMULER) for (const l of (await c.query(`select lot_id, demandes, cree_le from jugements_lots where statut = 'en_cours' order by cree_le`)).rows) {
    const b = await ia!.messages.batches.retrieve(l.lot_id);
    if (b.processing_status !== 'ended') {
      // Un lot qui n'a pas fini en 3 jours est abandonné (l'API les expire à 24 h) : ses paires repartent.
      if (Date.now() - new Date(l.cree_le).getTime() > 3 * 86400_000) await c.query(`update jugements_lots set statut = 'abandonne', demandes = '{}'::jsonb where lot_id = $1`, [l.lot_id]);
      else { console.log(`lot ${l.lot_id} : ${b.processing_status}`); for (const dm of Object.values(l.demandes as Record<string, { cle: string; ids: string[] }>)) for (const id of dm.ids) deja.add(dm.cle + '\u0000' + id); }
      continue;
    }
    let total = 0, n = 0;
    for await (const r of await ia!.messages.batches.results(l.lot_id)) {
      const dm = (l.demandes as Record<string, { cle: string; ids: string[] }>)[r.custom_id];
      if (!dm || r.result.type !== 'succeeded') { console.log(`lot ${l.lot_id} ${r.custom_id} : ${r.result.type}`); continue; }
      const m = r.result.message;
      total += budget!.coutUsage(m.usage, MODELE) / 2;
      if (m.stop_reason === 'refusal') continue;
      const evs = dm.ids.map(id => parId.get(id)).filter(Boolean) as Evenement[];
      try {
        const res = lireReponse(m.content.filter(x => x.type === 'text').map(x => (x as { text: string }).text).join(''), evs);
        await ecrire(dm.cle, res); n += res.length;
        for (const x of res) deja.add(dm.cle + '\u0000' + x.id);
      } catch (e) { console.log(`lot ${l.lot_id} ${r.custom_id} : réponse illisible (${(e as Error).message.slice(0, 100)})`); }
    }
    if (total > 0) await budget!.noter(c, 'jugements', total);
    await c.query(`update jugements_lots set statut = 'releve', releve_le = now(), cout_usd = $2, demandes = '{}'::jsonb where lot_id = $1`, [l.lot_id, total]);
    releves += n; coutReleve += total;
    console.log(`lot ${l.lot_id} relevé : ${n} jugements, ${total.toFixed(4)} $`);
  }

  // Paires à juger, groupées par sujet ; les plus proches d'abord (un plafond coupe les moins probables).
  type Tache = { texte: string; domaine: boolean; disciplines: string; cle: string; ids: string[] };
  const taches: Tache[] = [];
  let nPaires = 0, sansEmpreinte = 0;
  // Un même texte écrit avec d'autres majuscules : un seul sujet, traductions et proches réunis.
  const parCle = new Map<string, SujetAJuger>();
  for (const s of sujets) {
    const cle = cleJugement({ mot: s.texte, domaine: s.domaine }, contexteDisciplines(s.disciplines ?? '')), x = parCle.get(cle);
    if (x) { x.expansions = [...new Set([...x.expansions, ...(s.expansions ?? [])])]; x.proches = [...new Set([...x.proches, ...(s.proches ?? [])])]; continue; }
    parCle.set(cle, { texte: s.texte, domaine: s.domaine, disciplines: s.disciplines ?? '', expansions: s.expansions ?? [], proches: s.proches ?? [], vec: vecs.get(cleSujet(s.texte)) ?? null });
  }
  // --nouveaux (tâche des 30 minutes, P4-01) : seulement les combinaisons qui n'ont encore aucun jugement (compte neuf, sujet
  // saisi depuis le dernier passage) ; les événements arrivés depuis restent à la tâche quotidienne.
  const nouveaux = process.argv.includes('--nouveaux');
  const clesJugees = nouveaux ? new Set([...deja].map(x => x.split('\u0000')[0])) : null;
  const recopies: [string, { id: string; verdict: Verdict; raison: string; raison_en: string }][] = [];
  for (const [cle, s] of parCle) {
    if (clesJugees?.has(cle)) continue;
    if (!s.vec) sansEmpreinte++;
    // Un domaine est plus large qu'un sujet : plus de candidats par le sens.
    // --oeuvres (15/12/2026) : seulement les films, expositions et spectacles (première passe de la culture sur Max).
    const ids0 = candidats(d, s, s.domaine ? Math.round(N * 1.6) : N, R).filter(id => !deja.has(cle + '\u0000' + id) && (!SEULES_OEUVRES || oeuvreDe.has(id)));
    // Une œuvre déjà jugée pour ce sujet : verdict recopié (sans appel) ; sinon un seul de ses événements part au juge.
    const ids: string[] = [], vues = new Set<string>();
    for (const id of ids0) {
      const o = oeuvreDe.get(id);
      if (!o) { ids.push(id); continue; }
      const v = verdictOeuvre.get(cle + '\u0000' + o);
      if (v) { recopies.push([cle, { id, ...v }]); deja.add(cle + '\u0000' + id); continue; }
      if (!vues.has(o)) { vues.add(o); ids.push(id); }
    }
    for (let i = 0; i < ids.length; i += LOT) { taches.push({ texte: s.texte, domaine: s.domaine, disciplines: s.disciplines ?? '', cle, ids: ids.slice(i, i + LOT) }); nPaires += Math.min(LOT, ids.length - i); }
  }
  console.log(`${parCle.size} sujets et domaines (${sansEmpreinte} sans empreinte : règles seules), ${d.prep.length} événements, ${deja.size} paires déjà jugées ; `
    + `${nPaires} paires à juger en ${taches.length} appels (${MAX ? 'forfait Max' : 'API'}, ${MODELE}) ; ${(octetsLus() / 1e3).toFixed(0)} Ko lus dans Neon.`);
  // Recopies d'œuvres déjà jugées (gratuites), puis synopsis des œuvres qui partent au juge (Neon, quelques Ko).
  if (!SIMULER && recopies.length) {
    const parCle0 = new Map<string, { id: string; verdict: Verdict; raison: string; raison_en: string }[]>();
    for (const [k, x] of recopies) parCle0.set(k, [...(parCle0.get(k) ?? []), x]);
    for (const [k, xs] of parCle0) await ecrire(k, xs);
    console.log(`${recopies.length} jugements recopiés d'une œuvre déjà jugée (aucun appel).`);
  }
  const aSynopsis = [...new Set(taches.flatMap(t => t.ids).filter(id => oeuvreDe.has(id)))];
  if (aSynopsis.length) {
    const r = await c.query(`select id, texte_source from evenements where id = any($1) and texte_source <> ''`, [aSynopsis]);
    for (const x of r.rows) SYNOPSIS.set(x.id, String(x.texte_source).replace(/\s+/g, ' ').trim());
    console.log(`${aSynopsis.length} œuvres à juger, ${r.rowCount} avec synopsis.`);
  }
  // Nombre de jugements écrits, pour la tâche des 30 minutes (empreintes.yml) : elle ne republie l'instantané que s'il y en a.
  const sortieGithub = (n: number) => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `ecrits=${n}\n`); };
  if (SIMULER || (!taches.length && !LOTS)) { sortieGithub(0); await c.end(); process.exit(0); }

  // --lots : un seul lot pour toutes les paires qui restent, borné par le plafond du passage et le plafond mensuel (coût
  // estimé) ; relevé au passage suivant (la collecte tourne deux fois par jour, la tâche des 30 minutes ne relève pas).
  if (LOTS) {
    const disponible = Math.min(PLAFOND, await budget!.reste(c, 'jugements'));
    const choisies: Tache[] = []; let paires = 0;
    for (const t of taches) { if ((paires + t.ids.length) * ESTIME_PAIRE_LOT > disponible || choisies.length >= 10_000) break; choisies.push(t); paires += t.ids.length; }
    if (!taches.length) console.log('aucune paire nouvelle : aucun lot envoyé');
    else if (!choisies.length) console.log(`plafond atteint : aucun lot envoyé (${disponible.toFixed(3)} $ disponibles)`);
    else {
      const lot = await ia!.messages.batches.create({ requests: choisies.map((t, i) => ({ custom_id: `j${i}`, params: { model: MODELE, max_tokens: 8000,
        output_config: { effort: 'low' }, system: CONSIGNE, messages: [{ role: 'user' as const, content: message(t.texte, t.domaine, t.ids.map(id => parId.get(id)!), t.disciplines) }] } })) } as any);
      await c.query(`insert into jugements_lots (lot_id, modele, demandes, paires) values ($1, $2, $3, $4)`,
        [lot.id, MODELE, JSON.stringify(Object.fromEntries(choisies.map((t, i) => [`j${i}`, { cle: t.cle, ids: t.ids }]))), paires]);
      console.log(`lot ${lot.id} envoyé : ${paires} paires en ${choisies.length} demandes (environ ${(paires * ESTIME_PAIRE_LOT).toFixed(3)} $)`
        + (choisies.length < taches.length ? `, ${taches.length - choisies.length} demandes laissées au passage suivant` : ''));
    }
    console.log(`${releves} jugements relevés des lots (${coutReleve.toFixed(4)} $).`);
    sortieGithub(releves);
    await c.end();
    process.exit(0);
  }
  let appelApi: ((contenu: string, evs: Evenement[]) => Promise<Sortie>) | null = null;
  if (API) {
    appelApi = async (contenu, evs) => {
      const r = await ia!.messages.create({ model: MODELE, max_tokens: 8000, output_config: { effort: 'low' }, system: CONSIGNE, messages: [{ role: 'user', content: contenu }] });
      if (r.stop_reason === 'refusal') throw new Error('refus du modèle');
      const txt = r.content.filter(b => b.type === 'text').map(b => (b as { text: string }).text).join('');
      return { res: lireReponse(txt, evs), cout: budget!.coutUsage(r.usage, MODELE), jetons: { entree: r.usage.input_tokens, sortie: r.usage.output_tokens } };
    };
  }
  let entree = 0, sortie = 0, juges = 0;
  let suivant = 0;
  async function ouvrier() {
    while (!arret && suivant < taches.length) {
      const t = taches[suivant++];
      const lot = t.ids.map(id => parId.get(id)!);
      if (API) {
        // Plafond du passage et plafond mensuel commun (la réserve des traductions reste intacte), avant chaque appel.
        if (cout >= PLAFOND) { arret = `plafond du passage atteint (${PLAFOND} $)`; break; }
        if ((await budget!.reste(c, 'jugements')) <= 0.02) { arret = 'plafond mensuel atteint'; break; }
      }
      try {
        const s = MAX ? await appelMax(MODELE, message(t.texte, t.domaine, lot, t.disciplines), lot) : await appelApi!(message(t.texte, t.domaine, lot, t.disciplines), lot);
        appels++; cout += s.cout; entree += s.jetons.entree; sortie += s.jetons.sortie; juges += s.res.length;
        if (API) await budget!.noter(c, 'jugements', s.cout);
        await ecrire(t.cle, s.res);
      } catch (e) {
        echecs++;
        const m = (e as Error).message;
        console.log(`échec (${t.cle}, ${lot.length} événements) : ${m.slice(0, 200)}`);
        if (/limit|quota|credit|overloaded|authentication/i.test(m) && echecs >= 3) arret = `arrêt après erreurs : ${m.slice(0, 120)}`;
      }
      if (appels % 20 === 0) console.log(`${appels}/${taches.length} appels, ${ecrits} jugements écrits, ${((Date.now() - t0) / 60000).toFixed(1)} min`);
    }
  }
  await Promise.all(Array.from({ length: PARALLELES }, ouvrier));
  const parPaire = juges ? cout / juges : 0;
  console.log(`${ecrits} jugements écrits en ${appels} appels (${echecs} échecs), ${((Date.now() - t0) / 60000).toFixed(1)} min.`
    + (API ? ` Coût réel : ${cout.toFixed(4)} $, soit ${(parPaire * 1000).toFixed(4)} $ pour 1 000 paires (jetons : ${entree} en entrée, ${sortie} en sortie).`
      : ` Forfait Max (rien de facturé ; coût théorique annoncé par claude -p, système compris : ${cout.toFixed(2)} $) ; ${sortie} jetons en sortie.`)
    + (arret ? ` Arrêt : ${arret}.` : ''));
  sortieGithub(ecrits);
  await c.end();
  if (arret && /erreurs/.test(arret)) process.exitCode = 1;
}

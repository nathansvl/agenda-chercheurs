// Intérêts libres du Var jugés par Opus dès la saisie, mis en commun (11/12/2026, choix de Nathan pour l'accueil O3 ;
// même architecture que les jugements du Var, src/lib/var-jugements.ts et collecte/var-juger.ts, migration 057).
//  - Un texte tapé qui ne désigne aucun thème du catalogue (« Brassens », « pétanque de nuit ») est jugé UNE fois contre une
//    soixantaine de sorties présélectionnées par les règles (mots du texte) et par le sens (thèmes voisins calculés hors
//    ligne, src/lib/var-suggestions.ts) ; le résultat sert à tous ceux qui tapent le même texte (clé : texte normalisé).
//  - L'appel part à l'ajout de la pastille, en tâche de fond (waitUntil de @vercel/functions) : la page ne l'attend pas.
//  - Le site lit le résultat dès qu'il existe (instantané, sinon la base, gardé 10 min) ; avant, ou au plafond, le tri
//    reste sur les mots (src/lib/var-pertinence.ts).
// Aucun appel sans ANTHROPIC_API_KEY, ni si BUDGET_IA=off. Les tests passent par un faux serveur (ANTHROPIC_BASE_URL).
import { normaliser, NOEUD, sousDe } from './var-themes';
import { themesDePassion } from './var-pertinence';
import { LIBRES, poserLibre, type Verdict } from './var-jugements';

export const MODELE_LIBRES = 'claude-opus-5-5';
/** Prix publics d'Opus 5.5 par million de jetons (entrée 4 $, sortie 20 $), comme collecte/budget.mjs. */
const PRIX = { e: 4, s: 20 };
export const MAX_CANDIDATS = 60;
const env = (k: string) => ((import.meta as any).env?.[k] ?? process.env[k]) as string | undefined;

/** Clé commune d'un intérêt libre : texte normalisé, 2 à 60 caractères ; '' si inutilisable. */
export const cleLibre = (t: string) => { const k = normaliser(t).slice(0, 60).trim(); return k.length >= 2 ? k : ''; };
/** Un intérêt est « libre » s'il ne désigne aucun thème du catalogue ni terme du lexique (ceux-là sont déjà jugés). */
export const estLibre = (t: string) => !!cleLibre(t) && themesDePassion(t).length === 0;

export type Candidate = { id: string; titre: string; resume?: string; ville?: string; themes: string[] };
type Sugg = { sens?: Record<string, string[]>; co?: Record<string, string[]> } | null | undefined;

/** Présélection : les sorties qui contiennent un mot du texte (titre, résumé, ville), puis celles des thèmes que ces
 *  sorties portent et de leurs voisins par le sens, au plus MAX_CANDIDATS. */
export function preselectionner(texte: string, sorties: Candidate[], sugg?: Sugg): Candidate[] {
  const mots = cleLibre(texte).split(' ').filter(m => m.length >= 4 || /^\d+$/.test(m));
  const re = mots.map(m => new RegExp(`\\b${m.replace(/[+#&]/g, x => '\\' + x)}`));
  const n = (s: Candidate) => normaliser(`${s.titre} . ${s.resume ?? ''} . ${s.ville ?? ''}`);
  const directes = sorties.filter(s => { const t = n(s); return re.some(r => r.test(t)); });
  const pris = new Set(directes.map(s => s.id));
  const themes = new Set<string>();
  for (const s of directes) for (const t of s.themes) { const c = t.split('.').slice(0, 2).join('.'); themes.add(c); (sugg?.sens?.[c] ?? []).slice(0, 2).forEach(x => themes.add(x)); }
  const voisines = sorties.filter(s => !pris.has(s.id) && s.themes.some(t => [...themes].some(c => sousDe(t, c))));
  return [...directes, ...voisines].slice(0, MAX_CANDIDATS);
}

export const SYSTEME_LIBRES = `Tu juges des sorties du Var (concerts, spectacles, marchés, balades, ateliers...) pour une personne qui a écrit un centre d'intérêt en texte libre.
Pour chaque sortie numérotée, réponds : P si elle correspond vraiment à cet intérêt, V si elle en est voisine (même univers, plaira sans doute), H sinon.
Ne devine pas : un mot commun ne suffit pas ("Marin" n'est pas la mer). Raison en français, 80 caractères au plus, sans guillemets.
Réponds seulement par un tableau JSON : [{"i": numéro, "v": "P"|"V"|"H", "r": "raison"}].`;
export function consigne(texte: string, c: Candidate[]) {
  return `Centre d'intérêt : « ${texte.slice(0, 60)} »\n\nSorties :\n` + c.map((s, i) =>
    `${i + 1}. ${s.titre.slice(0, 140)}${s.ville ? ` (${s.ville})` : ''}${s.themes.length ? ` [${s.themes.slice(0, 3).map(t => NOEUD.get(t)?.nom ?? t).join(', ')}]` : ''} : ${String(s.resume ?? '').replace(/\s+/g, ' ').slice(0, 220)}`).join('\n');
}
/** Lit la réponse du modèle : [[id, P|V, raison]] (les H ne sont pas gardés). Toute ligne mal formée est ignorée. */
export function lireReponse(t: string, c: Candidate[]): [string, Verdict, string][] {
  const m = t.match(/\[[\s\S]*\]/);
  if (!m) return [];
  let a: unknown;
  try { a = JSON.parse(m[0]); } catch { return []; }
  if (!Array.isArray(a)) return [];
  const r: [string, Verdict, string][] = [];
  for (const x of a as { i?: unknown; v?: unknown; r?: unknown }[]) {
    const i = Number(x?.i) - 1, v = String(x?.v ?? '');
    if (!Number.isInteger(i) || !c[i] || (v !== 'P' && v !== 'V')) continue;
    if (r.some(y => y[0] === c[i].id)) continue;
    r.push([c[i].id, v, String(x?.r ?? '').replace(/["<>]/g, '').slice(0, 80)]);
  }
  return r;
}

/** Ce que le jugement lit et écrit : la base en production (magasinBase), un magasin en mémoire dans les tests. */
export type Magasin = {
  reserver(cle: string, texte: string, bloc: string): Promise<'ok' | 'deja' | 'limite' | 'plafond'>;
  enregistrer(cle: string, res: [string, Verdict, string][], n: number, modele: string, cout: number): Promise<void>;
  echec(cle: string, cout: number): Promise<void>;
  lire(cle: string): Promise<{ etat: string; resultats: [string, Verdict, string][] } | null>;
};
type Client = { messages: { create(a: unknown): Promise<{ content: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } }> } };

export const appelPossible = () => !!env('ANTHROPIC_API_KEY') && env('BUDGET_IA') !== 'off';

/** Juge un intérêt libre (réserve, présélectionne, appelle, enregistre). Renvoie l'état final ; ne lève jamais. */
export async function jugerLibre(texte: string, bloc: string, sorties: Candidate[], sugg: Sugg, m: Magasin, client?: Client): Promise<string> {
  const cle = cleLibre(texte);
  if (!cle || !estLibre(texte)) return 'catalogue';
  let cout = 0;
  try {
    const r = await m.reserver(cle, texte.slice(0, 60), bloc);
    if (r !== 'ok') return r;
    const c = preselectionner(texte, sorties, sugg);
    if (!c.length) { await m.enregistrer(cle, [], 0, MODELE_LIBRES, 0); return 'fait'; }
    if (!client) {
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      client = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY'), baseURL: env('ANTHROPIC_BASE_URL') || undefined, timeout: 120_000, maxRetries: 1 }) as unknown as Client;
    }
    const rep = await client.messages.create({ model: MODELE_LIBRES, max_tokens: 4000, system: SYSTEME_LIBRES, messages: [{ role: 'user', content: consigne(texte, c) }] });
    cout = ((rep.usage?.input_tokens ?? 0) * PRIX.e + (rep.usage?.output_tokens ?? 0) * PRIX.s) / 1e6;
    const res = lireReponse(rep.content.map(x => x.text ?? '').join(''), c);
    await m.enregistrer(cle, res, c.length, MODELE_LIBRES, cout);
    return 'fait';
  } catch (e) {
    console.warn('[var-libres] échec :', (e as Error).message.slice(0, 120));
    await m.echec(cle, cout).catch(() => {});
    return 'echec';
  }
}

/** Magasin en base (fonctions de la migration 057, rôle du site, espace var). */
export async function magasinBase(): Promise<Magasin> {
  const { commeUtilisateur } = await import('./db');
  const q = <T>(sql: string, v: unknown[]) => commeUtilisateur(null, async c => (await c.query(sql, v)).rows[0] as T);
  return {
    reserver: async (cle, texte, bloc) => (await q<{ r: string }>('select app.libre_var_reserver($1, $2, $3) r', [cle, texte, bloc])).r as 'ok',
    enregistrer: async (cle, res, n, modele, cout) => { await q('select app.libre_var_enregistrer($1, $2, $3, $4, $5)', [cle, JSON.stringify(res), n, modele, cout]); },
    echec: async (cle, cout) => { await q('select app.libre_var_echec($1, $2)', [cle, cout]); },
    lire: async cle => (await q<{ r: { etat: string; resultats: [string, Verdict, string][] } | null }>('select app.libre_var_lire($1) r', [cle])).r,
  };
}

// ---------------------------------------------------------------- lecture par le site
const vus = new Map<string, { quand: number; etat: string }>();
/** Lit dans la base les intérêts libres d'un profil absents de l'instantané (une requête par texte, au plus toutes les
 *  10 min). Sans base ni table (migration 057 non appliquée), rien : le tri reste sur les mots. */
export async function chargerLibres(passions: string[], m?: Magasin): Promise<Record<string, string>> {
  const etats: Record<string, string> = {};
  for (const k of passions.filter(estLibre).map(cleLibre)) {
    if (LIBRES.has(k)) { etats[k] = 'fait'; continue; }
    const v = vus.get(k);
    if (v && Date.now() - v.quand < 600_000) { etats[k] = v.etat; continue; }
    let etat = 'absent';
    try {
      m ??= await magasinBase();
      const r = await m.lire(k);
      if (r?.etat === 'fait') poserLibre(k, r.resultats);
      etat = r?.etat ?? 'absent';
    } catch { /* base injoignable ou migration 057 absente : mots seuls */ }
    vus.set(k, { quand: Date.now(), etat }); etats[k] = etat;
  }
  return etats;
}
/** Bloc d'IP pour les limites : /24 en IPv4, /64 en IPv6, en empreinte (jamais l'adresse). */
export async function blocIp(ip: string) {
  const b = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip.split('.').slice(0, 3).join('.');
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update('aa-var-' + b).digest('hex').slice(0, 24);
}

// Fiches de la dernière page d'agenda rendue pour chaque personne, gardées en mémoire de l'instance (03/12/2026, détail des
// fiches chargé au clic). /api/fiche/<id> y reprend l'objet trié exact de la liste (mêmes raisons, même trajet) sans relire
// la base ni refaire le tri : mesuré en local, 1 à 2,4 s par détail recalculé contre quelques millisecondes. Sur Vercel,
// Fluid compute sert souvent la même instance ; sinon la route recalcule. Rien n'est écrit ailleurs qu'en mémoire.
import type { Trie } from './tri';

export type ContexteFiche = { suivies: string[]; tempsMax: number | null; depart: [number, number] | null; departLibelle: string };
type Entree = { v: string; le: number; evts: Map<string, Trie>; ctx: ContexteFiche };
const memo = new Map<string, Entree>();
const DUREE = 20 * 60_000, MAX = 200;

export function retenirFiches(userId: string, v: string, listes: Trie[][], ctx: ContexteFiche) {
  // Même version (Liste puis Calendrier préchargé, autre filtre) : les fiches s'ajoutent à celles déjà gardées ; celles de la
  // page la plus récente l'emportent.
  const avant = memo.get(userId);
  const evts = new Map<string, Trie>();
  for (const l of listes) for (const e of l) if (e && !evts.has(e.id)) evts.set(e.id, e);
  if (avant && avant.v === v && Date.now() - avant.le < DUREE) for (const [id, e] of avant.evts) if (!evts.has(id) && evts.size < 5000) evts.set(id, e);
  memo.delete(userId);
  memo.set(userId, { v, le: Date.now(), evts, ctx });
  while (memo.size > MAX) memo.delete(memo.keys().next().value!);
}

export function ficheRetenue(userId: string, v: string, id: string): { e: Trie; ctx: ContexteFiche } | null {
  const x = memo.get(userId);
  if (!x || !v || x.v !== v || Date.now() - x.le > DUREE) return null;
  const e = x.evts.get(id);
  return e ? { e, ctx: x.ctx } : null;
}

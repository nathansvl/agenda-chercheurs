// Repères fins de /agenda (21/12/2026, lenteur du premier chargement) : le middleware ouvre un chronomètre par requête de
// l'agenda (AsyncLocalStorage), et les fonctions du tri, de la base et de l'état préparé y posent leurs repères sans qu'on
// leur passe rien. Les repères vont dans valeur.i.l du journal d'usage, à côté de ceux de la page (debut, tri, recherche,
// calendrier, fin), en ms depuis l'arrivée de la requête ; les durées cumulées (base, connexion) sont en ms aussi.
// Hors d'une requête de l'agenda (scripts, tests, autres pages), tout est sans effet.
import { AsyncLocalStorage } from 'node:async_hooks';

// Le journal ne garde que 20 clés par objet (valeurSure, src/lib/usage.ts) : les repères principaux vont dans l, le détail
// des étapes dans f (valeur.i.f).
export type Chrono = { t0: number; l: Record<string, number>; f: Record<string, number>; cumul: Record<string, number> };
const als = new AsyncLocalStorage<Chrono>();
const PRINCIPAUX = new Set(['debut', 'tri', 'recherche', 'calendrier', 'fin', 'ses', 'up', 'neuve', 'bd_n', 'bd_ms', 'bd_cx',
  'donnees', 'sujets', 'a2', 'cl', 'raisons', 'noms', 'bt', 'bl']);

export const nouveauChrono = (t0: number): Chrono => ({ t0, l: {}, f: {}, cumul: {} });
export const sousChrono = <T>(c: Chrono, fn: () => T): T => als.run(c, fn);
/** Hors du chronomètre (écriture du journal elle-même, travaux après l'envoi) : ses requêtes ne sont pas comptées. */
export const horsChrono = <T>(fn: () => T): T => als.exit(fn);
export const chronoCourant = () => als.getStore();
const cible = (c: Chrono, k: string) => (PRINCIPAUX.has(k) ? c.l : c.f);

/** Pose des valeurs telles quelles (âge du processus, instance neuve…). */
export function poser(c: Chrono, v: Record<string, number>) { for (const [k, x] of Object.entries(v)) cible(c, k)[k] = x; }
/** Repère : ms depuis l'arrivée de la requête, la première fois seulement (un second appel ne le déplace pas). */
export function marquer(k: string) {
  const c = als.getStore();
  if (c && !(k in cible(c, k))) cible(c, k)[k] = Math.round(performance.now() - c.t0);
}
/** Durée cumulée (ms) ou compte : ajoutée à la valeur déjà notée. */
export function cumuler(k: string, v: number) {
  const c = als.getStore();
  if (!c) return;
  c.cumul[k] = (c.cumul[k] ?? 0) + v;
  cible(c, k)[k] = Math.round(c.cumul[k]);
}

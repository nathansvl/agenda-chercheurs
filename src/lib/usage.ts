// Suivi d'usage de première main (07/12/2026, migration 043, ETAT-DE-L-ART.md « Suivi d'usage ») : un journal app.usage
// dans notre base, rien chez un tiers. Un compte connecté a ses actions rattachées (intérêt légitime, amélioration du
// service), sauf s'il s'y est opposé dans ses réglages (profils.suivi_refuse : la base refuse alors toute ligne, quel que
// soit le chemin). Un visiteur non connecté n'a aucun identifiant : ses lignes n'ont pas de compte.
// Aucune écriture ne retarde une réponse : tout part après coup (waitUntil sur Vercel), une erreur est avalée.
import { waitUntil } from '@vercel/functions';
import { commeUtilisateur } from './db';
import { horsChrono } from './chrono';

export type Evt = { type: string; cible?: string; page?: string; valeur?: unknown; duree_ms?: number | null; le?: Date };

/** Types acceptés depuis le navigateur (le reste est refusé) ; le serveur en ajoute d'autres. */
export const TYPES_NAVIGATEUR = new Set(['vue', 'clic', 'choix', 'saisie', 'duree', 'erreur_js', 'perf', 'fiche', 'recherche', 'vu', 'profondeur']);

const court = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

/** Valeur gardée petite : au plus 1 Ko de JSON, chaînes coupées à 200 caractères. */
export function valeurSure(v: unknown): unknown {
  if (v == null) return null;
  const nettoie = (x: unknown, prof: number): unknown => {
    if (x == null || typeof x === 'boolean') return x;
    if (typeof x === 'number') return Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null;
    if (typeof x === 'string') return x.slice(0, 200);
    if (prof > 2) return null;
    if (Array.isArray(x)) return x.slice(0, 20).map(y => nettoie(y, prof + 1));
    if (typeof x === 'object') return Object.fromEntries(Object.entries(x as Record<string, unknown>).slice(0, 20).map(([k, y]) => [k.slice(0, 40), nettoie(y, prof + 1)]));
    return null;
  };
  const r = nettoie(v, 0);
  const s = JSON.stringify(r);
  return s && s.length <= 1024 ? r : { tronque: true };
}

/** Écrit des événements pour ce compte (ou sans compte). La garde du refus est dans la base (politique de 043). */
export type Limite = { cle: string; maxi: number; fenetre: string };
export async function ecrire(userId: string | null, evts: Evt[], limite?: Limite): Promise<number> {
  if (!evts.length) return 0;
  return commeUtilisateur(userId, async c => {
    // SEC03 (14/12/2026) : limite commune à toutes les instances pour un visiteur sans compte (app.autoriser, 026).
    if (limite && !(await c.query('select app.autoriser($1, $2, $3::interval) ok', [limite.cle, limite.maxi, limite.fenetre])).rows[0].ok) return 0;
    const vals: unknown[] = [];
    // Hors Vercel (serveur local de test branché sur la même base), chaque ligne porte local=1 : le rapport l'écarte.
    const local = !process.env.VERCEL && process.env.SUIVI_LOCAL !== 'prod';
    const lignes = evts.slice(0, 60).map((e, i) => {
      if (local) e = { ...e, valeur: e.valeur && typeof e.valeur === 'object' && !Array.isArray(e.valeur) ? { ...(e.valeur as object), local: 1 } : { v: e.valeur ?? null, local: 1 } };
      vals.push(e.le ?? new Date(), userId, court(e.type, 40), court(e.cible, 160), court(e.page, 200),
        e.valeur == null ? null : JSON.stringify(valeurSure(e.valeur)),
        e.duree_ms == null || !Number.isFinite(e.duree_ms) ? null : Math.max(0, Math.min(2_000_000_000, Math.round(e.duree_ms))));
      const b = i * 7;
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6}::jsonb,$${b + 7})`;
    });
    // Un compte opposé : on ne tente même pas (la politique de la base refuserait l'insertion avec une erreur).
    if (userId) {
      const refus = (await c.query('select suivi_refuse from profils where user_id = $1', [userId])).rows[0]?.suivi_refuse;
      if (refus) return 0;
    }
    await c.query(`insert into usage (le, user_id, type, cible, page, valeur, duree_ms) values ${lignes.join(',')}`, vals);
    return lignes.length;
  });
}

/** Note un événement sans attendre. Hors Vercel (local), la promesse tourne seule. */
export function noter(userId: string | null, e: Evt | Evt[], limite?: Limite) {
  if (process.env.SUIVI === 'off') return;
  const p = horsChrono(() => ecrire(userId, Array.isArray(e) ? e : [e], limite)).catch(err => { console.error('[suivi]', (err as Error).message); return 0; });
  try { waitUntil(p); } catch { /* hors Vercel */ }
}

// Refus lu au plus une fois par minute et par instance pour l'attribut de la page (la base reste seule juge à l'écriture).
const cacheRefus = new Map<string, { v: boolean; t: number }>();
export async function suiviRefuse(userId: string): Promise<boolean> {
  const x = cacheRefus.get(userId);
  if (x && Date.now() - x.t < 60_000) return x.v;
  try {
    const v = await commeUtilisateur(userId, async c => !!(await c.query('select suivi_refuse from profils where user_id = $1', [userId])).rows[0]?.suivi_refuse);
    cacheRefus.set(userId, { v, t: Date.now() });
    return v;
  } catch { return false; }
}
export function oublierRefus(userId: string, v?: boolean) { if (v === undefined) cacheRefus.delete(userId); else cacheRefus.set(userId, { v, t: Date.now() }); }

/** Paramètres d'adresse gardés dans le journal (les autres, dont ?code ou ?envoye=adresse, ne le sont jamais). */
// K16 C (28/12/2026) : r et rm, rang de l'événement dans le mail de la semaine et rubrique du mail (gabarit-semaine.ts).
const PARAMS = ['vue', 'sujet', 'type', 'ordre', 'loin', 'carte', 'format', 'gratuit', 'ecartes', 'enregistres', 'e', 'src', 'lot', 'q', 'mois', 'bienvenue', 'ok', 'complet', 'r', 'rm'];
export function paramsSurs(u: URL): Record<string, string> | null {
  const r: Record<string, string> = {};
  for (const k of PARAMS) if (u.searchParams.has(k)) r[k] = (u.searchParams.get(k) ?? '').slice(0, 80);
  return Object.keys(r).length ? r : null;
}

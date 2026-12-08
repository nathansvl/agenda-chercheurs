// Espaces (049, 08/12/2026 ; choix dans ETAT-DE-L-ART.md, « Plusieurs espaces dans une seule appli ») : le même site sert
// les chercheurs (auxaguets.org) et le Var (var.auxaguets.org). L'espace se déduit du nom d'hôte, une fois par requête, dans
// le middleware, qui fait tourner toute la requête dans ce contexte (AsyncLocalStorage). commeUtilisateur le pose dans la
// transaction (app.espace) : les règles par ligne de la base ne montrent alors que les données de cet espace.
// Hors requête (scripts, tâches, tests) : la variable ESPACE, « chercheurs » sans elle. Tout ce qui ne connaît pas les
// espaces garde donc exactement son comportement d'avant.
import { AsyncLocalStorage } from 'node:async_hooks';
import config from '../data/espaces.json';

export type Espace = 'chercheurs' | 'var';
export const ESPACES = Object.keys(config).filter(k => !k.startsWith('_')) as Espace[];
export type ConfigEspace = {
  nom: string; hotes: string[]; zone: string; centre: { ville: string; lat: number; lon: number } | null; rayon_min: number | null;
  familles: { code: string; nom: string }[]; vocabulaire: Record<string, string>; accueil?: { titre: string; phrase: string };
};
export const configEspace = (e: Espace) => (config as unknown as Record<Espace, ConfigEspace>)[e];

const estEspace = (x: unknown): x is Espace => typeof x === 'string' && (ESPACES as string[]).includes(x);
const contexte = new AsyncLocalStorage<Espace>();

/** Espace du nom d'hôte : un hôte listé dans espaces.json, sinon « chercheurs ». En local : « var.localhost » donne le
 *  Var (Chrome et Playwright résolvent *.localhost), et ESPACE_LOCAL force un espace pour tout le serveur de dev. */
export function espaceDeHote(hote: string | null | undefined, dev = false): Espace {
  const h = (hote ?? '').toLowerCase().replace(/:\d+$/, '');
  for (const e of ESPACES) if (configEspace(e).hotes.includes(h)) return e;
  if (dev) {
    const local = process.env.ESPACE_LOCAL;
    if (estEspace(local)) return local;
    const m = /^([a-z0-9-]+)\.localhost$/.exec(h);
    if (m && estEspace(m[1])) return m[1];
  }
  return 'chercheurs';
}

/** Espace de la requête en cours, ou de la tâche (variable ESPACE), « chercheurs » par défaut. */
export function espaceCourant(): Espace {
  const e = contexte.getStore();
  if (e) return e;
  const v = process.env.ESPACE;
  return estEspace(v) ? v : 'chercheurs';
}

/** Fait tourner fn (et tout ce qu'elle lance) dans un espace. */
export const dansEspace = <T>(e: Espace, fn: () => T): T => contexte.run(e, fn);

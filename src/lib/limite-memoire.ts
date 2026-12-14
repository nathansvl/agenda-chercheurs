// SEC03 (revue du 14/12/2026) : limite de débit gardée en mémoire par instance, sans réveiller la base. Elle écarte vite
// une boucle de requêtes anonymes sur /api/usage et /api/o/<lot>.gif ; la limite en base (app.autoriser) reste le garde
// commun à toutes les instances. Les clés sont des empreintes, jamais l'adresse IP en clair.
import crypto from 'node:crypto';

const fenetres = new Map<string, number[]>();
let dernierMenage = 0;

export const empreinteIp = (ip: string) => crypto.createHash('sha256').update('aa-limite:' + ip).digest('hex').slice(0, 24);

/** Vrai si la clé a fait moins de `maxi` demandes dans les `fenetreMs` dernières millisecondes (et compte celle-ci). */
export function autoriserEnMemoire(cle: string, maxi: number, fenetreMs: number, maintenant = Date.now()): boolean {
  if (maintenant - dernierMenage > 60_000 || fenetres.size > 20_000) {
    dernierMenage = maintenant;
    for (const [k, t] of fenetres) if (!t.length || maintenant - t[t.length - 1] > 3_600_000) fenetres.delete(k);
  }
  const t = (fenetres.get(cle) ?? []).filter(x => maintenant - x < fenetreMs);
  if (t.length >= maxi) { fenetres.set(cle, t); return false; }
  t.push(maintenant);
  fenetres.set(cle, t);
  return true;
}

/** Même origine : en-tête Origin égal au site, ou Sec-Fetch-Site same-origin. Une requête sans l'un ni l'autre est refusée. */
export function memeOrigine(req: Request): boolean {
  const origine = req.headers.get('origin');
  if (origine) return origine === new URL(req.url).origin;
  return req.headers.get('sec-fetch-site') === 'same-origin';
}

/** Lot du pixel d'ouverture : jour d'un envoi (AAAA-MM-JJ), pas dans le futur, au plus 14 jours avant aujourd'hui. */
export function lotPlausible(lot: string, maintenant = Date.now()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(lot)) return false;
  const t = Date.parse(lot + 'T00:00:00Z');
  if (!Number.isFinite(t)) return false;
  const jour = Date.parse(new Date(maintenant).toISOString().slice(0, 10) + 'T00:00:00Z');
  return t <= jour && jour - t <= 14 * 86_400_000;
}

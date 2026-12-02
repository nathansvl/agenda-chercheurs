// Poste de la personne (P8-03, passe 8, 02/12/2026, accord de Nathan) : référentiel src/data/postes.json (statuts de l'ESR
// au féminin et au masculin, sigles, équivalents étrangers). Le poste oriente les TYPES d'événements dans la consigne du
// classement (Opus), jamais les sujets, et ne change rien au tri par règles (A2). Plusieurs postes : union des préférences.
import donnees from '../data/postes.json';
import { normaliser } from './tri';

export type Poste = { code: string; famille: string; fr: [string, string]; en: string; de: string; es: string; it: string; syn: string[] };
export const POSTES: Poste[] = (donnees as any).postes;
export const POSTES_MAX = 3;
const parCode = new Map(POSTES.map(p => [p.code, p]));
export const posteDe = (code: string) => parCode.get(code);

/** Libellé d'un poste dans la langue de l'interface (en français, féminin et masculin quand ils diffèrent). */
export function libellePoste(v: string, langue = 'fr') {
  const p = parCode.get(v);
  if (!p) return v;
  if (langue === 'fr') return p.fr[0] === p.fr[1] ? p.fr[0] : `${p.fr[0]} ou ${p.fr[1].charAt(0).toLowerCase()}${p.fr[1].slice(1)}`;
  return (p as any)[langue] ?? p.en;
}

/** Recherche tolérante (sans accents, début de mot, sigles, intitulés longs, équivalents étrangers) : 8 au plus. */
const index = POSTES.map(p => ({ p, cles: [p.code.replace(/_/g, ' '), ...p.fr, p.en, p.de, p.es, p.it, ...p.syn].map(x => ' ' + normaliser(x) + ' ') }));
export function chercherPostes(q: string, max = 8): Poste[] {
  const n = normaliser(q);
  if (!n) return POSTES.slice(0, max);
  const mots = n.split(' ');
  const res: [Poste, number][] = [];
  for (const { p, cles } of index) {
    let meilleur = 0;
    for (const c of cles) {
      if (c === ' ' + n + ' ') { meilleur = 3; break; }
      if (mots.every(m => c.includes(' ' + m))) meilleur = Math.max(meilleur, c.startsWith(' ' + mots[0]) ? 2 : 1);
    }
    if (meilleur) res.push([p, meilleur]);
  }
  return res.sort((a, b) => b[1] - a[1]).slice(0, max).map(x => x[0]);
}

/** Lit la valeur gardée dans le profil : codes du référentiel ou texte libre, 3 au plus, sans doublon. */
export function postesDe(v: unknown): string[] {
  const l = Array.isArray(v) ? v : [];
  const vus = new Set<string>();
  return l.map(x => String(x ?? '').trim().slice(0, 80)).filter(x => { const k = normaliser(x); if (x.length < 2 || !k || vus.has(k)) return false; vus.add(k); return true; }).slice(0, POSTES_MAX);
}

/** Ce que les postes changent dans la consigne : une phrase par famille, union des familles. Vide sans poste connu. */
const PREFERENCES: Record<string, string> = {
  doctorat: "pour un doctorant ou une doctorante, les journées doctorales, ateliers doctoraux, écoles d'été, appels à communications et formations à la recherche comptent davantage",
  master: "pour un étudiant ou une étudiante de master, les journées d'étude, écoles d'été, ateliers et conférences d'introduction comptent davantage",
  debut: "en début de carrière (post-doctorat, ATER, contrat), les appels à communications, écoles d'été, ateliers et colloques où l'on présente ses travaux comptent davantage",
  senior: "pour un professeur, un directeur de recherche ou un émérite, les colloques, conférences invitées et soutenances de son domaine comptent davantage, les formations et ateliers doctoraux moins",
  pro: "pour un professionnel hors du monde académique, les conférences ouvertes, rencontres, tables rondes et formations comptent davantage, les ateliers doctoraux et appels à communications moins",
};
export function preferencesPostes(postes: string[]): string[] {
  const fam = new Set(postes.map(c => parCode.get(c)?.famille).filter((x): x is string => !!x));
  return [...fam].map(f => PREFERENCES[f]).filter(Boolean);
}

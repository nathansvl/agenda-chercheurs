// Profil d'un visiteur du Var (09/12/2026) : gardé dans un cookie du navigateur, sans compte et sans lecture de Neon.
// Rien de personnel au-delà d'une commune et de quelques préférences. Le rattachement à un compte (pour le mail du jeudi)
// viendra avec l'inscription au mail ; d'ici là, rien n'est écrit dans la base.
//
// « Avec des enfants » n'est qu'un filtre parmi d'autres : par défaut, personne n'est supposé venir avec des enfants.
import type { AstroCookies } from 'astro';
import { COMMUNES, HYERES, communeDe } from './var-trajets';
import { familles } from './var-sorties';

export type ProfilVar = {
  commune: string;      // code INSEE de la commune de départ
  enfants: boolean;     // seulement les sorties marquées « avec les enfants »
  trajet: number;       // minutes de route au plus (20, 30, 45, 60)
  jours: number[];      // jours de la semaine choisis (0 = dimanche), vide = tous
  gratuit: boolean;     // seulement les sorties gratuites
  familles: string[];   // envies (codes de src/data/espaces.json), vide = toutes
  fait: boolean;        // l'accueil (/bienvenue) a été vu, même passé
};
export const TRAJETS = [20, 30, 45, 60] as const;
export const DEFAUT: ProfilVar = { commune: HYERES, enfants: false, trajet: 60, jours: [], gratuit: false, familles: [], fait: false };
export const COOKIE = 'aa_var';

/** Profil propre : toute valeur inconnue revient à sa valeur par défaut (un cookie vient du navigateur, donc de n'importe où). */
export function nettoyer(x: unknown): ProfilVar {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const codes = new Set(familles().map(f => f.code));
  const commune = typeof o.commune === 'string' && COMMUNES.some(c => c.code === o.commune) ? o.commune : HYERES;
  const trajet = TRAJETS.includes(Number(o.trajet) as typeof TRAJETS[number]) ? Number(o.trajet) : 60;
  const jours = Array.isArray(o.jours) ? [...new Set(o.jours.map(Number).filter(j => Number.isInteger(j) && j >= 0 && j <= 6))].sort() : [];
  const fams = Array.isArray(o.familles) ? [...new Set(o.familles.filter((f): f is string => typeof f === 'string' && codes.has(f) && f !== 'enfants'))] : [];
  return { commune, enfants: o.enfants === true, trajet, jours, gratuit: o.gratuit === true, familles: fams, fait: o.fait === true };
}

export function lireProfil(cookies: AstroCookies): ProfilVar {
  const v = cookies.get(COOKIE)?.value;
  if (!v) return { ...DEFAUT };
  try { return nettoyer(JSON.parse(decodeURIComponent(v))); } catch { return { ...DEFAUT }; }
}
export const aUnProfil = (cookies: AstroCookies) => cookies.has(COOKIE);

export function ecrireProfil(cookies: AstroCookies, p: ProfilVar, secure: boolean) {
  cookies.set(COOKIE, encodeURIComponent(JSON.stringify(nettoyer(p))), { path: '/', maxAge: 60 * 60 * 24 * 400, sameSite: 'lax', httpOnly: false, secure });
}

/** Profil depuis un formulaire (bienvenue ou réglages). Un champ absent garde la valeur de `avant`. */
export function depuisFormulaire(f: FormData, avant: ProfilVar): ProfilVar {
  const p = { ...avant };
  if (f.has('commune')) p.commune = String(f.get('commune'));
  if (f.has('enfants')) p.enfants = f.get('enfants') === '1';
  if (f.has('trajet')) p.trajet = Number(f.get('trajet'));
  if (f.has('jours-envoyes')) p.jours = f.getAll('jours').map(Number);
  if (f.has('familles-envoyees')) p.familles = f.getAll('familles').map(String);
  if (f.has('gratuit')) p.gratuit = f.get('gratuit') === '1';
  return nettoyer(p);
}

/** Résumé en clair : « depuis Hyères, 1 h de route au plus, le week-end, gratuit seulement ». */
export function resume(p: ProfilVar) {
  const morceaux = [`depuis ${communeDe(p.commune).nom}`, p.trajet === 60 ? '1 h de route au plus' : `${p.trajet} min de route au plus`];
  const J = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  if (p.jours.length) morceaux.push(p.jours.length === 2 && p.jours.includes(0) && p.jours.includes(6) ? 'le week-end' : [1, 2, 3, 4, 5, 6, 0].filter(j => p.jours.includes(j)).map(j => J[j]).join(', '));
  if (p.enfants) morceaux.push('avec des enfants');
  if (p.gratuit) morceaux.push('gratuit seulement');
  if (p.familles.length) { const n = Object.fromEntries(familles().map(f => [f.code, f.nom.toLowerCase()])); morceaux.push(p.familles.map(f => n[f]).join(', ')); }
  return morceaux.join(', ');
}

// Profil d'un visiteur du Var (09/12/2026) : gardé dans un cookie du navigateur, sans compte et sans lecture de Neon.
// Rien de personnel au-delà d'un lieu de départ et de quelques préférences. Le rattachement à un compte (pour le mail du
// jeudi) viendra avec l'inscription au mail ; d'ici là, rien n'est écrit dans la base.
//
// Retours de Nathan sur la V4 (R1 à R3b) : plus de durée de trajet (le trajet s'affiche, il ne filtre plus) ; les
// intérêts (grands thèmes cochés et passions en texte libre) sont la question centrale et servent au tri
// (src/lib/var-pertinence.ts) ; « avec des enfants » est une question (oui, non, pas répondu) qui nourrit le tri, puis
// une simple bascule pour ceux qui ont dit oui ; le départ est une commune OU un lieu-dit (src/lib/var-lieux.ts).
import type { AstroCookies } from 'astro';
import { COMMUNES, HYERES, communeDe, departDeCommune, DEPART_DEFAUT, type Depart } from './var-trajets';
import { LIEUX, lieuDuTexte, lieuxProches, libelle } from './var-lieux';
import { DOMAINES, NOEUD } from './var-themes';

export type ProfilVar = {
  depart: Depart;           // lieu de départ (commune ou lieu-dit)
  commune: string;          // code INSEE de la commune de départ (gardé pour les anciens appels)
  interets: string[];       // codes de la taxonomie, à tout niveau (« musique », « musique.jazz.manouche »)
  passions: string[];       // termes du lexique ou texte libre (« kitesurf », « Django Reinhardt »)
  enfants: boolean | null;  // vient avec des enfants : oui, non, ou pas répondu
  ages: string[];           // âges des enfants, facultatifs : « 0-3 », « 4-7 », « 8-12 », « 13- »
  seulEnfants: boolean;     // bascule : seulement les sorties pour les enfants (proposée seulement si enfants = oui)
  jours: number[];          // jours de la semaine préférés (0 = dimanche), vide = tous
  moments: string[];        // « journee », « soir » ; vide = peu importe (rapport V4, 09/12/2026 : « libre le soir »)
  momentsWe: string[];      // les mêmes pour le samedi et le dimanche (C6, 14/12/2026 : « en soirée » coché pour la
                            // semaine s'appliquait au week-end) ; vide = peu importe
  maison: Depart | null;    // commune habituelle quand on part d'ailleurs le temps d'une visite (C8, 14/12/2026)
  gratuit: boolean;         // seulement les sorties gratuites
  trajetMax: number;        // temps de route maximal en minutes : 20, 30, 45 ou 60 (1 h, par défaut ; 10/12/2026, P2)
  fait: boolean;           // l'accueil (/bienvenue) a été vu, même passé
};
export const AGES = [['0-3', 'Moins de 4 ans'], ['4-7', '4 à 7 ans'], ['8-12', '8 à 12 ans'], ['13-', '13 ans et plus']] as const;
export const DEFAUT: ProfilVar = { depart: DEPART_DEFAUT, commune: HYERES, interets: [], passions: [], enfants: null, ages: [], seulEnfants: false, jours: [], moments: [], momentsWe: [], maison: null, gratuit: false, trajetMax: 60, fait: false };
/** Temps de route proposés, en minutes (le dernier, 1 h, est celui par défaut). */
export const TRAJETS = [[20, '20 min'], [30, '30 min'], [45, '45 min'], [60, '1 h']] as const;
export const COOKIE = 'aa_var';
// Le nombre d'intérêts n'est pas limité en pratique (demande de Nathan du 09/12/2026) ; ces plafonds ne gardent que le
// cookie sous 4 Ko (un code fait 10 à 30 caractères, une passion au plus 50).
export const MAX_INTERETS = 50;
export const MAX_PASSIONS = 20;

const nombre = (x: unknown) => typeof x === 'number' && Number.isFinite(x) ? x : NaN;
/** Un lieu connu de la liste (même nom, même commune, coordonnées voisines), sinon null. */
function lieuConnu(x: unknown): Depart | null {
  const d = (x && typeof x === 'object' ? x : null) as Record<string, unknown> | null;
  if (d && typeof d.nom === 'string' && typeof d.code === 'string') {
    const lat = nombre(d.lat), lon = nombre(d.lon);
    const l = LIEUX.find(x => x.nom === d.nom && x.code === d.code && Math.abs(x.lat - lat) < 0.01 && Math.abs(x.lon - lon) < 0.01);
    if (l) return { code: l.code, nom: l.nom, commune: l.commune, lat: l.lat, lon: l.lon, genre: l.genre };
  }
  return null;
}
/** Départ propre : un lieu connu de la liste, sinon la commune du code. */
function departPropre(o: Record<string, unknown>): Depart {
  const l = lieuConnu(o.depart);
  if (l) return l;
  // Ancien cookie (V4) : seulement un code de commune.
  if (typeof o.commune === 'string' && COMMUNES.some(c => c.code === o.commune)) return departDeCommune(communeDe(o.commune));
  return DEPART_DEFAUT;
}
const texteCourt = (t: unknown) => typeof t === 'string' ? t.replace(/[<>"]/g, '').replace(/\s+/g, ' ').trim().slice(0, 50) : '';

/** Profil propre : toute valeur inconnue revient à sa valeur par défaut (un cookie vient du navigateur, donc de n'importe où). */
export function nettoyer(x: unknown): ProfilVar {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const depart = departPropre(o);
  const jours = Array.isArray(o.jours) ? [...new Set(o.jours.map(Number).filter(j => Number.isInteger(j) && j >= 0 && j <= 6))].sort() : [];
  // Un intérêt dont un parent est déjà choisi reste (il dit une préférence plus précise et pèse plus dans le tri).
  const interets = Array.isArray(o.interets) ? [...new Set(o.interets.filter((g): g is string => typeof g === 'string' && NOEUD.has(g)))].slice(0, MAX_INTERETS) : [];
  const vues = new Set<string>();
  const passions = Array.isArray(o.passions) ? o.passions.map(texteCourt).filter(t => t.length >= 2 && !vues.has(t.toLowerCase()) && !!vues.add(t.toLowerCase())).slice(0, MAX_PASSIONS) : [];
  const enfants = o.enfants === true ? true : o.enfants === false ? false : null;
  const propres = (x: unknown[]) => [...new Set(x.filter((m): m is string => m === 'journee' || m === 'soir'))].sort();
  const moments = Array.isArray(o.moments) ? propres(o.moments) : [];
  // Ancien cookie sans momentsWe : « en soirée » seul se cochait pour la semaine (on travaille la journée), il ne vaut pas
  // le week-end ; « en journée » seul (on ne conduit pas de nuit) vaut tous les jours.
  const momentsWe = Array.isArray(o.momentsWe) ? propres(o.momentsWe) : moments.length === 1 && moments[0] === 'soir' ? [] : moments;
  const maisonLue = lieuConnu(o.maison);
  const maison = maisonLue && !(maisonLue.code === depart.code && maisonLue.nom === depart.nom) ? maisonLue : null;
  const ages = enfants && Array.isArray(o.ages) ? [...new Set(o.ages.filter((a): a is string => AGES.some(([v]) => v === a)))] : [];
  return { depart, commune: depart.code, interets, passions, enfants, ages, seulEnfants: enfants === true && o.seulEnfants === true,
    jours, moments, momentsWe, maison, gratuit: o.gratuit === true,
    trajetMax: TRAJETS.some(([m]) => m === Number(o.trajetMax)) ? Number(o.trajetMax) : 60, fait: o.fait === true };
}

export function lireProfil(cookies: AstroCookies): ProfilVar {
  const v = cookies.get(COOKIE)?.value;
  if (!v) return { ...DEFAUT };
  try { return nettoyer(JSON.parse(decodeURIComponent(v))); } catch { return { ...DEFAUT }; }
}
export const aUnProfil = (cookies: AstroCookies) => cookies.has(COOKIE);

export function ecrireProfil(cookies: AstroCookies, p: ProfilVar, secure: boolean) {
  const { commune: _c, ...reste } = nettoyer(p);
  cookies.set(COOKIE, encodeURIComponent(JSON.stringify(reste)), { path: '/', maxAge: 60 * 60 * 24 * 400, sameSite: 'lax', httpOnly: false, secure });
}

/** Profil depuis un formulaire (bienvenue ou réglages). Un champ absent garde la valeur de `avant`. Le départ se règle à
 *  part (il demande une recherche dans la liste des lieux). */
export function depuisFormulaire(f: FormData, avant: ProfilVar): ProfilVar {
  const p: Record<string, unknown> = { ...avant };
  if (f.has('interets-envoyes')) p.interets = f.getAll('interets').map(String);
  if (f.has('passions-envoyees')) p.passions = [...f.getAll('passions').map(String), ...String(f.get('passion_texte') ?? '').split(/[,;]/)];
  if (f.has('enfants')) { const e = String(f.get('enfants')); p.enfants = e === 'oui' ? true : e === 'non' ? false : null; }
  if (f.has('ages-envoyes')) p.ages = f.getAll('ages').map(String);
  if (f.has('seul-enfants-envoye')) p.seulEnfants = f.get('seulEnfants') === '1';
  if (f.has('jours-envoyes')) p.jours = f.getAll('jours').map(Number);
  if (f.has('moments-envoyes')) p.moments = f.getAll('moments').map(String);
  if (f.has('moments-we-envoyes')) p.momentsWe = f.getAll('moments_we').map(String);
  if (f.has('gratuit')) p.gratuit = f.get('gratuit') === '1';
  if (f.has('trajetMax')) p.trajetMax = Number(f.get('trajetMax'));
  return nettoyer(p);
}

/** Les intérêts en clair : « concerts et musique, nature et randonnée, jazz ». */
export const interetsDits = (p: ProfilVar) => [...p.interets.map(g => NOEUD.get(g)!.nom.toLowerCase()), ...p.passions.map(x => x.toLowerCase())].join(', ');

/** Jours en clair, sans abréviation (le « ven. » final suivi du point de la phrase donnait « ven.. », rapport V1) :
 *  « le week-end », « le mercredi et le week-end », « en semaine et le week-end », « lundi, mardi et jeudi ». */
export function joursDits(jours: number[]) {
  const J = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
  const a = new Set(jours), m: string[] = [];
  const we = a.has(0) && a.has(6), sem = [1, 2, 3, 4, 5].every(j => a.has(j));
  if (sem) m.push('en semaine'); else [1, 2, 3, 4, 5].filter(j => a.has(j)).forEach(j => m.push('le ' + J[j]));
  if (we) m.push('le week-end'); else [6, 0].filter(j => a.has(j)).forEach(j => m.push('le ' + J[j]));
  return m.length > 1 ? m.slice(0, -1).join(', ') + ' et ' + m[m.length - 1] : m[0] ?? '';
}
/** Résumé en clair : « depuis Hyères, jazz, avec des enfants, le week-end, gratuit seulement ». */
export function resume(p: ProfilVar) {
  const morceaux = [`depuis ${p.depart.genre === 'l' ? `${p.depart.nom} (${p.depart.commune})` : p.depart.nom}`
    + (p.trajetMax < 60 ? `, à ${p.trajetMax} min de route au plus` : '')];
  if (p.interets.length || p.passions.length) morceaux.push(interetsDits(p));
  if (p.jours.length && p.jours.length < 7) morceaux.push(joursDits(p.jours));
  const dit = (m: string[]) => m.length === 1 ? (m[0] === 'soir' ? 'en soirée' : 'en journée') : '';
  const sem = dit(p.moments), we = dit(p.momentsWe);
  if (sem && sem === we) morceaux.push(sem);
  else { if (sem) morceaux.push(`${sem} en semaine`); if (we) morceaux.push(`${we} le week-end`); }
  if (p.enfants) morceaux.push('avec des enfants');
  if (p.gratuit) morceaux.push('gratuit seulement');
  return morceaux.join(', ');
}
export { DOMAINES };

/** Moments qui valent pour un jour de la semaine (0 = dimanche) : ceux du week-end le samedi et le dimanche (C6). */
export const momentsDuJour = (p: Pick<ProfilVar, 'moments' | 'momentsWe'>, j: number) => (j === 0 || j === 6 ? p.momentsWe ?? p.moments : p.moments) ?? [];

/** Lieu de départ depuis le texte du champ (« Hyères (83400) », « Les Borrels, Hyères », « Collobrières ») : null si
 *  rien ne correspond sûrement. */
export function departDuTexte(t: string): Depart | null {
  const l = lieuDuTexte(t);
  return l ? { code: l.code, nom: l.nom, commune: l.commune, lat: l.lat, lon: l.lon, genre: l.genre } : null;
}
/** Libellés des lieux au nom proche d'un texte introuvable, pour « Vouliez-vous dire… ? » (au plus trois). */
export function departsProches(t: string): string[] {
  return lieuxProches(t, 3).map(libelle);
}
/** Libellé du départ, comme le champ l'affiche (« Hyères (83400) », « Les Borrels, Hyères »). */
export function libelleDepart(d: Depart) {
  if (d.genre === 'l') return `${d.nom}, ${d.commune}`;
  const c = LIEUX.find(l => l.genre === 'c' && l.code === d.code);
  return c ? libelle(c) : d.nom;
}

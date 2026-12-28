// Version d'essai R2 « Une question » du Var, avec les deux gestes de R1 (28/12/2026, décisions V1 et V2 de Nathan ;
// cadrage/var-refonte-28-12/, choix technique dans ETAT-DE-L-ART.md, « Var, refonte R2 »). Servie seulement sous
// /essai/r2 sur var.auxaguets.org, hors du parcours en ligne : rien ici n'est appelé par /, /bienvenue ni le mail du jeudi.
//
// Principe : une question (« Qu'avez-vous envie de faire ce week-end ? »), six envies comptées sur l'instantané, puis
// cinq idées et toutes les autres. Les envies sont des filtres sur les champs fiables des sorties (familles, enfants,
// moment, heure) ; l'ordre vient de la fonction de tri du site (classer, src/lib/var-pertinence.ts), donc du juge Opus déjà
// en base pour les précisions ; une couche propre à R2 range ensuite (daté avant étalé, dernier jour, fiche complète,
// gestes appris) et diversifie les cinq idées. Un nombre affiché est toujours la longueur de la liste qu'il annonce.
//
// Les gestes (« Ça me tente », « Moins de ça ») vivent dans le cookie aa_var_essai, écrit par le navigateur
// (public/var-essai-r2.js) et lu ici. Le cookie aa_var du site est seulement lu (départ), jamais écrit. Rien en base.
import type { AstroCookies } from 'astro';
import { type SortieVue, sortiesVar, weekEnd, ajouter, jourSemaine, nomJour, dateCourte, dateLongue, aujourdhuiParis, prixDit, horaireDit, trajetCourt } from './var-sorties';
import { classer, type Personne, type Score } from './var-pertinence';
import { NOEUD, sousDe, ancetres } from './var-themes';
import { agesRecoupent } from './var-pertinence';
import { lireProfil, aUnProfil, AGES } from './var-profil';
import { DEPART_DEFAUT, departDeCommune, communeDe, depuisNom, type Depart } from './var-trajets';
import { LIEUX } from './var-lieux';
import { uneSeanceParSalle, horaireDuJour, type AutreFilm } from './var-regles-fiches';

export const BASE = '/essai/r2';
export const COOKIE_ESSAI = 'aa_var_essai';

// ---------------------------------------------------------------------------------------------------------------------
// Envies

export type CodeEnvie = 'expos' | 'flaner' | 'enfants' | 'air' | 'scene' | 'soir';
export type Envie = { code: CodeEnvie; nom: string; court: string; titre: string; garde: (s: SortieVue) => boolean; precisions: string[] };
const fam = (s: SortieVue, ...f: string[]) => s.familles.some(x => f.includes(x)) || f.includes(s.famille);
const soirDe = (s: SortieVue) => s.h0 ? s.h0 >= '19:00' : s.moment === 'soir';
/** Les six envies, dans l'ordre de la maquette R2. « court » complète « Voir les N autres … » ; « titre » nomme la vue
 *  (« Expos et musées ce week-end ») et la pastille qui la choisit (tour 2 du 28/12, N11). */
export const ENVIES: Envie[] = [
  { code: 'expos', nom: 'Voir une expo ou un musée', court: 'expos et musées', titre: 'Expos et musées', garde: s => fam(s, 'expos'),
    precisions: ['arts.photo', 'arts.peinture', 'arts.contemporain', 'arts.sculpture', 'patrimoine.histoire', 'patrimoine.musees', 'patrimoine.visites', 'idees.conferences', 'sciences'] },
  { code: 'flaner', nom: 'Flâner : marché, fête, brocante', court: 'marchés et fêtes', titre: 'Marchés et fêtes', garde: s => fam(s, 'marches'),
    precisions: ['terroir.producteurs', 'terroir.brocante', 'terroir.noel', 'fetes.noel', 'terroir.artisanat', 'terroir.gastronomie', 'terroir.vin', 'fetes.village'] },
  { code: 'enfants', nom: 'Sortir avec les enfants', court: 'sorties avec les enfants', titre: 'Avec les enfants', garde: s => s.enfants,
    precisions: [] },
  { code: 'air', nom: 'Prendre l\'air', court: 'sorties au grand air', titre: 'Au grand air', garde: s => fam(s, 'nature', 'sport'),
    precisions: ['nature.randonnee', 'mer', 'sport.course', 'sport.velo', 'nature.faune', 'nature.environnement', 'sport.collectifs', 'sport.glisse-hiver'] },
  { code: 'scene', nom: 'Un spectacle ou un concert', court: 'spectacles et concerts', titre: 'Spectacles et concerts', garde: s => fam(s, 'spectacles', 'concerts'),
    precisions: ['musique', 'scene.theatre', 'scene.humour', 'scene.danse', 'scene.cirque', 'scene.jeune-public', 'cinema'] },
  { code: 'soir', nom: 'Sortir le soir', court: 'sorties du soir', titre: 'Sorties du soir', garde: s => soirDe(s) && s.public !== 'enfants',
    precisions: ['musique', 'scene.theatre', 'fetes.soirees', 'cinema', 'jeux'] },
];
export const ENVIE = new Map(ENVIES.map(e => [e.code, e]));
export const estEnvie = (x: string): x is CodeEnvie => ENVIE.has(x as CodeEnvie);

// ---------------------------------------------------------------------------------------------------------------------
// Moments (le temps d'abord)

export type CodeMoment = 'auj' | 'we' | 'sem' | 'suiv';
export type Moment = { code: CodeMoment; onglet: string; jours: string[]; dates: string; question: string; titre: string; dans: string };
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const jourNum = (j: string) => `${Number(j.slice(8))}${j.slice(8) === '01' ? 'er' : ''}`;
const mois = (j: string) => MOIS[Number(j.slice(5, 7)) - 1];
/** « Samedi 2 et dimanche 3 janvier », « Samedi 30 et dimanche 31 janvier », « Samedi 31 janvier et dimanche 1er février ». */
function deuxJours(a: string, b: string) {
  const A = `${nomJour(a)} ${jourNum(a)}`, B = `${nomJour(b)} ${jourNum(b)}`;
  const t = mois(a) === mois(b) ? `${A} et ${B} ${mois(b)}` : `${A} ${mois(a)} et ${B} ${mois(b)}`;
  return t[0].toUpperCase() + t.slice(1);
}
const du = (a: string, b: string) => mois(a) === mois(b) ? `Du ${nomJour(a)} ${jourNum(a)} au ${nomJour(b)} ${jourNum(b)} ${mois(b)}` : `Du ${nomJour(a)} ${jourNum(a)} ${mois(a)} au ${nomJour(b)} ${jourNum(b)} ${mois(b)}`;
export function moments(jour: string): Moment[] {
  const [sam, dim] = weekEnd(jour);
  const we = [sam, dim].filter(j => j >= jour);
  const sem = Array.from({ length: 7 }, (_, k) => ajouter(jour, k));
  const s2 = ajouter(sam, 7), d2 = ajouter(s2, 1);
  const enWe = jourSemaine(jour) === 6 || jourSemaine(jour) === 0;
  const dl = dateLongue(jour);
  const nb = (x: string) => x.replace(/week-end/g, 'week\u2011end');
  return ([
    { code: 'auj', onglet: 'Aujourd\'hui', jours: [jour], dates: dl[0].toUpperCase() + dl.slice(1), question: 'Qu\'avez-vous envie de faire aujourd\'hui\u00a0?', titre: 'Aujourd\'hui', dans: 'aujourd\'hui' },
    { code: 'we', onglet: 'Ce week-end', jours: we, dates: we.length === 2 ? deuxJours(sam, dim) : dl[0].toUpperCase() + dl.slice(1), question: 'Qu\'avez-vous envie de faire ce week-end\u00a0?', titre: 'Votre week-end', dans: 'ce week-end' },
    { code: 'sem', onglet: 'Cette semaine', jours: sem, dates: du(sem[0], sem[6]), question: 'Qu\'avez-vous envie de faire cette semaine\u00a0?', titre: 'Votre semaine', dans: 'cette semaine' },
    { code: 'suiv', onglet: enWe ? 'Week-end prochain' : 'Week-end suivant', jours: [s2, d2], dates: deuxJours(s2, d2), question: `Qu'avez-vous envie de faire le week-end du ${jourNum(s2)} et ${jourNum(d2)} ${mois(d2)}\u00a0?`, titre: 'Votre week-end', dans: `le week-end du ${jourNum(s2)} ${mois(d2) === mois(s2) ? '' : mois(s2) + ' '}et ${jourNum(d2)} ${mois(d2)}`.replace('  ', ' ') },
  ] as Moment[]).map(x => ({ ...x, onglet: nb(x.onglet), question: nb(x.question), titre: nb(x.titre), dans: nb(x.dans) }));
}
export const estMoment = (x: string): x is CodeMoment => ['auj', 'we', 'sem', 'suiv'].includes(x);

// ---------------------------------------------------------------------------------------------------------------------
// État de l'essai (cookie aa_var_essai)

export type EtatEssai = {
  e: CodeEnvie[];              // dernières envies choisies
  h: CodeEnvie[][];            // envies des six dernières visites (la plus récente en tête)
  g: string[];                 // sorties gardées (« Ça me tente »), 30 au plus
  w: Record<string, number>;   // poids appris par code du catalogue (+1 par « Ça me tente », -2 par « Moins de ça »), 40 au plus
  x: string[];                 // sorties écartées (« Pas pour moi cette fois »), 60 au plus
  loin: number | null;         // temps de route appris par « Trop loin » (minutes)
  dep: string | null;          // départ choisi dans l'essai : « c:83069 » (commune) ou « l:<nom>|<code> » (lieu-dit)
  mo: '' | 'journee' | 'soir'; // moment précisé
  gr: boolean;                 // gratuit seulement
  ages: string[];              // âges des enfants précisés
  p: string[];                 // précisions choisies (codes du catalogue)
  dj: string;                  // jour de la dernière visite comptée
};
export const ETAT_VIDE: EtatEssai = { e: [], h: [], g: [], w: {}, x: [], loin: null, dep: null, mo: '', gr: false, ages: [], p: [], dj: '' };
const idSur = (x: unknown) => typeof x === 'string' && x.length <= 200 && /^[\w:.\-]+$/.test(x);
const envies = (x: unknown) => Array.isArray(x) ? [...new Set(x.filter((v): v is CodeEnvie => typeof v === 'string' && estEnvie(v)))].slice(0, 6) : [];
export function nettoyerEtat(x: unknown): EtatEssai {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const w: Record<string, number> = {};
  if (o.w && typeof o.w === 'object') for (const [k, v] of Object.entries(o.w as Record<string, unknown>).slice(0, 40)) {
    if (NOEUD.has(k) && typeof v === 'number' && Number.isFinite(v)) w[k] = Math.max(-6, Math.min(6, Math.round(v)));
  }
  return {
    e: envies(o.e),
    h: Array.isArray(o.h) ? o.h.map(envies).filter(a => a.length).slice(0, 6) : [],
    g: Array.isArray(o.g) ? [...new Set(o.g.filter(idSur))].slice(0, 30) as string[] : [],
    w,
    x: Array.isArray(o.x) ? [...new Set(o.x.filter(idSur))].slice(0, 60) as string[] : [],
    loin: typeof o.loin === 'number' && o.loin >= 10 && o.loin <= 120 ? Math.round(o.loin) : null,
    dep: typeof o.dep === 'string' && o.dep.length <= 120 ? o.dep : null,
    mo: o.mo === 'journee' || o.mo === 'soir' ? o.mo : '',
    gr: o.gr === true,
    ages: Array.isArray(o.ages) ? [...new Set(o.ages.filter((a): a is string => AGES.some(([v]) => v === a)))] : [],
    p: Array.isArray(o.p) ? [...new Set(o.p.filter((c): c is string => typeof c === 'string' && NOEUD.has(c)))].slice(0, 8) : [],
    dj: typeof o.dj === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.dj) ? o.dj : '',
  };
}
export function lireEtat(cookies: AstroCookies): EtatEssai {
  const v = cookies.get(COOKIE_ESSAI)?.value;
  if (!v) return { ...ETAT_VIDE, w: {} };
  try { return nettoyerEtat(JSON.parse(v.startsWith('%') ? decodeURIComponent(v) : v)); } catch { return { ...ETAT_VIDE, w: {} }; }
}
export function ecrireEtat(cookies: AstroCookies, e: EtatEssai, secure: boolean) {
  cookies.set(COOKIE_ESSAI, JSON.stringify(nettoyerEtat(e)), { path: BASE, maxAge: 60 * 60 * 24 * 400, sameSite: 'lax', httpOnly: false, secure });
}
/** Départ : celui choisi dans l'essai, sinon celui du profil du site (lu, jamais écrit), sinon Hyères. */
export function departEssai(cookies: AstroCookies, e: EtatEssai): Depart {
  const d = departDeCode(e.dep);
  if (d) return d;
  if (aUnProfil(cookies)) return lireProfil(cookies).depart;
  return DEPART_DEFAUT;
}
export function departDeCode(c: string | null): Depart | null {
  if (!c) return null;
  if (c.startsWith('c:')) {
    const k = c.slice(2);
    // Toute commune connue de l'autocomplétion (La Ciotat, Aubagne… hors du Var compris), pas seulement celles du tableau
    // des trajets : sinon le départ choisi était perdu au rendu suivant (Léa, passe à l'aveugle du 28/12, N1).
    const l = LIEUX.find(x => x.genre === 'c' && x.code === k);
    if (l) return { code: l.code, nom: l.nom, commune: l.commune, lat: l.lat, lon: l.lon, genre: 'c' };
    const x = communeDe(k); return x.code === k ? departDeCommune(x) : null;
  }
  if (c.startsWith('l:')) {
    const [nom, code] = c.slice(2).split('|');
    const l = LIEUX.find(x => x.genre === 'l' && x.nom === nom && x.code === code);
    return l ? { code: l.code, nom: l.nom, commune: l.commune, lat: l.lat, lon: l.lon, genre: 'l' } : null;
  }
  return null;
}
export const codeDeDepart = (d: Depart) => d.genre === 'l' ? `l:${d.nom}|${d.code}` : `c:${d.code}`;
export const departDit = (d: Depart) => d.genre === 'l' ? `${d.nom} (${d.commune})` : d.nom;

// ---------------------------------------------------------------------------------------------------------------------
// Sélection

export type Carte = SortieVue & { score: Score; k: number; dernier: string; raison: string; quand: string; garde: boolean; jourVu: string; autresFilms?: AutreFilm[] };
export type Choix = { moment: Moment; envies: CodeEnvie[]; precisions: string[]; mo: '' | 'journee' | 'soir'; gratuit: boolean; ages: string[]; loin?: number };

/** Titre ramené à sa forme simple, pour ne jamais montrer deux fois la même sortie dans une vue (Raphaël au Pradet et à
 *  Toulon, A11 de la passe du 28/12). */
export const cleTitre = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Jours de la semaine (0 = dimanche) lus dans la phrase de la règle partagée joursDits (« Le mardi et le samedi », « Du
 *  mardi au dimanche », « Tous les jours ») ; null si rien n'est dit. Un marché du mardi n'est donc ni compté ni montré le
 *  week-end (lot V3 branché dans l'essai, 28/12). */
const SEM = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
function semaineDite(dit?: string): Set<number> | null {
  if (!dit || /tous les jours/i.test(dit)) return null;
  const du = /^Du (\p{L}+) au (\p{L}+)/u.exec(dit);
  if (du) { const a = SEM.indexOf(du[1]), b = SEM.indexOf(du[2]); if (a < 0 || b < 0) return null; const r = new Set<number>(); for (let i = a; ; i = (i + 1) % 7) { r.add(i); if (i === b) break; } return r; }
  const l = SEM.map((n, i) => (new RegExp(`\\b${n}\\b`).test(dit) ? i : -1)).filter(i => i >= 0);
  return l.length ? new Set(l) : null;
}
/** La sortie est-elle ouverte dans ces jours ? Une sortie en continu l'est si ses dates les recouvrent. */
function joursDans(s: SortieVue, jours: string[]): string[] {
  if (s.continu) { const sem = semaineDite(s.joursDits); return jours.filter(j => s.debut <= j && s.fin >= j && (!sem || sem.has(jourSemaine(j)))); }
  return s.jours.filter(j => jours.includes(j));
}
/** Heure de Paris « HH:MM ». ESSAI_HEURE la fige pour les captures. */
const heureParis = () => process.env.ESSAI_HEURE || new Date().toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
/** Déjà finie aujourd'hui : fin passée, ou début passé depuis plus d'une heure sans fin connue. */
function finieAujourdhui(s: SortieVue, jour: string, maintenant: string, ouverts: string[]) {
  if (ouverts.length !== 1 || ouverts[0] !== jour || s.continu) return false;
  if (s.h1) return s.h1 < maintenant;
  if (!s.h0) return false;
  const [h, m] = s.h0.split(':').map(Number);
  const plus1 = `${String(Math.min(23, h + 1)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  return plus1 < maintenant;
}
/** En journée seulement : ce qui commence à 18 h ou après, ou finit à 20 h ou après en ayant commencé l'après-midi (même
 *  règle que le rang du bas du site, src/lib/var-pertinence.ts). Le soir seulement : ce qui finit avant 19 h. */
const horsMoment = (s: SortieVue, mo: Choix['mo']) => {
  if (!mo || (s.continu && !s.h0)) return false;
  const h = s.h0 ? Number(s.h0.slice(0, 2)) : NaN, f = s.h1 ? Number(s.h1.slice(0, 2)) + Number(s.h1.slice(3)) / 60 : NaN;
  if (mo === 'journee') return Number.isFinite(h) ? h >= 18 || (h >= 16 && f >= 20) : s.moment === 'soir';
  return Number.isFinite(h) ? h < 17 && (!Number.isFinite(f) || f < 19) : s.moment === 'journee';
};
/** La sortie touche-t-elle une précision (thème du catalogue ou jugement « pour » du juge) ? */
export const touche = (s: SortieVue, code: string) => s.themes.some(t => sousDe(t, code)) || s.jug?.[code]?.[0] === 'P';
/** Thème le plus précis de la sortie (pour la diversité et « Moins de … »), sinon son type. */
/** « de marchés », « d'art contemporain », « d'humour » : la préposition élidée devant une voyelle ou un h muet. */
export const deNom = (n: string) => /^[aeiouyàâéèêîïôûh]/i.test(n) && !/^h(and|aut|ér|ou)/i.test(n) ? `d'${n}` : `de ${n}`;
export function themePrincipal(s: SortieVue): { code: string; nom: string } {
  const t = [...s.themes].filter(c => NOEUD.has(c)).sort((a, b) => b.split('.').length - a.split('.').length)[0];
  if (t) return { code: t, nom: NOEUD.get(t)!.nom.toLowerCase() };
  return { code: 'type:' + s.type, nom: s.typeNom.toLowerCase() };
}
/** Clé de diversité : le thème de deuxième niveau (« arts.photo »), sinon le domaine, sinon le type. */
const cleDiversite = (s: SortieVue) => { if (s.type === 'projection') return 'type:projection'; const t = themePrincipal(s).code; return t.startsWith('type:') ? t : t.split('.').slice(0, 2).join('.'); };
/** Sortie réservée à un public précis (« entre célibataires », « seniors ») : jamais dans les cinq idées de qui ne l'a pas
 *  demandé (A4 de la passe du 28/12 : « Randonnée entre célibataires » en tête pour des parents). */
export const publicRestreint = (s: SortieVue) => /c[ée]libataires|\bseniors?\b|retrait[ée]s|r[ée]serv[ée]e? aux (adh[ée]rents|membres|habitants)/i.test(s.titre);

export type Monde = { liste: SortieVue[]; jour: string; genereLe: string | null; depart: Depart; etat: EtatEssai; maintenant: string };
export function monde(cookies: AstroCookies): Monde {
  const etat = lireEtat(cookies);
  const depart = departEssai(cookies, etat);
  const r = sortiesVar(31, depart);
  return { liste: r.liste, jour: r.jour, genereLe: r.genereLe, depart, etat, maintenant: heureParis() };
}

/** Toutes les sorties d'un choix, rangées. Sert aux comptes ET aux listes : un nombre affiché est la longueur de la liste. */
export function selection(m: Monde, c: Choix): Carte[] {
  const { etat } = m;
  const ecartees = new Set(etat.x);
  const gardees = new Set(etat.g);
  // Temps de route : le réglage « À moins de 30 min » de la vue (N9), sinon celui appris par « Trop loin », sinon une heure.
  const loin = c.loin ?? etat.loin ?? 60;
  const envies = c.envies.map(e => ENVIE.get(e)!).filter(Boolean);
  const avecEnfants = c.envies.includes('enfants');
  // 1. Le filtre : le moment, l'envie, les réponses (en journée, gratuit, âges) ; jamais une sortie déjà finie.
  const ouvertes: { s: SortieVue; j: string[] }[] = [];
  for (const s of m.liste) {
    if (ecartees.has(s.id)) continue;
    const j = joursDans(s, c.moment.jours);
    if (!j.length) continue;
    if (finieAujourdhui(s, m.jour, m.maintenant, j)) continue;
    if (envies.length && !envies.some(e => e.garde(s))) continue;
    if (c.gratuit && s.gratuit !== true) continue;
    if (horsMoment(s, c.mo)) continue;
    if (avecEnfants && c.ages.length && s.ages && !agesRecoupent(c.ages, s.ages)) continue;
    if (c.precisions.length && !c.precisions.some(p => touche(s, p))) continue;
    // Une sortie à plus d'une heure (ou du temps de route appris) n'entre pas dans le compte : les nombres disent « à
    // moins d'une heure ». Trajet inconnu : gardée, rangée après.
    if (s.trajet != null && s.trajet > Math.max(loin, 15)) continue;
    ouvertes.push({ s, j });
  }
  // 2. L'ordre du site (classer) : précisions et goûts appris comme intérêts, « avec les enfants » ou non.
  const appris = Object.entries(etat.w).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k]) => k);
  const personne: Personne = {
    interets: [...new Set([...c.precisions, ...appris])], passions: [],
    enfants: avecEnfants ? true : c.envies.length && !c.envies.includes('enfants') ? false : null,
    ages: c.ages, moments: c.mo ? [c.mo] : [], trajetMax: Math.max(loin, 15),
  };
  const parId = new Map(ouvertes.map(o => [o.s.id, o.j]));
  const rangees = classer(ouvertes.map(o => o.s), personne);
  // 3. La couche R2 : daté avant étalé, dernier jour, fiche complète, gestes appris, raison dite.
  const gardeesVues = m.liste.filter(s => gardees.has(s.id));
  const cartes: Carte[] = rangees.map(s => {
    const j = parId.get(s.id)!;
    const datee = !s.continu && s.jours.length <= 3;
    const dernier = s.fin !== s.debut && c.moment.jours.includes(s.fin) && (s.continu || s.jours.length >= 3) ? s.fin : '';
    const complete = !!s.phrase && (!!s.heure || s.continu) && (s.gratuit != null || !!s.prix);
    let appr = 0, moins = false;
    for (const t of s.themes) for (const a of ancetres(t)) { const v = etat.w[a]; if (v) { if (v < 0) moins = moins || v <= -2; appr += v; } }
    appr = Math.max(-6, Math.min(6, appr));
    const k = s.score.cle + (datee ? 30 : 0) + (dernier ? 20 : 0) + (complete ? 12 : 0) + appr * 12 - (moins ? 80 : 0)
      - (s.trajet == null ? 15 : 0) - (s.public === 'enfants' && !avecEnfants && c.envies.length ? 60 : 0)
      // Public restreint (« entre célibataires », « seniors ») : en fin de liste, plus seulement hors des cinq idées (N8).
      - (publicRestreint(s) ? 200 : 0);
    // Raison : une précision touchée, ou une sortie gardée qui partage le thème le plus précis.
    let raison = '';
    const p = c.precisions.find(x => touche(s, x));
    if (p) raison = 'Pour\u00a0: ' + NOEUD.get(p)!.nom.toLowerCase();
    else if (appr > 0) {
      const t = themePrincipal(s).code;
      const comme = gardeesVues.find(g => g.id !== s.id && g.themes.some(x => x === t || (x.split('.').length > 1 && sousDe(t, x))));
      // Titre sans ses propres guillemets (« « Jean Gaumy » » vu par Q4 au tour 2).
      if (comme) { const t = comme.titre.replace(/[«»"]/g, '').replace(/\s+/g, ' ').trim(); raison = `Comme «\u00a0${t.length > 48 ? t.slice(0, 46).replace(/\s+\S*$/, '') + '…' : t}\u00a0», que vous avez gardée`; }
    }
    return { ...s, k, dernier, raison, quand: quandEssai(s, j, c.moment), garde: gardees.has(s.id), jourVu: j[0] };
  }).sort((a, b) => Number(a.score.bas) - Number(b.score.bas) || b.k - a.k || (a.h0 || '99').localeCompare(b.h0 || '99'));
  // 4. Une sortie une seule fois par vue (même titre ailleurs : la mieux rangée reste).
  const vus = new Set<string>();
  const uniques = cartes.filter(s => { const t = cleTitre(s.titre); if (vus.has(t)) return false; vus.add(t); return true; });
  // 5. Une séance de cinéma par salle, les autres films rattachés à la mieux rangée (règle partagée du lot V3,
  //    src/lib/var-regles-fiches.ts). Appliqué ici pour que chaque nombre affiché reste égal à la longueur de sa liste.
  return uneSeanceParSalle(uniques, c.moment.jours.length === 1 ? c.moment.jours[0] : undefined) as Carte[];
}

/** Les cinq idées : les mieux rangées, sans deux sorties du même thème ni de la même commune, et un film au plus. Si le
 *  choix est trop étroit, la commune puis le thème peuvent se répéter. */
export function cinq(l: Carte[], n = 5): Carte[] {
  const pris: Carte[] = [];
  const passe = (strict: 0 | 1 | 2) => {
    for (const s of l) {
      if (pris.length >= n) return;
      if (pris.includes(s)) continue;
      if (strict <= 1 && pris.some(p => cleDiversite(p) === cleDiversite(s))) continue;
      if (strict === 0 && s.ville && pris.some(p => p.ville === s.ville)) continue;
      if (s.type === 'projection' && pris.some(p => p.type === 'projection')) continue;
      if (strict <= 1 && publicRestreint(s)) continue;
      pris.push(s);
    }
  };
  passe(0); passe(1); passe(2);
  // L'ordre des cinq reste celui du tri.
  return l.filter(s => pris.includes(s));
}

/** « Samedi 14 h 30 », « Samedi et dimanche, 10 h à 18 h », « Jusqu'au 31 janv., tous les jours », « Dimanche, horaire non
 *  indiqué ». Les jours sont ceux de la période choisie où la sortie est ouverte. */
export function quandEssai(s: SortieVue, j: string[], mo: Moment) {
  // Séances lues sur la page pour ces jours (lot V3) : dites seulement si elles sont les mêmes chaque jour affiché.
  const hj = j.map(x => horaireDuJour(s, x));
  const h = (hj[0] && hj.every(x => x === hj[0]) ? hj[0] : '') || horaireDit(s);
  const J = (x: string) => mo.code === 'sem' ? `${nomJour(x)} ${dateCourte(x)}` : nomJour(x);
  let quand: string;
  const finDite = (f: string) => f > ajouter(mo.jours[0], 150) ? `${dateCourte(f)} ${f.slice(0, 4)}` : dateCourte(f);
  const finLoin = s.continu && s.fin > mo.jours[mo.jours.length - 1] ? ` (jusqu'au ${finDite(s.fin)})` : '';
  // Lot V3 : un marché en continu dit ses jours de la semaine (s.joursDits, calculé par sortiesVar avec la règle partagée
  // joursDits) sur la semaine ; sur un jour ou un week-end, joursDans ne garde déjà que ses jours d'ouverture.
  if (s.continu && s.joursDits && mo.jours.length > 2) quand = `${s.joursDits}${s.fin <= mo.jours[mo.jours.length - 1] ? `, jusqu'au ${nomJour(s.fin)} ${dateCourte(s.fin)}` : ` (jusqu'au ${finDite(s.fin)})`}`;
  else if (s.continu && mo.jours.length > 2) quand = s.fin <= mo.jours[mo.jours.length - 1] ? `jusqu'au ${nomJour(s.fin)} ${dateCourte(s.fin)}` : `jusqu'au ${finDite(s.fin)}`;
  else if (j.length === 1) quand = J(j[0]);
  else if (j.length === 2) quand = `${J(j[0])} et ${J(j[1])}`;
  else quand = `${J(j[0])} au ${J(j[j.length - 1])}`;
  const t = `${quand}${s.continu && mo.jours.length <= 2 ? finLoin : ''}, ${h || (s.continu ? 'horaires non indiqués' : 'horaire non indiqué')}`;
  return t[0].toUpperCase() + t.slice(1);
}
/** Ligne de faits complète : quand, lieu, temps de route, prix. Un fait inconnu se dit (« prix non indiqué »). */
export function faitsEssai(s: Carte, dep: Depart) {
  const lieu = s.ville ? (s.lieuPrecis && s.lieuPrecis.length <= 40 ? `${s.ville}, ${s.lieuPrecis}` : s.ville) : (s.lieu || 'lieu non indiqué');
  const route = trajetCourt(s, dep) || 'temps de route inconnu';
  const prix = prixDit(s) || 'prix non indiqué';
  return { quand: s.quand, lieu, route, prix: prix[0].toLowerCase() === prix[0] ? prix : prix[0].toLowerCase() + prix.slice(1) };
}

/** Comptes des six envies (et de « un peu de tout ») pour un moment, avec les réponses déjà données. */
export function comptes(m: Monde, mo: Moment, base: Omit<Choix, 'moment' | 'envies' | 'precisions'>) {
  const n = new Map<CodeEnvie | 'tout', number>();
  n.set('tout', selection(m, { ...base, moment: mo, envies: [], precisions: [] }).length);
  for (const e of ENVIES) n.set(e.code, selection(m, { ...base, moment: mo, envies: [e.code], precisions: [] }).length);
  return n;
}
/** Précisions proposées sous une envie : celles qui touchent au moins une sortie du choix, avec leur nombre. */
export function precisionsDe(l: Carte[], envie: CodeEnvie): { code: string; nom: string; n: number }[] {
  const e = ENVIE.get(envie);
  if (!e) return [];
  return e.precisions.map(code => ({ code, nom: NOEUD.get(code)?.nom ?? code, n: l.filter(s => touche(s, code)).length })).filter(x => x.n > 0);
}

/** Peu de sorties proches du départ (moins de 15 à 30 min pour le moment choisi) : on le dit au moment où l'on choisit ce
 *  départ, jamais depuis Toulon ou Hyères, où la phrase se contredirait (U5 de la critique du 28/12). */
export function couvertureFaible(l: Carte[], dep: Depart) {
  const proches = l.filter(s => s.trajet != null && s.trajet <= 30).length;
  const coeur = ['Hyères', 'Toulon', 'La Seyne-sur-Mer', 'La Garde', 'La Valette-du-Var', 'Le Pradet', 'Carqueiranne', 'La Crau', 'Six-Fours-les-Plages', 'Ollioules', 'Sanary-sur-Mer'];
  if (coeur.includes(dep.commune)) return '';
  return proches < 15 ? `Depuis ${depuisNom(dep.nom).replace(/^d(e |')/, '')}, l'agenda a encore peu de sorties à moins de 30\u00a0min\u00a0: la plupart sont entre Toulon et Hyères. Les plus proches de chez vous passent devant.` : '';
}

/** Libellés d'âge pour les précisions de « Sortir avec les enfants ». */
export const AGES_ESSAI = AGES;
export { jourNum, mois };

/** Les sorties gardées encore à venir, de la plus proche dans le temps à la plus lointaine (page Mes sorties). */
export function cartesGardees(m: Monde): Carte[] {
  const ids = new Set(m.etat.g);
  const jours = Array.from({ length: 31 }, (_, k) => ajouter(m.jour, k));
  const periode: Moment = { code: 'sem', onglet: '', jours, dates: '', question: '', titre: '', dans: '' };
  const score: Score = { p: 0, cle: 0, pourquoi: [], classe: '', bas: false, parCle: {} };
  return m.liste.filter(s => ids.has(s.id)).map(s => {
    const j = joursDans(s, jours);
    return { ...s, score, k: 0, dernier: '', raison: '', quand: quandEssai(s, j.length ? j : [s.debut], periode), garde: true, jourVu: j[0] ?? '' };
  }).sort((a, b) => (a.continu ? a.fin : a.jourVu || a.debut).localeCompare(b.continu ? b.fin : b.jourVu || b.debut));
}

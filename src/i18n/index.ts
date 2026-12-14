// Traductions. Le français fait foi ; une clé absente dans une langue retombe sur le français.
import fr from './fr.json';
import en from './en.json';
import de from './de.json';
import es from './es.json';
import it from './it.json';

export const LANGUES = ['fr', 'en', 'de', 'es', 'it'] as const;
export type Langue = (typeof LANGUES)[number];
export const NOMS_LANGUES: Record<Langue, string> = { fr: 'Français', en: 'English', de: 'Deutsch', es: 'Español', it: 'Italiano' };
export const RELUES: Langue[] = ['fr', 'en'];

// Clés ajoutées par lot de travail (src/i18n/lots/<lot>.<langue>.json) : fusionnées par-dessus le dictionnaire de base.
// Sous Vite (le site), import.meta.glob les embarque ; sous tsx (mail de la semaine, collecte), on lit le dossier.
import fs from 'node:fs';
function lireDossier(): Record<string, Record<string, string>> {
  const dossier = new URL('./lots/', import.meta.url);
  const r: Record<string, Record<string, string>> = {};
  for (const f of fs.readdirSync(dossier).filter(f => f.endsWith('.json'))) r['./lots/' + f] = JSON.parse(fs.readFileSync(new URL(f, dossier), 'utf8'));
  return r;
}
function lireLots(): Record<string, Record<string, string>> {
  // Vite remplace cet appel littéral par les fichiers embarqués ; sous tsx il n'existe pas et lève une erreur.
  try { return import.meta.glob('./lots/*.json', { eager: true, import: 'default' }) as Record<string, Record<string, string>>; }
  catch { return lireDossier(); }
}
const lots = lireLots();
const dicos: Record<Langue, Record<string, string>> = { fr: { ...fr }, en: { ...en }, de: { ...de }, es: { ...es }, it: { ...it } } as any;
// Les corrections d'affichage (lots/affichage.*.json) passent en dernier : elles l'emportent sur les autres lots.
// Puis les corrections des tests à l'aveugle (lots/aveugles.*.json, 01/12/2026), qui l'emportent sur tout.
// Passe 8 (02/12/2026, lots/passe8.*.json), puis le panel UX (lots/ux.*.json) en tout dernier.
const rang = (x: string) => x.includes('/reste.') ? 5 : x.includes('/ux.') ? 4 : x.includes('/passe8.') ? 3 : x.includes('/aveugles.') ? 2 : x.includes('/affichage.') ? 1 : 0;
const ordre = Object.entries(lots).sort(([a], [b]) => rang(a) - rang(b));
for (const [chemin, cles] of ordre) {
  const l = chemin.match(/\.(fr|en|de|es|it)\.json$/)?.[1] as Langue | undefined;
  if (l) Object.assign(dicos[l], cles);
}

// Typographie française (A26) : espace fine insécable avant « ; : ? ! » et dans les guillemets, insécable entre un nombre et « h »,
// pour qu'aucun signe ne commence une ligne ni qu'un guillemet reste seul en fin de ligne.
const FINE = String.fromCharCode(0x202f), INSEC = String.fromCharCode(0xa0);
export function typoFr(s: string) {
  return s.replace(/ ([:;?!»])/g, FINE + '$1').replace(/« /g, '«' + FINE).replace(/(\d) h\b/g, '$1' + INSEC + 'h');
}
/** Même correction sur un fragment HTML : seulement dans le texte, jamais dans les balises. */
export function typoFrHtml(html: string) {
  return html.replace(/>([^<]+)</g, (_, x) => '>' + typoFr(x) + '<');
}

export function traduire(l: Langue) {
  return (cle: string, vars: Record<string, string | number> = {}) => {
    // D21 (tests C1, 14/12/2026) : « Ton agenda est prêt : 1 événements pour toi ». Avec n = 1, la forme au singulier
    // (clé suivie de « _un ») est prise quand elle existe.
    const un = vars.n === 1 || vars.n === '1' ? (dicos[l]?.[cle + '_un'] ?? (dicos[l]?.[cle] ? undefined : dicos.fr[cle + '_un'])) : undefined;
    let s = un ?? dicos[l]?.[cle] ?? dicos.fr[cle] ?? cle;
    if (l === 'fr') s = typoFr(s);
    for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
    return s;
  };
}

export function langueDepuis(req: Request, cookie?: string, profil?: string): Langue {
  const ok = (x?: string | null) => (x && (LANGUES as readonly string[]).includes(x) ? (x as Langue) : null);
  const param = new URL(req.url).searchParams.get('lang');
  if (ok(param)) return param as Langue;
  if (ok(profil)) return profil as Langue;
  if (ok(cookie)) return cookie as Langue;
  const accept = req.headers.get('accept-language') ?? '';
  for (const part of accept.split(',')) {
    const code = part.trim().slice(0, 2).toLowerCase();
    if (ok(code)) return code as Langue;
  }
  return 'fr';
}

// A47 : l'anglais du site est britannique (« Thursday 3 December », jamais « Thursday, December 3 »).
const LOCALES: Partial<Record<Langue, string>> = { en: 'en-GB' };
export const locale = (l: Langue) => LOCALES[l] ?? l;
const majuscule = (l: Langue, s: string) => s.charAt(0).toLocaleUpperCase(locale(l)) + s.slice(1);

/** Date lisible dans la langue choisie. */
export function dateLongue(l: Langue, iso: string) {
  const d = new Date(iso + 'T12:00:00');
  const autreAnnee = iso.slice(0, 4) !== new Date().toISOString().slice(0, 4);
  return new Intl.DateTimeFormat(locale(l), { weekday: 'long', day: 'numeric', month: 'long', ...(autreAnnee ? { year: 'numeric' } : {}) }).format(d);
}
export function jourMois(l: Langue, iso: string) {
  const d = new Date(iso + 'T12:00:00');
  return {
    jour: String(d.getDate()).padStart(2, '0'),
    mois: new Intl.DateTimeFormat(locale(l), { month: 'short' }).format(d).replace('.', ''),
  };
}
/** « 14 h », « 14 h 30 » en français ; « 14:30 » ailleurs (règle du mail de la semaine, reprise par la fiche au téléphone). */
export function heureCourte(l: Langue, h?: string | null) {
  const m = (h ?? '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '';
  if (l !== 'fr') return `${m[1].padStart(2, '0')}:${m[2]}`;
  return `${Number(m[1])} h${m[2] === '00' ? '' : ' ' + m[2]}`;
}
/** Plage horaire : « 18 h à 19 h 15 » en français, « 18:00–19:15 » ailleurs ; l'heure seule si la fin manque ou vaut le début. */
export function plageHoraire(l: Langue, debut?: string | null, fin?: string | null) {
  const d = heureCourte(l, debut), f = heureCourte(l, fin);
  if (!d) return '';
  if (!f || f === d) return d;
  return l === 'fr' ? `${d} à ${f}` : `${d}–${f}`;
}
/** « Lun. 14 déc. », « Mon 14 Dec » ; l'année si elle n'est pas celle d'aujourd'hui ; minuscule initiale si la date suit un libellé. */
export function jourCourt(l: Langue, iso: string, avecAnnee: boolean, capitale = true) {
  let s = '';
  try { s = new Intl.DateTimeFormat(locale(l), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC', ...(avecAnnee ? { year: 'numeric' } : {}) }).format(new Date(iso + 'T12:00:00Z')); }
  catch { return iso; }
  // La ponctuation est celle de chaque langue, donnée par Intl (« Mo., 14. Dez. » en allemand).
  // En français, le premier du mois s'écrit « 1er » (« lun. 1er mars »).
  if (l === 'fr') s = s.replace(/(^|\s)1(?=\s)/, (_, a) => a + '1er');
  return capitale ? majuscule(l, s) : s;
}
/** Titre d'un mois (« Décembre 2026 », « Diciembre de 2026 »), avec sa majuscule dans toutes les langues (A47). */
export function nomMois(l: Langue, mois: string) {
  return majuscule(l, new Intl.DateTimeFormat(locale(l), { month: 'long', year: 'numeric' }).format(new Date(mois + '-15T12:00:00')));
}
/** Mois abrégé (« nov. », « janv. »), pour les liens de mois voisin sur téléphone (A19). */
export function moisCourt(l: Langue, mois: string) {
  return new Intl.DateTimeFormat(locale(l), { month: 'short' }).format(new Date(mois + '-15T12:00:00'));
}

/** Nom d'une discipline (écrit en français dans la base) dans la langue affichée ; le français si la traduction manque. */
export function nomDiscipline(t: (cle: string) => string, d: string) {
  const cle = 'discipline.' + d.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  const r = t(cle);
  return r === cle ? d : r;
}

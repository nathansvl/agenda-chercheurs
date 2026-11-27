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
for (const [chemin, cles] of Object.entries(lots)) {
  const l = chemin.match(/\.(fr|en|de|es|it)\.json$/)?.[1] as Langue | undefined;
  if (l) Object.assign(dicos[l], cles);
}

export function traduire(l: Langue) {
  return (cle: string, vars: Record<string, string | number> = {}) => {
    let s = dicos[l]?.[cle] ?? dicos.fr[cle] ?? cle;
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

/** Date lisible dans la langue choisie. */
export function dateLongue(l: Langue, iso: string) {
  const d = new Date(iso + 'T12:00:00');
  const autreAnnee = iso.slice(0, 4) !== new Date().toISOString().slice(0, 4);
  return new Intl.DateTimeFormat(l, { weekday: 'long', day: 'numeric', month: 'long', ...(autreAnnee ? { year: 'numeric' } : {}) }).format(d);
}
export function jourMois(l: Langue, iso: string) {
  const d = new Date(iso + 'T12:00:00');
  return {
    jour: String(d.getDate()).padStart(2, '0'),
    mois: new Intl.DateTimeFormat(l, { month: 'short' }).format(d).replace('.', ''),
  };
}

/** Nom d'une discipline (écrit en français dans la base) dans la langue affichée ; le français si la traduction manque. */
export function nomDiscipline(t: (cle: string) => string, d: string) {
  const cle = 'discipline.' + d.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  const r = t(cle);
  return r === cle ? d : r;
}

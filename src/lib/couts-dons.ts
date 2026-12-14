// Coûts et dons du mois pour la page Qui est derrière (14/12/2026). Le fichier instantane/couts-dons.json est calculé une
// fois par jour par collecte/couts-dons.mjs (tâche instantane.yml), téléchargé avant le build et embarqué ici par Vite :
// aucune lecture de Stripe ni de Neon à la visite. Sans fichier, ou s'il a plus de 3 jours, la page dit la phrase sans
// chiffre ; un chiffre inconnu (null) n'est jamais remplacé par 0.
import type { Langue } from '../i18n';

export interface MoisCouts { mois: string; complet: boolean; couts_eur: number | null; dons_eur: number | null }
export interface CoutsDons { genere_le: string; mois: MoisCouts[] }

// Vite remplace cet appel littéral par le fichier embarqué (vide s'il manque) ; sous tsx (tests), il lève une erreur.
function lire(): Record<string, CoutsDons> {
  try { return import.meta.glob('/instantane/couts-dons.json', { eager: true, import: 'default' }) as Record<string, CoutsDons>; }
  catch { return {}; }
}
export const COUTS_DONS: CoutsDons | null = Object.values(lire())[0] ?? null;

// Le mois précédent n'est montré qu'à partir du premier mois entier du compte Stripe Aux aguets (ouvert le 07/12/2026 ;
// avant, les dons passaient par un autre compte, non compté ici) : sinon « 0 € de dons » serait trompeur.
export const PREMIER_MOIS_COMPLET = '2027-01';
const FRAIS_MAX_MS = 3 * 86400_000;

const moisParis = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit' }).format(d).slice(0, 7);
const moisAvant = (m: string) => { const [a, n] = m.split('-').map(Number); return n === 1 ? `${a - 1}-12` : `${a}-${String(n - 1).padStart(2, '0')}`; };

/** Mois à afficher : le mois en cours, puis le précédent s'il est complet et compté en entier. Vide si rien de sûr. */
export function moisAAfficher(d: CoutsDons | null, maintenant = new Date()): MoisCouts[] {
  if (!d || !Array.isArray(d.mois) || !(maintenant.getTime() - Date.parse(d.genere_le) <= FRAIS_MAX_MS)) return [];
  const ok = (m: MoisCouts | undefined) => m && typeof m.couts_eur === 'number' && typeof m.dons_eur === 'number';
  const courant = moisParis(maintenant), avant = moisAvant(courant);
  const r: MoisCouts[] = [];
  const c = d.mois.find(m => m.mois === courant);
  if (ok(c)) r.push({ ...c!, complet: false });
  const p = d.mois.find(m => m.mois === avant);
  if (ok(p) && avant >= PREMIER_MOIS_COMPLET) r.push({ ...p!, complet: true });
  return r;
}

const LOCALES: Record<Langue, string> = { fr: 'fr-FR', en: 'en-GB', de: 'de-DE', es: 'es-ES', it: 'it-IT' };
export const euros = (n: number, l: Langue) => new Intl.NumberFormat(LOCALES[l], { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(n);
export const nomMois = (m: string, l: Langue) => { const [a, n] = m.split('-').map(Number); return new Intl.DateTimeFormat(LOCALES[l], { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(a, n - 1, 15))); };

const echapper = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

type T = (cle: string, vars?: Record<string, string | number>) => string;
/** Phrases des chiffres, en texte (page et mail de la semaine) ; chaîne vide si aucun chiffre sûr. */
export function ligneCoutsDons(t: T, l: Langue, d: CoutsDons | null = COUTS_DONS, maintenant = new Date()): string {
  return moisAAfficher(d, maintenant).map(m => t(m.complet ? 'couts.mois_complet' : 'couts.mois_en_cours', { mois: nomMois(m.mois, l), couts: euros(m.couts_eur!, l), dons: euros(m.dons_eur!, l) })).join(' ');
}

/** Paragraphe HTML de la rubrique, dans la langue de la page. */
export function paragrapheCoutsDons(t: T, l: Langue, d = COUTS_DONS, maintenant = new Date()): string {
  const ligne = ligneCoutsDons(t, l, d, maintenant);
  const lien = `<a href="/soutenir">${echapper(t('soutenir.bouton'))}</a>`;
  if (!ligne) return `<p>${echapper(t('couts.sans_chiffres'))} ${lien}</p>`;
  return `<p>${echapper(ligne)} ${echapper(t('couts.maj'))} ${lien}</p>`;
}

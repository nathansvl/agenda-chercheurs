import type pg from 'pg';
import { normaliser, nombresPourTermes } from './tri';

/** Le domaine peut en compter plusieurs (pastilles), rangés en une ligne séparée par « ; ». */
export const disciplinesDe = (s: string) => String(s || '').split(/\s*;\s*|\n/).map(x => x.trim()).filter(Boolean);

const LOIN_SHS = ['agronom', 'chimie', 'physique', 'mathemat', 'informatique', 'medecine', 'pharmac', 'genetique', 'ingenieur', 'biologie vegetale',
  'phytotechn', 'zootechn', 'agricult', 'sciences du sol', 'pedologie', 'materiaux', 'electronique', 'mecanique'];
export type PontPropose = { id: number; mot_source: string; discipline: string; equivalent: string; garde: boolean };

/** Ponts connus pour les sujets de la personne, avec ce qu'elle a déjà coché. */
export async function pontsProposes(c: pg.PoolClient, userId: string, mots: string[], discipline = ''): Promise<PontPropose[]> {
  if (!mots.length) return [];
  const cles = mots.map(normaliser);
  // R41 (30/11/2026) : seuls les ponts des sujets de la personne sont lus (clé app.cle_sujet indexée, migration 029),
  // au lieu de toute la table de tous les comptes. Le filtre exact ci-dessous reste la règle.
  const r = await c.query(`select p.id, p.mot_source, p.discipline, p.equivalent, coalesce(g.garde, false) garde
    from ponts p left join ponts_gardes g on g.pont_id = p.id and g.user_id = $1
    where app.cle_sujet(p.mot_source) = any($2::text[])
    order by p.mot_source, p.discipline, p.equivalent`, [userId, [...new Set(cles)]]);
  const d = disciplinesDe(discipline).map(normaliser);
  // P4-08 (passe 4, 02/12/2026) : « associations de cultures » (agronomie) proposé à un historien des relations
  // interspécifiques. Un pont vers une science de la nature, de l'ingénieur ou de la santé n'est proposé qu'à qui déclare
  // lui-même une discipline de ce côté (sinon le mot ne désigne pas la même chose).
  const loinSHS = (x: string) => LOIN_SHS.some(m => x.includes(m));
  const siensLoin = d.some(loinSHS);
  // Jamais vers sa propre discipline ni vers un de ses sujets ; ordre stable (les cases ne bougent pas après l'enregistrement).
  // P5-21 (passe 5) : « droit animalier (droit) » proposé comme équivalent « dans une autre discipline » à un doctorant en
  // droit public qui suit « droit animal ». Une discipline qui est la tête de la sienne (« droit » pour « droit public ») ou
  // l'inverse compte comme la sienne, et un équivalent qui n'est qu'une variante d'un de ses sujets est écarté.
  const memeChamp = (x: string) => d.some(y => y === x || y.startsWith(x + ' ') || x.startsWith(y + ' '));
  const variante = (x: string) => cles.some(k => k === x || x.startsWith(k) || k.startsWith(x));
  return r.rows.filter(p => cles.includes(normaliser(p.mot_source)) && !memeChamp(normaliser(p.discipline)) && !variante(normaliser(p.equivalent))
    && (siensLoin || !loinSHS(normaliser(p.discipline))));
}

export type PontEcran = PontPropose & { n: number };
/** Passe 3 (P3-09, 01/12/2026) : l'écran des ponts alignait 40 à 80 cases, avec des doublons (« géographies animales »
 *  quatre fois, « Animal studies » et « animal studies ») et des ponts qui ne menaient à rien. Désormais : un seul exemplaire
 *  de chaque équivalent (sans tenir compte des majuscules ni des accents), seulement ceux qui mènent à au moins un
 *  événement, les 12 plus fournis (plus ceux déjà cochés), regroupés par sujet de départ, avec leur nombre d'événements.
 *  L'enregistrement (api/ponts) reste fondé sur la liste complète : rien de ce qui n'est pas montré n'est modifié. */
export async function pontsEcran(c: pg.PoolClient, userId: string, mots: string[], discipline = '', max = 12): Promise<PontEcran[]> {
  const tous = await pontsProposes(c, userId, mots, discipline);
  if (!tous.length) return [];
  const uniques = new Map<string, PontPropose>();
  for (const p of tous) {
    const k = normaliser(p.equivalent);
    const deja = uniques.get(k);
    if (!deja || (p.garde && !deja.garde)) uniques.set(k, p);
  }
  const nombres = await nombresPourTermes(c, [...uniques.values()].map(p => p.equivalent));
  const liste = [...uniques.values()].map(p => ({ ...p, n: nombres.get(p.equivalent) ?? 0 }));
  const gardes = liste.filter(p => p.garde);
  const autres = liste.filter(p => !p.garde && p.n > 0).sort((a, b) => b.n - a.n || a.equivalent.localeCompare(b.equivalent));
  const choisis = [...gardes, ...autres].slice(0, Math.max(max, gardes.length));
  // Regroupés par sujet de départ, les groupes les plus fournis d'abord ; ordre stable à l'intérieur.
  const total = new Map<string, number>();
  for (const p of choisis) total.set(p.mot_source, (total.get(p.mot_source) ?? 0) + p.n);
  return choisis.sort((a, b) => (total.get(b.mot_source)! - total.get(a.mot_source)!) || a.mot_source.localeCompare(b.mot_source) || b.n - a.n);
}

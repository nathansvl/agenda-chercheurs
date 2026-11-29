import type pg from 'pg';
import { normaliser } from './tri';

/** Le domaine peut en compter plusieurs (pastilles), rangés en une ligne séparée par « ; ». */
export const disciplinesDe = (s: string) => String(s || '').split(/\s*;\s*|\n/).map(x => x.trim()).filter(Boolean);

export type PontPropose = { id: number; mot_source: string; discipline: string; equivalent: string; garde: boolean };

/** Ponts connus pour les sujets de la personne, avec ce qu'elle a déjà coché. */
export async function pontsProposes(c: pg.PoolClient, userId: string, mots: string[], discipline = ''): Promise<PontPropose[]> {
  if (!mots.length) return [];
  const cles = mots.map(normaliser);
  const r = await c.query(`select p.id, p.mot_source, p.discipline, p.equivalent, coalesce(g.garde, false) garde
    from ponts p left join ponts_gardes g on g.pont_id = p.id and g.user_id = $1 order by p.mot_source, p.discipline, p.equivalent`, [userId]);
  const d = disciplinesDe(discipline).map(normaliser);
  // Jamais vers sa propre discipline ni vers un de ses sujets ; ordre stable (les cases ne bougent pas après l'enregistrement).
  return r.rows.filter(p => cles.includes(normaliser(p.mot_source)) && !d.includes(normaliser(p.discipline)) && !cles.includes(normaliser(p.equivalent)));
}

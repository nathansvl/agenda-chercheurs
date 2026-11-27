import type pg from 'pg';
import { normaliser } from './tri';

export type PontPropose = { id: number; mot_source: string; discipline: string; equivalent: string; garde: boolean };

/** Ponts connus pour les sujets de la personne, avec ce qu'elle a déjà coché. */
export async function pontsProposes(c: pg.PoolClient, userId: string, mots: string[]): Promise<PontPropose[]> {
  if (!mots.length) return [];
  const cles = mots.map(normaliser);
  const r = await c.query(`select p.id, p.mot_source, p.discipline, p.equivalent, coalesce(g.garde, false) garde
    from ponts p left join ponts_gardes g on g.pont_id = p.id and g.user_id = $1 order by p.mot_source, p.gardes desc, p.equivalent`, [userId]);
  return r.rows.filter(p => cles.includes(normaliser(p.mot_source)));
}

import type pg from 'pg';
import { commeUtilisateur } from './db';
import { chercherLieu } from './lieux';
import { etiqueterSujets } from './ia';
import { normaliser } from './tri';
import { LANGUES } from '../i18n';

export const TYPES = ['colloque', 'seminaire', 'appel', 'soutenance', 'conference', 'rencontre', 'exposition', 'projection',
  'festival', 'ecole', 'atelier', 'financement', 'audience', 'visite', 'spectacle'] as const;
export const TEMPS = [30, 60, 90, 120, 180, 240, 300, 420];

export type Profil = {
  user_id: string; langue: string; discipline: string; depart_libelle: string;
  depart_lat: number | null; depart_lon: number | null; transport: 'train' | 'voiture' | 'les_deux';
  temps_max_min: number; temps_exception_min: number; curiosite: number; types: string[]; onboarding_fini: boolean; recevoir_mail: boolean; jour_mail: number; format: 'les_deux' | 'sur_place' | 'visio';
  mots: string[]; eviter: string[]; suivies: string[]; evitees: string[];
};

export async function lireProfil(c: pg.PoolClient, userId: string): Promise<Profil | null> {
  const p = await c.query('select * from profils where user_id = $1', [userId]);
  if (!p.rowCount) return null;
  const m = await c.query('select mot, liste from mots_cles where user_id = $1 order by cree_le', [userId]);
  const n = await c.query('select nom, sens from personnes where user_id = $1 order by cree_le', [userId]);
  return {
    ...p.rows[0],
    mots: m.rows.filter(r => r.liste === 'privilegier').map(r => r.mot),
    eviter: m.rows.filter(r => r.liste === 'eviter').map(r => r.mot),
    suivies: n.rows.filter(r => r.sens === 'suivre').map(r => r.nom),
    evitees: n.rows.filter(r => r.sens === 'eviter').map(r => r.nom),
  };
}

export const profilDe = (userId: string) => commeUtilisateur(userId, c => lireProfil(c, userId));

const lignes = (v: FormDataEntryValue | null, max = 60) =>
  [...new Set(String(v ?? '').split(/[\n,;]+/).map(s => s.trim().replace(/\s+/g, ' ')).filter(s => s.length >= 2 && s.length <= 80))].slice(0, max);

export type ResultatEnregistrement = { ok: true } | { ok: false; erreur: 'lieu' };

export async function enregistrerProfil(userId: string, f: FormData): Promise<ResultatEnregistrement> {
  const departTexte = String(f.get('depart') ?? '').trim().slice(0, 120);
  const actuel = await profilDe(userId);
  let lieu: { lat: number | null; lon: number | null; libelle: string } = {
    lat: actuel?.depart_lat ?? null, lon: actuel?.depart_lon ?? null, libelle: actuel?.depart_libelle ?? '',
  };
  if (departTexte && departTexte !== actuel?.depart_libelle) {
    const trouve = await chercherLieu(departTexte);
    if (!trouve) return { ok: false, erreur: 'lieu' };
    lieu = trouve;
  }
  const transport = ['train', 'voiture', 'les_deux'].includes(String(f.get('transport'))) ? String(f.get('transport')) : 'train';
  const entier = (k: string, d: number) => { const n = parseInt(String(f.get(k) ?? ''), 10); return TEMPS.includes(n) ? n : d; };
  const types = f.getAll('types').map(String).filter(t => (TYPES as readonly string[]).includes(t));
  const langue = (LANGUES as readonly string[]).includes(String(f.get('langue'))) ? String(f.get('langue')) : (actuel?.langue ?? 'fr');
  const curiosite = Math.max(0, Math.min(2, parseInt(String(f.get('curiosite') ?? '1'), 10) || 0));

  await commeUtilisateur(userId, async c => {
    await c.query(`
      insert into profils (user_id, langue, discipline, depart_libelle, depart_lat, depart_lon, transport, temps_max_min, temps_exception_min, curiosite, types, recevoir_mail, jour_mail, format, onboarding_fini, maj_le)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,true,now())
      on conflict (user_id) do update set langue=$2, discipline=$3, depart_libelle=$4, depart_lat=$5, depart_lon=$6, transport=$7,
        temps_max_min=$8, temps_exception_min=$9, curiosite=$10, types=$11, recevoir_mail=$12, jour_mail=$13, format=$14, onboarding_fini=true, maj_le=now()`,
      [userId, langue, String(f.get('discipline') ?? '').trim().slice(0, 120), lieu.libelle, lieu.lat, lieu.lon, transport,
        entier('temps_max', 120), entier('temps_exception', 300), curiosite, types.length ? types : [...TYPES], f.get('recevoir_mail') !== 'non', Math.min(7, Math.max(1, parseInt(String(f.get('jour_mail') ?? actuel?.jour_mail ?? 1), 10) || 1)),
        ['les_deux', 'sur_place', 'visio'].includes(String(f.get('format'))) ? String(f.get('format')) : (actuel?.format ?? 'les_deux')]);

    const remplacer = async (table: string, colonne: string, filtre: string, valeur: string, liste: string[]) => {
      await c.query(`delete from ${table} where user_id = $1 and ${filtre} = $2`, [userId, valeur]);
      for (const x of liste) await c.query(`insert into ${table} (user_id, ${colonne}, ${filtre}) values ($1,$2,$3) on conflict do nothing`, [userId, x, valeur]);
    };
    // Les sujets déjà traduits gardent leurs équivalents ; seuls les nouveaux partent chez Sonnet 5.5 (mots seuls, sans identité).
    const anciens = new Map((await c.query(`select mot, expansions from mots_cles where user_id = $1 and liste = 'privilegier'`, [userId])).rows.map(r => [r.mot, r.expansions]));
    await remplacer('mots_cles', 'mot', 'liste', 'privilegier', lignes(f.get('mots')));
    for (const [mot, exp] of anciens) if (exp?.length) await c.query(`update mots_cles set expansions = $3 where user_id = $1 and mot = $2 and liste = 'privilegier'`, [userId, mot, exp]);
    await remplacer('mots_cles', 'mot', 'liste', 'eviter', lignes(f.get('eviter')));
    await remplacer('personnes', 'nom', 'sens', 'suivre', lignes(f.get('suivies'), 40));
    await remplacer('personnes', 'nom', 'sens', 'eviter', lignes(f.get('evitees'), 40));
  });
  await etiqueterNouveauxSujets(userId);
  return { ok: true };
}

/** Traduit les sujets sans équivalents (synonymes, traductions) et ajoute leurs ponts. Une panne du modèle ne bloque pas l'enregistrement. */
export async function etiqueterNouveauxSujets(userId: string) {
  try {
    const { sujets, discipline } = await commeUtilisateur(userId, async c => ({
      sujets: (await c.query(`select mot from mots_cles where user_id = $1 and liste = 'privilegier' and cardinality(expansions) = 0`, [userId])).rows.map(r => r.mot as string),
      discipline: (await c.query('select discipline from profils where user_id = $1', [userId])).rows[0]?.discipline ?? '',
    }));
    if (!sujets.length) return;
    const resultats = await etiqueterSujets(sujets, discipline);
    const discNorm = normaliser(discipline);
    await commeUtilisateur(userId, async c => {
      for (const r of resultats) {
        if (!sujets.includes(r.sujet)) continue;
        const exp = [...new Set(r.expansions.map(x => x.trim()).filter(x => x.length > 1 && x.length < 80))].slice(0, 20);
        await c.query(`update mots_cles set expansions = $3 where user_id = $1 and mot = $2 and liste = 'privilegier'`, [userId, r.sujet, exp.length ? exp : [r.sujet]]);
        for (const p of r.ponts) {
          if (!p.discipline || !p.equivalent || normaliser(p.discipline) === discNorm || sujets.some(s => normaliser(s) === normaliser(p.equivalent))) continue;
          await c.query(`insert into ponts (mot_source, discipline, equivalent) values ($1,$2,$3) on conflict do nothing`, [r.sujet, p.discipline.trim().toLowerCase(), p.equivalent.trim()]);
        }
      }
    });
  } catch (e) { console.error('étiquetage des sujets :', (e as Error).message); }
}

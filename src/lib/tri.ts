// Tri des événements pour une personne : explicable (F6), sans IA au moment de l'affichage.
import type pg from 'pg';
import type { Profil } from './profil';
import { distanceKm, tempsEstime, cercle } from './lieux';

export type Raison = { genre: 'mot' | 'personne' | 'pont'; libelle: string; source?: string; discipline?: string };
export type Evenement = {
  id: string; titre: string; type: string; date_debut: string; heure_debut: string; heure_fin: string; date_fin: string | null;
  date_limite: string | null; lieu: string; ville: string; pays: string; lat: number | null; lon: number | null; en_ligne: boolean;
  intervenants: string; resume: string; themes: string[]; disciplines: string[]; acces: string; lien: string; verifie_le: string | null;
};
export type Trie = Evenement & { score: number; raisons: Raison[]; minutes: number | null; zone: 'proche' | 'ailleurs' | 'loin'; cercle: string; avis: string | null };

export const normaliser = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const contient = (texte: string, mot: string) => {
  const m = normaliser(mot);
  return m.length > 1 && (' ' + texte + ' ').includes(' ' + m + ' ');
};

function levenshtein(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
/** Un nom suivi apparaît-il parmi les intervenants ? Tolère une faute par mot de plus de 4 lettres. */
export function nomPresent(intervenants: string, nom: string) {
  const mots = normaliser(intervenants).split(' ');
  const cherche = normaliser(nom).split(' ').filter(x => x.length > 1);
  if (!cherche.length) return false;
  return cherche.every(c => mots.some(m => m === c || (c.length > 4 && levenshtein(m, c) <= 1)));
}

export async function trier(c: pg.PoolClient, p: Profil, opts: { depuis?: string; jusqua?: string } = {}) {
  const depuis = opts.depuis ?? new Date().toISOString().slice(0, 10);
  const ev = (await c.query(`select id, titre, type, to_char(date_debut,'YYYY-MM-DD') date_debut, heure_debut, heure_fin, to_char(date_fin,'YYYY-MM-DD') date_fin,
      to_char(date_limite,'YYYY-MM-DD') date_limite, lieu, ville, pays, lat, lon, en_ligne, intervenants, resume, themes, disciplines, acces, lien, to_char(verifie_le,'YYYY-MM-DD') verifie_le
    from evenements where not masque and (coalesce(date_fin, date_debut) >= $1 or (date_limite is not null and date_limite >= $1))
      and ($2::date is null or date_debut <= $2::date) order by date_debut, heure_debut`, [depuis, opts.jusqua ?? null])).rows as Evenement[];
  const avis = new Map((await c.query('select evenement_id, valeur from avis where user_id = $1', [p.user_id])).rows.map(r => [r.evenement_id, r.valeur]));
  const ponts = (await c.query(`select p.mot_source, p.discipline, p.equivalent from ponts_gardes g join ponts p on p.id = g.pont_id where g.user_id = $1 and g.garde`, [p.user_id])).rows;

  const depart = p.depart_lat != null && p.depart_lon != null ? { lat: p.depart_lat, lon: p.depart_lon } : null;
  const resultat: Trie[] = [];

  for (const e of ev) {
    const typeVu = e.en_ligne ? 'en_ligne' : e.type;
    if (!p.types.includes(typeVu) && !(e.en_ligne && p.types.includes(e.type))) continue;
    const titre = normaliser(e.titre), corps = normaliser(`${e.resume} ${e.themes.join(' ')} ${e.lieu}`), qui = e.intervenants;
    const tout = `${titre} ${corps} ${normaliser(qui)}`;
    if (p.eviter.some(m => contient(tout, m))) continue;
    if (p.evitees.some(n => nomPresent(qui, n))) continue;

    const raisons: Raison[] = [];
    let score = 0;
    for (const n of p.suivies) if (nomPresent(qui, n)) { raisons.push({ genre: 'personne', libelle: n }); score += 10; }
    for (const m of p.mots) {
      if (contient(titre, m)) { raisons.push({ genre: 'mot', libelle: m }); score += 4; }
      else if (contient(corps, m)) { raisons.push({ genre: 'mot', libelle: m }); score += 2; }
    }
    let parPont = false;
    if (!raisons.length && p.curiosite > 0) {
      for (const pt of ponts) if (contient(tout, pt.equivalent)) {
        raisons.push({ genre: 'pont', libelle: pt.equivalent, source: pt.mot_source, discipline: pt.discipline }); score += 2; parPont = true; break;
      }
    }
    if (!raisons.length) continue;

    let minutes: number | null = null;
    if (!e.en_ligne && depart && e.lat != null && e.lon != null) minutes = tempsEstime(distanceKm(depart, { lat: e.lat, lon: e.lon }), p.transport);
    const personne = raisons.some(r => r.genre === 'personne');
    let zone: Trie['zone'];
    if (e.en_ligne || minutes == null || minutes <= p.temps_max_min) zone = parPont ? 'ailleurs' : 'proche';
    else if (minutes <= p.temps_exception_min && (score >= 6 || personne)) zone = parPont ? 'ailleurs' : 'proche';
    else if (score >= 6 || personne) zone = 'loin';
    else continue;

    resultat.push({ ...e, score, raisons, minutes, zone, cercle: cercle(e.pays), avis: avis.get(e.id) ?? null });
  }
  const ailleursMax = p.curiosite === 2 ? 12 : 4;
  const ailleurs = resultat.filter(r => r.zone === 'ailleurs').sort((a, b) => b.score - a.score).slice(0, ailleursMax).map(r => r.id);
  return resultat.filter(r => r.zone !== 'ailleurs' || ailleurs.includes(r.id));
}

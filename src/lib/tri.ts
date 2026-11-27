// Tri des événements pour une personne : explicable (F6), sans appel à un modèle au moment de l'affichage.
// Les sujets sont comparés avec leurs équivalents (synonymes, traductions) posés par Sonnet 5.5 à l'enregistrement,
// et aux étiquettes des événements posées à la collecte. La raison affichée est toujours le mot de la personne.
import type pg from 'pg';
import type { Profil } from './profil';
import { distanceKm, tempsEstime, cercle, fourchette } from './lieux';

export type Raison = { genre: 'mot' | 'personne' | 'pont'; libelle: string; source?: string; discipline?: string; terme?: string; ou?: 'titre' | 'resume' | 'mots_cles' };
export type Evenement = {
  id: string; titre: string; type: string; date_debut: string; heure_debut: string; heure_fin: string; date_fin: string | null;
  date_limite: string | null; lieu: string; ville: string; pays: string; lat: number | null; lon: number | null; en_ligne: boolean;
  intervenants: string; resume: string; themes: string[]; disciplines: string[]; acces: string; lien: string; verifie_le: string | null;
  etiquettes: string[]; seances: string[]; prix: string; gratuit: boolean | null; jauge: string; visio: boolean | null;
};
export type Zone = 'proche' | 'ailleurs' | 'loin' | 'sans_lieu';
export type Trie = Evenement & { score: number; raisons: Raison[]; minutes: number | null; minutesMax: number | null; zone: Zone; exceptionnel: boolean; cercle: string; avis: string | null; prochaine: string };

export const normaliser = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[’']/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const dans = (texte: string, terme: string) => terme.length > 1 && (' ' + texte + ' ').includes(' ' + terme + ' ');

function levenshtein(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const proche = (m: string, c: string) => m === c || (c.length > 4 && levenshtein(m, c) <= 1) || (c.length > 7 && levenshtein(m, c) <= 2);

/** Un nom suivi (prénom et nom) apparaît-il parmi les intervenants ? Le nom de famille doit y être, le prénom aussi
 *  (ou son initiale). Tolère une faute de frappe. Un nom d'un seul mot ne suffit jamais. */
export function nomPresent(intervenants: string, nom: string) {
  const cherche = normaliser(nom).split(' ').filter(x => x.length > 1);
  if (cherche.length < 2) return false;
  const mots = normaliser(intervenants).split(' ');
  const famille = cherche[cherche.length - 1], prenoms = cherche.slice(0, -1);
  for (let i = 0; i < mots.length; i++) {
    if (!proche(mots[i], famille)) continue;
    const avant = mots.slice(Math.max(0, i - 3), i);
    if (prenoms.every(p => avant.some(m => proche(m, p) || (m.length === 1 && m === p[0])))) return true;
  }
  return false;
}
export const nomTropVague = (nom: string) => normaliser(nom).split(' ').filter(x => x.length > 1).length < 2;

const aujourdhui = () => new Date().toISOString().slice(0, 10);

export async function chargerEvenements(c: pg.PoolClient, depuis = aujourdhui()) {
  return (await c.query(`select id, titre, type, to_char(date_debut,'YYYY-MM-DD') date_debut, heure_debut, heure_fin, to_char(date_fin,'YYYY-MM-DD') date_fin,
      to_char(date_limite,'YYYY-MM-DD') date_limite, lieu, ville, pays, lat, lon, en_ligne, intervenants, resume, themes, disciplines, acces, lien,
      to_char(verifie_le,'YYYY-MM-DD') verifie_le, etiquettes, prix, gratuit, jauge, visio, array(select to_char(s,'YYYY-MM-DD') from unnest(seances) s order by s) seances
    from evenements where not masque and (coalesce(date_fin, date_debut) >= $1 or (date_limite is not null and date_limite >= $1))
    order by date_debut, heure_debut`, [depuis])).rows as Evenement[];
}

type Sujet = { mot: string; termes: string[] };
export async function sujetsDe(c: pg.PoolClient, userId: string): Promise<Sujet[]> {
  const r = await c.query(`select mot, expansions from mots_cles where user_id = $1 and liste = 'privilegier'`, [userId]);
  return r.rows.map(x => ({ mot: x.mot, termes: [...new Set([x.mot, ...x.expansions].map(normaliser).filter(t => t.length > 1))] }));
}

/** Un sujet correspond s'il figure (lui ou un équivalent strict : synonyme, traduction) dans le TEXTE VISIBLE de l'événement :
 *  titre, résumé ou mots-clés donnés par la source. Les étiquettes de l'IA ne suffisent jamais à affirmer « Pour toi ».
 *  Renvoie le terme trouvé et l'endroit, pour l'afficher. */
function correspond(s: Sujet, titre: string, resume: string, motsCles: string) {
  // L'expression doit être entière : « grande guerre » ne correspond pas à « grande guerre coloniale ».
  const entier = (texte: string, t: string) => {
    if (!dans(texte, t)) return false;
    const apres = (' ' + texte + ' ').split(' ' + t + ' ').slice(1).map(x => x.split(' ')[0]);
    return apres.some(m => !QUALIFIANTS.has(m));
  };
  for (const [ou, texte] of [['titre', titre], ['resume', resume], ['mots_cles', motsCles]] as const) {
    const t = s.termes.find(t => entier(texte, t));
    if (t) return { ou, terme: t };
  }
  return null;
}
// Mots qui, collés après une expression, en changent le sens (« guerre coloniale », « territoires saints »).
const QUALIFIANTS = new Set(['coloniale', 'coloniales', 'colonial', 'saint', 'saints', 'sainte', 'saintes', 'froide', 'civile', 'mondiale', 'sainte', 'numerique', 'virtuel', 'virtuelle']);

export type Format = 'les_deux' | 'sur_place' | 'visio';
export async function trier(c: pg.PoolClient, p: Profil, opts: { avecEcartes?: boolean; format?: Format; gratuit?: boolean } = {}) {
  const format: Format = opts.format ?? ((p as any).format as Format) ?? 'les_deux';
  const ev = await chargerEvenements(c);
  const avis = new Map((await c.query('select evenement_id, valeur from avis where user_id = $1', [p.user_id])).rows.map(r => [r.evenement_id, r.valeur]));
  const ponts = (await c.query(`select p.mot_source, p.discipline, p.equivalent from ponts_gardes g join ponts p on p.id = g.pont_id where g.user_id = $1 and g.garde`, [p.user_id])).rows;
  const sujets = await sujetsDe(c, p.user_id);
  const eviter = p.eviter.map(normaliser);
  const depart = p.depart_lat != null && p.depart_lon != null ? { lat: p.depart_lat, lon: p.depart_lon } : null;
  const ajd = aujourdhui();

  // Textes préparés une fois ; le lieu n'entre pas dans la correspondance des sujets.
  const prep = ev.map(e => ({ e, titre: normaliser(e.titre), resume: normaliser(e.resume), motsCles: normaliser(e.themes.join(' , ')) }));
  // Un sujet qui correspond à plus de 12 % des événements est trop général : il pèse moins et ne suffit pas seul.
  const general = new Map(sujets.map(s => [s.mot, prep.filter(x => correspond(s, x.titre, x.resume, x.motsCles)).length > Math.max(6, ev.length * 0.12)]));

  const resultat: Trie[] = [];
  for (const { e, titre, resume, motsCles } of prep) {
    if (!p.types.includes(e.type)) continue;
    // Format : en visio, seuls les événements qu'on peut suivre à distance ; sur place, pas ceux uniquement en ligne.
    const aDistance = e.en_ligne || e.visio === true;
    if (format === 'visio' && !aDistance) continue;
    if (format === 'sur_place' && e.en_ligne) continue;
    if (opts.gratuit && e.gratuit !== true) continue;
    const valeurAvis = avis.get(e.id) ?? null;
    if (valeurAvis === 'pas_pour_moi' && !opts.avecEcartes) continue;
    const tout = `${titre} ${resume} ${motsCles}`;
    if (eviter.some(m => dans(tout, m))) continue;
    if (p.evitees.some(n => nomPresent(e.intervenants, n))) continue;

    const raisons: Raison[] = [];
    let score = 0;
    for (const n of p.suivies) if (nomPresent(e.intervenants, n)) { raisons.push({ genre: 'personne', libelle: n }); score += 10; }
    for (const s of sujets) {
      const m = correspond(s, titre, resume, motsCles);
      if (!m) continue;
      raisons.push({ genre: 'mot', libelle: s.mot, terme: m.terme, ou: m.ou });
      score += (m.ou === 'titre' ? 4 : 2) * (general.get(s.mot) ? 0.4 : 1);
    }
    let parPont = false;
    if (score < 2 && p.curiosite > 0) {
      for (const pt of ponts) {
        const t = normaliser(pt.equivalent);
        if (dans(titre, t) || dans(resume, t) || dans(motsCles, t)) {
          raisons.splice(0, raisons.length, { genre: 'pont', libelle: pt.equivalent, source: pt.mot_source, discipline: pt.discipline });
          score = 2; parPont = true; break;
        }
      }
    }
    if (score < 2) continue;

    let minutes: number | null = null, minutesMax: number | null = null;
    if (!e.en_ligne && depart && e.lat != null && e.lon != null) {
      const km = distanceKm(depart, { lat: e.lat, lon: e.lon });
      minutes = tempsEstime(km, p.transport);
      minutesMax = fourchette(km, minutes)?.[1] ?? null;
    }
    const personne = raisons.some(r => r.genre === 'personne');
    const tresPertinent = score >= 6 || personne;
    let zone: Zone, exceptionnel = false;
    if (e.en_ligne || (format === 'visio' && e.visio === true)) zone = parPont ? 'ailleurs' : 'proche';
    else if (minutes == null) zone = 'sans_lieu';
    else if (minutes <= p.temps_max_min) zone = parPont ? 'ailleurs' : 'proche';
    else if (minutes <= p.temps_exception_min) { zone = tresPertinent ? 'proche' : 'loin'; exceptionnel = true; }
    else if (tresPertinent) zone = 'loin';
    else continue;

    const prochaine = e.seances.find(s => s >= ajd) ?? e.date_debut;
    resultat.push({ ...e, score, raisons, minutes, minutesMax, zone, exceptionnel, cercle: cercle(e.pays), avis: valeurAvis, prochaine });
  }
  const ailleursMax = p.curiosite === 2 ? 12 : p.curiosite === 1 ? 4 : 0;
  const ailleurs = new Set(resultat.filter(r => r.zone === 'ailleurs').sort((a, b) => b.score - a.score).slice(0, ailleursMax).map(r => r.id));
  return resultat.filter(r => r.zone !== 'ailleurs' || ailleurs.has(r.id)).sort((a, b) => a.prochaine.localeCompare(b.prochaine));
}

/** Nombre d'événements à venir que chaque sujet et chaque nom suivi trouvent (retour immédiat dans les réglages). */
export async function compteurs(c: pg.PoolClient, p: Profil) {
  const ev = await chargerEvenements(c);
  const sujets = await sujetsDe(c, p.user_id);
  const prep = ev.map(e => ({ e, titre: normaliser(e.titre), resume: normaliser(e.resume), motsCles: normaliser(e.themes.join(' , ')) }));
  return {
    sujets: Object.fromEntries(sujets.map(s => [s.mot, prep.filter(x => correspond(s, x.titre, x.resume, x.motsCles)).length])),
    noms: Object.fromEntries(p.suivies.map(n => [n, nomTropVague(n) ? -1 : ev.filter(e => nomPresent(e.intervenants, n)).length])),
    total: ev.length,
  };
}

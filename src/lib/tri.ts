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
  etiquettes: string[]; seances: string[]; prix: string; gratuit: boolean | null; jauge: string; visio: boolean | null; source: string;
};
/** Un appel à contributions pour une revue (pas de colloque derrière). */
export const estRevue = (e: Evenement) => (e.type === 'appel') && /(revue|journal|numéro|numero|dossier thématique|special issue|themed collection|varia|ouvrage collectif)/i.test(`${e.titre} ${e.resume}`);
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

/** Temps de train réels (table calculée sur les horaires SNCF) depuis le point de départ : gare la plus proche de chaque bout
 *  (à moins de 20 km), plus le trajet d'accès estimé (10 min + 2 min par km). Renvoie une fonction (lat, lon) -> minutes ou undefined. */
export async function tempsTrainDepuis(c: pg.PoolClient, depart: { lat: number; lon: number }) {
  const gares = (await c.query('select id, lat, lon from gares')).rows as { id: string; lat: number; lon: number }[];
  if (!gares.length) return null;
  const proches = (lat: number, lon: number) => gares.map(g => ({ g, km: distanceKm({ lat, lon }, g) })).filter(x => x.km < 20).sort((a, b) => a.km - b.km).slice(0, 3);
  const acces = (km: number) => (km < 1.5 ? 10 : 10 + km * 2);
  const departs = proches(depart.lat, depart.lon);
  if (!departs.length) return null;
  const table = new Map<string, number>();
  for (const d of departs) {
    for (const r of (await c.query('select a, minutes from temps_train where de = $1', [d.g.id])).rows) {
      const m = r.minutes + acces(d.km);
      if (m < (table.get(r.a) ?? Infinity)) table.set(r.a, m);
    }
    table.set(d.g.id, Math.min(table.get(d.g.id) ?? Infinity, acces(d.km)));
  }
  return (lat: number, lon: number) => {
    let mieux: number | undefined;
    for (const a of proches(lat, lon)) { const t = table.get(a.g.id); if (t != null) { const total = t + acces(a.km); if (mieux == null || total < mieux) mieux = total; } }
    return mieux == null ? undefined : Math.round(mieux / 5) * 5;
  };
}

export async function chargerEvenements(c: pg.PoolClient, depuis = aujourdhui()) {
  return (await c.query(`select id, titre, type, to_char(date_debut,'YYYY-MM-DD') date_debut, heure_debut, heure_fin, to_char(date_fin,'YYYY-MM-DD') date_fin,
      to_char(date_limite,'YYYY-MM-DD') date_limite, lieu, ville, pays, lat, lon, en_ligne, intervenants,
      -- Résumés de l'ancien agenda rédigés par un modèle : ni affichés ni utilisés pour le tri (règle des faits recopiés).
      case when source = 'ancien-agenda' then '' else resume end as resume, themes, disciplines, acces, lien,
      to_char(verifie_le,'YYYY-MM-DD') verifie_le, etiquettes, prix, gratuit, jauge, visio, source, array(select to_char(s,'YYYY-MM-DD') from unnest(seances) s order by s) seances
    from evenements where not masque and (coalesce(date_fin, date_debut) >= $1 or (date_limite is not null and date_limite >= $1))
    order by date_debut, heure_debut`, [depuis])).rows as Evenement[];
}

type Sujet = { mot: string; termes: string[]; affichage: Map<string, string> };
export async function sujetsDe(c: pg.PoolClient, userId: string): Promise<Sujet[]> {
  const r = await c.query(`select mot, expansions from mots_cles where user_id = $1 and liste = 'privilegier'`, [userId]);
  return r.rows.map(x => {
    const affichage = new Map<string, string>();
    for (const t of [x.mot, ...x.expansions]) { const n = normaliser(t); if (n.length > 1 && !affichage.has(n)) affichage.set(n, t); }
    return { mot: x.mot, termes: [...affichage.keys()], affichage };
  });
}

// Mots vides ignorés quand on cherche les mots d'une expression dans le désordre (« guerre d'Algérie » dans « guerres en Algérie »).
const VIDES = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'et', 'en', 'a', 'au', 'aux', 'un', 'une', 'sur', 'pour', 'par', 'the', 'of', 'and', 'in', 'on', 'for', 'der', 'die', 'das', 'und', 'von', 'el', 'los', 'las', 'y', 'il', 'lo', 'gli', 'e', 'di', 'del', 'della']);
const racine = (m: string) => m.length > 4 ? m.replace(/(aux|eaux|s|x)$/, '') : m;
const QUALIFIANTS = new Set(['coloniale', 'coloniales', 'colonial', 'saint', 'saints', 'sainte', 'saintes', 'froide', 'civile', 'mondiale', 'numerique', 'virtuel', 'virtuelle']);

/** Un sujet correspond s'il figure (lui ou un équivalent strict : synonyme, traduction) dans le TEXTE VISIBLE de l'événement :
 *  titre, résumé ou mots-clés de la source ; soit l'expression entière, soit tous ses mots porteurs dans le même champ,
 *  au singulier comme au pluriel. Les étiquettes de l'IA ne suffisent jamais à affirmer « Pour toi ».
 *  Renvoie ce qui a été trouvé et où, pour l'afficher. */
function correspond(s: Sujet, champs: { titre: string; resume: string; mots_cles: string }) {
  for (const ou of ['titre', 'resume', 'mots_cles'] as const) {
    const texte = champs[ou];
    const mots = new Set(texte.split(' ').map(racine));
    for (const t of s.termes) {
      if (dans(texte, t)) {
        const apres = (' ' + texte + ' ').split(' ' + t + ' ').slice(1).map(x => x.split(' ')[0]);
        if (apres.some(m => !QUALIFIANTS.has(m))) return { ou, terme: s.affichage.get(t) ?? t, partiel: false };
      }
      const porteurs = t.split(' ').filter(m => m.length > 2 && !VIDES.has(m));
      if (porteurs.length >= 2 && porteurs.every(m => mots.has(racine(m)))) return { ou, terme: s.affichage.get(t) ?? t, partiel: true };
    }
  }
  return null;
}
const champsDe = (e: Evenement) => ({ titre: normaliser(e.titre), resume: normaliser(e.resume), mots_cles: normaliser(e.themes.join(' , ')) });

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
  const trains = depart && p.transport !== 'voiture' ? await tempsTrainDepuis(c, depart) : null;

  // Textes préparés une fois ; le lieu n'entre pas dans la correspondance des sujets.
  const prep = ev.map(e => ({ e, champs: champsDe(e) }));
  // Un sujet qui correspond à plus de 12 % des événements est trop général : il pèse moins et ne suffit pas seul.
  const general = new Map(sujets.map(s => [s.mot, prep.filter(x => correspond(s, x.champs)).length > Math.max(6, ev.length * 0.12)]));

  const resultat: Trie[] = [];
  for (const { e, champs } of prep) {
    const { titre, resume, mots_cles: motsCles } = champs;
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
      const m = correspond(s, champs);
      if (!m) continue;
      raisons.push({ genre: 'mot', libelle: s.mot, terme: m.terme, ou: m.ou });
      score += (m.ou === 'titre' ? 4 : 2) * (general.get(s.mot) ? 0.4 : 1) * (m.partiel ? 0.75 : 1);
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
      const voiture = tempsEstime(km, 'voiture');
      const train = trains ? trains(e.lat, e.lon) : undefined;
      if (p.transport === 'voiture') { minutes = voiture; minutesMax = fourchette(km, voiture)?.[1] ?? null; }
      else if (train != null) minutes = p.transport === 'les_deux' ? Math.min(train, voiture) : train;   // vrais horaires SNCF
      else if (p.transport === 'les_deux') { minutes = voiture; minutesMax = fourchette(km, voiture)?.[1] ?? null; }
      else { minutes = tempsEstime(km, 'train'); minutesMax = fourchette(km, minutes)?.[1] ?? null; }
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
  const prep = ev.map(e => ({ e, champs: champsDe(e) }));
  return {
    sujets: Object.fromEntries(sujets.map(s => [s.mot, prep.filter(x => correspond(s, x.champs)).length])),
    noms: Object.fromEntries(p.suivies.map(n => [n, nomTropVague(n) ? -1 : ev.filter(e => nomPresent(e.intervenants, n)).length])),
    total: ev.length,
  };
}

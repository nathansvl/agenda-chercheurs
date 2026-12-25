import type pg from 'pg';
import { commeUtilisateur } from './db';
import { chercherLieu } from './lieux';
import { etiqueterSujets } from './ia';
import { normaliser, memeNom, nomTropVague } from './tri';
import { disciplinesDe } from './ponts';
import { LANGUES } from '../i18n';
import { waitUntil } from '@vercel/functions';
import { labosDe, laboDeDepart, localiserLabo, villeDuLabo, type Labo } from './labo';
import { postesDe } from './poste';
import { noter, oublierRefus } from './usage';

/** Traductions et ponts des nouveaux sujets : en tâche de fond, la page répond tout de suite (test en personas : 8 à 30 s
 *  d'attente à chaque enregistrement). Sur Vercel, waitUntil garde la fonction en vie jusqu'à la fin ; en local, la tâche suit son cours. */
function enFond(tache: Promise<unknown>) { try { waitUntil(tache); } catch { /* hors Vercel */ } }

export const TYPES = ['colloque', 'seminaire', 'appel', 'soutenance', 'conference', 'rencontre', 'exposition', 'projection',
  'festival', 'ecole', 'atelier', 'financement', 'audience', 'visite', 'spectacle'] as const;
/** Cochés par défaut : tous les types (29/11/2026, test en personas : une médiatrice culturelle avait un agenda vide, ses
 *  expositions étant décochées sans qu'elle le sache ; l'accueil ne pose plus la question). Chacun décoche dans les réglages. */
export const TYPES_DEFAUT: string[] = [...TYPES];
export const TEMPS = [30, 60, 90, 120, 180, 240, 300, 420];
/** Accueil (A5) : un seul temps demandé ; l'exceptionnel en est le double, arrondi au palier supérieur. */
// P4-04 (passe 4, 02/12/2026) : le trajet exceptionnel était posé au double du trajet habituel sans être demandé (7 h pour
// 3 h) : Metz et Nancy à plus de 5 h en tête de liste d'une doctorante de Saint-Étienne. Par défaut, plus de trajet
// exceptionnel implicite : il vaut le trajet habituel, et seul un choix explicite dans les réglages l'étend.
export const exceptionPour = (max: number) => max;

export type Profil = {
  user_id: string; langue: string; discipline: string; depart_libelle: string;
  depart_lat: number | null; depart_lon: number | null; transport: 'train' | 'voiture' | 'les_deux';
  /** D2 (067, 22/12/2026) : trajets en train sans TGV (TER et Intercités seuls). Absent avant la migration : faux. */
  sans_tgv?: boolean;
  temps_max_min: number; temps_exception_min: number; curiosite: number; types: string[]; onboarding_fini: boolean; recevoir_mail: boolean; jour_mail: number; format: 'les_deux' | 'sur_place' | 'visio';
  mots: string[]; eviter: string[]; suivies: string[]; evitees: string[];
  /** P8-03 (041) : laboratoire ou établissement, poste ; facultatifs, 3 au plus chacun. */
  labos: Labo[]; postes: string[];
  /** 043 (07/12/2026) : opposition au suivi d'usage ; encart « complète ton profil » fermé ou rempli. */
  suivi_refuse?: boolean; encart_profil?: string | null; vu_agenda_le?: Date | null; vu_agenda_avant?: Date | null; cree_le?: Date | null;
  /** 11/12/2026 : 'labo' quand depart_* vient de la ville du laboratoire (aucun départ choisi) ; absent sinon. Jamais en base. */
  depart_origine?: 'labo';
  /** Coordonnées de la commune du laboratoire trouvées à cette lecture, à garder dans profils.labos (garderLabosLocalises). */
  labos_a_garder?: Labo[];
};

/** Départ effectif (11/12/2026, décision de Nathan) : sans départ choisi, la commune du premier laboratoire dont la ville est
 *  connue et localisée. Copie du profil, marquée depart_origine = 'labo' ; un départ choisi reste tel quel. */
export function avecDepartLabo(p: Profil): Profil {
  if (p.depart_libelle || p.depart_lat != null || p.depart_lon != null) return p;
  const l = laboDeDepart(p.labos);
  if (!l || l.lat == null || l.lon == null) return p;
  return { ...p, depart_libelle: villeDuLabo(l) ?? l.ville!, depart_lat: l.lat, depart_lon: l.lon, depart_origine: 'labo' };
}
/** Le départ a été choisi par la personne (et non pris de son laboratoire). */
export const departChoisi = (p: Profil) => !!p.depart_libelle && p.depart_origine !== 'labo';

/** brut : le profil tel qu'il est en base, sans départ tiré du laboratoire (réglages, accueil, enregistrement). Sinon, le
 *  départ effectif (avecDepartLabo), avec au besoin la commune du laboratoire cherchée une fois dans la Base adresse. */
export async function lireProfil(c: pg.PoolClient, userId: string, opts: { brut?: boolean } = {}): Promise<Profil | null> {
  const p = await c.query('select * from profils where user_id = $1', [userId]);
  if (!p.rowCount) return null;
  // Ordre de saisie (F03) : l'identifiant croît à chaque insertion, alors que cree_le est le même pour tout un enregistrement.
  const m = await c.query('select mot, liste from mots_cles where user_id = $1 order by id', [userId]);
  const n = await c.query('select nom, sens from personnes where user_id = $1 order by id', [userId]);
  const profil: Profil = {
    ...p.rows[0],
    labos: labosDe(p.rows[0].labos), postes: postesDe(p.rows[0].postes),
    mots: m.rows.filter(r => r.liste === 'privilegier').map(r => r.mot),
    eviter: m.rows.filter(r => r.liste === 'eviter').map(r => r.mot),
    suivies: n.rows.filter(r => r.sens === 'suivre').map(r => r.nom),
    evitees: n.rows.filter(r => r.sens === 'eviter').map(r => r.nom),
  };
  if (opts.brut) return profil;
  if (!profil.depart_libelle && profil.depart_lat == null) {
    // Laboratoire choisi avant le 11/12/2026 : sa commune n'a pas encore de coordonnées. Cherchée une fois (1,5 s au plus,
    // gardée en mémoire de l'instance), puis écrite dans le profil par la page qui l'a demandée (garderLabosLocalises).
    const { labos, change } = await localiserLabo(profil.labos);
    if (change) { profil.labos = labos; profil.labos_a_garder = labos; }
  }
  return avecDepartLabo(profil);
}

/** Écrit les coordonnées de commune trouvées à la lecture (profil.labos_a_garder), seulement si les laboratoires n'ont pas
 *  changé entre-temps. Jamais d'exception : au pire, elles seront cherchées de nouveau à la prochaine lecture. */
export async function garderLabosLocalises(userId: string, p: Profil | null) {
  if (!p?.labos_a_garder) return;
  const cle = (l: Labo[]) => JSON.stringify(l.map(x => [x.id ?? '', x.libelle]));
  try {
    await commeUtilisateur(userId, async c => {
      const r = (await c.query('select labos from profils where user_id = $1 for update', [userId])).rows[0];
      if (r && cle(labosDe(r.labos)) === cle(p.labos_a_garder!)) await c.query('update profils set labos = $2::jsonb where user_id = $1', [userId, JSON.stringify(p.labos_a_garder)]);
    });
  } catch (e) { console.error('labos localisés :', (e as Error).message); }
}

/** Retours « Plus comme ça » et « Pas pour moi » (040), les plus récents d'abord, pour la consigne du classement.
 *  Le titre vient de l'événement s'il existe encore, sinon de celui gardé avec le retour. */
export async function lireGouts(c: pg.PoolClient, userId: string): Promise<{ sens: 'plus' | 'moins'; titre: string; type: string | null }[]> {
  return (await c.query(`select g.sens, coalesce(nullif(e.titre, ''), g.titre) titre, e.type from gouts g left join evenements e on e.id = g.evenement_id
    where g.user_id = $1 order by g.le desc limit 40`, [userId])).rows;
}

/** Profil tel qu'il est en base (brut) : réglages, accueil et enregistrement ne voient jamais le départ tiré du laboratoire. */
export const profilDe = (userId: string) => commeUtilisateur(userId, c => lireProfil(c, userId, { brut: true }));

/** Une liste saisie (une ligne, une virgule ou un point-virgule par élément), dans l'ordre, sans doublon. */
export const lignes = (v: FormDataEntryValue | null, max = 60) => {
  const vus = new Set<string>();
  return String(v ?? '').split(/[\n,;]+/).map(s => s.trim().replace(/\s+/g, ' ')).filter(s => s.length >= 2 && s.length <= 80)
    .filter(s => { const k = normaliser(s); if (!k || vus.has(k)) return false; vus.add(k); return true; }).slice(0, max);
};

/** Profil par défaut, avant toute saisie (page de bienvenue). */
export const profilVide = (userId: string, langue = 'fr'): Profil => ({
  user_id: userId, langue, discipline: '', depart_libelle: '', depart_lat: null, depart_lon: null, transport: 'train',
  temps_max_min: 120, temps_exception_min: 120, curiosite: 1, types: [...TYPES_DEFAUT], onboarding_fini: false, recevoir_mail: true,
  jour_mail: 1, format: 'les_deux', mots: [], eviter: [], suivies: [], evitees: [], labos: [], postes: [],
});

/** Les valeurs envoyées, complétées par le profil actuel pour tout champ absent du formulaire (enregistrement section
 *  par section dans les réglages, F07). Sert aussi à réafficher la saisie quand elle est refusée (rien n'est perdu). */
export function fusionner(userId: string, f: FormData, actuel: Profil | null): Profil {
  const a = actuel ?? profilVide(userId);
  const has = (k: string) => f.has(k);
  const entier = (k: string, d: number) => { const n = parseInt(String(f.get(k) ?? ''), 10); return TEMPS.includes(n) ? n : d; };
  const types = f.getAll('types').map(String).filter(t => (TYPES as readonly string[]).includes(t));
  const temps_max_min = has('temps_max') ? entier('temps_max', a.temps_max_min) : a.temps_max_min;
  const temps_exception_min = Math.max(temps_max_min, has('temps_exception') ? entier('temps_exception', a.temps_exception_min) : a.temps_exception_min);
  return {
    ...a,
    langue: has('langue') && (LANGUES as readonly string[]).includes(String(f.get('langue'))) ? String(f.get('langue')) : a.langue,
    discipline: has('discipline') ? [...new Set(disciplinesDe(String(f.get('discipline') ?? '').replace(/\r/g, '')))].join(' ; ').slice(0, 300) : a.discipline,
    depart_libelle: has('depart') ? String(f.get('depart') ?? '').trim().slice(0, 120) : a.depart_libelle,
    transport: has('transport') && ['train', 'voiture', 'les_deux'].includes(String(f.get('transport'))) ? String(f.get('transport')) as Profil['transport'] : a.transport,
    temps_max_min, temps_exception_min,
    sans_tgv: has('sans_tgv_present') ? f.get('sans_tgv') === 'oui' : !!a.sans_tgv,
    curiosite: has('curiosite') ? Math.max(0, Math.min(2, parseInt(String(f.get('curiosite')), 10) || 0)) : a.curiosite,
    types: has('types_presents') ? (types.length ? types : [...TYPES]) : a.types,
    recevoir_mail: has('recevoir_mail') ? f.get('recevoir_mail') !== 'non' : a.recevoir_mail,
    jour_mail: has('jour_mail') ? Math.min(7, Math.max(1, parseInt(String(f.get('jour_mail')), 10) || 1)) : a.jour_mail,
    format: has('format') && ['les_deux', 'sur_place', 'visio'].includes(String(f.get('format'))) ? String(f.get('format')) as Profil['format'] : a.format,
    mots: has('mots') ? lignes(f.get('mots')) : a.mots,
    eviter: has('eviter') ? lignes(f.get('eviter')) : a.eviter,
    suivies: has('suivies') ? lignes(f.get('suivies'), 40) : a.suivies,
    evitees: has('evitees') ? lignes(f.get('evitees'), 40) : a.evitees,
    // P8-03 : une ligne par structure (JSON du référentiel, ou libellé seul pour une saisie libre), une par poste.
    labos: has('labos_presents') ? labosDe(f.getAll('labos_json').map(x => { try { return JSON.parse(String(x)); } catch { return null; } })) : (a.labos ?? []),
    postes: has('postes_presents') ? postesDe(f.getAll('postes')) : (a.postes ?? []),
  };
}

/** Différences entre deux états du profil, pour le journal d'usage : valeurs avant et après pour un réglage simple,
 *  éléments ajoutés et retirés pour une liste (sujets, personnes, laboratoires, postes). */
export function differences(a: Profil, b: Profil): Record<string, unknown> {
  const r: Record<string, unknown> = {};
  for (const k of ['langue', 'discipline', 'depart_libelle', 'transport', 'sans_tgv', 'temps_max_min', 'temps_exception_min', 'curiosite', 'recevoir_mail', 'jour_mail', 'format'] as const)
    if (String(a[k] ?? '') !== String(b[k] ?? '')) r[k] = { avant: a[k] ?? null, apres: b[k] ?? null };
  const liste = (k: string, x: string[], y: string[]) => {
    const plus = y.filter(e => !x.includes(e)), moins = x.filter(e => !y.includes(e));
    if (plus.length || moins.length) r[k] = { plus: plus.slice(0, 10), moins: moins.slice(0, 10), n: y.length };
  };
  liste('types', a.types ?? [], b.types ?? []);
  liste('mots', a.mots ?? [], b.mots ?? []);
  liste('eviter', a.eviter ?? [], b.eviter ?? []);
  liste('suivies', a.suivies ?? [], b.suivies ?? []);
  liste('evitees', a.evitees ?? [], b.evitees ?? []);
  liste('labos', (a.labos ?? []).map(l => l.libelle), (b.labos ?? []).map(l => l.libelle));
  liste('postes', a.postes ?? [], b.postes ?? []);
  return r;
}

/** ok : enregistré ; lieu : la commune retenue quand le texte tapé a été ramené à une commune (F14). */
export type ResultatEnregistrement = { ok: true; lieu?: string } | { ok: false; erreur: 'lieu'; brouillon: Profil };

// U8 (30/11/2026) : l'accueil pas à pas enregistre écran par écran avec fini = false ; seul son dernier écran (ou « Tout
// passer ») le marque fini. Partir après l'écran des sujets ramène donc à l'accueil, au lieu de le compter comme terminé.
/** G2 (passe C4, 25/12/2026) : chaque champ du formulaire, rangé avec ses compagnons (« sans_tgv » et « sans_tgv_present »…),
 *  porte sa propre heure de dernière écriture dans maj_seqs (clé « c:<champ> »). */
export function groupeChamp(k: string): string | null {
  if (k.startsWith('_') || k === 'retour' || k === 'section' || k === 'action' || k === 'suivre_exception') return null;
  if (k === 'labos_json' || k === 'labos_presents') return 'labos';
  return k.replace(/_presents?$/, '');
}

/** G2 (passe C4) : heure de chaque champ d'un envoi. Un champ changé sur la page (liste « _changes ») vaut l'heure de l'envoi
 *  (_seq) ; un champ resté tel que la page l'a reçu vaut l'heure d'ouverture de la page (_vu), puisque c'est la valeur lue
 *  alors. Sans « _changes » (page d'une version antérieure), tous les champs valent _seq, comme avant. */
export function heuresChamps(f: FormData): Map<string, number> {
  const seq = Number(f.get('_seq'));
  const r = new Map<string, number>();
  if (!(Number.isFinite(seq) && seq > 0)) return r;
  const vu = Number(f.get('_vu'));
  const avecChanges = f.has('_changes') && Number.isFinite(vu) && vu > 0 && vu <= seq;
  const changes = new Set(String(f.get('_changes') ?? '').split(',').map(x => groupeChamp(x.trim())).filter(Boolean) as string[]);
  for (const k of f.keys()) {
    const g = groupeChamp(k);
    if (g && !r.has(g)) r.set(g, !avecChanges || changes.has(g) ? seq : vu);
  }
  return r;
}

/** G2 (passe C4) : les champs dont la base a une écriture plus récente que l'heure portée par cet envoi sont retirés (la
 *  valeur en base est gardée). Rend le formulaire filtré, ou null quand il ne reste rien à écrire. */
export function retirerPerimes(f: FormData, heures: Map<string, number>, seqs: Record<string, unknown>): FormData | null {
  if (!heures.size) return f;
  const perimes = new Set([...heures].filter(([g, h]) => Number(seqs?.['c:' + g] ?? 0) > h).map(([g]) => g));
  if (!perimes.size) return f;
  if (perimes.size === heures.size) return null;
  const g2 = new FormData();
  for (const [k, v] of f.entries()) { const g = groupeChamp(k); if (!g || !perimes.has(g)) g2.append(k, v); }
  return g2;
}

// U8 (30/11/2026) : l'accueil pas à pas enregistre écran par écran avec fini = false ; seul son dernier écran (ou « Tout
// passer ») le marque fini. Partir après l'écran des sujets ramène donc à l'accueil, au lieu de le compter comme terminé.
export async function enregistrerProfil(userId: string, f0: FormData, opts: { fini?: boolean } = {}): Promise<ResultatEnregistrement> {
  const actuel0 = await profilDe(userId);
  const v0 = fusionner(userId, f0, actuel0);
  // Recherches lentes (commune, laboratoire) avant de verrouiller la ligne du profil : elles ne dépendent que de l'envoi.
  let trouveLieu: { lat: number | null; lon: number | null; libelle: string } | null = null;
  let ramene: string | undefined;
  if (v0.depart_libelle && v0.depart_libelle !== actuel0?.depart_libelle) {
    const trouve = await chercherLieu(v0.depart_libelle);
    if (!trouve) return { ok: false, erreur: 'lieu', brouillon: v0 };
    if (normaliser(trouve.libelle) !== normaliser(v0.depart_libelle)) ramene = trouve.libelle;
    trouveLieu = trouve;
  }
  // 11/12/2026 : commune du laboratoire de départ localisée à l'enregistrement (départ par défaut, avecDepartLabo).
  const labosLocalises = f0.has('labos_presents') && v0.labos.length ? (await localiserLabo(v0.labos, 3000)).labos : v0.labos;

  // P7-10 (passe 7, 039) : un envoi plus ancien que le dernier appliqué (heure de saisie _seq) n'écrivait rien, mais la
  // comparaison se faisait par formulaire entier (même liste de champs), et le profil complété était lu AVANT le verrou.
  // G2 (passe C4, 25/12/2026, Z7-11) : « le trajet enregistré revient à une valeur précédente après des clics rapides ». Une
  // page restée ouverte avec une ancienne valeur (autre onglet, page revenue en arrière, envoi de sortie de page) la
  // réécrivait par-dessus le dernier clic. Désormais : (1) la comparaison se fait champ par champ, et un champ que la page
  // n'a pas touché porte l'heure d'ouverture de la page, pas celle de l'envoi ; (2) le profil complété est relu sous le
  // verrou, si bien qu'aucun envoi ne réécrit avec une copie lue avant l'écriture d'un autre.
  const heures = heuresChamps(f0);
  const avecSeq = heures.size > 0;
  let ignore = false;
  let actuel: Profil | null = actuel0, v: Profil = v0, f: FormData = f0;
  let lieu: { lat: number | null; lon: number | null; libelle: string } = { lat: null, lon: null, libelle: '' };
  await commeUtilisateur(userId, async c => {
    if (avecSeq) {
      const r = (await c.query('select maj_seqs from profils where user_id = $1 for update', [userId])).rows[0];
      if (r) {
        const g = retirerPerimes(f0, heures, r.maj_seqs ?? {});
        if (!g) { ignore = true; return; }
        f = g;
      }
    }
    actuel = await lireProfil(c, userId, { brut: true });
    v = fusionner(userId, f, actuel);
    if (f.has('labos_presents')) v.labos = labosLocalises;
    lieu = { lat: actuel?.depart_lat ?? null, lon: actuel?.depart_lon ?? null, libelle: actuel?.depart_libelle ?? '' };
    if (v.depart_libelle && v.depart_libelle !== actuel?.depart_libelle) {
      if (trouveLieu && v.depart_libelle === v0.depart_libelle) lieu = trouveLieu;
      else v.depart_libelle = lieu.libelle;
    }
    await c.query(`
      insert into profils (user_id, langue, discipline, depart_libelle, depart_lat, depart_lon, transport, temps_max_min, temps_exception_min, curiosite, types, recevoir_mail, jour_mail, format, onboarding_fini, maj_le)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,now())
      on conflict (user_id, espace) do update set langue=$2, discipline=$3, depart_libelle=$4, depart_lat=$5, depart_lon=$6, transport=$7,
        temps_max_min=$8, temps_exception_min=$9, curiosite=$10, types=$11, recevoir_mail=$12, jour_mail=$13, format=$14, onboarding_fini=$15, maj_le=now()`,
      [userId, v.langue, v.discipline, lieu.libelle, lieu.lat, lieu.lon, v.transport, v.temps_max_min, v.temps_exception_min, v.curiosite,
        v.types, v.recevoir_mail, v.jour_mail, v.format, opts.fini ?? true ? true : (actuel?.onboarding_fini ?? false)]);
    // P8-03 (041) : seulement quand le formulaire les porte (une version de la page sans ces champs ne les efface pas).
    // D2 (067) : seulement quand le formulaire du trajet porte la case.
    if (f.has('sans_tgv_present')) await c.query('update profils set sans_tgv = $2 where user_id = $1', [userId, v.sans_tgv]);
    if (f.has('labos_presents') || f.has('postes_presents'))
      await c.query('update profils set labos = $2::jsonb, postes = $3 where user_id = $1', [userId, JSON.stringify(v.labos), v.postes]);

    const remplacer = async (table: string, colonne: string, filtre: string, valeur: string, liste: string[]) => {
      await c.query(`delete from ${table} where user_id = $1 and ${filtre} = $2`, [userId, valeur]);
      // Une insertion après l'autre : l'identifiant garde l'ordre de saisie.
      for (const x of liste) await c.query(`insert into ${table} (user_id, ${colonne}, ${filtre}) values ($1,$2,$3) on conflict do nothing`, [userId, x, valeur]);
    };
    if (f.has('mots')) {
      // Les sujets déjà traduits gardent leurs équivalents ; seuls les nouveaux partent chez Sonnet 5.5 (mots seuls, sans identité).
      const anciens = new Map((await c.query(`select mot, expansions, proches, partageable from mots_cles where user_id = $1 and liste = 'privilegier'`, [userId])).rows.map(r => [r.mot, r]));
      await remplacer('mots_cles', 'mot', 'liste', 'privilegier', v.mots);
      // R26 (30/11/2026) : la marque « partageable » suit les équivalents qu'on remet en place.
      for (const [mot, x] of anciens) if (x.expansions?.length) await c.query(`update mots_cles set expansions = $3, proches = $4, partageable = $5 where user_id = $1 and mot = $2 and liste = 'privilegier'`, [userId, mot, x.expansions, x.proches ?? [], !!x.partageable]);
    }
    if (f.has('eviter')) await remplacer('mots_cles', 'mot', 'liste', 'eviter', v.eviter);
    if (f.has('suivies')) await remplacer('personnes', 'nom', 'sens', 'suivre', v.suivies);
    if (f.has('evitees')) await remplacer('personnes', 'nom', 'sens', 'eviter', v.evitees);
    if (avecSeq) {
      const ecrits: Record<string, number> = {};
      for (const k of f.keys()) { const g = groupeChamp(k); if (g && heures.has(g)) ecrits['c:' + g] = Math.round(heures.get(g)!); }
      // Jamais en arrière : une heure plus ancienne déjà en base reste (greatest champ par champ).
      await c.query(`update profils set maj_seqs = maj_seqs || (select coalesce(jsonb_object_agg(k, greatest(n, coalesce((maj_seqs->>k)::bigint, 0))), '{}'::jsonb) from jsonb_each_text($2::jsonb) e(k, v), lateral (select v::bigint n) x) where user_id = $1`, [userId, JSON.stringify(ecrits)]);
    }
    // 043 (07/12/2026) : case « Mesure d'usage » des réglages. Cochée = accepte ; décochée = opposition, effective tout de suite.
    if (f.has('suivi_present')) {
      const refuse = f.get('suivi') !== 'oui';
      await c.query('update profils set suivi_refuse = $2 where user_id = $1', [userId, refuse]);
      // Demande de Nathan (07/12) : décocher efface aussi l'historique d'usage du compte.
      if (refuse) await c.query('delete from usage where user_id = $1', [userId]);
      oublierRefus(userId, refuse);
    }
  });
  if (ignore) return { ok: true };
  // Suivi : ce qui a changé (jour du mail, désinscription, trajet, sujets ajoutés ou retirés…), noté après coup.
  if (actuel) {
    const diff = differences(actuel, { ...v, depart_libelle: lieu.libelle });
    if (Object.keys(diff).length) noter(userId, { type: 'reglage', cible: Object.keys(diff).sort().join(',').slice(0, 160), valeur: diff });
  }
  if (f.has('mots')) enFond(etiqueterNouveauxSujets(userId));
  return { ok: true, lieu: ramene };
}

/** Ajoute un sujet à la fin de la liste (bouton « + » d'un sujet voisin proposé). */
export async function ajouterSujet(userId: string, mot: string) {
  const m = lignes(mot, 1)[0];
  if (!m) return false;
  await commeUtilisateur(userId, async c => {
    const tous = (await c.query(`select mot from mots_cles where user_id = $1 and liste = 'privilegier'`, [userId])).rows;
    const deja = tous.some(r => normaliser(r.mot) === normaliser(m));
    // UA7 (30/11/2026) : même plafond de 60 sujets que les réglages.
    if (!deja && tous.length >= 60) return;
    if (!deja) await c.query(`insert into mots_cles (user_id, mot, liste) values ($1,$2,'privilegier') on conflict do nothing`, [userId, m]);
  });
  enFond(etiqueterNouveauxSujets(userId));
  return true;
}

/** Suit une personne depuis le champ « Ajouter » de l'agenda (tests à l'aveugle du 01/12/2026) : mêmes règles que le
 *  bouton Suivre d'une fiche (nom assez précis, 40 personnes au plus, jamais deux fois le même nom). */
export async function suivrePersonne(userId: string, nom: string) {
  const n0 = nom.trim().replace(/\s+/g, ' ').slice(0, 80);
  if (n0.length < 4 || nomTropVague(n0)) return false;
  return commeUtilisateur(userId, async c => {
    const deja = (await c.query(`select nom from personnes where user_id = $1 and sens = 'suivre'`, [userId])).rows.map(r => r.nom as string);
    if (deja.some(x => memeNom(x, n0))) return true;
    if (deja.length >= 40) return false;
    await c.query(`insert into personnes (user_id, nom, sens) values ($1, $2, 'suivre') on conflict do nothing`, [userId, n0]);
    return true;
  });
}

/** Ajuste un réglage depuis l'agenda vide (F01) : trajet habituel, types cochés, format préféré. */
export async function ajusterReglage(userId: string, a: { temps?: number; types?: string[]; format?: string }) {
  await commeUtilisateur(userId, async c => {
    if (a.temps && TEMPS.includes(a.temps)) {
      // Le trajet habituel va jusqu'à 5 h ; au-delà, c'est le trajet « exceptionnel » qui s'allonge.
      const max = Math.min(a.temps, 300);
      await c.query(`update profils set temps_max_min = greatest(temps_max_min, $2), temps_exception_min = greatest(temps_exception_min, $3, $2), maj_le = now() where user_id = $1`, [userId, max, a.temps]);
    }
    const types = (a.types ?? []).filter(t => (TYPES as readonly string[]).includes(t));
    if (types.length) await c.query(`update profils set types = array(select distinct unnest(types || $2::text[])), maj_le = now() where user_id = $1`, [userId, types]);
    if (a.format && ['les_deux', 'sur_place', 'visio'].includes(a.format)) await c.query(`update profils set format = $2, maj_le = now() where user_id = $1`, [userId, a.format]);
  });
}

/** Tests à l'aveugle du 01/12/2026 : quand le plafond de dépense du mois est atteint (constaté le 30/11 au soir : 53 $ sur 50),
 *  la traduction d'un nouveau sujet est sautée, et rien ne la relançait avant le prochain enregistrement des sujets. L'agenda
 *  la relance en tâche de fond, au plus une fois toutes les 10 minutes par compte et par instance ; les limites et le
 *  plafond restent ceux d'etiqueterNouveauxSujets. */
const relances = new Map<string, number>();
export function relancerTraductions(userId: string) {
  const t = relances.get(userId) ?? 0;
  if (Date.now() - t < 600_000) return;
  if (relances.size > 5000) relances.clear();
  relances.set(userId, Date.now());
  enFond(etiqueterNouveauxSujets(userId));
}

/** Traduit les sujets sans équivalents (synonymes, traductions) et ajoute leurs ponts. Une panne du modèle ne bloque pas l'enregistrement. */
export async function etiqueterNouveauxSujets(userId: string) {
  try {
    const sujets = await commeUtilisateur(userId, async c =>
      (await c.query(`select mot from mots_cles where user_id = $1 and liste = 'privilegier' and cardinality(expansions) = 0 and traduction_essais < 3`, [userId])).rows.map(r => r.mot as string));
    if (!sujets.length) return;
    // Un sujet déjà traduit sur d'autres comptes reprend leurs équivalents (023, 029) : pas d'appel au modèle, ses ponts
    // existent déjà. Depuis le 30/11/2026 (R26, R30), seulement des résultats obtenus à partir du sujet seul, et seulement
    // quand au moins 3 autres comptes le suivent.
    const partages = await commeUtilisateur(userId, async c => (await c.query('select mot, expansions, proches from app.expansions_connues($1)', [sujets])).rows as { mot: string; expansions: string[]; proches: string[] }[]);
    const repris = new Set<string>();
    if (partages.length) await commeUtilisateur(userId, async c => {
      for (const s of sujets) {
        const x = partages.find(p => normaliser(p.mot) === normaliser(s));
        if (!x) continue;
        await c.query(`update mots_cles set expansions = $3, proches = $4, partageable = true where user_id = $1 and mot = $2 and liste = 'privilegier'`, [userId, s, x.expansions, x.proches ?? []]);
        repris.add(s);
      }
    });
    // U2 (30/11/2026) : chaque traduction est un appel payant à l'API. Au plus 40 nouveaux sujets traduits par compte et par
    // jour, et 600 pour tout le site (de l'ordre de 5 $ par jour au pire) ; au-delà, le sujet reste non traduit (il est trouvé
    // tel quel) et sa traduction repart au prochain enregistrement.
    const candidats = sujets.filter(s => !repris.has(s));
    const aTraduire: string[] = [];
    await commeUtilisateur(userId, async c => {
      // UA8 : rien ne part si le plafond mensuel commun (60 $) est atteint.
      if (!(await c.query('select app.budget_site_ok() ok')).rows[0].ok) { console.error('traduction des sujets : plafond mensuel atteint'); return; }
      for (const s of candidats) {
        const ok = (await c.query('select app.autoriser($1, 40, $2::interval) ok', [`sujets:${userId}`, '1 day'])).rows[0].ok
          && (await c.query('select app.autoriser($1, 600, $2::interval) ok', ['sujets:global', '1 day'])).rows[0].ok;
        if (!ok) { console.error('traduction des sujets : limite du jour atteinte'); break; }
        // UA10 : l'essai est réservé avant l'appel ; deux enregistrements simultanés ne paient pas deux fois le même sujet.
        const pris = await c.query(`update mots_cles set traduction_essais = traduction_essais + 1 where user_id = $1 and mot = $2 and liste = 'privilegier'
          and cardinality(expansions) = 0 and traduction_essais < 3 returning traduction_essais`, [userId, s]);
        if (pris.rowCount) aTraduire.push(s);
      }
    });
    if (!aTraduire.length) return;
    // R26 : le modèle ne reçoit que chaque sujet seul, sans la discipline libre du profil.
    const resultats = await etiqueterSujets(aTraduire, cout => commeUtilisateur(userId, async c => { await c.query('select app.noter_depense_site($1)', [cout]); }));
    await commeUtilisateur(userId, async c => {
      for (const r of resultats) {
        if (!aTraduire.includes(r.sujet)) continue;
        const exp = [...new Set(r.expansions.map(x => x.trim()).filter(x => x.length > 1 && x.length < 80))].slice(0, 20);
        const pro = [...new Set((r.proches ?? []).map(x => x.trim()).filter(x => x.length > 3 && x.length < 80))].slice(0, 16);
        // R26 : calculé à partir du sujet seul, le résultat peut être repris par d'autres comptes (s'il n'est pas vide).
        await c.query(`update mots_cles set expansions = $3, proches = $4, partageable = $5 where user_id = $1 and mot = $2 and liste = 'privilegier'`, [userId, r.sujet, exp.length ? exp : [r.sujet], pro, exp.length > 1]);
        // Les ponts sont communs (app.ponts) : on n'écarte ici que l'équivalent qui reprend le sujet lui-même. Ceux qui mènent
        // vers la discipline de la personne ou vers ses autres sujets sont filtrés à l'affichage (pontsProposes), pour chacun.
        for (const p of r.ponts.slice(0, 5)) {
          if (!p.discipline || !p.equivalent || p.equivalent.trim().length >= 80 || normaliser(p.equivalent) === normaliser(r.sujet)) continue;
          await c.query(`insert into ponts (mot_source, discipline, equivalent) values ($1,$2,$3) on conflict do nothing`, [r.sujet, p.discipline.trim().toLowerCase(), p.equivalent.trim()]);
        }
      }
    });
  } catch (e) { console.error('étiquetage des sujets :', (e as Error).message); }
}

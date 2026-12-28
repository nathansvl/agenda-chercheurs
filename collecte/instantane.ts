// Instantané de l'agenda public, écrit après chaque collecte (01/12/2026, alerte Neon ; format et lecture dans
// src/lib/instantane.ts, choix dans ETAT-DE-L-ART.md « Instantané de l'agenda hors de Neon »).
// Avec le rôle role_collecte : événements publics et empreintes seulement, aucun profil.
//
// Pour ménager le transfert de Neon, un passage repart de l'instantané précédent et ne relit que les événements modifiés
// (modifie_le, migration 033) et les empreintes recalculées (maj_le) depuis ; relecture complète si aucun précédent,
// avec --complet, ou si la dernière relecture complète a plus de 7 jours.
// Garde-fou : un instantané qui perd plus de 30 % des événements du précédent n'est ni écrit ni envoyé (code 3).
//
// Usage : npx tsx collecte/instantane.ts [--sortie f] [--precedent f] [--complet] [--envoyer] [--extras var-extras.json]
//   --extras : réservations écrites par collecte/var-importer.mjs (09/12/2026), tant que la migration 053 n'est pas appliquée
//   (ensuite la base fait foi). Défaut : var-extras.json s'il existe, espaces grand public seulement.
//   --envoyer : envoie le fichier dans le Blob privé de Vercel (BLOB_READ_WRITE_TOKEN), lu par le build du site.
// En local, avec le propriétaire de la base : INSTANTANE_URL=$DATABASE_URL_UNPOOLED.
// 08/12/2026 (049, espaces) : un instantané par espace. ESPACE=var écrit instantane/agenda-var.bin.gz (même nom dans le
// Blob) avec les seuls événements du Var ; sans ESPACE, celui des chercheurs, inchangé. Un espace sans aucun événement à
// venir n'écrit rien (le site lit alors Neon, où il n'y a rien à lire).
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { chargerEvenements, aujourdhui, MODELE_SENS, preCalculer, type Evenement } from '../src/lib/tri';
import { empreinteCode } from './empreinte-code.mjs';
import { encoder, decoder, aVenir, fichierInstantane, chargerSorties, sortiesDe, type Instantane, type Reservation, type PhraseSortie } from '../src/lib/instantane';
import { etiqueterSorties } from './var-themes';
import { calculerSuggestions } from './var-suggestions';
import { lirePublics, type Publics } from '../src/lib/pages-publiques';
import { espaceCourant } from '../src/lib/espace';

const opt = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const ESPACE = espaceCourant();
const AUTRE_ESPACE = ESPACE !== 'chercheurs';
const SORTIE = opt('--sortie') ?? fichierInstantane(ESPACE);
const PRECEDENT = opt('--precedent') ?? SORTIE;
const COMPLET = process.argv.includes('--complet');
const BLOB = fichierInstantane(ESPACE);

const url = process.env.INSTANTANE_URL || process.env.EMPREINTES_URL
  || `postgresql://role_collecte:${encodeURIComponent(process.env.ROLE_COLLECTE_MDP ?? '')}@${process.env.DATABASE_PGHOST_UNPOOLED}/${process.env.DATABASE_PGDATABASE}?sslmode=verify-full`;
const c = new pg.Client({ connectionString: url });
const t0 = performance.now();
await c.connect();
await c.query('set search_path to app, public');
// Les règles par ligne (049) ne montrent à role_collecte que les événements de cet espace.
await c.query("select set_config('app.espace', $1, false)", [ESPACE]);
const octetsLus = () => ((c as any).connection?.stream?.bytesRead ?? 0) as number;

let prec: Instantane | null = null;
try { prec = decoder(fs.readFileSync(PRECEDENT)); } catch (e) { console.log(`précédent local : aucun (${(e as Error).message.slice(0, 80)})`); }
if (!prec && !COMPLET && process.env.BLOB_READ_WRITE_TOKEN) {
  // Dans la tâche GitHub, le précédent est celui du Blob (environ 5 Mo de transfert Blob, rien dans Neon).
  try {
    const { get } = await import('@vercel/blob');
    const r = await get(BLOB, { access: 'private', useCache: false });
    if (r?.statusCode === 200) prec = decoder(Buffer.from(await new Response(r.stream).arrayBuffer()));
    console.log(`précédent du Blob : ${prec ? `généré le ${prec.genere_le}` : 'aucun'}`);
  } catch (e) { console.log(`précédent du Blob illisible (${(e as Error).message.slice(0, 120)}) : relecture complète`); }
}
const jour = aujourdhui();
const maintenant = (await c.query(`select to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') t`)).rows[0].t as string;
const ilYa = async (min: number, t = maintenant) => (await c.query(`select to_char(($1::timestamptz - make_interval(mins => $2)) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') t`, [t, min])).rows[0].t as string;
const complet = COMPLET || !prec || prec.modele !== MODELE_SENS || Date.now() - Date.parse(prec.complet_le) > 7 * 86400_000;
const octets = (b: Buffer) => new Int8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));

let evenements: Evenement[], evenementsDepuis: string, vecteurs: Map<string, Int8Array>, vecteursDepuis: string, nModifies = 0, nVecs = 0;
if (complet) {
  evenementsDepuis = await ilYa(1);
  evenements = await chargerEvenements(c as unknown as pg.PoolClient, jour);
  vecteursDepuis = await ilYa(10);
  vecteurs = new Map();
  const r = await c.query(`select cle, vecteur from empreintes where genre = 'evenement' and modele = $1 and cle = any($2)`, [MODELE_SENS, evenements.map(e => e.id)]);
  for (const x of r.rows) vecteurs.set(x.cle, octets(x.vecteur));
  nVecs = r.rows.length;
} else {
  const p = prec!;
  const parId = new Map(p.evenements.map(e => [e.id, e]));
  const mod = await chargerEvenements(c as unknown as pg.PoolClient, jour, p.evenements_depuis);
  for (const m of mod) { const { retenu, modifie_le, ...e } = m; if (retenu) parId.set(e.id, e as Evenement); else parId.delete(e.id); }
  nModifies = mod.length;
  // Une minute de recouvrement : une écriture en cours pendant la lecture est relue la fois suivante.
  evenementsDepuis = mod.length ? await ilYa(1, mod[mod.length - 1].modifie_le) : p.evenements_depuis;
  evenements = [...parId.values()].filter(e => aVenir(e, jour))
    .sort((a, b) => (a.date_debut ?? '').localeCompare(b.date_debut ?? '') || (a.heure_debut ?? '').localeCompare(b.heure_debut ?? ''));
  vecteurs = new Map(p.vecteurs);
  const r = await c.query(`select cle, vecteur, to_char(maj_le - interval '10 minutes', 'YYYY-MM-DD"T"HH24:MI:SS.USOF') le from empreintes
    where genre = 'evenement' and modele = $1 and maj_le > $2::timestamptz ${AUTRE_ESPACE ? `and cle like $3` : ''} order by maj_le`,
    AUTRE_ESPACE ? [MODELE_SENS, p.vecteurs_depuis, ESPACE + '-%'] : [MODELE_SENS, p.vecteurs_depuis]);
  for (const x of r.rows) vecteurs.set(x.cle, octets(x.vecteur));
  nVecs = r.rows.length;
  vecteursDepuis = r.rows.length ? r.rows[r.rows.length - 1].le : p.vecteurs_depuis;
}
// Jugements de pertinence mis en commun (036, collecte/juger.ts) : tous à une relecture complète (ou si le précédent n'en
// avait pas), sinon seulement ceux écrits depuis. Clé « sujet | événement » ; verdict réduit à une lettre (P, V, H).
type Jug = [string, string, string, string, string];
const jugements = new Map<string, Jug>();
let jugementsDepuis: string | undefined, nJug = 0;
// 08/12/2026 (V3) : un espace grand public n'a pas de jugements (aucune IA) ; les relire tous coûtait 38 Mo de Neon par passage.
if (!AUTRE_ESPACE && (await c.query(`select to_regclass('app.jugements') t`)).rows[0].t) {
  const tous = complet || !prec?.jugements_depuis;
  if (!tous) for (const j of prec!.jugements ?? []) jugements.set(j[0] + '|' + j[1], j);
  const r = await c.query(`select sujet, evenement_id, verdict, raison, raison_en, to_char(juge_le - interval '1 minute', 'YYYY-MM-DD"T"HH24:MI:SS.USOF') le
    from jugements ${tous ? '' : 'where juge_le > $1::timestamptz'} order by juge_le`, tous ? [] : [prec!.jugements_depuis]);
  const L: Record<string, string> = { pertinent: 'P', voisin: 'V', hors_sujet: 'H' };
  for (const x of r.rows) jugements.set(x.sujet + '|' + x.evenement_id, [x.sujet, x.evenement_id, L[x.verdict] ?? 'H', x.raison, x.raison_en]);
  nJug = r.rows.length;
  jugementsDepuis = r.rows.length ? r.rows[r.rows.length - 1].le : (tous ? maintenant : prec!.jugements_depuis);
} else if (ESPACE === 'var' && (await c.query(`select to_regclass('app.jugements_var') t`)).rows[0].t) {
  // 10/12/2026 (P1 du Var) : jugements par centre d'intérêt du catalogue (migration 055, collecte/var-juger.ts), même
  // relecture incrémentale ; la clé « sujet » de l'instantané porte le code de l'intérêt. Environ 1 Mo de Neon en entier
  // (10 000 paires), quelques Ko ensuite. Rien tant que la table n'existe pas.
  const tous = complet || !prec?.jugements_depuis;
  if (!tous) for (const j of prec!.jugements ?? []) jugements.set(j[0] + '|' + j[1], j);
  const r = await c.query(`select interet, evenement_id, verdict, raison, to_char(juge_le - interval '1 minute', 'YYYY-MM-DD"T"HH24:MI:SS.USOF') le
    from app.jugements_var ${tous ? '' : 'where juge_le > $1::timestamptz'} order by juge_le`, tous ? [] : [prec!.jugements_depuis]);
  const L: Record<string, string> = { pertinent: 'P', voisin: 'V', hors_sujet: 'H' };
  for (const x of r.rows) jugements.set(x.interet + '|' + x.evenement_id, [x.interet, x.evenement_id, L[x.verdict] ?? 'H', x.raison, '']);
  nJug = r.rows.length;
  jugementsDepuis = r.rows.length ? r.rows[r.rows.length - 1].le : (tous ? maintenant : prec!.jugements_depuis);
  // 11/12/2026 : intérêts libres jugés par Opus dès la saisie (057, src/lib/var-libres.ts), relus en entier (quelques Ko),
  // rangés sous la clé « t:texte normalisé ». Rien tant que la table n'existe pas.
  if ((await c.query(`select to_regclass('app.libres_var') t`)).rows[0].t) {
    for (const k of [...jugements.keys()]) if (k.startsWith('t:')) jugements.delete(k);
    const ids = new Set(evenements.map(e => e.id));
    const l = await c.query(`select cle, resultats from app.libres_var where etat = 'fait'`);
    for (const x of l.rows) for (const [id, v, raison] of x.resultats as [string, string, string][]) if (ids.has(id)) jugements.set('t:' + x.cle + '|' + id, ['t:' + x.cle, id, v, raison, '']);
  }
}
// 09/12/2026 (V4) : un espace grand public embarque le trajet depuis son centre, le producteur et la date de mise à jour
// de chaque sortie (chargerSorties, src/lib/instantane.ts). Relus en entier à chaque passage (environ 600 lignes courtes) :
// collecte/var-trajets.ts réécrit trajet_min sans que le repère modifie_le suffise à le garantir. Rien chez les chercheurs.
const sorties = await chargerSorties(c, ESPACE, evenements.map(e => e.id));
// 28/12/2026 : données des pages publiques (/sources, chiffres de l'accueil), pour que ces pages ne réveillent plus Neon
// (src/lib/pages-publiques.ts). Environ 0,4 Mo ; lues avant la fermeture de la connexion (le premier passage du 28/12 les lisait après : « Client was closed »). Un échec ne touche à rien d'autre (le site relit alors Neon).
let publics: Publics | undefined;
try {
  const t = performance.now();
  publics = await lirePublics(c, { collecte: true });
  console.log(`pages publiques : ${publics.sources.length} sources, ${Object.keys(publics.agendas).length} grands agendas comptés, chiffres ${publics.chiffres ? 'lus' : 'absents'} (${Math.round(performance.now() - t)} ms)`);
} catch (e) { console.log(`pages publiques : lecture impossible (${(e as Error).message.slice(0, 120)}), le site relira Neon`); }
const lus = octetsLus();
await c.end();
const ids = new Set(evenements.map(e => e.id));
for (const k of [...vecteurs.keys()]) if (!ids.has(k)) vecteurs.delete(k);
for (const [k, j] of jugements) if (!ids.has(j[1])) jugements.delete(k);
// 09/12/2026 : thèmes fins et public de chaque sortie (règles, puis modèle local e5 en repli ; collecte/var-themes.ts).
// etiqueterSorties réécrit la fin de chaque ligne : la réservation lue en base est mise de côté puis reposée.
const resaBase = sorties ? sorties.map(l => l[11] ?? null) : [];
const phraseBase = sorties ? sorties.map(l => l[12] ?? null) : [];
if (sorties) await etiqueterSorties(evenements, sorties, prec as Instantane | null);
// 11/12/2026 : suggestions de l'accueil du Var, recalculées à chaque collecte (voisins par le sens repris du précédent sans modèle).
const suggestions = sorties ? await calculerSuggestions(evenements, sorties, (prec as Instantane | null)?.suggestions) : undefined;
// 09/12/2026 : réservation de chaque sortie [état, lien, téléphone]. La base d'abord (migration 053), sinon le fichier de
// l'importeur de ce passage, sinon l'instantané précédent (une sortie que la collecte du jour n'a pas revue garde la sienne).
if (sorties) {
  let extras: Record<string, Reservation> = {};
  let phrasesExtras: Record<string, PhraseSortie> = {};
  const f = opt('--extras') ?? (fs.existsSync('var-extras.json') ? 'var-extras.json' : '');
  if (f) try {
    const x = JSON.parse(fs.readFileSync(f, 'utf8'));
    extras = x.reservation ?? {};
    phrasesExtras = x.phrase ?? {};
  } catch (e) { console.log(`réservations : ${f} illisible (${(e as Error).message.slice(0, 80)})`); }
  const avant = sortiesDe(prec);
  let n = 0, np = 0;
  sorties.forEach((l, i) => {
    const id = evenements[i].id;
    const r = resaBase[i] ?? extras[id] ?? avant.get(id)?.reservation ?? null;
    if (r && r.some(Boolean)) { l[11] = r; n++; }
    // 10/12/2026 : phrase de présentation [texte, origine], même ordre (base 054, fichier de l'importeur, précédent).
    const a = avant.get(id);
    const p = phraseBase[i] ?? phrasesExtras[id] ?? (a?.phrase && a.phraseOrigine ? [a.phrase, a.phraseOrigine] as PhraseSortie : null);
    if (p && p[0] && (p[1] === 'source' || p[1] === 'modele')) { l[12] = p; np++; }
  });
  console.log(`réservations : ${n} sorties avec une information (base, ${f || 'aucun fichier de l\'importeur'}, précédent)`);
  console.log(`phrases : ${np} sorties avec une phrase de présentation`);
}


const gz = encoder({ genere_le: maintenant, complet_le: complet ? maintenant : prec!.complet_le, evenements_depuis: evenementsDepuis,
  vecteurs_depuis: vecteursDepuis, jour, modele: MODELE_SENS, evenements,
  ...(jugementsDepuis ? { jugements: [...jugements.values()], jugements_depuis: jugementsDepuis } : {}),
  // 08/12/2026 : préparation du tri (textes normalisés, traductions), calculée par les fonctions du site (src/lib/tri.ts).
  pre: preCalculer(evenements, empreinteCode()), ...(sorties ? { sorties } : {}), ...(suggestions ? { suggestions } : {}), ...(publics ? { publics } : {}) }, vecteurs);
if (!evenements.length) { console.log(`espace ${ESPACE} : aucun événement à venir, aucun instantané écrit.`); process.exit(0); }
const verif = decoder(gz);   // relu avant d'être écrit
if (verif.evenements.length !== evenements.length) throw new Error('relecture de l\'instantané incohérente');
const duree = Math.round(performance.now() - t0);
console.log(`${complet ? 'relecture complète' : `${nModifies} événements modifiés relus`}, ${nVecs} empreintes relues ; `
  + `${nJug} jugements relus ; ${evenements.length} événements à venir, ${vecteurs.size} empreintes, ${jugements.size} jugements ; ${(lus / 1e6).toFixed(2)} Mo lus dans Neon ; `
  + `${(gz.length / 1e6).toFixed(2)} Mo compressés ; ${duree} ms`);

if (prec && evenements.length < prec.evenements.length * 0.7) {
  console.error(`ARRÊT : ${evenements.length} événements contre ${prec.evenements.length} dans le précédent (plus de 30 % perdus) ; rien d'écrit.`);
  process.exit(3);
}
fs.mkdirSync(path.dirname(SORTIE), { recursive: true });
fs.writeFileSync(SORTIE + '.tmp', gz);
fs.renameSync(SORTIE + '.tmp', SORTIE);
console.log(`écrit : ${SORTIE}`);

if (process.argv.includes('--envoyer')) {
  const { put } = await import('@vercel/blob');
  const r = await put(BLOB, gz, { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/gzip', cacheControlMaxAge: 60 });
  console.log(`envoyé dans le Blob : ${r.pathname} (${(gz.length / 1e6).toFixed(2)} Mo)`);
}

// Agenda préparé au build (14/12/2026, lenteur du premier /agenda d'une instance neuve ; diagnostic dans
// cadrage/lenteur-agenda/diagnostic.md, choix dans ETAT-DE-L-ART.md, « Agenda préparé au build »).
//
// Une instance Vercel neuve passait 5 à 10 s à préparer l'agenda (décodage de l'instantané, événements préparés, jugements,
// traductions, index de la recherche) avant de pouvoir trier le premier profil, et Vercel crée des instances sans prévenir.
// Ce travail ne dépend que de l'instantané : collecte/etat-prepare.ts le fait au build, avec CES fonctions du site, et
// l'écrit dans instantane/etat-<jour>.bin (v8.serialize compressé par zstd), embarqué dans la fonction comme l'instantané.
// L'instance ne fait plus que le relire, sans même décoder l'instantané (il reste lu à la demande par l'accueil et le lexique).
//
// Format : "AGZ1" + zstd(v8.serialize(EtatPrepare)), ou "AGE1" + gzip(...) si zstd manque au build. v8.serialize garde les
// Map, Set, tableaux typés et les références partagées ; il est lié à la version de V8, d'où le repli si la relecture échoue.
// instantane/etat.json dit quel fichier sert pour quel jour (un même état peut valoir deux jours si la liste est la même).
//
// Attention (mesuré le 14/12/2026) : le build de Vercel tournait sous Node 26 et les fonctions sous Node 24 (l'adaptateur
// Astro ne connaît pas 26). package.json fixe donc "engines" à 24.x, et un état écrit par un autre Node est ignoré.
//
// Repli sur la préparation à la volée (comportement d'avant), avec la raison dans les journaux, si : ETAT_PREPARE=off ;
// aucun état pour ce jour ; fichier absent ou abîmé ; autre version de format ; code construit différent du code qui l'a
// préparé (empreinte de src/lib et src/data, posée dans le bundle par astro.config.mjs) ; instantané embarqué différent
// (empreinte sha1 du fichier) ; instantané coupé ou périmé (mêmes règles que instantane()) ; 32 champs recalculés différents.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import v8 from 'node:v8';
import crypto from 'node:crypto';
import type { Champs, Evenement, Jugements, SujetsPrecalcules } from './tri';
import { cheminInstantane, instantaneEncoreValable } from './instantane';

export const VERSION_ETAT = 6;
const ZSTD = Buffer.from('AGZ1'), GZIP = Buffer.from('AGE1');

export type EtatPrepare = {
  version: number;
  /** Empreinte du code (src/lib, src/data) qui l'a préparé : collecte/empreinte-code.mjs, empreinteEtat. */
  code: string;
  /** Version majeure de Node (donc de V8) qui l'a écrit : le format de v8.serialize n'est garanti qu'entre mêmes versions. */
  node: number;
  /** Instantané d'origine : date de génération, empreinte et taille du fichier embarqué. */
  genere_le: string;
  instantane: { sha1: string; octets: number };
  /** Jours de Paris pour lesquels la liste préparée est celle des événements à venir (aVenir). */
  jours: string[];
  ids: string[];
  /** Événements préparés (preparer) et leurs champs (rubriques comprises), sans empreinte sémantique. */
  prep: { e: Evenement; champs: Champs }[];
  jugements: Jugements | null;
  traductions: Map<string, string>;
  /** Index de la recherche (src/lib/recherche.ts), type opaque ici. */
  index: unknown;
  /** Empreintes sémantiques de l'instantané (reprises comme chargerEmpreintesEvenements les reprend de l'instantané). */
  modele: string;
  vecteurs_depuis: string;
  vecteurs: Map<string, Int8Array>;
  /** Version 4 (14/12/2026, premier tri d'un profil) : fréquences des racines des champs (frequencesRacines de tri.ts) et
   *  préfiltre des noms (PrefiltreNoms de tri.ts, type opaque ici). */
  frequences: Map<string, number>;
  noms: unknown;
  /** Sous-champs de chaque événement (sousChampsEvenement de proximite.ts), dans l'ordre de prep. */
  sous_champs: number[][];
  /** Version 5 (21/12/2026, lenteur du premier tri) : textes normalisés pour le rapprochement des structures (labo.ts,
   *  textesLaboPourEtat), dans l'ordre de prep. */
  textes_labo: [string, string, string][];
  /** Version 6 (22/12/2026, D5) : correspondances et similarités des sujets des inscrits réels avec les fiches (tri.ts,
   *  _sujetsPourEtat), clés par le contenu du sujet, jamais par la personne ; null si la base n'a pas pu être lue au build. */
  sujets: SujetsPrecalcules | null;
};

export const DOSSIER_ETAT = 'instantane';
export const MANIFESTE_ETAT = 'etat.json';

export function encoderEtat(e: EtatPrepare): Buffer {
  const brut = Buffer.concat([Buffer.from([Number(process.versions.node.split('.')[0])]), v8.serialize(e)]);
  if (typeof zlib.zstdCompressSync === 'function')
    return Buffer.concat([ZSTD, zlib.zstdCompressSync(brut, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 9 } })]);
  return Buffer.concat([GZIP, zlib.gzipSync(brut, { level: 6 })]);
}
export function decoderEtat(b: Buffer): EtatPrepare {
  const tete = b.subarray(0, 4);
  const brut = tete.equals(ZSTD) ? zlib.zstdDecompressSync(b.subarray(4)) : tete.equals(GZIP) ? zlib.gunzipSync(b.subarray(4)) : null;
  if (!brut) throw new Error('signature absente');
  return lireBrut(brut);
}
/** Même décompression que decoderEtat, sur le fil de libuv (le fil principal reste libre pour la base et les requêtes). */
async function decompresser(b: Buffer): Promise<Buffer> {
  const tete = b.subarray(0, 4);
  const f = tete.equals(ZSTD) ? zlib.zstdDecompress : tete.equals(GZIP) ? zlib.gunzip : null;
  if (!f) throw new Error('signature absente');
  return new Promise((ok, ko) => f(b.subarray(4), (e: Error | null, r: Buffer) => e ? ko(e) : ok(r)));
}
function lireBrut(brut: Buffer): EtatPrepare {
  // La version majeure de Node est écrite en clair avant les données : un état d'un autre Node n'est même pas désérialisé.
  const node = brut.readUInt8(0), ici = Number(process.versions.node.split('.')[0]);
  if (node !== ici) throw new Error(`écrit par Node ${node}, lu par Node ${ici}`);
  const e = v8.deserialize(brut.subarray(1)) as EtatPrepare;
  if (!e || e.version !== VERSION_ETAT) throw new Error(`version ${e?.version} (attendue ${VERSION_ETAT})`);
  if (!Array.isArray(e.prep) || !Array.isArray(e.ids) || e.prep.length !== e.ids.length || !Array.isArray(e.jours) || !(e.vecteurs instanceof Map) || !(e.frequences instanceof Map) || !e.noms || !Array.isArray(e.textes_labo) || e.textes_labo.length !== e.prep.length
    || (e.sujets != null && (!(e.sujets.corr instanceof Map) || !(e.sujets.sens instanceof Map)))) throw new Error('état mal formé');
  return e;
}
export const empreinteFichier = (b: Buffer) => crypto.createHash('sha1').update(b).digest('hex');

// Empreinte du code construit, posée par Vite (astro.config.mjs, define). Absente hors du bundle (scripts, tests) : on
// prend alors EMPREINTE_ETAT, et sans elle l'état n'est jamais repris.
declare const __EMPREINTE_ETAT__: string | undefined;
export const codeConstruit = (): string | null =>
  (typeof __EMPREINTE_ETAT__ === 'string' ? __EMPREINTE_ETAT__ : null) ?? process.env.EMPREINTE_ETAT ?? null;

/** Index de la recherche fourni par l'état préparé, par liste d'événements (lu par indexDe de src/lib/recherche.ts). */
export const indexFournis = new WeakMap<object, unknown>();

const dossier = () => process.env.ETAT_DOSSIER || path.join(process.cwd(), DOSSIER_ETAT);
let manifeste: Record<string, string> | null | undefined;
const lus = new Map<string, { etat: EtatPrepare | null; raison: string; ms: number }>();
let instantaneVu: { sha1: string; octets: number } | null | undefined | Promise<unknown>;
let dernier = '';
function noter(ok: boolean, texte: string) {
  if (texte === dernier) return;
  dernier = texte;
  if (ok) console.log(`[etat] ${texte}`); else console.warn(`[etat] ${texte} : préparation à la volée`);
}

// Lecture d'avance (14/12/2026, relecture de l'état : 1,5 s mesurée en production sur une instance neuve). La lecture du
// fichier et sa décompression (0,2 à 0,5 s) partent sur le fil de libuv dès l'arrivée d'une requête de l'agenda
// (middleware), pendant que le fil principal lit le profil dans la base ; l'empreinte de l'instantané embarqué aussi.
// Il ne reste à faire sur le chemin de la page que la désérialisation. Résultat identique : mêmes octets, même lecture.
const bruts = new Map<string, Buffer>();
const enLecture = new Map<string, Promise<void>>();
const JOUR_PARIS_ETAT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
function nomPour(jour: string): string | null {
  if (manifeste === undefined) {
    try { manifeste = JSON.parse(fs.readFileSync(path.join(dossier(), MANIFESTE_ETAT), 'utf8')); }
    catch { manifeste = null; }
  }
  const nom = manifeste?.[jour];
  return nom && /^etat-[\w-]+\.bin$/.test(nom) ? nom : null;
}
/** Lance la lecture et la décompression de l'état de ce jour (par défaut aujourd'hui à Paris) sans bloquer, une fois par
 *  instance. La promesse ne rejette jamais. */
export function prechargerEtat(jour = JOUR_PARIS_ETAT.format(new Date())): Promise<void> {
  try {
    if (process.env.ETAT_PREPARE === 'off' || process.env.INSTANTANE === 'off' || !codeConstruit()) return Promise.resolve();
    const nom = nomPour(jour);
    if (!nom || lus.has(nom)) return Promise.resolve();
    let p = enLecture.get(nom);
    if (!p) {
      const inst = instantaneVu === undefined
        ? (instantaneVu = fs.promises.readFile(cheminInstantane('chercheurs')).then(async b => {
            const h = Buffer.from(await crypto.subtle.digest('SHA-1', b)).toString('hex');
            instantaneVu = { sha1: h, octets: b.length };
          }, () => { instantaneVu = null; }))
        : Promise.resolve();
      const fichier = fs.promises.readFile(path.join(dossier(), nom)).then(decompresser).then(b => { bruts.set(nom, b); }, () => { /* relu de façon synchrone, avec sa raison */ });
      p = Promise.all([inst, fichier]).then(() => {});
      enLecture.set(nom, p);
    }
    return p;
  } catch { return Promise.resolve(); }
}
/** À attendre avant etatPrepare(jour) : la lecture d'avance de ce jour, lancée ici si personne ne l'a fait. */
export const attendreEtat = (jour: string) => prechargerEtat(jour);

/** L'état préparé valable pour ce jour, ou null (raison dans les journaux, une fois par changement). Chaque fichier est lu
 *  une fois par instance. champsDe : la fonction du site, pour le contrôle de 32 champs. */
export function etatPrepare(jour: string, champsDe: (e: Evenement) => Champs): EtatPrepare | null {
  if (process.env.ETAT_PREPARE === 'off') { noter(false, 'coupé (ETAT_PREPARE=off)'); return null; }
  if (process.env.INSTANTANE === 'off') { noter(false, 'instantané coupé (INSTANTANE=off)'); return null; }
  const code = codeConstruit();
  if (!code) { noter(false, 'empreinte du code construit inconnue'); return null; }
  const nom = nomPour(jour);
  if (!nom) { noter(false, `aucun état préparé pour le ${jour}`); return null; }
  let lu = lus.get(nom);
  if (!lu) {
    const t0 = performance.now();
    // Décompressé d'avance par prechargerEtat (sinon, ou s'il a échoué, lu et décompressé ici, comme avant).
    const brut = bruts.get(nom);
    bruts.delete(nom);
    try { lu = { etat: brut ? lireBrut(brut) : decoderEtat(fs.readFileSync(path.join(dossier(), nom))), raison: '', ms: Math.round(performance.now() - t0) }; }
    catch (e) { lu = { etat: null, raison: `${nom} illisible (${(e as Error).message})`, ms: 0 }; }
    lus.set(nom, lu);
  }
  const e = lu.etat;
  if (!e) { noter(false, lu.raison); return null; }
  const node = Number(process.versions.node.split('.')[0]);
  if (e.node !== node) { noter(false, `écrit par Node ${e.node}, lu par Node ${node}`); return null; }
  if (e.code !== code) { noter(false, `préparé par le code ${e.code}, code construit ${code}`); return null; }
  if (!e.jours.includes(jour)) { noter(false, `${nom} ne vaut pas pour le ${jour}`); return null; }
  // Encore en lecture d'avance (etatPrepare appelé sans attendreEtat) : lu ici, comme avant.
  if (instantaneVu === undefined || instantaneVu instanceof Promise) {
    try { const b = fs.readFileSync(cheminInstantane('chercheurs')); instantaneVu = { sha1: empreinteFichier(b), octets: b.length }; }
    catch { instantaneVu = null; }
  }
  if (!instantaneVu || instantaneVu.sha1 !== e.instantane.sha1 || instantaneVu.octets !== e.instantane.octets) {
    noter(false, `préparé pour un autre instantané (${e.genere_le})`); return null;
  }
  if (!instantaneEncoreValable(e.genere_le)) { noter(false, `instantané du ${e.genere_le} périmé`); return null; }
  // Contrôle : 32 champs recalculés par le code présent (rubriques à part, elles dépendent de toute la liste).
  const sans = (c: Champs) => JSON.stringify([c.titre, c.resume, c.mots_cles, c.themes, c.etiquettes, [...c.tout], [...c.propres], c.r]);
  const k = Math.min(32, e.prep.length);
  for (let j = 0; j < k; j++) {
    const x = e.prep[Math.floor(j * e.prep.length / k)];
    if (sans(champsDe(x.e)) !== sans(x.champs)) { noter(false, `champs de ${x.e.id} différents du calcul`); return null; }
  }
  noter(true, `agenda préparé au build repris pour le ${jour} (${e.prep.length} événements, instantané du ${e.genere_le}, relu en ${lu.ms} ms)`);
  return e;
}

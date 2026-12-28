// Instantané de l'agenda public (01/12/2026, alerte Neon à 84 % du transfert mensuel ; choix dans ETAT-DE-L-ART.md,
// « Instantané de l'agenda hors de Neon »). Après chaque collecte, collecte/instantane.ts écrit les événements à venir
// (au format de chargerEvenements) et leurs empreintes sémantiques dans un fichier compressé, envoyé dans le Blob privé
// de Vercel ; le build de Vercel le télécharge et l'embarque dans la fonction (astro.config.mjs, includeFiles).
// Au démarrage, le site le lit sur le disque de la fonction : aucun octet ne sort de Neon pour l'agenda.
// Rien de personnel : seulement les événements publics et leurs empreintes.
//
// Format (version 1) : gzip( "AGI1" + longueur du JSON en uint32 LE + JSON + empreintes brutes en int8, bout à bout ).
// Le JSON porte la date de génération, le modèle et la dimension des empreintes, les événements et l'ordre des empreintes.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { Evenement } from './tri';
import { espaceCourant } from './espace';

export const VERSION_INSTANTANE = 1;
/** Au-delà, l'instantané est jugé périmé (collecte en panne) et le site relit Neon. */
export const AGE_MAX_H = 36;
const MAGIE = Buffer.from('AGI1');

export type Entete = {
  version: number;
  genere_le: string;            // ISO, horloge de la base au début de la lecture
  complet_le: string;           // dernière relecture complète (les passages suivants ne relisent que les modifiés)
  evenements_depuis: string;    // repère des événements modifiés (modifie_le), pour le passage suivant
  vecteurs_depuis: string;      // repère des empreintes recalculées (maj_le), pour le passage suivant
  jour: string;                 // jour de Paris de la génération (bornes des événements à venir)
  modele: string;
  dim: number;
  evenements: Evenement[];
  ids_vecteurs: string[];
  /** Jugements de pertinence mis en commun (036, collecte/juger.ts) des événements de l'instantané :
   *  [sujet (clé, « d: » devant un domaine), id de l'événement, verdict P, V ou H, raison, raison en anglais].
   *  Absent d'un instantané plus ancien (le tri retombe alors sur les règles). Rien de personnel : la clé est un texte. */
  jugements?: [string, string, string, string, string][];
  jugements_depuis?: string;    // repère des jugements écrits (juge_le), pour le passage suivant
  /** Préparation du tri (08/12/2026, preCalculer et preDe dans src/lib/tri.ts) : par événement, dans l'ordre de
   *  evenements, [titre, résumé, mots-clés, étiquettes normalisés, noms propres] ; table des traductions ; version et
   *  empreinte du code qui l'a calculée. Absente d'un instantané plus ancien : le tri calcule tout à la volée. */
  pre?: { version: number; code: string; n: number; champs: [string, string, string[], string, string[]][]; traductions: [string, string][] };
  /** Champs propres aux sorties d'un espace grand public (V4, 09/12/2026 ; colonnes de la migration 051) : par sortie,
   *  dans l'ordre de evenements, [trajet en minutes depuis le centre de l'espace, producteur de la fiche, date de mise à
   *  jour chez la source, familles, enfants, moment, week-end]. Absent chez les chercheurs (et d'un instantané plus ancien du
   *  Var) : rien ne change pour eux. Le producteur et la date sont ceux que la Licence Ouverte Etalab demande d'afficher. */
  sorties?: LigneSortie[];
  /** Suggestions de l'accueil du Var (11/12/2026, collecte/var-suggestions.ts, src/lib/var-suggestions.ts) : thèmes des
   *  mêmes sorties, voisins par le sens, noms réels à l'affiche. Calculées hors ligne à chaque collecte du Var. */
  suggestions?: import('./var-suggestions').Suggestions;
  /** Données des pages publiques (28/12/2026, src/lib/pages-publiques.ts) : sources lues, comptes des grands agendas et
   *  chiffres de l'accueil, relus par la collecte pour que ces pages ne réveillent pas Neon. Absent d'un instantané plus ancien. */
  publics?: import('./pages-publiques').Publics;
};
// Depuis le 09/12/2026, quatre champs facultatifs en fin de ligne (collecte/var-themes.ts) : thèmes fins, public
// ('enfants' | 'tout' | 'adultes'), âges [min, max] si la source les donne, origine des thèmes ('r' règles, 's' sens, '').
// Puis, depuis le 09/12/2026 (collecte/var_fiches.py), la réservation : [état ('reservation' | 'libre' | ''), lien, téléphone],
// ou null si la source n'en dit rien.
// Puis, depuis le 10/12/2026 (collecte/var_fiches.py, collecte/var-phrases.ts), la phrase de présentation : [texte, origine]
// ('source' : phrase de l'organisateur, 'modele' : rédigée par un modèle d'après la page et contrôlée), ou null.
export type Reservation = [string, string, string];
export type PhraseSortie = [string, 'source' | 'modele'];
export type LigneSortie = [number | null, string, string | null, string[], boolean | null, string, boolean | null,
  string[]?, string?, ([number | null, number | null] | null)?, string?, (Reservation | null)?, (PhraseSortie | null)?];
export type Sortie = { trajet_min: number | null; producteur: string; source_maj: string | null; familles: string[];
  enfants: boolean | null; moment: string; week_end: boolean | null; themes: string[]; public: string; ages: [number | null, number | null] | null; origine: string;
  reservation: Reservation | null; phrase: string; phraseOrigine: 'source' | 'modele' | '' };
/** Les champs de sortie d'un instantané, par identifiant (vide chez les chercheurs). */
export function sortiesDe(inst: Pick<Entete, 'evenements' | 'sorties'> | null): Map<string, Sortie> {
  const m = new Map<string, Sortie>();
  if (!inst?.sorties) return m;
  inst.sorties.forEach((l, i) => {
    const e = inst.evenements[i];
    if (!e) return;
    m.set(e.id, { trajet_min: l[0], producteur: l[1], source_maj: l[2], familles: l[3], enfants: l[4], moment: l[5], week_end: l[6],
      themes: l[7] ?? [], public: l[8] ?? (l[4] ? 'enfants' : 'tout'), ages: l[9] ?? null, origine: l[10] ?? '', reservation: l[11] ?? null,
      phrase: l[12]?.[0] ?? '', phraseOrigine: l[12]?.[1] ?? '' });
  });
  return m;
}
/** Lit les champs de sortie des événements d'un espace grand public, dans l'ordre donné. Chez les chercheurs : undefined,
 *  sans aucune requête (l'instantané des chercheurs garde exactement son contenu d'avant). */
export async function chargerSorties(c: { query: (q: string, v: unknown[]) => Promise<{ rows: any[] }> }, espace: string, ids: string[]): Promise<LigneSortie[] | undefined> {
  if (espace === 'chercheurs' || !ids.length) return undefined;
  // Réservation (migration 053) et phrase (054) lues par to_jsonb : la requête marche avant comme après les migrations (null avant).
  const r = await c.query(`select id, trajet_min, producteur, to_char(source_maj, 'YYYY-MM-DD') source_maj, familles, enfants, moment, week_end,
      to_jsonb(e)->>'reservation' resa, to_jsonb(e)->>'reservation_lien' resa_lien, to_jsonb(e)->>'reservation_tel' resa_tel,
      to_jsonb(e)->>'phrase' phrase, to_jsonb(e)->>'phrase_origine' phrase_origine
    from evenements e where espace = $1 and id = any($2)`, [espace, ids]);
  const parId = new Map(r.rows.map(x => [x.id as string, x]));
  return ids.map(id => {
    const x = parId.get(id);
    if (!x) return [null, '', null, [], null, '', null];
    const l: LigneSortie = [x.trajet_min == null ? null : Number(x.trajet_min), x.producteur ?? '', x.source_maj ?? null, x.familles ?? [], x.enfants ?? null, x.moment ?? '', x.week_end ?? null];
    if (x.resa || x.resa_lien || x.resa_tel) l[11] = [x.resa ?? '', x.resa_lien ?? '', x.resa_tel ?? ''];
    if (x.phrase && (x.phrase_origine === 'source' || x.phrase_origine === 'modele')) l[12] = [x.phrase, x.phrase_origine];
    return l;
  });
}
export type Instantane = Entete & { vecteurs: Map<string, Int8Array> };

export function encoder(e: Omit<Entete, 'version' | 'dim' | 'ids_vecteurs'>, vecteurs: Map<string, Int8Array>): Buffer {
  const ids = [...vecteurs.keys()];
  const dim = ids.length ? vecteurs.get(ids[0])!.length : 0;
  for (const id of ids) if (vecteurs.get(id)!.length !== dim) throw new Error(`empreinte de ${id} : dimension ${vecteurs.get(id)!.length} au lieu de ${dim}`);
  const json = Buffer.from(JSON.stringify({ version: VERSION_INSTANTANE, ...e, dim, ids_vecteurs: ids }));
  const long = Buffer.alloc(4); long.writeUInt32LE(json.length);
  const vec = Buffer.alloc(ids.length * dim);
  ids.forEach((id, i) => { const v = vecteurs.get(id)!; vec.set(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), i * dim); });
  return zlib.gzipSync(Buffer.concat([MAGIE, long, json, vec]), { level: 9 });
}

/** Décode et contrôle un instantané ; lève une erreur parlante s'il est invalide. */
export function decoder(gz: Buffer): Instantane {
  const b = zlib.gunzipSync(gz);   // le CRC de gzip détecte un fichier tronqué ou abîmé
  if (b.length < 8 || !b.subarray(0, 4).equals(MAGIE)) throw new Error('signature absente');
  const n = b.readUInt32LE(4);
  if (8 + n > b.length) throw new Error('entête tronqué');
  const e = JSON.parse(b.subarray(8, 8 + n).toString('utf8')) as Entete;
  if (e.version !== VERSION_INSTANTANE) throw new Error(`version ${e.version} (attendue ${VERSION_INSTANTANE})`);
  if (!Array.isArray(e.evenements) || !e.evenements.length) throw new Error('aucun événement');
  if (e.evenements.some(x => !x || typeof x.id !== 'string' || typeof x.titre !== 'string' || typeof x.date_debut !== 'string')) throw new Error('événement mal formé');
  if (Number.isNaN(Date.parse(e.genere_le))) throw new Error('date de génération illisible');
  const brut = b.subarray(8 + n);
  if (!Array.isArray(e.ids_vecteurs) || brut.length !== e.ids_vecteurs.length * e.dim) throw new Error(`empreintes : ${brut.length} octets pour ${e.ids_vecteurs?.length} x ${e.dim}`);
  const tout = new Int8Array(brut.buffer.slice(brut.byteOffset, brut.byteOffset + brut.byteLength));
  const vecteurs = new Map<string, Int8Array>();
  e.ids_vecteurs.forEach((id, i) => vecteurs.set(id, tout.subarray(i * e.dim, (i + 1) * e.dim)));
  return { ...e, vecteurs };
}

/** Mêmes bornes que chargerEvenements (R15 : appel ou financement clos écarté), pour un autre jour que celui de la génération. */
export function aVenir(e: Evenement, jour: string) {
  if (!((e.date_fin ?? e.date_debut) >= jour || (e.date_limite != null && e.date_limite >= jour))) return false;
  return !((e.type === 'appel' || e.type === 'financement') && e.date_limite != null && e.date_limite < jour);
}

export const FICHIER_INSTANTANE = 'instantane/agenda.bin.gz';
/** 049 (espaces, 08/12/2026) : un instantané par espace. Celui des chercheurs garde son nom ; les autres
 *  s'appellent agenda-<espace>.bin.gz (même nom dans le Blob, collecte/instantane.ts avec ESPACE). */
export const fichierInstantane = (espace: string) => espace === 'chercheurs' ? FICHIER_INSTANTANE : `instantane/agenda-${espace}.bin.gz`;
export const cheminInstantane = (espace: string) => (espace === 'chercheurs' && process.env.INSTANTANE_FICHIER) || path.join(process.cwd(), fichierInstantane(espace));

const lus = new Map<string, { inst: Instantane | null; raison: string; ms: number }>();
const derniersEtats = new Map<string, string>();
/** L'instantané embarqué, ou null s'il manque, est invalide ou a plus de AGE_MAX_H heures (raison dans les journaux,
 *  une fois par changement d'état). INSTANTANE=off le coupe sans redéployer autre chose. Lu une seule fois par instance. */
export function instantane(espace: string = espaceCourant()): Instantane | null {
  if (process.env.INSTANTANE === 'off') return etat(espace, null, 'coupé (INSTANTANE=off)');
  let lu = lus.get(espace);
  if (!lu) {
    const t0 = performance.now();
    try {
      const inst = decoder(fs.readFileSync(cheminInstantane(espace)));
      lu = { inst, raison: '', ms: Math.round(performance.now() - t0) };
    } catch (e) {
      const err = e as NodeJS.ErrnoException;
      lu = { inst: null, raison: err.code === 'ENOENT' ? 'fichier absent' : `invalide (${err.message})`, ms: Math.round(performance.now() - t0) };
    }
    lus.set(espace, lu);
  }
  if (!lu.inst) return etat(espace, null, lu.raison);
  const ageH = (Date.now() - Date.parse(lu.inst.genere_le)) / 3600_000;
  if (ageH > AGE_MAX_H) return etat(espace, null, `périmé (${Math.round(ageH)} h, généré le ${lu.inst.genere_le})`);
  return etat(espace, lu.inst, `lu en ${lu.ms} ms : ${lu.inst.evenements.length} événements, ${lu.inst.vecteurs.size} empreintes, généré le ${lu.inst.genere_le}`);
}
/** LOG16 (revue du 14/12/2026, espaces grand public) : l'instantané lu sur le disque, même périmé (null s'il manque, est
 *  invalide ou coupé). Le Var n'a pas de repli Neon : deux redéploiements du soir ratés vidaient var.auxaguets.org. Il garde
 *  donc le dernier instantané valide, dont les sorties passées sont écartées au jour près, et affiche sa date. */
export function instantaneMemePerime(espace: string): Instantane | null {
  return instantane(espace) ?? (process.env.INSTANTANE === 'off' ? null : lus.get(espace)?.inst ?? null);
}
function etat(espace: string, inst: Instantane | null, texte: string) {
  const cle = (inst ? 'ok ' : 'neon ') + texte.replace(/\d+ h,/, '');
  if (cle !== derniersEtats.get(espace)) {
    derniersEtats.set(espace, cle);
    const qui = espace === 'chercheurs' ? '' : ` ${espace}`;
    if (inst) console.log(`[instantane${qui}] ${texte}`);
    else console.warn(`[instantane${qui}] ${texte} : ${espace === 'chercheurs' ? "l'agenda est relu dans Neon" : texte.startsWith('périmé') ? 'le dernier instantané reste affiché, avec sa date' : 'aucune sortie à afficher'}`);
  }
  return inst;
}
/** Même règle que instantane() pour un instantané déjà contrôlé (agenda préparé au build, src/lib/etat-prepare.ts) : coupé
 *  par INSTANTANE=off ou plus vieux que AGE_MAX_H heures, il ne vaut plus et l'agenda est relu dans Neon. */
export const instantaneEncoreValable = (genere_le: string) =>
  process.env.INSTANTANE !== 'off' && (Date.now() - Date.parse(genere_le)) / 3600_000 <= AGE_MAX_H;
/** Pour l'en-tête de diagnostic : « instantane <date> » ou « neon ». */
export const sourceAgenda = () => { const i = instantane(); return i ? `instantane ${i.genere_le}` : 'neon'; };

// Laboratoire ou établissement de la personne (P8-03, passe 8, 02/12/2026, accord de Nathan). Raisonnement et choix :
// ETAT-DE-L-ART.md, « Passe 8 : rappel, bruit, laboratoire et poste ». Le profil garde, pour chaque structure choisie, ce
// qu'il faut pour la reconnaître dans un événement (sigle, nom, site, tutelles), copié du référentiel app.structures au
// moment du choix : aucune lecture de la base au tri. Une saisie libre n'a que son libellé.
// Règle : le laboratoire pondère, il ne remplace pas les sujets. Rien n'entre dans la liste par le seul laboratoire.
import { normaliser, type Evenement } from './tri';
import { chercherLieu } from './lieux';

/** lat, lon, commune (11/12/2026, départ par défaut) : centre de la commune de la structure, arrondi au kilomètre, trouvé
 *  dans la Base adresse à partir de sa ville. C'est une donnée de la structure, jamais le départ choisi par la personne. */
export type Labo = { libelle: string; id?: string; genre?: 'labo' | 'etab' | 'organisme'; sigle?: string; nom?: string; ville?: string; site?: string; tutelles?: string[];
  lat?: number; lon?: number; commune?: string };
export const LABOS_MAX = 3;

/** Organismes nationaux : une tutelle CNRS ne rapproche pas tous les événements du CNRS. */
const ORGANISMES = /^(centre national de la recherche scientifique|institut national de la sante|institut national de recherche pour l agriculture|institut de recherche pour le developpement|institut national de recherche en (informatique|sciences et technologies du numerique)|commissariat a l energie|institut national d etudes demographiques|centre national d etudes spatiales)/;
const hoteDe = (u: string) => { try { return new URL(/^https?:/i.test(u) ? u : 'http://' + u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
/** Nom sans numéro d'unité (« UMR 5317 - Institut d'histoire… » -> « institut d histoire … »). */
const nomPropre = (n: string) => normaliser(n).replace(/\b(umr|ur|ea|usr|ups|umi|ufr|fre|gdr|ifr|sfr|inserm|u)\s*\d+\b/g, ' ').replace(/\s+/g, ' ').trim();
const SIGLES_VIDES = new Set(['ufr', 'umr', 'msh', 'univ', 'universite', 'cnrs', 'iut', 'ecole', 'labo', 'centre', 'institut', 'ens']);
const echapper = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

type Motif = { re?: RegExp; nom?: string; hote?: string };
function motifsDe(sigle: string | undefined, nom: string | undefined, site: string | undefined): Motif[] {
  const m: Motif[] = [];
  const s = (sigle ?? '').trim();
  const sn = normaliser(s);
  if (sn && !SIGLES_VIDES.has(sn)) {
    const corps = '(^|[^\\p{L}\\p{N}])' + echapper(s) + '($|[^\\p{L}\\p{N}])';
    // Un sigle de 4 lettres et plus se reconnaît sans tenir compte de la casse (« CeRCriD » et « CERCRID ») ; de 3 lettres,
    // seulement écrit tel quel en capitales (« ACT » n'est pas « act »).
    if (sn.replace(/ /g, '').length >= 4) m.push({ re: new RegExp(corps, 'iu') });
    else if (sn.length === 3 && s === s.toUpperCase()) m.push({ re: new RegExp(corps, 'u') });
  }
  const n = nomPropre(nom ?? '');
  if (n.split(' ').length >= 3 && n.length >= 15) m.push({ nom: ' ' + n + ' ' });
  const h = site ? hoteDe(site) : '';
  if (h && h.includes('.')) m.push({ hote: h });
  return m;
}
const touche = (mo: Motif[], texte: string, texteN: string, hote: string) => mo.some(x =>
  (x.re && x.re.test(texte)) || (x.nom && texteN.includes(x.nom)) || (x.hote && hote && (hote === x.hote || hote.endsWith('.' + x.hote))));

// Lenteur de /agenda (07/12/2026) : le rapprocheur est refait à chaque page, et normalisait le texte des 9 600 événements à
// chaque fois (190 ms par page). Les textes normalisés sont gardés par événement, d'une page à l'autre.
const textesMemo = new WeakMap<object, { texte: string; texteN: string; hote: string; lieuTitre: string; lieuTitreN: string }>();
// 21/12/2026 (lenteur du premier tri d'une instance : 0,45 s mesurées à normaliser ces textes pour les 9 500 événements) :
// les textes normalisés sont calculés au build (agenda préparé, version 5) et repris par amorcerTextesLabo.
/** Textes normalisés d'un événement pour le rapprochement des structures : [texteN, lieuTitreN, hote]. */
export function textesLaboPourEtat(e: Evenement): [string, string, string] {
  const x = textesDe(e);
  return [x.texteN, x.lieuTitreN, x.hote];
}
export function amorcerTextesLabo(evs: Evenement[], r: [string, string, string][]) {
  evs.forEach((e, i) => {
    const [texteN, lieuTitreN, hote] = r[i];
    textesMemo.set(e, { texte: texteDe(e), texteN, hote, lieuTitre: `${e.lieu} | ${e.titre}`, lieuTitreN });
  });
}
const texteDe = (e: Evenement) => `${e.titre} | ${e.lieu} | ${e.intervenants} | ${(e.resume ?? '').slice(0, 600)}`;
const sansMentionsMemo = new WeakMap<object, { texte: string; texteN: string }>();
function textesDe(e: Evenement) {
  let x = textesMemo.get(e);
  if (!x) {
    const texte = texteDe(e);
    x = { texte, texteN: ' ' + normaliser(texte) + ' ', hote: hoteDe(e.lien ?? ''), lieuTitre: `${e.lieu} | ${e.titre}`, lieuTitreN: ' ' + normaliser(`${e.lieu} ${e.titre}`) + ' ' };
    textesMemo.set(e, x);
  }
  return x;
}
export type Rapprocheur = (e: Evenement) => 'labo' | 'etab' | null;
/** E5 (passe C2, 21/12/2026) : « Organisé par ton laboratoire (IAB) » sur un séminaire du LBMC de Lyon dont seul l'orateur
 *  vient de l'IAB. Le sigle était cherché aussi dans les intervenants et le résumé. Avec organise = true, seuls le titre, le
 *  lieu et le site de l'événement comptent : c'est ce qui dit qui organise ou accueille. */
type OptionsRapprocheur = { organise?: boolean };
function textesOrganise(e: Evenement) {
  let x = sansMentionsMemo.get(e);
  if (!x) { const texte = `${e.titre} | ${e.lieu}`; x = { texte, texteN: ' ' + normaliser(texte) + ' ' }; sansMentionsMemo.set(e, x); }
  return x;
}
/** Fonction qui dit si un événement est organisé par (ou se tient dans) une structure de la personne : 'labo' pour son
 *  laboratoire (ou l'établissement qu'elle a choisi lui-même), 'etab' pour un établissement de tutelle de son laboratoire. */
// 21/12/2026 (lenteur) : un tri en fabriquait trois ou quatre pour les mêmes structures (deux classements, le classement par
// Opus), chacun repassant tous les événements à ses expressions ; la même liste de structures rend la même fonction, avec sa
// mémoire par événement (les structures ne changent pas son résultat d'une page à l'autre).
const rapprocheurs = new Map<string, Rapprocheur | null>();
export function rapprocheur(labos: Labo[] | null | undefined, opts: OptionsRapprocheur = {}): Rapprocheur | null {
  const cle = JSON.stringify(labos ?? null) + (opts.organise ? '|organise' : '');
  if (rapprocheurs.has(cle)) return rapprocheurs.get(cle)!;
  if (rapprocheurs.size > 500) rapprocheurs.clear();
  const r = fabriquerRapprocheur(labos, opts);
  rapprocheurs.set(cle, r);
  return r;
}
function fabriquerRapprocheur(labos: Labo[] | null | undefined, opts: OptionsRapprocheur): Rapprocheur | null {
  const l = (labos ?? []).filter(x => x && (x.libelle || x.nom));
  if (!l.length) return null;
  const directs: Motif[] = [], tutelles: Motif[] = [];
  for (const x of l) {
    if (x.id) directs.push(...motifsDe(x.sigle, x.nom, x.site));
    else {
      // Saisie libre : un mot en capitales est un sigle, le tout un nom.
      const t = x.libelle.trim();
      const sig = t.split(/[\s,;()]+/).find(w => /^\p{Lu}[\p{Lu}\p{N}-]{2,}$/u.test(w));
      directs.push(...motifsDe(sig, t, undefined));
    }
    for (const tu of x.tutelles ?? []) if (!ORGANISMES.test(normaliser(tu))) tutelles.push(...motifsDe(undefined, tu, undefined));
  }
  if (!directs.length && !tutelles.length) return null;
  const memo = new WeakMap<object, 'labo' | 'etab' | null>();
  return (e: Evenement) => {
    const deja = memo.get(e); if (deja !== undefined) return deja;
    const x = textesDe(e);
    const o = opts.organise ? textesOrganise(e) : x;
    const r = touche(directs, o.texte, o.texteN, x.hote) ? 'labo'
      : tutelles.length && touche(tutelles, x.lieuTitre, x.lieuTitreN, '') ? 'etab' : null;
    memo.set(e, r);
    return r;
  };
}

/** Lit la valeur gardée dans le profil (jsonb) : 3 structures au plus, libellé obligatoire. */
export function labosDe(v: unknown): Labo[] {
  const l = Array.isArray(v) ? v : [];
  return l.filter((x: any) => x && typeof x.libelle === 'string' && x.libelle.trim().length >= 2).slice(0, LABOS_MAX).map((x: any) => ({
    libelle: String(x.libelle).trim().slice(0, 160), ...(x.id ? { id: String(x.id).slice(0, 60) } : {}),
    ...(['labo', 'etab', 'organisme'].includes(x.genre) ? { genre: x.genre } : {}),
    ...(x.sigle ? { sigle: String(x.sigle).slice(0, 40) } : {}), ...(x.nom ? { nom: String(x.nom).slice(0, 200) } : {}),
    ...(x.ville ? { ville: String(x.ville).slice(0, 80) } : {}), ...(x.site ? { site: String(x.site).slice(0, 120) } : {}),
    ...(Array.isArray(x.tutelles) ? { tutelles: x.tutelles.slice(0, 6).map((t: unknown) => String(t).slice(0, 160)) } : {}),
    ...(coordonnee(x.lat, 90) != null && coordonnee(x.lon, 180) != null && x.ville
      ? { lat: coordonnee(x.lat, 90)!, lon: coordonnee(x.lon, 180)!, ...(x.commune ? { commune: String(x.commune).slice(0, 120) } : {}) } : {}),
  }));
}
const coordonnee = (v: unknown, max: number) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max ? Math.round(v * 100) / 100 : null;

// ---------- Départ par défaut : la ville du laboratoire (11/12/2026, décision de Nathan) ----------
// Mesuré le 10/12/2026 : un professeur de droit avait passé l'écran du trajet mais choisi son laboratoire (CMH, Malakoff).
// Sans départ, son agenda et son mail n'avaient aucune limite de distance (Chișinău, Rome, Buenos Aires mêlés à Paris).
// Quand la personne n'a choisi aucun départ, la commune de son premier laboratoire dont la ville est connue en tient lieu.
// Ce départ n'est jamais écrit dans profils.depart_* : il est recalculé à chaque lecture (lireProfil), marqué
// depart_origine = 'labo', et disparaît dès qu'un départ est choisi. Seules les coordonnées de la commune sont gardées,
// dans la structure elle-même (profils.labos), pour ne pas interroger la Base adresse à chaque page.

/** Premier laboratoire dont la ville est connue (plusieurs laboratoires : le premier). */
export const laboDeDepart = (labos: Labo[] | null | undefined) => (labos ?? []).find(l => l.ville && l.ville.trim());

/** Complète les coordonnées de la commune du laboratoire de départ (Base adresse, commune seule, délai borné). change :
 *  quelque chose a été trouvé, à garder dans le profil. Une panne ou un délai dépassé laisse les labos tels quels. */
export async function localiserLabo(labos: Labo[], delaiMs = 1500): Promise<{ labos: Labo[]; change: boolean }> {
  const l = laboDeDepart(labos);
  if (!l || l.lat != null) return { labos, change: false };
  const pt = await chercherLieu(l.ville!, AbortSignal.timeout(delaiMs)).catch(() => null);
  if (!pt) return { labos, change: false };
  return { labos: labos.map(x => x === l ? { ...x, lat: pt.lat, lon: pt.lon, commune: pt.libelle } : x), change: true };
}

/** Nom court de la commune de départ tirée du laboratoire (« Malakoff »), ou null. */
export const villeDuLabo = (l: Labo | undefined) => l ? (l.commune || l.ville || '').replace(/\s*\(.*\)$/, '').trim() || null : null;

/** Libellé d'une structure du référentiel : « SIGLE, nom (ville) ». */
export const libelleStructure = (s: { sigle?: string; nom: string; ville?: string }) =>
  [s.sigle && normaliser(s.sigle) !== normaliser(s.nom) ? s.sigle : '', s.nom].filter(Boolean).join(', ') + (s.ville ? ` (${s.ville})` : '');

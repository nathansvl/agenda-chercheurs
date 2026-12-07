// Laboratoire ou établissement de la personne (P8-03, passe 8, 02/12/2026, accord de Nathan). Raisonnement et choix :
// ETAT-DE-L-ART.md, « Passe 8 : rappel, bruit, laboratoire et poste ». Le profil garde, pour chaque structure choisie, ce
// qu'il faut pour la reconnaître dans un événement (sigle, nom, site, tutelles), copié du référentiel app.structures au
// moment du choix : aucune lecture de la base au tri. Une saisie libre n'a que son libellé.
// Règle : le laboratoire pondère, il ne remplace pas les sujets. Rien n'entre dans la liste par le seul laboratoire.
import { normaliser, type Evenement } from './tri';

export type Labo = { libelle: string; id?: string; genre?: 'labo' | 'etab' | 'organisme'; sigle?: string; nom?: string; ville?: string; site?: string; tutelles?: string[] };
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
function textesDe(e: Evenement) {
  let x = textesMemo.get(e);
  if (!x) {
    const texte = `${e.titre} | ${e.lieu} | ${e.intervenants} | ${(e.resume ?? '').slice(0, 600)}`;
    x = { texte, texteN: ' ' + normaliser(texte) + ' ', hote: hoteDe(e.lien ?? ''), lieuTitre: `${e.lieu} | ${e.titre}`, lieuTitreN: ' ' + normaliser(`${e.lieu} ${e.titre}`) + ' ' };
    textesMemo.set(e, x);
  }
  return x;
}
export type Rapprocheur = (e: Evenement) => 'labo' | 'etab' | null;
/** Fonction qui dit si un événement est organisé par (ou se tient dans) une structure de la personne : 'labo' pour son
 *  laboratoire (ou l'établissement qu'elle a choisi lui-même), 'etab' pour un établissement de tutelle de son laboratoire. */
export function rapprocheur(labos: Labo[] | null | undefined): Rapprocheur | null {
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
    const r = touche(directs, x.texte, x.texteN, x.hote) ? 'labo'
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
  }));
}

/** Libellé d'une structure du référentiel : « SIGLE, nom (ville) ». */
export const libelleStructure = (s: { sigle?: string; nom: string; ville?: string }) =>
  [s.sigle && normaliser(s.sigle) !== normaliser(s.nom) ? s.sigle : '', s.nom].filter(Boolean).join(', ') + (s.ville ? ` (${s.ville})` : '');

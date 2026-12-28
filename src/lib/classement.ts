// Classement par profil fait par Claude Opus 5.5 (A1), posé sur le tri A2 (02/12/2026, choix de Nathan après l'essai à
// l'aveugle : 7,1 pertinents sur les 10 premiers contre 3,3 pour le tri en règles seules). Ce module ne fait aucun appel :
// il construit la présélection et la consigne (reprise mot pour mot de l'essai, travail/essai-a1/appeler.mjs), lit la
// réponse et pose le classement sur la liste. Les appels sont faits par la tâche envoi/classer.ts (API, lots chaque semaine,
// appel direct pour un profil neuf ou modifié), dans le plafond mensuel (poste « classement-profil »).
// Ce qui part chez Anthropic : disciplines, sujets, ville de départ et trajet, personnes suivies, langue ; jamais le nom ni
// l'adresse mail (page de confidentialité et accueil, dans les 5 langues).
import crypto from 'node:crypto';
import { TEMPS, type Profil } from './profil';
import { distanceKm } from './lieux';
import { classerA2, A2, estEcheance, toleranceLointains, dansTrajet, dansExceptionnel, similarite, trajetDe, rechercherPreselection, trieBrut, aujourdhui, normaliser, ordreP3Actif, journeeOuPlus, type Donnees, type Sujet, type Trie } from './tri';
import { rechercher } from './recherche';
import { rapprocheur } from './labo';
import { libellePoste, preferencesPostes } from './poste';

export const MODELE_CLASSEMENT = 'claude-opus-5-5';
/** Taille de la présélection envoyée à Opus. 07/12/2026, décision de Nathan (QCM) : 300 vers 600 (rappel mesuré sur la
 *  référence du 02/12 : 83,0 % vers 88,5 %, 89,7 % avec les jugements à n = 250 ; travail/rappel/, ETAT-DE-L-ART.md
 *  « Rappel de la présélection »). Bornes liées : vus ≤ 800 dans app.classement_enregistrer (migration 047). */
export const PRESELECTION_MAX = 600;
/** Note minimale d'un candidat de la présélection (A2 garde 0,30 pour la liste) : plus large, Opus fait le tri. */
export const PLANCHER_PRESELECTION = 0.1;
/** Note à partir de laquelle un candidat entre d'office dans la présélection (réglée le 02/12 : plafond de rappel 87 %). */
export const GARDE_PRESELECTION = 0.6;

/** ancien : choix d'un classement précédent qu'Opus n'a pas repris (P7-01) ; gardé dans « À côté », sans ligne. */
export type ChoixOpus = { id: string; rang: number; bande: 'coeur' | 'cote'; pourquoi: string; ancien?: boolean;
  /** P1 (K16, 28/12/2026, éteint) : note d'Opus de 0 à 3 quand il a noté toute la présélection (consignesNotation). Un item
   *  noté 0 ou 1 n'est pas un choix : il garde seulement sa note (événement vu, rangé après les choix). */
  note?: number; faisable?: 'oui' | 'deplacement' | 'visio' | 'non' };
export type Classement = { cree_le: string; empreinte: string; items: ChoixOpus[]; vus: string[] };

/** Empreinte du profil tel qu'Opus le voit : un classement fait sur un autre profil est à refaire.
 *  P7-01 (passe 7, 02/12/2026) : le format et les types ne comptent plus. Ce sont des filtres de la page (un événement
 *  filtré quitte la liste, un type rajouté revient par A2 sous les choix), et les changer faisait refondre toute la liste
 *  jusqu'au classement suivant. Un classement fait avec l'ancienne empreinte (empreinteProfilV1) reste à jour. */
export function empreinteProfil(p: Profil) {
  // P8-03 : laboratoire et poste comptent seulement quand ils sont remplis (un profil sans eux garde son empreinte, donc
  // son classement : rien n'est reclassé ni payé pour les comptes qui ne les renseignent pas).
  const lp = (p.labos?.length || p.postes?.length) ? [(p.labos ?? []).map(l => l.id ?? l.libelle).sort(), [...(p.postes ?? [])].sort()] : [];
  const t = JSON.stringify(['v2', p.discipline, [...p.mots].sort(), p.depart_libelle, p.transport, p.temps_max_min, p.temps_exception_min, [...p.suivies].sort(), p.langue, ...lp, ...(p.sans_tgv ? ['sans_tgv'] : [])]);
  return crypto.createHash('sha1').update(t).digest('hex').slice(0, 16);
}
export function empreinteProfilV1(p: Profil) {
  const t = JSON.stringify([p.discipline, [...p.mots].sort(), p.depart_libelle, p.transport, p.temps_max_min, p.temps_exception_min, [...p.suivies].sort(), p.langue, [...p.types].sort(), p.format, ...(p.sans_tgv ? ['sans_tgv'] : [])]);
  return crypto.createHash('sha1').update(t).digest('hex').slice(0, 16);
}
/** Le classement enregistré sous cette empreinte vaut-il pour le profil tel qu'il est ? */
export const classementAJour = (p: Profil, empreinte: string | null | undefined) => !!empreinte && (empreinte === empreinteProfil(p) || empreinte === empreinteProfilV1(p));
/** F5 (passe C3, 24/12/2026) : « à 3 h, 44, autant qu'avec 2 h ; à 1 h, 43 ; en revenant à 2 h, 48 » (Z6), « 17 à 1 h, 38 à
 *  3 h » (Z7). Les réglages enregistrent chaque clic tout seuls ; selon que l'enregistrement arrivait avant ou après le
 *  compteur, le trajet en base était l'ancien ou le nouveau, le classement passait pour à jour ou périmé, et le même trajet
 *  donnait deux nombres (5 à 15 d'écart mesurés sur les profils C3, travail-c3/sonde-trajet.ts). Le compteur en direct
 *  (E9) garde le classement tant que seul le trajet diffère de celui pour lequel il a été fait, quel qu'il soit : durées,
 *  trajet exceptionnel, transport et case « Sans TGV » sont essayés (moins de 400 empreintes, une fraction de milliseconde). */
export function classementAJourHorsTrajet(p: Profil, empreinte: string | null | undefined) {
  if (!empreinte) return false;
  if (classementAJour(p, empreinte)) return true;
  for (const transport of ['train', 'voiture', 'les_deux'] as const) for (const sans_tgv of [false, true])
    for (const max of TEMPS) for (const exc of TEMPS) {
      if (exc < max) continue;
      if (classementAJour({ ...p, transport, sans_tgv, temps_max_min: max, temps_exception_min: exc } as Profil, empreinte)) return true;
    }
  return false;
}

/** Présélection (environ PRESELECTION_MAX candidats), sur le modèle de l'essai A1 : tout ce qu'A2 note au moins GARDE_PRESELECTION entre d'office
 *  (personnes suivies d'abord, puis par note), puis fusion par rangs réciproques (k = 60) de quatre listes : A2 avec un
 *  plancher bas (trajet exceptionnel et au-delà compris, la consigne dit quand un lointain a sa place), les 70 plus proches
 *  par le sens de chaque sujet et de chaque domaine, et la recherche plein texte de chaque sujet, de ses équivalents et de
 *  chaque personne suivie. Masqués et appels clos retirés. */
export function preselectionner(d: Donnees, p: Profil, sujets: Sujet[], max = PRESELECTION_MAX): Trie[] {
  const a2 = classerA2(d, p, sujets, { plancher: PLANCHER_PRESELECTION });
  const pers = (e: Trie) => e.raisons.some(r => r.genre === 'personne');
  const parId = new Map<string, Trie>(a2.map(e => [e.id, e]));
  const listes: string[][] = [[...a2].sort((a, b) => b.score - a.score).map(e => e.id)];
  for (const s of sujets) {
    if (!s.vec) continue;
    const v: [string, number][] = [];
    for (const x of d.prep) { const sim = similarite(s.vec, x); if (sim != null) v.push([x.e.id, sim]); }
    listes.push(v.sort((a, b) => b[1] - a[1]).slice(0, 70).map(x => x[0]));
  }
  const requetes = new Set<string>();
  for (const s of sujets) if (!s.domaine) { requetes.add(s.mot); [...s.affichage.values()].slice(0, 6).forEach(x => requetes.add(x)); }
  p.suivies.forEach(x => requetes.add(x));
  for (const q of requetes) { const r = rechercherPreselection(d, p, q, {}, 40); r.forEach(e => { if (!parId.has(e.id)) parId.set(e.id, e); }); listes.push(r.map(e => e.id)); }
  const score = new Map<string, number>();
  for (const l of listes) l.forEach((id, i) => score.set(id, (score.get(id) ?? 0) + 1 / (60 + i + 1)));
  const jour = aujourdhui();
  const evs = new Map(d.prep.map(x => [x.e.id, x.e]));
  const valable = (id: string) => { const e = evs.get(id); return !!e && d.avis.get(id) !== 'pas_pour_moi' && !((e.type === 'appel' || e.type === 'financement') && e.date_limite != null && e.date_limite < jour); };
  const garde = a2.filter(e => (pers(e) || e.score >= GARDE_PRESELECTION * 5) && valable(e.id)).sort((a, b) => Number(pers(b)) - Number(pers(a)) || b.score - a.score).map(e => e.id);
  const dejaGarde = new Set(garde);
  const reste = [...score].filter(([id]) => !dejaGarde.has(id) && valable(id)).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  // P7-05 (passe 7, 02/12/2026) : « Digital Tuesdays », séminaire du CERCRID à 10 min, n'était proposé ni à P6, ni à P7,
  // ni à P10 : la présélection ne réservait aucune place à ce qui se passe sur place (0 des 44 événements à moins de 30 min
  // de Saint-Étienne présélectionnés pour P6 et P7). Jusqu'à 50 événements à 30 min au plus, rangés par leur meilleure
  // proximité de sens avec un sujet ou un domaine, entrent juste après les gardés d'office ; Opus décide ensuite, en
  // voyant le lieu (diagnostic : travail/p705/contrefactuel.ts, rangs 263 à 299 pour les trois profils).
  const depart = p.depart_lat != null && p.depart_lon != null ? { lat: p.depart_lat, lon: p.depart_lon } : null;
  let locaux: string[] = [];
  if (depart) {
    const proches: [string, number][] = [];
    for (const x of d.prep) {
      const e = x.e;
      if (e.en_ligne || e.lat == null || e.lon == null || dejaGarde.has(e.id) || !valable(e.id)) continue;
      if (p.types?.length && !p.types.includes(e.type)) continue;
      if (distanceKm(depart, { lat: e.lat, lon: e.lon }) > 40) continue;
      const t = trajetDe(d, p, e, depart);
      if (t.minutes == null || (t.minutesMax ?? t.minutes) > 30) continue;
      let mieux = -1;
      for (const s of sujets) { const sim = similarite(s.vec, x); if (sim != null && sim > mieux) mieux = sim; }
      proches.push([e.id, mieux]);
    }
    locaux = proches.sort((a, b) => b[1] - a[1]).slice(0, 50).map(x => x[0]);
  }
  // P8-01 (passe 8, 02/12/2026) : des événements qui disent le sujet mot pour mot n'arrivaient pas jusqu'à Opus (« histoire
  // de la domestication » à 0 alors que la recherche « domestication » en trouve ; le séminaire de Strasbourg sur le
  // salariat des plateformes pour une doctorante qui en fait sa thèse). Chaque sujet passe aussi par la recherche libre de
  // la page (racines, sans accents : src/lib/recherche.ts), et ce qu'elle trouve dans le trajet est réservé comme les
  // événements sur place. Voir sujetsRecherche et reserveRecherche.
  const reserve = reserveRecherche(d, p, sujets, valable, new Set([...garde, ...locaux]));
  // P8-03 : les événements de son laboratoire ou de son établissement (rapprochés par le site, le sigle ou le nom ; voir
  // src/lib/labo.ts) ont jusqu'à 30 places, dans le trajet ou non, rangés par la proximité de sens avec ses sujets. Opus
  // juge : un séminaire de son laboratoire sans rapport avec ses sujets n'a pas à passer en tête.
  const rap = rapprocheur(p.labos);
  let labo: string[] = [];
  if (rap) {
    const pris = new Set([...garde, ...reserve, ...locaux]);
    const l: [string, number][] = [];
    for (const x of d.prep) {
      const e = x.e;
      if (pris.has(e.id) || !valable(e.id) || !rap(e)) continue;
      if (p.types?.length && !p.types.includes(e.type)) continue;
      let mieux = -1;
      for (const s of sujets) { const sim = similarite(s.vec, x); if (sim != null && sim > mieux) mieux = sim; }
      l.push([e.id, mieux + (rap(e) === 'labo' ? 1 : 0)]);
    }
    labo = l.sort((a, b) => b[1] - a[1]).slice(0, 30).map(x => x[0]);
  }
  const dejaReserve = new Set([...locaux, ...reserve, ...labo]);
  return [...garde, ...labo, ...reserve.filter(id => !labo.includes(id)), ...locaux.filter(id => !reserve.includes(id) && !labo.includes(id)), ...reste.filter(id => !dejaReserve.has(id))].slice(0, max).map(id => parId.get(id) ?? trieBrut(d, p, evs.get(id)!));
}

/** Petits mots d'un sujet qui ne disent rien seuls. */
const VIDES_SUJET = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'et', 'en', 'a', 'au', 'aux', 'un', 'une', 'sur', 'pour', 'the', 'of', 'and', 'in']);
/** Recherches lancées pour un sujet : le sujet tel quel ; s'il est fait de plusieurs mots dont certains ne font que
 *  redire la discipline déclarée (« histoire de la domestication » pour une historienne, « droit de la chasse » pour un
 *  juriste), le sujet sans ces mots aussi, mais seulement quand le sujet entier trouve peu (moins de 5 événements). */
export function sujetsRecherche(mot: string, discipline: string, trouves: number): string[] {
  const res = [mot];
  if (trouves >= 5) return res;
  const disc = new Set(normaliser(discipline).split(' ').filter(m => m.length > 2).map(m => m.replace(/s$/, '')));
  const mots = normaliser(mot).split(' ').filter(m => m && !VIDES_SUJET.has(m));
  const reste = mots.filter(m => !disc.has(m.replace(/s$/, '')));
  if (reste.length && reste.length < mots.length) res.push(reste.join(' '));
  return res;
}
/** Plafond de la réserve de la recherche par sujet, et par sujet (un sujet très large, « travail », ne prend pas tout). */
export const RESERVE_RECHERCHE_MAX = 90, RESERVE_PAR_SUJET = 25;
/** P8-01 : événements trouvés par la recherche libre de chaque sujet (pas les domaines), dans le trajet accepté
 *  (trajet exceptionnel compris, ou en ligne, ou visio) ; au-delà, seulement si le sujet est écrit en entier dans le titre
 *  (la consigne laisse Opus prendre un lointain au cœur des sujets). Sujet par sujet, à tour de rôle, dans l'ordre de la
 *  recherche (expression dans le titre d'abord, disciplines du profil, puis date). */
export function reserveRecherche(d: Donnees, p: Profil, sujets: Sujet[], valable: (id: string) => boolean, exclus: Set<string>): string[] {
  const listes: string[][] = [];
  for (const s of sujets) {
    if (s.domaine) continue;
    const l: string[] = [];
    const total = rechercher(d, p, s.mot, {}, 200);
    const requetes = sujetsRecherche(s.mot, p.discipline, total.length);
    const vus = new Set<string>();
    for (const q of requetes) {
      const r = q === s.mot ? total : rechercher(d, p, q, {}, 200);
      const qn = ' ' + normaliser(q) + ' ';
      for (const e of r) {
        if (vus.has(e.id) || exclus.has(e.id) || !valable(e.id)) continue;
        vus.add(e.id);
        if (p.types?.length && !p.types.includes(e.type)) continue;
        const accessible = e.en_ligne || (p.format !== 'sur_place' && e.visio === true) || (e.minutes != null && (dansTrajet(e.minutesMax ?? e.minutes, p.temps_max_min) || dansExceptionnel(e.minutesMax ?? e.minutes, p.temps_exception_min)));
        const auCoeur = (' ' + normaliser(e.titre) + ' ').includes(qn);
        if (!accessible && !auCoeur) continue;
        l.push(e.id);
        if (l.length >= RESERVE_PAR_SUJET) break;
      }
      if (l.length >= RESERVE_PAR_SUJET) break;
    }
    listes.push(l);
  }
  const res: string[] = [], pris = new Set<string>();
  for (let i = 0; res.length < RESERVE_RECHERCHE_MAX && listes.some(l => i < l.length); i++)
    for (const l of listes) { const id = l[i]; if (id && !pris.has(id) && res.length < RESERVE_RECHERCHE_MAX) { pris.add(id); res.push(id); } }
  return res;
}
const h = (m: number | null | undefined) => m == null ? null : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;
const propre = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** P8-14 et P9-05 (passes 8 et 9) : « même thème que l'appel 28 » : une référence interne au classement (code ou numéro de
 *  candidat) affichée sur la fiche. Retirée de la ligne « pourquoi pour toi », la phrase restant lisible. */
export const sansReference = (s: string) => s
  .replace(/\s*\([^()]*\b[cC]\d{2,4}\b[^()]*\)/g, '')
  .replace(/,?\s*(?:comme|même thème que|proche de|voir|cf\.?|avec)\s+(?:l['’]|le |la )?(?:appel|événement|candidat|séminaire|colloque)?\s*(?:n°\s*)?(?:[cC]\d{2,4}|\d{1,3})\b,?/gi, '')
  .replace(/\b[cC]\d{3}\b/g, '').replace(/\s{2,}/g, ' ').replace(/\s+([,.;:])/g, '$1').replace(/^[,;:]\s*/, '').trim()
  .replace(/^./, c => c.toUpperCase());
const TRANSPORT: Record<string, string> = { train: 'train', voiture: 'voiture', les_deux: 'train ou voiture' };
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const dateLongue = (iso: string) => { const [a, m, j] = iso.split('-').map(Number); return `${j === 1 ? '1er' : j} ${MOIS[m - 1]} ${a}`; };

/** P7-08 (passe 7, 02/12/2026) : la ligne « pourquoi pour toi » était en français et au tutoiement dans l'interface anglaise.
 *  La consigne dit la langue de l'interface et le registre de chaque langue (le site tutoie en français, en allemand, en
 *  espagnol et en italien) ; le reste de la consigne est inchangé. [langue dite dans le profil, langue et registre de la ligne] */
export const LANGUE_CONSIGNE: Record<string, [string, string]> = {
  fr: ['français', 'en français, tutoiement'],
  en: ['anglais (lit aussi le français)', "en anglais, en s'adressant à la personne par « you »"],
  de: ['allemand', 'en allemand, tutoiement (« du »)'],
  es: ['espagnol', 'en espagnol, tutoiement (« tú »)'],
  it: ['italien', 'en italien, tutoiement (« tu »)'],
};

/** Mélange reproductible (mulberry32), comme l'essai : l'ordre des candidats ne dit rien au modèle. */
function melanger<T>(l: T[], graine: number) {
  let a = (graine * 2654435761) >>> 0;
  const alea = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const r = [...l];
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(alea() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}

/** Retour donné sur un événement (040, lot des micro-interactions) : « Plus comme ça » (plus) ou « Pas pour moi » (moins). */
export type Gout = { sens: 'plus' | 'moins'; titre: string; type?: string | null };
/** Au plus 12 exemples de chaque sens, les plus récents d'abord : assez pour dessiner un goût, sans noyer les candidats. */
export const GOUTS_MAX = 12;
/** Bloc ajouté à la consigne quand la personne a donné des retours (rien sinon : la consigne validée reste mot pour mot).
 *  Ce ne sont pas des sujets : des exemples, que la consigne demande de lire comme des indices de goût.
 *  Mesuré sur le forfait Max le 02/12/2026 (travail/lot-gouts/, P6, P7 et P10, 3 retours chacun, 2 passages) : une première
 *  rédaction faisait sortir des 20 l'événement aimé (7 cas sur 8) et citer les retours dans « pourquoi pour toi » ; celle-ci
 *  garde l'aimé aux rangs 1 à 4, fait monter ses semblables, sortir ceux du refusé, et la pertinence ne recule pas. */
export function blocGouts(gouts: Gout[]) {
  const plus = gouts.filter(g => g.sens === 'plus').slice(0, GOUTS_MAX), moins = gouts.filter(g => g.sens === 'moins').slice(0, GOUTS_MAX);
  if (!plus.length && !moins.length) return '';
  const NL = String.fromCharCode(10);
  const ligne = (g: Gout) => `  - « ${propre(g.titre).slice(0, 160)} »${g.type ? ` (${g.type})` : ''}`;
  const lignes = [
    '', '', "RETOURS DE LA PERSONNE SUR DES ÉVÉNEMENTS (les plus récents d'abord)",
    ...(plus.length ? ['- Elle en voudrait plus comme ceux-ci (« Plus comme ça ») :', ...plus.map(ligne)] : ["- Aucun « Plus comme ça » pour l'instant."]),
    ...(moins.length ? ["- Ils n'étaient pas pour elle (« Pas pour moi ») :", ...moins.map(ligne)] : ["- Aucun « Pas pour moi » pour l'instant."]),
    "Ce sont des indices sur ses goûts, pas de nouveaux sujets : favorise les candidats qui ressemblent aux premiers par le thème, l'approche ou le format, et fais passer après ceux qui ressemblent aux seconds. Un seul mot commun ne suffit ni à retenir ni à écarter un candidat, et un retour ne fait jamais entrer un candidat éloigné de ses sujets. Un événement marqué « Plus comme ça » qui figure encore parmi les candidats reste un très bon choix : garde-le dans tes 20, à la place que mérite son intérêt. Ces retours servent seulement à choisir et à ordonner : la ligne « pourquoi pour toi » n'en parle jamais (ni « que tu as aimé », ni comparaison avec un événement noté).",
  ];
  return lignes.join(NL);
}

/** Consigne de l'essai A1 (validée à l'aveugle), avec la date du jour. Renvoie aussi la table code -> identifiant.
 *  gouts : retours « Plus comme ça » et « Pas pour moi » (040), ajoutés au profil quand il y en a. */
export function consigneClassement(p: Profil, candidats: Trie[], jour: string, graine = 1, gouts: Gout[] = []) {
  const ordre = melanger(candidats, graine);
  // P8-03 : laboratoire et poste n'ajoutent rien à la consigne quand ils sont vides (elle reste mot pour mot la même).
  const rap = rapprocheur(p.labos);
  const prefs = preferencesPostes(p.postes ?? []);
  const NL = String.fromCharCode(10);
  const lignesProfil = [
    ...(p.labos?.length ? [`- Laboratoire ou établissement : ${p.labos.map(l => l.libelle).join(' ; ')}`] : []),
    ...(p.postes?.length ? [`- Poste : ${p.postes.map(x => libellePoste(x)).join(' ; ')}`] : []),
  ];
  const consignesProfil = [
    ...(p.labos?.length ? ["Un événement organisé par son laboratoire ou son établissement, ou qui se tient dans sa ville, compte nettement plus qu'un autre d'intérêt comparable, et la ligne \"pourquoi pour toi\" peut nommer ce laboratoire ou cet établissement ; mais il n'entre pas s'il est sans rapport avec ses sujets. Ne parle de « ton laboratoire » ou de « ton établissement » que pour un candidat marqué « lien avec la personne » : pour tout autre, n'en dis rien."] : []),
    ...prefs.map(x => x.charAt(0).toUpperCase() + x.slice(1) + ', sans changer ses sujets.'),
  ];
  const code = new Map(ordre.map((e, i) => [e.id, 'c' + String(i + 1).padStart(3, '0')]));
  const fiche = (e: Trie) => {
    const quand = e.type === 'appel' || e.type === 'financement' ? `date limite ${e.date_limite ?? e.date_debut}`
      : `${e.date_debut}${e.date_fin && e.date_fin !== e.date_debut ? ' au ' + e.date_fin : ''}${e.seances?.length > 1 ? ` (${e.seances.length} séances)` : ''}`;
    const ou = e.en_ligne ? 'en ligne' : [propre(e.lieu).slice(0, 60), e.ville, e.pays && e.pays !== 'FR' ? e.pays : ''].filter(Boolean).join(', ') || 'lieu inconnu';
    const trajet = e.en_ligne ? 'à distance' : e.minutes != null ? `${h(e.minutes)} de trajet${e.avion ? ' (avion)' : ''}` : 'trajet inconnu';
    return [`[${code.get(e.id)}] ${propre(e.titre)}`, `type : ${e.type} ; ${quand} ; ${ou} ; ${trajet}${e.visio ? ' ; visio possible' : ''}`,
      e.intervenants ? `intervenants : ${propre(e.intervenants).slice(0, 160)}` : '', `source : ${propre(e.source).slice(0, 60)}`,
      rap ? (rap(e) === 'labo' ? 'lien avec la personne : organisé par son laboratoire ou son établissement, ou dans leurs murs' : rap(e) === 'etab' ? "lien avec la personne : dans l'établissement de son laboratoire" : '') : '',
      e.resume ? `description : ${propre(e.resume).slice(0, 420)}` : 'description : (aucune)'].filter(Boolean).join('\n');
  };
  const texte = `Tu aides une chercheuse ou un chercheur à choisir les événements scientifiques (séminaires, colloques, journées d'étude, soutenances, appels) qui valent la peine pour elle ou lui. Nous sommes le ${dateLongue(jour)}.

PROFIL
- Discipline(s) déclarée(s) : ${p.discipline}
- Sujets d'intérêt : ${p.mots.join(' ; ')}
- Ville de départ : ${p.depart_libelle} ; transport : ${TRANSPORT[p.transport] ?? p.transport}${p.sans_tgv && p.transport !== 'voiture' ? ' (sans TGV : TER et Intercités seuls)' : ''}
- Trajet accepté : ${h(p.temps_max_min)} d'habitude, jusqu'à ${h(p.temps_exception_min)} pour un événement exceptionnel ; les événements en ligne conviennent
- Personnes suivies : ${p.suivies.length ? p.suivies.join(' ; ') : 'aucune'}
- Langue de l'interface : ${(LANGUE_CONSIGNE[p.langue] ?? LANGUE_CONSIGNE.fr)[0]}${lignesProfil.length ? NL + lignesProfil.join(NL) : ''}${blocGouts(gouts)}

CANDIDATS (${ordre.length}, dans un ordre quelconque qui ne veut rien dire)

${ordre.map(fiche).join('\n\n')}

TA TÂCHE
1. Lis le profil en entier, puis tous les candidats.
2. Retiens les 20 meilleurs pour cette personne et classe-les du plus au moins utile. Privilégie ce qui croise plusieurs de ses intérêts, dans sa discipline ou une discipline proche. Un événement d'une discipline lointaine n'entre que s'il touche vraiment plusieurs de ses sujets. Un mot commun pris dans un autre sens (homonymie) ne suffit pas. Écarte aussi un candidat qui ne partage avec le profil qu'un mot large ou un repère géographique : un pays (« États-Unis »), un cadre comme « droit comparé », une « didactique » d'une autre matière que celle de la personne, une étiquette comme « droit animal » posée sur un événement qui n'est pas juridique ; il faut que son objet même rejoigne un de ses sujets. Un événement au-delà du trajet accepté n'entre que s'il est au cœur de ses sujets ou s'il se suit en ligne.${consignesProfil.length ? ' ' + consignesProfil.join(' ') : ''}
3. Sépare-les en deux bandes : "coeur" (au cœur de ses sujets) et "cote" (à côté de ses sujets, voisin mais utile).
4. Pour chacun, écris une ligne "pourquoi pour toi" (20 mots au plus, ${(LANGUE_CONSIGNE[p.langue] ?? LANGUE_CONSIGNE.fr)[1]}) qui dit seulement le lien avec son profil : quel sujet ou quelle personne suivie il rejoint, sous quel angle de sa discipline. La fiche montre déjà le titre, la date, la ville, le lieu et le temps de trajet : ne les reprends jamais. Nomme un intervenant seulement s'il fait partie des personnes suivies. Fonde-toi UNIQUEMENT sur ce que disent le titre, les intervenants et la description du candidat : n'invente aucun fait (intervenant, thème, lieu, date) qui n'y figure pas. Écris de façon neutre : aucun adjectif ni participe accordé au féminin ou au masculin pour parler de la personne, et ne parle de « ta thèse » que si son poste dit qu'elle en prépare une. Ne cite jamais un code ni un numéro de candidat (« c028 », « l'appel 28 ») : la personne ne les voit pas.
5. Utilise seulement les codes de la liste (c001...).

Réponds par un seul objet JSON, sans texte autour ni balises :
{"classement":[{"code":"c123","rang":1,"bande":"coeur","pourquoi":"..."}]}`;
  return { texte, code, ids: ordre.map(e => e.id) };
}
export const SYSTEME_CLASSEMENT = 'Tu classes des événements scientifiques pour une personne précise. Tu réponds uniquement en JSON valide.';

// ---------- P1 (K16, 28/12/2026) : Opus note TOUTE la présélection. Éteint : CLASSEMENT_NOTATION=on l'allume. ----------
// cadrage/k16-classement/mesure-et-ordre.md. Au lieu de choisir 20 candidats sur 600 (liste), Opus donne une note de 0 à 3 à
// chacun, en quatre appels de 150 qui partagent le même début de consigne (profil et tâche, mis en cache), pour limiter le
// biais de position. Les notes 2 et 3 deviennent les choix (rangés par la note), avec leur ligne « pourquoi pour toi » ; les
// notes 0 et 1 suivent l'événement (noteOpus) et servent à l'ordre P3. La consigne vaut, comme les vrais inscrits (H3),
// le même objet vu d'une autre discipline et ce qui sert la carrière selon le poste ; la distance se dit à part (H4).
export const notationActive = () => process.env.CLASSEMENT_NOTATION === 'on';
export const PARTS_NOTATION = 4;
export type NoteOpus = { id: string; note: number; faisable?: ChoixOpus['faisable']; bande: 'coeur' | 'cote'; pourquoi: string; ordre: number };
/** Consignes de notation : un début commun (à mettre en cache) et une partie des candidats par appel. Les fiches des
 *  candidats sont exactement celles de la consigne du classement (consigneClassement). */
export function consignesNotation(p: Profil, candidats: Trie[], jour: string, graine = 1, gouts: Gout[] = [], parts = PARTS_NOTATION) {
  const base = consigneClassement(p, candidats, jour, graine, gouts);
  const t = base.texte;
  const i0 = t.indexOf('\n\nCANDIDATS ('), i1 = t.indexOf('\n\nTA TÂCHE');
  const tete = t.slice(0, i0);
  const blocs = t.slice(t.indexOf('\n\n', i0 + 2) + 2, i1).split(/\n\n(?=\[c\d{3}\])/);
  const regle4 = (/\n4\. Pour chacun, écris une ligne "pourquoi pour toi" \(([^)]*)\)(.*?)\n5\./s.exec(t) ?? []);
  const langue = regle4[1] ?? '20 mots au plus, en français, tutoiement';
  const reglesLigne = (regle4[2] ?? '').trim();
  const reglesChoix = (/\n2\. Retiens les 20 meilleurs[^.]*\. (.*?)\n3\./s.exec(t) ?? [])[1] ?? '';
  const tache = `TA TÂCHE
Tu vas recevoir une partie des candidats présélectionnés pour cette personne (les autres parties sont notées à part, avec la même consigne). Note CHACUN des candidats de ta partie, sans en omettre aucun.
- "note" : 3 « à ne pas manquer pour elle ou lui », 2 « l'intéresse vraiment », 1 « une curiosité, sans plus », 0 « pas pour elle ou lui ».
- "faisable" : "oui" (dans son trajet, en ligne ou en visio), "deplacement" (au-delà de son trajet habituel, mais l'événement vaut le déplacement), "visio" (seulement à distance), "non".
- "bande" : "coeur" (au cœur de ses sujets) ou "cote" (voisin mais utile).
- "pourquoi" : pour une note 2 ou 3 seulement, une ligne (${langue}) ${reglesLigne}
La note dit ce que l'événement vaut pour cette personne. La distance se dit dans "faisable" : elle ne baisse la note que si l'événement ne vaut pas le déplacement (une journée ou un colloque au cœur de ses sujets, ou avec une personne suivie, le vaut souvent ; une séance d'une heure, rarement).
Hors de ses mots exacts, deux familles d'événements comptent souvent pour une chercheuse ou un chercheur : le même objet que le sien vu par une autre discipline, et ce qui sert sa carrière à son poste (soutenances de sa discipline, journées doctorales, écoles d'été, bourses et financements, appels d'une revue de son champ). Note-les pour ce qu'ils lui apportent, sans les gonfler. ${reglesChoix}
Utilise seulement les codes de ta partie (c001...).

Réponds par un seul objet JSON, sans texte autour ni balises :
{"notes":[{"code":"c123","note":2,"faisable":"oui","bande":"coeur","pourquoi":"..."}]}`;
  const prefixe = `${tete}\n\n${tache}`;
  const n = Math.max(1, Math.min(parts, blocs.length));
  const morceaux = Array.from({ length: n }, (_, k) => blocs.filter((_, i) => i % n === k));
  return {
    prefixe, code: base.code, ids: base.ids,
    parties: morceaux.map((l, k) => `CANDIDATS, PARTIE ${k + 1} SUR ${n} (${l.length}, dans un ordre quelconque qui ne veut rien dire)\n\n${l.join('\n\n')}`),
  };
}
/** Lit une réponse de notation : seulement des codes connus, note entière de 0 à 3. */
export function lireNotes(texte: string, code: Map<string, string>, decalage = 0): NoteOpus[] {
  const brut = JSON.parse(texte.slice(texte.indexOf('{'), texte.lastIndexOf('}') + 1));
  const inverse = new Map([...code].map(([id, c]) => [c, id]));
  const vus = new Set<string>(), res: NoteOpus[] = [];
  for (const x of Array.isArray(brut?.notes) ? brut.notes : []) {
    const id = inverse.get(x?.code), note = Math.round(Number(x?.note));
    if (!id || vus.has(id) || !(note >= 0 && note <= 3)) continue;
    vus.add(id);
    const f = ['oui', 'deplacement', 'visio', 'non'].includes(x.faisable) ? x.faisable : undefined;
    res.push({ id, note, faisable: f, bande: x.bande === 'cote' ? 'cote' : 'coeur', pourquoi: note >= 2 ? sansReference(propre(x.pourquoi)).slice(0, 220) : '', ordre: decalage + res.length });
  }
  return res;
}
/** Notes de toutes les parties -> items du classement : les notes 2 et 3 sont les choix, rangés par la note (puis faisables
 *  d'abord, puis dans l'ordre de la réponse) ; les notes 0 et 1 suivent, sans ligne. */
export function classementDesNotes(notes: NoteOpus[]): ChoixOpus[] {
  const f = (x: NoteOpus) => x.faisable === 'non' ? 2 : x.faisable === 'visio' || x.faisable === 'deplacement' ? 1 : 0;
  const tries = [...notes].sort((a, b) => b.note - a.note || f(a) - f(b) || a.ordre - b.ordre);
  return tries.map((x, i) => ({ id: x.id, rang: i + 1, bande: x.bande, pourquoi: x.note >= 2 ? x.pourquoi : '', note: x.note, ...(x.faisable ? { faisable: x.faisable } : {}) }));
}

/** Lit la réponse du modèle : seulement des codes de la liste, 20 au plus, bande connue, ligne bornée. */
export function lireClassement(texte: string, code: Map<string, string>): ChoixOpus[] {
  const brut = JSON.parse(texte.slice(texte.indexOf('{'), texte.lastIndexOf('}') + 1));
  const inverse = new Map([...code].map(([id, c]) => [c, id]));
  const vus = new Set<string>();
  return (Array.isArray(brut?.classement) ? brut.classement : [])
    .filter((x: any) => inverse.has(x?.code) && !vus.has(x.code) && vus.add(x.code))
    .sort((a: any, b: any) => Number(a.rang) - Number(b.rang)).slice(0, 20)
    .map((x: any, i: number) => ({ id: inverse.get(x.code)!, rang: i + 1, bande: x.bande === 'cote' ? 'cote' : 'coeur', pourquoi: sansReference(propre(x.pourquoi)).slice(0, 220) }));
}

/** Pose un classement sur le tri A2 d'une page.
 *  - Les choix d'Opus encore valables (toujours à venir, ni filtrés ni masqués) passent en tête de leur bande, avec leur
 *    ligne « pourquoi pour toi » ; un choix « coeur » sort de la bande « À côté » et inversement.
 *  - P7-02 (passe 7, 02/12/2026) : un choix au-delà du trajet réglé (zone « loin ») ne va jamais dans les bandes : il passe
 *    dans « Loin mais au cœur de tes sujets », avec sa durée, qu'Opus l'ait mis « coeur » ou « cote » (Tours à 4 h 25 et
 *    Caen à 7 h 15 étaient au cœur de la liste d'un testeur réglé à 2 h).
 *  - P7-01 (passe 7) : les événements qu'Opus a vus sans les retenir ne quittent plus la liste (78 puis 44 événements, la
 *    soutenance la plus pertinente disparue sans un mot) : ils vont dans la bande « À côté », sous-rubrique « Autres
 *    événements de tes sujets » (nonRetenu), et la liste garde le même nombre d'événements avant et après le classement.
 *    Un lointain non retenu reste à sa place parmi les lointains.
 *  - Les événements arrivés depuis (pas dans sa présélection) restent rangés par A2.
 *  - perime : classement fait sur un profil qui a changé depuis (reclassement en cours). On le garde affiché, mais seuls
 *    ses choix que le tri actuel garde encore comptent (un sujet retiré ne laisse pas ses événements).
 *  tousA2 : classement A2 avec le plancher de la présélection (pour retrouver un choix d'Opus qu'A2 seul n'aurait pas gardé). */
/** limite (E4, 21/12/2026) : limiteRetour du profil (trajet exceptionnel réglé), en minutes ; sans elle, aucun choix lointain ne
 *  revient dans la liste. limiteLoin : limiteExceptionnelle, base de la tolérance des lointains montrés d'office. */
export function appliquerClassement(base: Trie[], tousA2: Trie[], cl: (Classement & { perime?: boolean }) | null, construire?: (id: string) => Trie | null, limite = 0, limiteLoin = limite): Trie[] {
  if (!cl || !cl.items.length) return base;
  const vus = new Set(cl.vus);
  const anciens = cl.items.filter(x => x.ancien);
  // P1 : un item noté 0 ou 1 n'est pas un choix ; sa note suit l'événement (noteOpus) là où il est rangé.
  const estChoix = (x: ChoixOpus) => !x.ancien && (x.note == null || x.note >= 2);
  const choix = new Map(cl.items.filter(estChoix).map(x => [x.id, x]));
  const notes = new Map(cl.items.filter(x => x.note != null).map(x => [x.id, x.note!]));
  const parId = new Map(tousA2.map(e => [e.id, e]));
  const dansBase = new Map(base.map(e => [e.id, e]));
  // F9 (passe C3, 24/12/2026, Z2-10) : un choix d'Opus qui visait une fiche regroupée sous une autre par finaliser (même
  // événement venu de deux sources, cycle et ses séances) la faisait revenir à côté de celle-ci : il passe à la fiche montrée.
  const alias = new Map<string, Trie>();
  for (const e of base) for (const id of (e as Trie & { fusionnes?: string[] }).fusionnes ?? []) if (!dansBase.has(id) && !alias.has(id)) alias.set(id, e);
  const res: Trie[] = [];
  const pris = new Set<string>();
  for (const x of cl.items) {
    if (!estChoix(x)) continue;
    // P9-03 (passe 9, 03/12/2026) : un sujet retiré gardait ses événements (P6, « bonne administration ») : périmé, le
    // classement les retrouvait dans tousA2 (plancher 0,1, où un autre sujet les touche à peine), avec sa ligne « pourquoi »
    // qui nommait le sujet retiré. Périmé, un choix ne compte que s'il est encore dans la liste du tri actuel.
    const e = dansBase.get(x.id) ?? alias.get(x.id) ?? (cl.perime ? undefined : parId.get(x.id) ?? construire?.(x.id));
    if (e && pris.has(e.id)) continue;
    // P8-06 (passe 8) : un choix d'Opus masqué depuis revenait au rechargement (grisé « Masqué », compteur +1) : il était
    // reconstruit tel quel. Un événement masqué ne revient jamais par le classement.
    if (!e || e.motifs?.length || e.avis === 'pas_pour_moi') continue;
    // E4 (passe C2, 21/12/2026) : tout choix au-delà du trajet allait d'office dans la section des lointains (Metz à 5 h 35 pour
    // un trajet exceptionnel de 3 h, Z1 ; le séminaire de l'IREDU, premier choix de Z6, relégué à Dijon). Un choix « au cœur »
    // dans la limite exceptionnelle, sans avion, revient dans la liste, marqué « Trajet exceptionnel » ; un appel « au cœur »
    // va dans « À préparer » à toute distance ; tout autre choix lointain est l'un des « autres » de la commande des lointains.
    const t = e.minutesMax ?? e.minutes;
    const ramene = e.zone === 'loin' && x.bande === 'coeur' && !e.avion && !estEcheance(e) && t != null && dansExceptionnel(t, limite);
    const auDela = e.zone === 'loin' && !ramene;
    // Au-delà de la limite, un choix « au cœur » reste montré dans la section des lointains jusqu'à la tolérance (tri.ts).
    // P3 (d) (K16, 28/12/2026, constat H4 des vrais inscrits : Lille, Montpellier, Charleroi gardés malgré le trajet) : un choix
    // « au cœur » sur une journée ou plus vaut le déplacement, même sans retour le soir, jusqu'à deux fois la limite.
    const vautDeplacement = ordreP3Actif() && x.bande === 'coeur' && journeeOuPlus(e) && !e.avion && t != null && t <= 2 * limiteLoin;
    const coeur = auDela ? (x.bande === 'coeur' && (estEcheance(e) || vautDeplacement || (!e.avion && !e.sansRetour && t != null && t <= toleranceLointains(limiteLoin)))) || undefined : e.coeur;
    res.push({ ...e, ...(ramene ? { zone: 'proche' as const, exceptionnel: true } : {}), voisin: !auDela && x.bande === 'cote' ? true : undefined, coeur, nonRetenu: undefined,
      choix: { rang: x.rang, pourquoi: sansReference(x.pourquoi ?? ''), bande: x.bande }, ...(x.note != null ? { noteOpus: x.note } : {}) });
    pris.add(e.id);
  }
  for (const e of base) {
    if (pris.has(e.id)) continue;
    const pers = e.raisons.some(r => r.genre === 'personne');
    if (vus.has(e.id) && !choix.has(e.id) && !pers) {
      // Un lointain non retenu reste où il était (« Loin mais au cœur » ou la case des lointains) : il ne disparaît pas.
      // E4 : vu et non retenu par Opus, il n'est plus montré d'office (le drapeau « au cœur » d'A2 tombe).
      const n = notes.has(e.id) ? { noteOpus: notes.get(e.id) } : {};
      if (e.zone === 'loin') res.push(e.coeur ? { ...e, coeur: undefined, ...n } : { ...e, ...n });
      else res.push({ ...e, voisin: true, nonRetenu: true, ...n });
      continue;
    }
    res.push(e);
  }
  // Choix d'un classement précédent que le nouveau n'a pas repris : la personne les a vus, ils restent dans « À côté ».
  for (const x of anciens) {
    if (pris.has(x.id) || dansBase.has(x.id) || alias.has(x.id)) continue;
    const e = cl.perime ? undefined : parId.get(x.id) ?? construire?.(x.id);
    if (!e || e.motifs?.length || e.avis === 'pas_pour_moi') continue;
    res.push(e.zone === 'loin' ? (e.coeur ? { ...e, coeur: undefined } : e) : { ...e, voisin: true, nonRetenu: true });
    pris.add(x.id);
  }
  return res;
}
export { A2 };

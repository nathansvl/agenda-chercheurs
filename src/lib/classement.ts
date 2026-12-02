// Classement par profil fait par Claude Opus 5.5 (A1), posé sur le tri A2 (02/12/2026, choix de Nathan après l'essai à
// l'aveugle : 7,1 pertinents sur les 10 premiers contre 3,3 pour le tri en règles seules). Ce module ne fait aucun appel :
// il construit la présélection et la consigne (reprise mot pour mot de l'essai, travail/essai-a1/appeler.mjs), lit la
// réponse et pose le classement sur la liste. Les appels sont faits par la tâche envoi/classer.ts (API, lots chaque semaine,
// appel direct pour un profil neuf ou modifié), dans le plafond mensuel (poste « classement-profil »).
// Ce qui part chez Anthropic : disciplines, sujets, ville de départ et trajet, personnes suivies, langue ; jamais le nom ni
// l'adresse mail (page de confidentialité et accueil, dans les 5 langues).
import crypto from 'node:crypto';
import type { Profil } from './profil';
import { distanceKm } from './lieux';
import { classerA2, A2, similarite, trajetDe, rechercherPreselection, trieBrut, aujourdhui, type Donnees, type Sujet, type Trie } from './tri';

export const MODELE_CLASSEMENT = 'claude-opus-5-5';
export const PRESELECTION_MAX = 300;
/** Note minimale d'un candidat de la présélection (A2 garde 0,30 pour la liste) : plus large, Opus fait le tri. */
export const PLANCHER_PRESELECTION = 0.1;
/** Note à partir de laquelle un candidat entre d'office dans la présélection (réglée le 02/12 : plafond de rappel 87 %). */
export const GARDE_PRESELECTION = 0.6;

/** ancien : choix d'un classement précédent qu'Opus n'a pas repris (P7-01) ; gardé dans « À côté », sans ligne. */
export type ChoixOpus = { id: string; rang: number; bande: 'coeur' | 'cote'; pourquoi: string; ancien?: boolean };
export type Classement = { cree_le: string; empreinte: string; items: ChoixOpus[]; vus: string[] };

/** Empreinte du profil tel qu'Opus le voit : un classement fait sur un autre profil est à refaire.
 *  P7-01 (passe 7, 02/12/2026) : le format et les types ne comptent plus. Ce sont des filtres de la page (un événement
 *  filtré quitte la liste, un type rajouté revient par A2 sous les choix), et les changer faisait refondre toute la liste
 *  jusqu'au classement suivant. Un classement fait avec l'ancienne empreinte (empreinteProfilV1) reste à jour. */
export function empreinteProfil(p: Profil) {
  const t = JSON.stringify(['v2', p.discipline, [...p.mots].sort(), p.depart_libelle, p.transport, p.temps_max_min, p.temps_exception_min, [...p.suivies].sort(), p.langue]);
  return crypto.createHash('sha1').update(t).digest('hex').slice(0, 16);
}
export function empreinteProfilV1(p: Profil) {
  const t = JSON.stringify([p.discipline, [...p.mots].sort(), p.depart_libelle, p.transport, p.temps_max_min, p.temps_exception_min, [...p.suivies].sort(), p.langue, [...p.types].sort(), p.format]);
  return crypto.createHash('sha1').update(t).digest('hex').slice(0, 16);
}
/** Le classement enregistré sous cette empreinte vaut-il pour le profil tel qu'il est ? */
export const classementAJour = (p: Profil, empreinte: string | null | undefined) => !!empreinte && (empreinte === empreinteProfil(p) || empreinte === empreinteProfilV1(p));

/** Présélection (environ 300 candidats), sur le modèle de l'essai A1 : tout ce qu'A2 note au moins GARDE_PRESELECTION entre d'office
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
  const dejaLocal = new Set(locaux);
  return [...garde, ...locaux, ...reste.filter(id => !dejaLocal.has(id))].slice(0, max).map(id => parId.get(id) ?? trieBrut(d, p, evs.get(id)!));
}
const h = (m: number | null | undefined) => m == null ? null : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? String(m % 60).padStart(2, '0') : ''}`;
const propre = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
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
  const code = new Map(ordre.map((e, i) => [e.id, 'c' + String(i + 1).padStart(3, '0')]));
  const fiche = (e: Trie) => {
    const quand = e.type === 'appel' || e.type === 'financement' ? `date limite ${e.date_limite ?? e.date_debut}`
      : `${e.date_debut}${e.date_fin && e.date_fin !== e.date_debut ? ' au ' + e.date_fin : ''}${e.seances?.length > 1 ? ` (${e.seances.length} séances)` : ''}`;
    const ou = e.en_ligne ? 'en ligne' : [propre(e.lieu).slice(0, 60), e.ville, e.pays && e.pays !== 'FR' ? e.pays : ''].filter(Boolean).join(', ') || 'lieu inconnu';
    const trajet = e.en_ligne ? 'à distance' : e.minutes != null ? `${h(e.minutes)} de trajet${e.avion ? ' (avion)' : ''}` : 'trajet inconnu';
    return [`[${code.get(e.id)}] ${propre(e.titre)}`, `type : ${e.type} ; ${quand} ; ${ou} ; ${trajet}${e.visio ? ' ; visio possible' : ''}`,
      e.intervenants ? `intervenants : ${propre(e.intervenants).slice(0, 160)}` : '', `source : ${propre(e.source).slice(0, 60)}`,
      e.resume ? `description : ${propre(e.resume).slice(0, 420)}` : 'description : (aucune)'].filter(Boolean).join('\n');
  };
  const texte = `Tu aides une chercheuse ou un chercheur à choisir les événements scientifiques (séminaires, colloques, journées d'étude, soutenances, appels) qui valent la peine pour elle ou lui. Nous sommes le ${dateLongue(jour)}.

PROFIL
- Discipline(s) déclarée(s) : ${p.discipline}
- Sujets d'intérêt : ${p.mots.join(' ; ')}
- Ville de départ : ${p.depart_libelle} ; transport : ${TRANSPORT[p.transport] ?? p.transport}
- Trajet accepté : ${h(p.temps_max_min)} d'habitude, jusqu'à ${h(p.temps_exception_min)} pour un événement exceptionnel ; les événements en ligne conviennent
- Personnes suivies : ${p.suivies.length ? p.suivies.join(' ; ') : 'aucune'}
- Langue de l'interface : ${(LANGUE_CONSIGNE[p.langue] ?? LANGUE_CONSIGNE.fr)[0]}${blocGouts(gouts)}

CANDIDATS (${ordre.length}, dans un ordre quelconque qui ne veut rien dire)

${ordre.map(fiche).join('\n\n')}

TA TÂCHE
1. Lis le profil en entier, puis tous les candidats.
2. Retiens les 20 meilleurs pour cette personne et classe-les du plus au moins utile. Privilégie ce qui croise plusieurs de ses intérêts, dans sa discipline ou une discipline proche. Un événement d'une discipline lointaine n'entre que s'il touche vraiment plusieurs de ses sujets. Un mot commun pris dans un autre sens (homonymie) ne suffit pas. Un événement au-delà du trajet accepté n'entre que s'il est au cœur de ses sujets ou s'il se suit en ligne.
3. Sépare-les en deux bandes : "coeur" (au cœur de ses sujets) et "cote" (à côté de ses sujets, voisin mais utile).
4. Pour chacun, écris une ligne "pourquoi pour toi" (25 mots au plus, ${(LANGUE_CONSIGNE[p.langue] ?? LANGUE_CONSIGNE.fr)[1]}), fondée UNIQUEMENT sur ce que disent le titre, les intervenants et la description du candidat : n'invente aucun fait (intervenant, thème, lieu, date) qui n'y figure pas.
5. Utilise seulement les codes de la liste (c001...).

Réponds par un seul objet JSON, sans texte autour ni balises :
{"classement":[{"code":"c123","rang":1,"bande":"coeur","pourquoi":"..."}]}`;
  return { texte, code, ids: ordre.map(e => e.id) };
}
export const SYSTEME_CLASSEMENT = 'Tu classes des événements scientifiques pour une personne précise. Tu réponds uniquement en JSON valide.';

/** Lit la réponse du modèle : seulement des codes de la liste, 20 au plus, bande connue, ligne bornée. */
export function lireClassement(texte: string, code: Map<string, string>): ChoixOpus[] {
  const brut = JSON.parse(texte.slice(texte.indexOf('{'), texte.lastIndexOf('}') + 1));
  const inverse = new Map([...code].map(([id, c]) => [c, id]));
  const vus = new Set<string>();
  return (Array.isArray(brut?.classement) ? brut.classement : [])
    .filter((x: any) => inverse.has(x?.code) && !vus.has(x.code) && vus.add(x.code))
    .sort((a: any, b: any) => Number(a.rang) - Number(b.rang)).slice(0, 20)
    .map((x: any, i: number) => ({ id: inverse.get(x.code)!, rang: i + 1, bande: x.bande === 'cote' ? 'cote' : 'coeur', pourquoi: propre(x.pourquoi).slice(0, 220) }));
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
export function appliquerClassement(base: Trie[], tousA2: Trie[], cl: (Classement & { perime?: boolean }) | null, construire?: (id: string) => Trie | null): Trie[] {
  if (!cl || !cl.items.length) return base;
  const vus = new Set(cl.vus);
  const anciens = cl.items.filter(x => x.ancien);
  const choix = new Map(cl.items.filter(x => !x.ancien).map(x => [x.id, x]));
  const parId = new Map(tousA2.map(e => [e.id, e]));
  const dansBase = new Map(base.map(e => [e.id, e]));
  const res: Trie[] = [];
  const pris = new Set<string>();
  for (const x of cl.items) {
    if (x.ancien) continue;
    const e = dansBase.get(x.id) ?? parId.get(x.id) ?? (cl.perime ? undefined : construire?.(x.id));
    if (!e || e.motifs?.length) continue;
    const auDela = e.zone === 'loin';
    res.push({ ...e, voisin: !auDela && x.bande === 'cote' ? true : undefined, coeur: auDela ? true : e.coeur, nonRetenu: undefined, choix: { rang: x.rang, pourquoi: x.pourquoi } });
    pris.add(e.id);
  }
  for (const e of base) {
    if (pris.has(e.id)) continue;
    const pers = e.raisons.some(r => r.genre === 'personne');
    if (vus.has(e.id) && !choix.has(e.id) && !pers) {
      // Un lointain non retenu reste où il était (« Loin mais au cœur » ou la case des lointains) : il ne disparaît pas.
      if (e.zone === 'loin') res.push(e);
      else res.push({ ...e, voisin: true, nonRetenu: true });
      continue;
    }
    res.push(e);
  }
  // Choix d'un classement précédent que le nouveau n'a pas repris : la personne les a vus, ils restent dans « À côté ».
  for (const x of anciens) {
    if (pris.has(x.id) || dansBase.has(x.id)) continue;
    const e = parId.get(x.id) ?? (cl.perime ? undefined : construire?.(x.id));
    if (!e || e.motifs?.length) continue;
    res.push(e.zone === 'loin' ? e : { ...e, voisin: true, nonRetenu: true });
    pris.add(x.id);
  }
  return res;
}
export { A2 };

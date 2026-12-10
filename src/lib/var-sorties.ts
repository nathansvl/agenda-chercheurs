// Sorties du Var prêtes à afficher (V4, 09/12/2026 : variantes /essais/var-*, choix dans ETAT-DE-L-ART.md, « Interface du
// Var »). Tout vient de l'instantané du Var (src/lib/instantane.ts, champ sorties) : aucune lecture de Neon. Lecture seule.
//
// Une sortie qui court sur plus de 14 jours sans séances datées (marché de toute l'année, exposition de trois mois) est
// « en continu » : elle ne s'affiche pas chaque jour, elle va dans sa propre rubrique, pour ne pas noyer les sorties datées.
import { instantane, sortiesDe } from './instantane';
import { configEspace } from './espace';
import { themesParRegles, themesValides, NOEUD } from './var-themes';
import { jugementsDuSite, type JugementsSortie } from './var-jugements';
import { trajetDepuis, communeDe, departDeCommune, depuisNom, nomCourt, HYERES, DEPART_DEFAUT, type Depart } from './var-trajets';

export type SortieVue = {
  id: string; titre: string; type: string; typeNom: string; famille: string; familleNom: string; familles: string[];
  ville: string; lieu: string; resume: string; lien: string;
  debut: string; fin: string; jours: string[]; continu: boolean; heure: string;
  trajet: number | null; trajetEstime: boolean; gratuit: boolean | null; prix: string; enfants: boolean; moment: string; weekEnd: boolean;
  producteur: string; maj: string; majDit: string; source: string;
  /** Phrase qui dit ce qu'est la sortie (vide si rien), et son origine. Remplie par la collecte (autre chantier) :
   *  optionnelle ici tant que ce chantier n'est pas fusionné. */
  phrase?: string; phraseOrigine?: 'source' | 'modele' | '';
  /** Fiche de source non mise à jour depuis plus d'un an (marché hebdomadaire saisi en 2020) : gardée, mais signalée. */
  ancienne: boolean;
  /** Codes de la taxonomie (src/data/var-thematiques.json), public ('enfants' | 'tout' | 'adultes') et âges si connus. */
  themes: string[]; public: string; ages: [number | null, number | null] | null;
  /** Lieu précis (salle, adresse) quand la source le donne et qu'il dit plus que la commune ; sinon vide. */
  lieuPrecis: string;
  /** Réservation dite par la source (collecte/var_fiches.py) : état ('reservation' | 'libre' | ''), lien, téléphone. */
  reservation: { etat: string; lien: string; tel: string } | null;
  /** Phrase de présentation (10/12/2026) : celle de l'organisateur (« source ») ou rédigée par un modèle d'après la page puis
   *  contrôlée (« modele ») ; vide si la source ne donne aucun texte utilisable. */
  phrase: string;
  phraseOrigine: 'source' | 'modele' | '';
  /** Noms des centres d'intérêt (taxonomie), les plus précis d'abord, quatre au plus. */
  themesNoms: string[];
  /** Jugements de pertinence par IA (src/lib/var-jugements.ts) : code de l'intérêt -> [P|V|H, raison]. Absent si la sortie
   *  n'a pas encore été jugée (le tri retombe alors sur les règles). */
  jug?: JugementsSortie;
};

const TYPES: Record<string, string> = {
  concert: 'Concert', spectacle: 'Spectacle', exposition: 'Exposition', conference: 'Conférence', visite: 'Visite',
  marche: 'Marché', fete: 'Fête', festival: 'Festival', sport: 'Sport', nature: 'Nature', atelier: 'Atelier',
  projection: 'Cinéma', rencontre: 'Rencontre',
};
const FAMILLES = Object.fromEntries(configEspace('var').familles.map(f => [f.code, f.nom]));
export const familles = () => configEspace('var').familles;

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const MOIS_COURT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const d = (s: string) => new Date(s + 'T12:00:00Z');
export const ajouter = (s: string, n: number) => new Date(d(s).getTime() + n * 864e5).toISOString().slice(0, 10);
export const jourSemaine = (s: string) => d(s).getUTCDay();
export const nomJour = (s: string) => JOURS[jourSemaine(s)];
/** « samedi 12 décembre » */
export const dateLongue = (s: string) => `${nomJour(s)} ${Number(s.slice(8))}${s.slice(8) === '01' ? 'er' : ''} ${MOIS[Number(s.slice(5, 7)) - 1]}`;
/** « 12 déc. » */
export const dateCourte = (s: string) => `${Number(s.slice(8))}${s.slice(8) === '01' ? 'er' : ''} ${MOIS_COURT[Number(s.slice(5, 7)) - 1]}`;
const dateMaj = (s: string) => `${Number(s.slice(8))} ${MOIS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)}`;
/** « 14 h 30 » */
export const heureDite = (h: string) => { const m = /^(\d{1,2}):(\d{2})/.exec(h ?? ''); return m ? `${Number(m[1])} h${m[2] === '00' ? '' : ' ' + m[2]}` : ''; };
/** « 25 min » ou « sur place » */
export const trajetDit = (t: number | null) => t == null ? '' : `${t} min`;
const depart = (x: Depart | string): Depart => typeof x === 'string' ? departDeCommune(communeDe(x)) : x;
const simple = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[-\s]+/g, ' ').trim();
/** « à 25 min d'Hyères », « à environ 25 min de La Seyne » (estimation), « dans votre commune », rien si le trajet est
 *  inconnu. La commune de départ est celle du profil (Hyères par défaut). */
export function trajetLong(s: { ville: string; trajet: number | null; trajetEstime?: boolean }, dep: Depart | string = DEPART_DEFAUT) {
  const d0 = depart(dep);
  if (s.ville && simple(s.ville) === simple(d0.commune)) return 'dans votre commune';
  if (s.trajet == null) return '';
  return `à ${s.trajetEstime ? 'environ ' : ''}${s.trajet} min ${depuisNom(d0.nom)}`;
}
export { nomCourt };
// Une même commune écrite de deux façons (« La Valette-du-Var », « La Valette du Var ») : la première forme vue fait foi.
const villes = new Map<string, string>();
const villeUnique = (v: string) => { const k = v.toLowerCase().replace(/[-\s]+/g, ' ').trim(); if (!villes.has(k)) villes.set(k, v); return villes.get(k)!; };

/** Aujourd'hui à Paris (AAAA-MM-JJ). ESSAI_JOUR fige la date pour des captures comparables. */
export const aujourdhuiParis = () => process.env.ESSAI_JOUR || new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
/** Le prochain samedi et dimanche (ceux en cours si l'on est samedi ou dimanche). */
export function weekEnd(jour: string): [string, string] {
  const j = jourSemaine(jour);
  if (j === 6) return [jour, ajouter(jour, 1)];
  if (j === 0) return [ajouter(jour, -1), jour];
  const sam = ajouter(jour, 6 - j);
  return [sam, ajouter(sam, 1)];
}

const court = (s: string, n: number) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  const c = t.slice(0, n);
  return c.slice(0, Math.max(c.lastIndexOf(' '), n - 20)).replace(/[,;:.\s]+$/, '') + '…';
};

/** Thèmes déjà calculés, par sortie (le calcul parcourt toute la taxonomie : on ne le refait pas à chaque page). */
const THEMES = new Map<string, string[]>();

export type Sorties = { liste: SortieVue[]; jour: string; genereLe: string | null; source: 'instantane' | 'absent' };

/** Les sorties à venir du Var, depuis l'instantané. Horizon : `jours` jours (les sorties en continu sont gardées).
 *  Trajet compté depuis `commune` (départ du profil ou code INSEE, Hyères par défaut) ; aucune sortie n'est
 *  écartée pour son trajet. Une sortie sans coordonnées reste visible, sans trajet. */
export function sortiesVar(horizon = 31, commune: Depart | string = HYERES): Sorties {
  const jour = aujourdhuiParis();
  const inst = instantane('var');
  if (!inst) return { liste: [], jour, genereLe: null, source: 'absent' };
  const s = sortiesDe(inst);
  const JUG = jugementsDuSite(inst as { jugements?: [string, string, string, string, string][] });
  const limite = ajouter(jour, horizon);
  const liste: SortieVue[] = [];
  for (const e of inst.evenements) {
    const x = s.get(e.id);
    const fin = e.date_fin ?? e.date_debut;
    if (fin < jour) continue;
    let jours: string[] = [], continu = false;
    const seances = (e.seances ?? []).filter(j => j >= jour);
    if (seances.length) jours = seances;
    else if (!e.date_fin || e.date_fin === e.date_debut) jours = [e.date_debut];
    else {
      const duree = (d(fin).getTime() - d(e.date_debut).getTime()) / 864e5;
      if (duree > 14) continu = true;
      else for (let j = e.date_debut > jour ? e.date_debut : jour; j <= fin; j = ajouter(j, 1)) jours.push(j);
    }
    jours = jours.filter(j => j >= jour && j <= limite);
    if (!continu && !jours.length) continue;
    // Plus de filtre par durée de trajet (retour de Nathan R2, 09/12/2026) : le trajet s'affiche et entre dans le tri
    // (src/lib/var-pertinence.ts), une sortie lointaine descend mais n'est jamais cachée.
    const tr = trajetDepuis(depart(commune), e.lat, e.lon);
    const fams = x?.familles?.length ? x.familles : (e.etiquettes ?? []).filter(t => t.startsWith('famille:')).map(t => t.slice(8));
    const famille = fams.find(f => f !== 'enfants') ?? fams[0] ?? '';
    const maj = x?.source_maj ?? '';
    // Thèmes recalculés à l'affichage avec les règles du jour (09/12/2026) : l'instantané garde ceux de la dernière collecte,
    // et une règle corrigée doit valoir tout de suite. Les thèmes « par le sens » sont gardés s'ils passent les garde-fous.
    const cats = [...(e.themes ?? []), ...(e.etiquettes ?? []).filter(t => t.startsWith('famille:'))];
    const entree = { titre: e.titre, type: e.type, resume: e.resume ?? '', categories: cats };
    const cle = `${e.id}|${e.titre}|${x?.origine ?? ''}`;
    let themes = THEMES.get(cle);
    if (!themes) {
      themes = x?.origine === 's' ? themesValides(x.themes, entree) : themesParRegles(entree);
      // Codes de la branche Professionnel posés par la source (collecte/var_pro, étiquettes « theme:pro.… ») : gardés en plus
      // des règles, comme à la collecte (collecte/var-themes.ts), sinon le recalcul les perdrait.
      for (const t of e.etiquettes ?? []) if (t.startsWith('theme:pro') && NOEUD.has(t.slice(6)) && !themes.includes(t.slice(6))) themes.push(t.slice(6));
      THEMES.set(cle, themes);
    }
    liste.push({
      id: e.id, titre: e.titre.trim(), type: e.type, typeNom: TYPES[e.type] ?? 'Sortie', famille, familleNom: FAMILLES[famille] ?? '',
      familles: fams, ville: e.ville ? villeUnique(e.ville.trim()) : '', lieu: e.lieu || '', resume: court(e.resume ?? '', 310), lien: e.lien,
      debut: e.date_debut, fin, jours, continu, heure: heureDite(e.heure_debut),
      trajet: tr?.min ?? null, trajetEstime: !!tr?.estime, gratuit: e.gratuit, prix: (e.prix ?? '').trim(),
      enfants: !!x?.enfants || fams.includes('enfants') || x?.public === 'enfants', moment: x?.moment ?? '', weekEnd: !!x?.week_end,
      producteur: x?.producteur || e.source, maj: maj || e.verifie_le || '',
      majDit: maj ? `fiche mise à jour le ${dateMaj(maj)}` : e.verifie_le ? `relevée le ${dateMaj(e.verifie_le)}` : '',
      ancienne: !!maj && maj < ajouter(jour, -365),
      source: e.source, themes, public: x?.public ?? 'tout', ages: x?.ages ?? null,
      lieuPrecis: lieuPrecis(e.lieu ?? '', e.ville ?? ''),
      reservation: x?.reservation && x.reservation.some(Boolean) ? { etat: x.reservation[0] ?? '', lien: x.reservation[1] ?? '', tel: x.reservation[2] ?? '' } : null,
      phrase: x?.phrase ?? '', phraseOrigine: x?.phraseOrigine ?? '',
      themesNoms: nomsThemes(themes),
      jug: JUG.get(e.id),
    });
  }
  liste.sort((a, b) => (a.jours[0] ?? '9999').localeCompare(b.jours[0] ?? '9999') || (a.heure || '99').localeCompare(b.heure || '99') || (a.trajet ?? 99) - (b.trajet ?? 99));
  return { liste, jour, genereLe: inst.genere_le, source: 'instantane' };
}

/** Les sorties datées d'un jour donné. */
export const duJour = (l: SortieVue[], j: string) => l.filter(s => !s.continu && s.jours.includes(j));
/** Quand, en clair : « samedi 12 décembre, 14 h 30 », « du 12 au 20 décembre », « jusqu'au 31 mars ». */
export function quandDit(s: SortieVue, jour?: string) {
  if (s.continu) return `jusqu'au ${dateCourte(s.fin)}${s.fin.slice(0, 4) !== s.debut.slice(0, 4) || s.fin.slice(0, 4) !== (jour ?? s.fin).slice(0, 4) ? ' ' + s.fin.slice(0, 4) : ''}`;
  const j = jour ?? s.jours[0];
  if (s.jours.length > 1 && !jour) return `du ${dateCourte(s.jours[0])} au ${dateCourte(s.jours[s.jours.length - 1])}`;
  return dateLongue(j) + (s.heure ? `, ${s.heure}` : '');
}
/** Le lieu précis s'il dit plus que la commune (« Salle Benoîte-Groult, 12 rue X, 83400 Hyères » pour Hyères) : la commune
 *  et le code postal en fin d'adresse sont retirés, puisque la commune s'affiche déjà. */
export function lieuPrecis(lieu: string, ville: string) {
  let l = (lieu ?? '').replace(/\s+/g, ' ').trim();
  if (!l) return '';
  const v = simple(ville ?? '');
  if (v) {
    const morceaux = l.split(/,\s*/);
    while (morceaux.length) {
      const dernier = simple(morceaux[morceaux.length - 1].replace(/^\d{5}\s*/, ''));
      if (dernier === v || dernier === '' || /^\d{5}$/.test(morceaux[morceaux.length - 1].trim())) morceaux.pop(); else break;
    }
    l = morceaux.join(', ');
  }
  if (!l || simple(l) === v) return '';
  return court(l, 90);
}
/** Noms des centres d'intérêt : les plus précis d'abord (sous-thème, puis thème), sans répéter un parent déjà couvert. */
export function nomsThemes(codes: string[], n = 4) {
  const tri = [...new Set(codes)].filter(c => NOEUD.has(c)).sort((a, b) => b.split('.').length - a.split('.').length);
  const gardes: string[] = [];
  for (const c of tri) if (!gardes.some(g => g === c || g.startsWith(c + '.'))) gardes.push(c);
  return [...new Set(gardes.map(c => NOEUD.get(c)!.nom))].slice(0, n);
}
/** Réservation en clair, ou rien si la source ne dit rien. */
export function reservationDite(s: Pick<SortieVue, 'reservation'>, { tel = true } = {}) {
  const r = s.reservation;
  if (!r) return '';
  if (r.etat === 'reservation') return 'Sur réservation' + (r.tel && tel ? ` au ${r.tel}` : '');
  if (r.etat === 'libre') return 'Entrée libre';
  if (r.tel && tel) return `Réservation au ${r.tel}`;
  return '';
}
/** Ce qui manque à la ligne pratique et que la page de l'événement donnera : libellé du lien. */
export function lienPageDit(s: Pick<SortieVue, 'heure' | 'gratuit' | 'prix' | 'continu'>) {
  const sansHeure = !s.heure && !s.continu, sansPrix = s.gratuit == null && !s.prix;
  if (sansHeure && sansPrix) return 'Horaires et tarifs sur la page de l\'événement';
  if (sansHeure) return 'Horaires sur la page de l\'événement';
  if (sansPrix) return 'Tarifs sur la page de l\'événement';
  return 'Page de l\'événement';
}
/** Ligne pratique, morceaux dans l'ordre : heure (si demandée), lieu précis, prix ou « Gratuit », réservation. Une
 *  information inconnue est absente (jamais « non communiqué ») ; le lien vers la page prend le relais. */
export function pratique(s: SortieVue, { heure = true, tel = true } = {}) {
  return [heure ? s.heure : '', s.lieuPrecis, prixDit(s), reservationDite(s, { tel })].filter(Boolean);
}
/** Prix en clair, ou rien si la source ne dit rien (jamais « non communiqué »). */
export const prixDit = (s: Pick<SortieVue, 'gratuit' | 'prix'>) => s.gratuit === true ? 'Gratuit' : s.prix ? court(s.prix, 60) : s.gratuit === false ? 'Payant' : '';
/** Ligne de source exigée par la Licence Ouverte : producteur et date de mise à jour. */
// Une fiche ancienne (rapport V2, 09/12/2026 : « fiche mise à jour en 2020 ») dit pourquoi elle est là et invite à vérifier.
export const sourceDit = (s: SortieVue) => `Source : ${s.producteur}${s.majDit ? ', ' + s.majDit : ''}${s.ancienne
  ? (s.continu ? '. Fiche ancienne, gardée parce que ce rendez-vous revient toute l\'année : vérifiez les horaires sur le site avant d\'y aller' : '. Fiche ancienne : vérifiez sur le site avant d\'y aller') : ''}`;
/** Échappement HTML (pour les gabarits de mail écrits en chaînes). */
export const h = (t: string) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Teinte de l'étiquette d'un type (direction V1, 09/12/2026) : les six teintes des types des chercheurs
 *  (src/styles/da6-jetons.css), par famille de sortie proche ; rend le nom du jeton (« seminaire », « colloque »…). */
const TEINTES: Record<string, string> = { marche: 'seminaire', concert: 'colloque', festival: 'colloque', spectacle: 'conference', projection: 'conference',
  fete: 'rencontre', rencontre: 'rencontre', sport: 'appel', nature: 'appel' };
export const teinteType = (type: string) => TEINTES[type] ?? 'autre';
/** Valeurs claires des teintes, pour le mail qui n'a pas les variables CSS : texte blanc à 4,5:1 au moins dessus. */
export const TEINTE_HEX: Record<string, string> = { colloque: '#5b6f8f', seminaire: '#527556', conference: '#8f6f5b', rencontre: '#84688a', appel: '#7a6c2a', autre: '#6e6e6a' };
/** « à 20 min », « dans votre commune » : le temps de route sans le lieu de départ, déjà dit en tête de page ou de mail. */
export const trajetCourt = (s: { ville: string; trajet: number | null; trajetEstime?: boolean }, dep?: Depart | string) => trajetLong(s, dep).replace(/(\smin)\s.*$/, '$1');
/** Ligne de faits d'une sortie repliée (épure du 09/12/2026, GOUT-NATHAN H17) : quand (s'il faut le dire), heure, ville,
 *  temps de route, le type s'il n'est dit ni par le titre ni par la phrase, gratuit, âge ou « avec les enfants ». Texte
 *  seul, sans picto ni étiquette de couleur : « 20 h 30, Toulon, à 20 min, gratuit ». Sert la page et le mail. */
export function faitsDit(s: SortieVue, o: { quand?: string; commune?: Depart | string } = {}) {
  const sans = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const type = s.typeNom && s.typeNom !== 'Sortie' && !(s.phrase ?? '').trim()
    && !sans(s.titre).includes(sans(s.typeNom).slice(0, 5)) ? s.typeNom.toLowerCase() : '';
  const age = s.ages?.[0] ? `dès ${s.ages[0]} ans` : s.enfants ? 'avec les enfants' : '';
  const t = [o.quand ?? '', s.heure, s.ville || s.lieu, trajetCourt(s, o.commune), type, s.gratuit === true ? 'gratuit' : '', age]
    .filter(Boolean).join(', ');
  return t.replace(/^./, x => x.toUpperCase());
}
/** Le résumé sans la phrase de description quand il commence par elle (09/12/2026) : la phrase est déjà affichée sous le
 *  titre, la fiche dépliée ne la répète pas. Comparaison sans casse, espaces ni ponctuation finale. */
export const resumeSansPhrase = (s: { resume: string; phrase?: string }) => {
  const ph = (s.phrase ?? '').trim(); const r = (s.resume ?? '').trim();
  if (!ph || !r) return r;
  const net = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').replace(/[\s.…!?;:,]+$/, '');
  const p = net(ph);
  if (!net(r).startsWith(p)) return r;
  // Coupe au même nombre de caractères utiles dans le texte d'origine, puis retire la ponctuation qui suivait.
  let i = 0, n = 0; const rr = r.replace(/\s+/g, ' ');
  while (i < rr.length && n < p.length) { i++; n = net(rr.slice(0, i)).length; }
  return rr.slice(i).replace(/^[\s.…!?;:,]+/, '').trim();
};

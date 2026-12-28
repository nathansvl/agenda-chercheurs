// Sorties du Var prêtes à afficher (V4, 09/12/2026 : variantes /essais/var-*, choix dans ETAT-DE-L-ART.md, « Interface du
// Var »). Tout vient de l'instantané du Var (src/lib/instantane.ts, champ sorties) : aucune lecture de Neon. Lecture seule.
//
// Une sortie qui court sur plus de 14 jours sans séances datées (marché de toute l'année, exposition de trois mois) est
// « en continu » : elle ne s'affiche pas chaque jour, elle va dans sa propre rubrique, pour ne pas noyer les sorties datées.
import { instantaneMemePerime, AGE_MAX_H, sortiesDe } from './instantane';
import { configEspace } from './espace';
import { themesParRegles, themesValides, NOEUD, epreuveAdulte } from './var-themes';
import { jugementsDuSite, type JugementsSortie } from './var-jugements';
import { exclusionVar, heureCoherente, heurePlausible, joursDitsOrigine, joursDeGabarit, horaireDuJour } from './var-regles-fiches';
import { trajetDepuis, trajetParVille, communeDe, departDeCommune, depuisNom, nomCourt, HYERES, DEPART_DEFAUT, type Depart } from './var-trajets';

export type SortieVue = {
  id: string; titre: string; type: string; typeNom: string; famille: string; familleNom: string; familles: string[];
  ville: string; lieu: string; resume: string; lien: string;
  debut: string; fin: string; jours: string[]; continu: boolean; heure: string;
  trajet: number | null; trajetEstime: boolean; gratuit: boolean | null; prix: string; enfants: boolean; moment: string; weekEnd: boolean;
  producteur: string; maj: string; majDit: string; source: string;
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
  /** Heure de fin quand la source la donne (« 18 h »), sinon vide ; heures brutes « HH:MM » (h0, h1) pour les agendas. */
  heureFin: string; h0: string; h1: string;
  /** Coordonnées du lieu et adresse complète telle que la source la donne (itinéraire, agenda). */
  lat: number | null; lon: number | null; adresse: string;
  /** Jugements de pertinence par IA (src/lib/var-jugements.ts) : code de l'intérêt -> [P|V|H, raison]. Absent si la sortie
   *  n'a pas encore été jugée (le tri retombe alors sur les règles). */
  jug?: JugementsSortie;
  /** V3 (28/12/2026, src/lib/var-regles-fiches.ts) : séances par jour lues sur la page (cinéma), « AAAA-MM-JJ » -> [« HH:MM »] ;
   *  heure de la source remplacée par celle du texte (heureCoherente) ; jours de la semaine d'un marché en continu. */
  horaires?: Record<string, string[]>;
  heureCorrigee?: boolean;
  joursDits?: string;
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
/** Espaces insécables du français dans un texte venu des sources (reprise du 24/12/2026, suite d'AFF16) : « : ; ! ? » »
 *  ne partent jamais seuls en début de ligne, « « » ne reste pas seul en fin de ligne. */
export const insecables = (t: string) => String(t ?? '').replace(/(\S) +([:;!?»])/g, '$1\u00a0$2').replace(/« +/g, '«\u00a0');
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

/** « HH:MM » propre, ou vide : minuit (« 00:00 ») n'est pas une heure, c'est l'absence d'horaire de DATAtourisme (tests W1,
 *  10/12/2026 : « 0 h » au Fort Balaguier). */
export const heureBrute = (h: string | null | undefined) => { const m = /^(\d{1,2}):(\d{2})/.exec(h ?? ''); if (!m) return ''; const x = `${m[1].padStart(2, '0')}:${m[2]}`; return x === '00:00' ? '' : x; };
/** Sortie annoncée complète par sa source (« Visite guidée … - COMPLET ») : elle n'est plus proposée (tests W6). « Programme
 *  complet des animations » n'en est pas une. */
export const estComplet = (titre: string) => /\bCOMPLET\b/.test(titre) || /[-–:(|]\s*complet\s*[)!.]?\s*$/i.test(titre.trim());
/** Type corrigé à l'affichage : une sortie sportive rangée « exposition » par sa source (Winter Climbing Days, tests W7),
 *  quand ni son titre ni son texte ne parlent d'exposition. */
export function typeCorrige(type: string, titre: string, resume: string, themes: string[]) {
  if (type === 'exposition' && themes.some(t => t === 'sport' || t.startsWith('sport.'))
    && !/expo|vernissage|mus[ée]e|galerie|œuvre|oeuvre|photograph|peinture|sculpt/i.test(titre + ' ' + resume)) return 'sport';
  return type;
}

const court = (s: string, n: number) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= n) return t;
  const c = t.slice(0, n);
  return c.slice(0, Math.max(c.lastIndexOf(' '), n - 20)).replace(/[,;:.\s]+$/, '') + '…';
};

/** SEC04 (revue du 14/12/2026) : lien en http ou https seulement, sinon vide (même règle que lienHttp de agenda-ics.ts,
 *  recopiée ici pour ne pas tirer la base et le profil des chercheurs dans le Var). Un flux piégé qui publierait
 *  « javascript:… » ne donne plus de lien actif, ni sur la page ni dans les mails (ils lisent tous SortieVue.lien). */
export function lienSur(lien: string | null | undefined): string {
  try { const u = new URL(String(lien ?? '').trim()); return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : ''; } catch { return ''; }
}

/** Thèmes déjà calculés, par sortie (le calcul parcourt toute la taxonomie : on ne le refait pas à chaque page). */
const THEMES = new Map<string, string[]>();

/** source : 'perime' quand l'instantané a plus de AGE_MAX_H heures (LOG16) ; la liste reste servie, la date s'affiche. */
export type Sorties = { liste: SortieVue[]; jour: string; genereLe: string | null; source: 'instantane' | 'perime' | 'absent' };

/** Les sorties à venir du Var, depuis l'instantané. Horizon : `jours` jours (les sorties en continu sont gardées).
 *  Trajet compté depuis `commune` (départ du profil ou code INSEE, Hyères par défaut) ; aucune sortie n'est
 *  écartée pour son trajet. Une sortie sans coordonnées reste visible, sans trajet. */
export function sortiesVar(horizon = 31, commune: Depart | string = HYERES): Sorties {
  const jour = aujourdhuiParis();
  const inst = instantaneMemePerime('var');
  if (!inst) return { liste: [], jour, genereLe: null, source: 'absent' };
  const perime = (Date.now() - Date.parse(inst.genere_le)) / 3600_000 > AGE_MAX_H;
  const s = sortiesDe(inst);
  const JUG = jugementsDuSite(inst as { jugements?: [string, string, string, string, string][] });
  const limite = ajouter(jour, horizon);
  const liste: SortieVue[] = [];
  const jours7: { id: string; ville: string; dit: string; origine: string }[] = [];
  for (const e of inst.evenements) {
    const x = s.get(e.id);
    const fin = e.date_fin ?? e.date_debut;
    if (fin < jour) continue;
    if (estComplet(e.titre)) continue;
    // V3 (28/12/2026) : ce qui n'est pas une sortie (appel à candidatures, programme du mois, annulé…) ne s'affiche nulle part.
    if (exclusionVar(e)) continue;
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
    const tr = trajetDepuis(depart(commune), e.lat, e.lon) ?? trajetParVille(depart(commune), e.ville);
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
    const type = typeCorrige(e.type, e.titre, e.resume ?? '', themes);
    const famsVues = type !== e.type && type === 'sport' ? [...new Set(fams.map(f => f === 'expos' ? 'sport' : f))] : fams;
    const familleVue = type !== e.type && famille === 'expos' ? 'sport' : famille;
    // Épreuve d'adulte (trail de 16 à 33 km, tests W1) : jamais « avec les enfants » (même règle que la collecte).
    const adulte = epreuveAdulte({ titre: e.titre, resume: e.resume ?? '', type });
    // V3 (28/12/2026) : une heure à la minute près n'est pas affichée, et l'heure ne contredit jamais le texte de la fiche.
    const h0b = heureBrute(e.heure_debut);
    const h1b = heureBrute(e.heure_fin);
    const hc = heureCoherente(heurePlausible(h0b) ? h0b : '', h0b && h1b && h1b > h0b && heurePlausible(h1b) ? h1b : '', `${x?.phrase ?? ''} ${e.resume ?? ''}`);
    const h0 = hc.h0, h1 = hc.h1;
    const fv = (e as { faits?: { horaires?: Record<string, string[]>; jours_semaine?: string[] } | null }).faits ?? null;
    const hor = fv?.horaires ?? null;
    const horaires = hor ? Object.fromEntries(Object.entries(hor).filter(([j, l]) => jours.includes(j) && Array.isArray(l) && l.length)) : undefined;
    // C3 (passe 3 du Var, 14/12/2026) : « Le Père Noël est une ordure » à 20 h, une Christmas party de 21 h à 23 h 30 et une
    // soirée DJ étaient marqués « avec les enfants » (le mot Noël ou la patinoire suffisaient). Une sortie qui commence à
    // 20 h ou après, ou qui dure au-delà de 22 h, n'est pas une sortie pour les enfants, sauf âges annoncés par la source.
    const tard = !!h0 && (h0 >= '20:00' || (!!h1 && h1 >= '22:00' && h0 >= '17:00'));
    const pasEnfants = adulte || (tard && !x?.ages);
    liste.push({
      id: e.id, titre: e.titre.trim(), type, typeNom: TYPES[type] ?? 'Sortie', famille: familleVue, familleNom: FAMILLES[familleVue] ?? '',
      familles: pasEnfants ? famsVues.filter(f => f !== 'enfants') : famsVues, ville: e.ville ? villeUnique(e.ville.trim()) : '', lieu: e.lieu || '', resume: court(e.resume ?? '', 310), lien: lienSur(e.lien),
      debut: e.date_debut, fin, jours, continu, heure: heureDite(h0), heureFin: heureDite(h1), h0, h1,
      lat: e.lat ?? null, lon: e.lon ?? null, adresse: (e.lieu ?? '').replace(/\s+/g, ' ').trim(),
      trajet: tr?.min ?? null, trajetEstime: !!tr?.estime, gratuit: e.gratuit, prix: (e.prix ?? '').trim(),
      enfants: !pasEnfants && (!!x?.enfants || fams.includes('enfants') || x?.public === 'enfants'), moment: x?.moment ?? '', weekEnd: !!x?.week_end,
      producteur: x?.producteur || e.source, maj: maj || e.verifie_le || '',
      majDit: maj ? `fiche mise à jour le ${dateMaj(maj)}` : e.verifie_le ? `relevée le ${dateMaj(e.verifie_le)}` : '',
      ancienne: !!maj && maj < ajouter(jour, -365),
      source: e.source, themes, public: pasEnfants && x?.public === 'enfants' ? 'tout' : x?.public ?? 'tout', ages: adulte ? null : x?.ages ?? null,
      lieuPrecis: lieuPrecis(e.lieu ?? '', e.ville ?? ''),
      reservation: x?.reservation && x.reservation.some(Boolean) ? { etat: x.reservation[0] ?? '', lien: lienSur(x.reservation[1]), tel: x.reservation[2] ?? '' } : null,
      phrase: x?.phrase ?? '', phraseOrigine: x?.phraseOrigine ?? '',
      themesNoms: nomsThemes(themes),
      jug: JUG.get(e.id),
      ...(horaires && Object.keys(horaires).length ? { horaires } : {}),
      ...(hc.corrigee ? { heureCorrigee: true } : {}),
    });
    const der = liste[liste.length - 1];
    const jd = joursDitsOrigine({ ...der, resume: e.resume ?? '', joursSemaine: Array.isArray(fv?.jours_semaine) ? fv!.jours_semaine : undefined });
    if (jd.dit) { der.joursDits = jd.dit; jours7.push({ id: der.id, ville: der.ville, ...jd }); }
  }
  const gabarit = joursDeGabarit(jours7);
  for (const s of liste) if (gabarit.has(s.id)) delete s.joursDits;
  // LOG14 (revue du 14/12/2026) : l'heure brute « 09:00 » se compare comme du texte ; l'heure dite (« 14 h », « 9 h ») mettait 14 h avant 9 h.
  liste.sort((a, b) => (a.jours[0] ?? '9999').localeCompare(b.jours[0] ?? '9999') || (a.h0 || '99:99').localeCompare(b.h0 || '99:99') || (a.trajet ?? 99) - (b.trajet ?? 99));
  return { liste, jour, genereLe: inst.genere_le, source: perime ? 'perime' : 'instantane' };
}

/** Les sorties datées d'un jour donné. */
export const duJour = (l: SortieVue[], j: string) => l.filter(s => !s.continu && s.jours.includes(j));
/** Quand, en clair : « samedi 12 décembre, 14 h 30 », « du 12 au 20 décembre », « jusqu'au 31 mars ». */
export function quandDit(s: SortieVue, jour?: string) {
  if (s.continu) return `${s.joursDits ? s.joursDits + ', j' : 'j'}usqu'au ${dateCourte(s.fin)}${s.fin.slice(0, 4) !== s.debut.slice(0, 4) || s.fin.slice(0, 4) !== (jour ?? s.fin).slice(0, 4) ? ' ' + s.fin.slice(0, 4) : ''}`;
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
  // Tests W1 et W3 (10/12/2026) : « Fort Balaguier, 924, Corniche Bonaparte, La Seyne-sur-Mer, 83500, France » et « Place
  // Lurçat, Place Lurçat, La Seyne-sur-Mer, 83500, France » : le pays, le code postal et la commune sont retirés en fin
  // d'adresse dans n'importe quel ordre (et « 83500 La Seyne-sur-Mer » collé à la rue), un morceau répété ne compte qu'une
  // fois, et un numéro seul se recolle à sa rue (« 924, Corniche Bonaparte » devient « 924 Corniche Bonaparte »).
  const vus = new Set<string>();
  let morceaux = l.split(/,\s*/).map(m => m.trim()).filter(m => { const k = simple(m); if (!k || vus.has(k)) return false; vus.add(k); return true; });
  const inutile = (m: string) => { const k = simple(m.replace(/^\d{5}\s*/, '').replace(/\s*\d{5}$/, '')); return k === '' || k === 'france' || (!!v && k === v) || /^\d{5}$/.test(m.trim()); };
  while (morceaux.length && inutile(morceaux[morceaux.length - 1])) morceaux.pop();
  if (v) morceaux = morceaux.map(m => { const r = m.replace(/\s+\d{5}\s+(.+)$/, (x, c) => simple(c) === v ? '' : x).trim(); return r || m; });
  morceaux = morceaux.flatMap((m, i, a) => /^\d{1,4}( ?(bis|ter))?$/i.test(m) && a[i + 1] ? [] : i > 0 && /^\d{1,4}( ?(bis|ter))?$/i.test(a[i - 1]) ? [`${a[i - 1]} ${m}`] : [m]);
  l = morceaux.join(', ');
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
/** Horaire en clair : « 14 h à 17 h » quand la source donne la fin (tests W6, 10/12/2026 : savoir si l'on rentre avant la
 *  nuit), sinon l'heure de début seule. */
export const horaireDit = (s: { heure: string; heureFin?: string }) => s.heure && s.heureFin ? `${s.heure} à ${s.heureFin}` : s.heure;
/** Réservation en clair, ou rien si la source ne dit rien. */
// Tests W1 (10/12/2026) : « Entrée libre » à côté de « Tarifs sur la page de l'événement » (Musée de la Marine, entrée payante
// mais sans réservation) : on ne savait plus si c'était payant. « Libre » dit l'absence de réservation ; quand la sortie est
// gratuite, « Gratuit » le dit déjà, sinon c'est « Sans réservation ».
export function reservationDite(s: Pick<SortieVue, 'reservation'> & { gratuit?: boolean | null }, { tel = true } = {}) {
  const r = s.reservation;
  if (!r) return '';
  if (r.etat === 'reservation') return 'Sur réservation' + (r.tel && tel ? ` au ${r.tel}` : '');
  if (r.etat === 'libre') return s.gratuit === true ? '' : 'Sans réservation';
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
  return [heure ? horaireDit(s) : '', s.lieuPrecis, prixDit(s), reservationDite(s, { tel })].filter(Boolean);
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
export function faitsDit(s: SortieVue, o: { quand?: string; commune?: Depart | string; jour?: string } = {}) {
  const sans = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const type = s.typeNom && s.typeNom !== 'Sortie' && !(s.phrase ?? '').trim()
    && !sans(s.titre).includes(sans(s.typeNom).slice(0, 5)) ? s.typeNom.toLowerCase() : '';
  const age = s.ages?.[0] ? `dès ${s.ages[0]} ans` : s.enfants ? 'avec les enfants' : '';
  // C8 (14/12/2026) : un temps de route inconnu se dit, au lieu d'un blanc qui laissait croire la sortie sous la limite.
  const route = trajetCourt(s, o.commune) || (o.commune && s.trajet == null ? 'temps de route inconnu' : '');
  // V3 (28/12/2026, tests A2) : le prix dans la ligne quand la source l'écrit court (« 12 € », « de 15 à 30 € ») ; les
  // séances du jour pour un film (« 14 h et 20 h 15 »).
  const prix = s.gratuit === true ? 'gratuit' : s.prix && s.prix.length <= 24 ? s.prix.replace(/^De /, 'de ') : '';
  const t = [o.quand ?? '', horaireDuJour(s, o.jour) || horaireDit(s), s.ville || s.lieu, route, type, prix, age]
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

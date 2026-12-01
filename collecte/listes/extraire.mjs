// Tri des messages et extraction des événements par règles, sans IA ; contrôle mécanique de ce qu'un modèle a relevé
// (01/12/2026). Principe : tout fait gardé doit être écrit dans le message (date lue par trouverDates, titre et lien
// présents) ; sinon il est vidé, et un événement sans date ou sans titre lisible dans le message est refusé.
import crypto from 'node:crypto';
import { trouverDates, trouverHeures, estAnglais, sansAccents } from './dates.mjs';

export const norm = (s) => sansAccents(String(s ?? '').toLowerCase()).replace(/[^a-z0-9]+/g, ' ').trim();

// --- 1. Nature du message -------------------------------------------------------------------------------------------
const ROBOT = /^(sympa|listserv|mailman|majordomo|ecartis|mailer-daemon|postmaster|noreply-?sympa)\b|[-.](request|owner|bounces?|admin)@/i;
const CONFIRMATION = /(confirm(ation|er|ez)?|bienvenue|welcome|votre abonnement|your subscription|subscription (request|confirmation)|demande d['’]abonnement|validation de (votre |l['’])?(inscription|abonnement)|double opt-?in|vérifiez votre adresse|verify your (e-?mail|address)|activate your subscription)/i;
const ADMIN = /(\[test agent\]|alerte de s[ée]curit[ée]|security alert|r[ée]cup[ée]ration (du|de votre) compte|account recovery|d[ée]sabonnement|unsubscribe|signoff|r[ée]sultat de (votre |la )?commande|command(e)? (result|report)|liste des abonn|rappel de (votre )?abonnement|subscription reminder|password reminder|mot de passe|bounce|undeliverable|non distribu|delivery status|automatic reply|r[ée]ponse automatique|absence|out of office)/i;
const POSTE = /\b(offre d['’]emploi|recrute|recrutement|poste (de|d['’])|job offer|vacancy|vacancies|position(s)? available|we are hiring|fiche de poste|contrat doctoral|post-?doc(toral)? (position|offer|fellowship)|ater|ma[iî]tre de conf[ée]rences? \(h\/f\)|stage (de|d['’]))\b/i;
const PUBLICATION = /\b(vient de para[iî]tre|parution|nouvelle publication|new (book|issue|publication)|now available|nouveau num[ée]ro|sommaire du num[ée]ro|table of contents|toc alert)\b/i;
const EVENEMENT = /\b(s[ée]minaire|colloque|journ[ée]es? d['’][ée]tudes?|conf[ée]rence|table[- ]ronde|rencontre|atelier|workshop|symposium|congr[eè]s|soutenance|habilitation|appel [àa] (communications?|contributions?|propositions?|articles?)|call for (papers|proposals|abstracts|contributions|applications)|cfp|webinaire?|webinar|lecture|journ[ée]e scientifique|école d['’][ée]t[ée]|summer school|school|panel|d[ée]bat|projection|pr[ée]sentation d['’]ouvrage|agenda|programme|lettre d['’]information|newsletter)\b/i;

export function nature(c) {
  const de = c.de ?? '';
  const sujet = c.sujet ?? '';
  const debut = (c.texte ?? '').slice(0, 1500);
  if (/^yes/i.test(c.entete('x-spam-flag')) || /^\s*\*+\s*spam/i.test(sujet)) return 'spam';
  if (CONFIRMATION.test(sujet) || (ROBOT.test(de) && CONFIRMATION.test(debut))) return 'confirmation';
  if (ROBOT.test(de) || ADMIN.test(sujet)) return 'administratif';
  if (POSTE.test(sujet) && !EVENEMENT.test(sujet)) return 'hors-sujet';
  if (PUBLICATION.test(sujet) && !EVENEMENT.test(sujet)) return 'hors-sujet';
  return 'a-lire';
}

// --- 2. Nettoyage et découpage ---------------------------------------------------------------------------------------
// Pied de liste (Sympa, Mailman, JISCMail, Google Groups, lettres d'information) : tout ce qui suit est retiré.
const PIED = /^(_{10,}|-{2} ?$|-- ?$|pour (vous )?(d[ée]sinscrire|d[ée]sabonner|ne plus recevoir)|to unsubscribe|vous recevez ce (message|courriel|mail)|you (are receiving|received) this|this (message|email) was sent to|unsubscribe|se d[ée]sinscrire|gérer (votre|mon) abonnement|manage (your )?(subscription|preferences)|liste de diffusion .{0,40} https?:|-{3,} ?(end of|fin du) (message|digest)|you received this message because you are subscribed)/im;

export function nettoyer(texte) {
  const lignes = texte.replace(/\r/g, '').split('\n').filter(l => !/^\s*>/.test(l));
  let t = lignes.join('\n');
  // Le pied n'est coupé que dans le dernier quart du message (une lettre peut citer « désinscription » plus haut).
  const m = PIED.exec(t.slice(Math.floor(t.length * 0.6)));
  if (m) t = t.slice(0, Math.floor(t.length * 0.6) + m.index);
  return t.replace(/\n{3,}/g, '\n\n').trim();
}

const SEPARATEUR = /^\s*(?:[-=_*~#•·◆■▪+]{3,}|(?:\*\s*){3,}|(?:message|topic|sujet)\s*:?\s*\d+\s*$|\d{1,2}\s*[.)]\s+\S)/i;

/** Découpe une lettre en blocs ; ne garde que ceux qui contiennent une date (les autres sont rattachés au bloc suivant). */
export function decouper(texte, envoi) {
  const lignes = texte.split('\n');
  const blocs = [];
  let cur = [];
  for (const l of lignes) {
    if (SEPARATEUR.test(l) && cur.join('').trim()) { blocs.push(cur.join('\n').trim()); cur = /^\s*\d{1,2}\s*[.)]\s+\S/.test(l) ? [l] : []; }
    else cur.push(l);
  }
  if (cur.join('').trim()) blocs.push(cur.join('\n').trim());
  const avecDate = (b) => trouverDates(b, { envoi }).some(d => d.role !== 'entete');
  const res = [];
  let attente = '';
  for (const b of blocs) {
    if (avecDate(b)) { res.push((attente ? attente + '\n' : '') + b); attente = ''; }
    else if (res.length && b.length < 300 && !/^[A-ZÉÈ0-9]/.test(b)) res[res.length - 1] += '\n' + b;
    else attente = b.length < 400 ? b : '';
  }
  return res;
}

// --- 3. Liens -------------------------------------------------------------------------------------------------------
const LIEN_INUTILE = /(unsubscribe|d[ée]sabonn|d[ée]sinscri|optout|opt-out|\/sympa\/(info|signoff|subscribe|arc|sigrequest)|\/wws\/|\/mailman\/(listinfo|options)|lists?\.[^/]+\/(cgi-bin|wa\.exe)|groups\.google\.com|facebook\.com|twitter\.com|x\.com\/|linkedin\.com|instagram\.com|youtube\.com\/(channel|user|@)|bsky\.app|mastodon|\.(png|jpe?g|gif|svg)(\?|$)|mailto:|\/preferences|manage.*subscription|view.*(browser|online)|voir.*(navigateur|en ligne)|privacy|confidentialit)/i;
const TRAQUEUR = /(list-manage\.com|mailchi\.mp|sendibt\d*\.com|r\.sp1-brevo|sibforms|mjt\.lu|clicks?\.|click\.|track(ing)?\.|links?\.mail|ct\.sendgrid|email\.mg\.|e\.newsletter|lnk\d*\.|urldefense|safelinks\.protection)/i;

export const lienUtile = (u) => /^https?:\/\//i.test(u) && !LIEN_INUTILE.test(u);
export const estTraqueur = (u) => TRAQUEUR.test(u);

/** Suit la redirection d'un lien de suivi (une requête HEAD, sans le cookie de personne) ; rend le lien d'origine sinon. */
export async function resoudre(u) {
  if (!estTraqueur(u)) return u;
  try {
    let x = u;
    for (let i = 0; i < 4 && estTraqueur(x); i++) {
      const r = await fetch(x, { method: 'HEAD', redirect: 'manual', headers: { 'User-Agent': 'aux-aguets-collecte/1.0 (https://auxaguets.org)' }, signal: AbortSignal.timeout(8000) });
      const loc = r.headers.get('location');
      if (!loc) break;
      x = new URL(loc, x).href;
    }
    // Liens Microsoft SafeLinks et Proofpoint : l'adresse est dans un paramètre.
    const p = new URL(x).searchParams.get('url') ?? new URL(x).searchParams.get('u');
    if (p && /^https?:/.test(p)) x = p;
    return estTraqueur(x) ? u : x;
  } catch { return u; }
}

// --- 4. Extraction par règles ----------------------------------------------------------------------------------------
const TYPE_MOTS = [
  ['appel', /appel [àa] (communications?|contributions?|propositions?|articles?|candidatures?|posters?)|call for (papers|proposals|abstracts|contributions|submissions)|\bcfp\b/i],
  ['soutenance', /soutenance|habilitation [àa] diriger|\bhdr\b|thesis defen[cs]e|viva\b/i],
  ['ecole', /[ée]cole (d['’][ée]t[ée]|th[ée]matique|doctorale d['’]hiver)|summer school|winter school/i],
  ['colloque', /colloque|journ[ée]es? d['’][ée]tudes?|congr[eè]s|symposium|conference\b(?! (call|room))/i],
  ['atelier', /atelier|workshop/i],
  ['seminaire', /s[ée]minaire|seminar/i],
  ['rencontre', /rencontre|table[- ]ronde|d[ée]bat|pr[ée]sentation d['’]ouvrage|book (talk|launch)/i],
  ['conference', /conf[ée]rence|lecture|talk\b/i],
];
export function devinerType(t) { for (const [k, r] of TYPE_MOTS) if (r.test(t)) return k; return ''; }

const LIGNE_LIEU = /^\s*[-•*]?\s*(lieu|adresse|salle|o[uù]|venue|location|place|where)\s*[:：]\s*(.+)$/im;
const LIGNE_INTERV = /^\s*[-•*]?\s*(intervenant(e)?s?|avec|orateur|oratrice|speakers?|conf[ée]renci(er|[èe]re)s?|pr[ée]sent[ée] par|discutant(e)?s?|organis[ée] par)\s*[:：]\s*(.+)$/im;
const VISIO = /(zoom\.us|teams\.microsoft|meet\.google|webex|bigbluebutton|visio(conf[ée]rence)?|en ligne|online|hybride|hybrid|livestream|en distanciel)/i;

function sujetNettoye(s) {
  return s.replace(/^(\s*(re|tr|fwd?|fw|rappel|reminder|annonce( de| d['’])?|info|news|\[[^\]]{1,60}\]|\([^)]{1,40}\))\s*:?\s*)+/gi, '').replace(/\s+/g, ' ').trim();
}

function titreDuBloc(bloc, sujet, seul) {
  if (seul) {
    // Une ligne du début qui cite un titre entre guillemets (« Journée d'étude "Le travail des plateformes" ») vaut mieux
    // que le sujet du courriel, souvent générique.
    for (const l0 of bloc.split('\n').slice(0, 10)) {
      const l = l0.replace(/\s*<https?:[^>]+>\s*/g, ' ').trim();
      const ouvre = (l.match(/[«“]/g) ?? []).length, ferme = (l.match(/[»”]/g) ?? []).length;
      const cite = l.match(/[«“"]([^«“"»”]{8,})[»”"]/);
      // La citation doit faire l'essentiel de la ligne : « J'ai le plaisir de vous informer de la soutenance de ... "titre" » n'est pas un titre.
      if (cite && l.length >= 15 && l.length <= 220 && ouvre === ferme && cite[1].length >= l.length * 0.4
        && !/^(lieu|date|contact|https?:|j['’]ai|nous|je |we |i |dear|cher)/i.test(l)) return l;
    }
    const s = sujetNettoye(sujet);
    // Un sujet qui porte la date et la salle (« Soutenance de thèse (14 décembre 2026 - 14h - Salle...) ») ne nomme pas
    // l'événement : on laisse le modèle trouver le titre dans le corps.
    if (trouverDates(s).length) return '';
    if (s.length >= 12) return s;
  }
  for (const l0 of bloc.split('\n').slice(0, 8)) {
    const l = l0.replace(/^\s*(\d{1,2}\s*[.)]|[-•*#]+)\s*/, '').replace(/\s*<https?:[^>]+>\s*/g, ' ').trim();
    if (l.length < 12 || l.length > 220) continue;
    if (/^(lieu|date|heure|quand|o[uù]|contact|inscription|registration|venue|time|when|where|https?:)/i.test(l)) continue;
    if (trouverDates(l).length && l.replace(/[\d\s,.\-–]/g, '').length < 25) continue;
    return l;
  }
  return '';
}

/** Événement tiré d'un bloc par règles, seulement quand il n'y a pas d'ambiguïté (une date d'événement, un titre, un lien). */
export function parRegles(bloc, c, { seul, aujourdhui }) {
  const envoi = c.date ?? new Date();
  const dates = trouverDates(bloc, { envoi });
  const evt = dates.filter(d => d.role === 'evenement' && d.iso >= aujourdhui);
  const lim = dates.filter(d => d.role === 'limite' && d.iso >= aujourdhui);
  const jours = [...new Set(evt.map(d => d.iso + '|' + d.isoFin))];
  const titre = titreDuBloc(bloc, c.sujet, seul);
  const liens = (seul ? c.liens : bloc.match(/https?:\/\/[^\s<>"')\]]+/gi) ?? []).map(u => u.replace(/[.,;:!?»]+$/, '')).filter(lienUtile);
  // Sans lien dans le message (soutenances, séminaires annoncés par simple courriel) : la page publique de la liste connue.
  if (!liens.length && c.pageListe) liens.push(c.pageListe);
  const type = devinerType(titre + ' ' + (seul ? c.sujet : '') + ' ' + bloc.slice(0, 400));
  const motif = evt.concat(lim).some(d => d.douteux) ? 'jour de la semaine en désaccord avec la date' : !titre ? 'titre introuvable' : !liens.length ? 'aucun lien' : jours.length > 1 ? 'plusieurs dates' : lim.length > 1 ? 'plusieurs dates limites'
    : (!jours.length && !(type === 'appel' && lim.length)) ? 'aucune date à venir' : !type ? 'nature inconnue' : '';
  if (motif) return { motif };
  const [date, dateFin] = jours.length ? jours[0].split('|') : [lim[0].iso, ''];
  const pos = jours.length ? evt[0].index : lim[0].index;
  // Heure : la première écrite dans les 160 caractères qui suivent la date de l'événement.
  const heures = trouverHeures(bloc).filter(h => h.index >= pos && h.index - pos < 160);
  const lieu = (bloc.match(LIGNE_LIEU)?.[2] ?? '').replace(/\s*<https?:[^>]+>/g, '').trim().slice(0, 200);
  const interv = (bloc.match(LIGNE_INTERV)?.[4] ?? '').trim().slice(0, 300);
  return { evenement: {
    titre, type, date, date_fin: dateFin || '', date_limite: lim[0]?.iso ?? '', heure: heures[0]?.hhmm ?? '', fin: heures[1]?.hhmm ?? '',
    lieu, ville: '', intervenants: interv, en_ligne: false, visio: VISIO.test(bloc) ? true : null, lien: liens[0], themes: [], resume: '',
    langue: estAnglais(bloc) ? 'en' : 'fr', texte_bloc: bloc,
  } };
}

// --- 5. Contrôle mécanique (règles et IA) ----------------------------------------------------------------------------
const VILLES = ['Paris', 'Lyon', 'Saint-Étienne', 'Marseille', 'Bordeaux', 'Lille', 'Toulouse', 'Nantes', 'Strasbourg', 'Montpellier', 'Rennes',
  'Grenoble', 'Clermont-Ferrand', 'Dijon', 'Besançon', 'Nancy', 'Metz', 'Reims', 'Rouen', 'Caen', 'Tours', 'Orléans', 'Poitiers', 'Limoges',
  'Angers', 'Le Mans', 'Brest', 'Nice', 'Aix-en-Provence', 'Avignon', 'Perpignan', 'Pau', 'Bayonne', 'La Rochelle', 'Amiens', 'Valenciennes',
  'Mulhouse', 'Chambéry', 'Annecy', 'Villeurbanne', 'Nanterre', 'Saint-Denis', 'Aubervilliers', 'Créteil', 'Versailles', 'Cergy', 'Évry',
  'Bruxelles', 'Louvain-la-Neuve', 'Liège', 'Genève', 'Lausanne', 'Neuchâtel', 'Fribourg', 'Montréal', 'Québec', 'Luxembourg',
  'London', 'Oxford', 'Cambridge', 'Berlin', 'Florence', 'Rome', 'Madrid', 'Barcelona', 'Amsterdam', 'Brussels', 'Geneva', 'New York', 'Chicago'];

export function controler(e, c, texteMsg, { aujourdhui, dansUnAn }) {
  const t = norm(texteMsg);
  const mots = new Set(t.split(' '));
  const present = (s, seuil = 0.85) => {
    const n = norm(s); if (!n) return false;
    if (t.includes(n)) return true;
    const m = n.split(' ').filter(x => x.length > 2);
    return m.length >= 2 && m.filter(x => mots.has(x)).length / m.length >= seuil;
  };
  const toutes = new Set();
  for (const d of trouverDates(texteMsg, { envoi: c.date ?? new Date() })) {
    toutes.add(d.iso);
    if (d.isoFin) for (let x = new Date(d.iso); x.toISOString().slice(0, 10) <= d.isoFin; x.setUTCDate(x.getUTCDate() + 1)) toutes.add(x.toISOString().slice(0, 10));
  }
  const heures = new Set(trouverHeures(texteMsg).map(h => h.hhmm));
  const liens = new Set(c.liens);
  const pb = [];
  if (!e.titre || !present(e.titre)) pb.push('titre absent du message');
  if (!toutes.has(e.date)) pb.push(`date ${e.date} écrite nulle part`);
  if (e.date_limite && !toutes.has(e.date_limite)) { e.date_limite = ''; }
  if (e.date_fin && !toutes.has(e.date_fin)) e.date_fin = '';
  if (Array.isArray(e.seances)) e.seances = e.seances.filter(d => toutes.has(d));
  const fin = e.type === 'appel' && e.date_limite ? e.date_limite : (e.date_fin || e.date);
  if (fin < aujourdhui) pb.push('passé');
  if (e.date > dansUnAn) pb.push('à plus d\'un an');
  if (!e.lien && c.pageListe) e.lien = c.pageListe;
  if (c.pageListe) liens.add(c.pageListe);
  if (!e.lien || !(liens.has(e.lien) || [...liens].some(u => u.startsWith(e.lien) || e.lien.startsWith(u)))) pb.push('lien absent du message');
  if (pb.length) return pb.join(', ');
  if (e.heure && !heures.has(e.heure)) e.heure = '';
  if (e.fin && !heures.has(e.fin)) e.fin = '';
  if (e.lieu && !present(e.lieu, 0.7)) e.lieu = '';
  if (e.ville && !t.includes(norm(e.ville))) e.ville = '';
  if (!e.ville) e.ville = VILLES.find(v => new RegExp(`(^| )${norm(v)}( |$)`).test(norm(e.lieu))) ?? '';
  if (e.intervenants) e.intervenants = String(e.intervenants).split(/[;,]\s*/).filter(n => n.trim().length >= 5 && present(n.replace(/\(.*?\)/g, ''), 1)).join(', ');
  if (e.resume && !present(e.resume, 0.8)) e.resume = '';
  return '';
}

/** Met un événement contrôlé au format de collecte/importer-json.mjs. */
export function formater(e, c, liste, { aujourdhui, par }) {
  const reserve = liste?.droits !== 'libres';
  const id = 'listes-' + crypto.createHash('sha1').update(norm(e.titre) + '|' + e.date).digest('hex').slice(0, 12);
  return {
    id, titre: e.titre.slice(0, 300), type: e.type || devinerType(e.titre) || 'conference', date: e.date, heure: e.heure || '', fin: e.fin || '',
    date_fin: e.date_fin || '', date_limite: e.date_limite || '', seances: e.seances?.length > 1 ? e.seances : [],
    lieu: e.lieu || '', ville: e.ville || liste?.ville_defaut || '', pays: (e.pays || liste?.pays || (e.ville || liste?.ville_defaut ? 'FR' : '')).toUpperCase().slice(0, 2), en_ligne: !!e.en_ligne,
    intervenants: e.intervenants || '', resume: reserve ? '' : (e.resume || ''), langue: e.langue || 'fr',
    themes: (e.themes ?? []).slice(0, 4), disciplines: liste?.disciplines ?? [], lien: e.lien,
    source: 'listes-diffusion', source_url: '', visio: e.visio ?? null, visio_citation: '',
    // Droits réservés (ou liste inconnue) : faits et lien seulement, rien du texte n'est gardé, même pour le tri.
    texte_source: reserve ? '' : String(e.texte_bloc ?? '').slice(0, 8000),
    verifie_le: aujourdhui, verifie_par: par,
  };
}

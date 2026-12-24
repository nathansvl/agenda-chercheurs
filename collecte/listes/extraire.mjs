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
  // Emphase des courriels en texte brut (« *Mercredi 16 décembre* », « _titre_ ») : retirée, elle coupait le lieu et les titres.
  t = t.replace(/(^|[ \t])[*_]+(?=$|[ \t])/gm, '$1').replace(/(^|[\s(«"“])[*_]+(?=\S)/gm, '$1').replace(/(\S)[*_]+(?=$|[\s).,;:»"”])/gm, '$1').replace(/[ \t]+$/gm, '');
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
const LIEN_INUTILE = /(unsubscribe|d[ée]sabonn|d[ée]sinscri|optout|opt-out|\/sympa\/(info|signoff|subscribe|arc|sigrequest)|\/wws\/|\/mailman\/(listinfo|options)|lists?\.[^/]+\/(cgi-bin|wa\.exe)|groups\.google\.com|facebook\.com|twitter\.com|x\.com\/|linkedin\.com|instagram\.com|youtube\.com\/(channel|user|@)|bsky\.app|mastodon|\.(png|jpe?g|gif|svg)(\?|$)|mailto:|\/preferences|manage.*subscription|view.*(browser|online)|voir.*(navigateur|en ligne)|privacy|confidentialit|zoom\.us\/[jw]\/|teams\.microsoft\.com\/l\/meetup|meet\.google\.com\/[a-z]|visio\.[^/]+\.gouv\.fr\/|webex\.com\/(meet|join)|bbb\.[^/]+\/)/i;
const TRAQUEUR = /(list-manage\.com|mailchi\.mp|sendibt\d*\.com|r\.sp1-brevo|sibforms|mjt\.lu|clicks?\.|click\.|track(ing)?\.|links?\.mail|ct\.sendgrid|email\.mg\.|e\.newsletter|lnk\d*\.|urldefense|safelinks\.protection)/i;

export const lienUtile = (u) => /^https?:\/\//i.test(u) && !LIEN_INUTILE.test(u) && !pageFermee(u);

// Page réservée aux abonnés ou aux membres (14/12/2026, défaut signalé par une utilisatrice : une soutenance dont le seul lien
// menait à la page d'information d'une liste Sympa, aux archives fermées). Jamais en lien d'un événement.
// Les fils publics de Google Groups, de H-Net Commons ou de JISCMail se lisent sans compte : ils ne sont pas visés.
const FERMEE = /(\/sympa\/(info|subscribe|arc|review|signoff|sigrequest)\b|\/wws\/(info|subscribe|arc|review|signoff|lists)\b|listserv\.[^/]+\/(cgi-bin\/)?wa(\.exe)?\b|\/mailman\d?\/(listinfo|private|options)\b)/i;
export const pageFermee = (u) => FERMEE.test(String(u ?? ''));

/** Nom court d'une liste pour l'affichage (« Liste de l'ASES » devient « ASES »). */
export const nomCourtListe = (nom) => String(nom ?? '').replace(/^\s*liste (de diffusion )?(de l['’]|de la |du |des |d['’]|de )?/i, '').trim();

/** Source fermée qui annonce l'événement : nom affiché, genre (« liste » ou « compte ») et page publique d'inscription. */
export function annonceDe(liste, listId = '') {
  const page = liste?.page || pageSympaDe(listId);
  const nom = nomCourtListe(liste?.nom) || String(listId).split('.')[0];
  if (!nom) return null;
  // Sympa : la page « subscribe » est le formulaire d'abonnement ouvert à tous (la page « info » mène aux archives fermées).
  const inscription = page.replace(/\/sympa\/info\//, '/sympa/subscribe/').replace(/\/wws\/info\//, '/wws/subscribe/');
  // Réseaux H-Net : s'abonner demande un compte sur H-Net Commons.
  const genre = /networks\.h-net\.org/i.test(page) ? 'compte' : 'liste';
  return { annonce_par: nom.slice(0, 80), annonce_genre: genre, annonce_inscription: /^https:\/\//i.test(inscription) ? inscription : '' };
}
// Page d'une liste Sympa d'un serveur connu, tirée de son List-Id (« resup.groupes.renater.fr ») : liste absente de listes.json.
const SYMPA = { 'groupes.renater.fr': 'https://groupes.renater.fr/sympa/info/', 'listes.services.cnrs.fr': 'https://listes.services.cnrs.fr/wws/info/',
  'services.cnrs.fr': 'https://listes.services.cnrs.fr/wws/info/', 'listes.ens-lyon.fr': 'https://listes.ens-lyon.fr/sympa/info/',
  'listes.huma-num.fr': 'https://listes.huma-num.fr/sympa/info/' };
export function pageSympaDe(listId) {
  for (const [hote, base] of Object.entries(SYMPA)) {
    if (String(listId ?? '').endsWith('.' + hote)) { const nom = listId.slice(0, -hote.length - 1); if (/^[\w.-]+$/.test(nom)) return base + nom; }
  }
  return '';
}

// Adresses mail et numéros de téléphone : jamais dans un champ gardé (résumé, lieu, intervenants, texte pour le tri).
const COURRIEL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
const TELEPHONE = /(?:\+\d{1,3}[\s.]?(?:\(0\)[\s.]?)?|\b0)\d(?:[\s.-]?\d{2}){4}\b|\+\d{1,3}(?:[\s.-]?\d{2,4}){3,5}\b/g;
export const sansContacts = (s) => String(s ?? '').replace(/(mailto:)?/gi, '').replace(COURRIEL, '').replace(TELEPHONE, '')
  .replace(/\(\s*\)|\[\s*\]|<\s*>/g, '').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+([,.])/g, '$1').trim();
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
const VISIO = /(zoom\.us|teams\.microsoft|meet\.google|webex|bigbluebutton|visio(conf[ée]rence)?|en ligne|online|hybride|hybrid|livestream|en distanciel|(suivre|suivie?|assister|participer)[^.\n]{0,40}[àa] distance|attend remotely)/i;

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

// --- Lieu, ville, intervenants et résumé écrits dans le message (14/12/2026) -------------------------------------------
// Avant, seule une ligne « Lieu : ... » donnait le lieu : « La soutenance aura lieu ... à l'Ehess (54 boulevard Raspail,
// Paris 75006) dans la salle A07_37 » restait sans lieu ni ville. Tout ce qui est gardé est recopié du message.
const VOIE = /\b\d{1,4}(?:\s?(?:bis|ter))?,?\s+(?:rue|boulevard|bd|bld|avenue|av\.|place|quai|all[ée]e|cours|chemin|impasse|square|passage|route|esplanade|parvis|promenade|via|strasse|straße|street|st\.|road|calle|plaza)\b[^\n()]{2,80}/i;
const SALLE = /\b(?:salle|amphith[ée][âa]tre|amphi|auditorium|room|aula|b[âa]timent|b[âa]t\.)\s+[^\s,.;()]+(?:[ _-]?[A-Z0-9][^\s,.;()]*)?/i;
const CP_VILLE = /\b(\d{5})\s+([A-ZÉÈ][\p{L}'’-]+(?:[ -][A-ZÉÈa-zé][\p{L}'’-]+){0,3})|\b([A-ZÉÈ][\p{L}'’-]+(?:[ -][A-ZÉÈ][\p{L}'’-]+){0,2})\s+(\d{5})\b/u;
const nettoyerLieu = (x) => sansContacts(x).replace(/\s*<https?:[^>]+>/g, '').replace(/https?:\/\/\S+/g, '').replace(/\s+/g, ' ').replace(/^[\s,;:.-]+|[\s,;:-]+$/g, '').trim();

export function lieuDuBloc(bloc) {
  const ligne = bloc.match(LIGNE_LIEU)?.[2];
  if (ligne) return nettoyerLieu(ligne).slice(0, 200);
  const plat = bloc.replace(/\s*\n\s*/g, ' ');
  const v = plat.match(VOIE);
  if (!v) return '';
  const adresse = v[0].replace(/\s+(dans|in|en|au|à|at)\s.*$/i, '').replace(/[,;.\s]+$/, '');
  // Le nom du lieu juste avant l'adresse (« à l'Ehess (54 boulevard ... ») et la salle juste après.
  const avant = plat.slice(Math.max(0, v.index - 80), v.index);
  const nomLieu = avant.match(/(?:(?<![\p{L}])(?:à|au|aux|at|in)\s+(?:l['’]|la |le |les |the )?)([A-ZÉÈ][\p{L}0-9'’ -]{1,50}?)\s*[(,:-]?\s*$/u)?.[1]?.trim() ?? '';
  const apres = plat.slice(v.index + v[0].length, v.index + v[0].length + 120);
  const salle = (apres.match(SALLE) ?? plat.match(SALLE))?.[0]?.replace(/[)*]+$/, '') ?? '';
  return nettoyerLieu([nomLieu, adresse, salle].filter(Boolean).join(', ')).slice(0, 200);
}

export function villeDuBloc(t) {
  const m = String(t ?? '').match(CP_VILLE);
  if (m) return (m[2] ?? m[3]).replace(/\s+(CEDEX|Cedex)\b.*$/, '').trim();
  // F4 (passe C3, 24/12/2026, Z6-07) : « en salle 434 à l’université Versailles Saint Quentin en Yvelines » donnait
  // Versailles, alors que la journée avait lieu à Guyancourt. Une ville écrite seulement dans le nom d'une université
  // (Versailles Saint-Quentin, Paris-Saclay, Lyon 2, University of London) ne dit pas où se tient l'événement.
  const n = norm(String(t ?? '').slice(0, 400));
  return VILLES.find(v => [...n.matchAll(new RegExp(`(^| )${norm(v)}( |$)`, 'g'))].some(m => !/(universite|university|univ|universitat|universidad|universita|sorbonne)( de| of| d| di| del)? $/.test(n.slice(Math.max(0, m.index - 22), m.index + (m[1] ? 1 : 0))))) ?? '';
}

// Jury d'une soutenance (« Le jury est composé de : » puis une ligne par membre) et intervenants annoncés par une ligne.
export function intervenantsDuBloc(bloc) {
  // Le texte est le dernier groupe (avant le 14/12/2026, le groupe 4 était celui de « discutant(e) » : toujours vide).
  const ligne = (bloc.match(LIGNE_INTERV)?.at(-1) ?? '').trim();
  const l = bloc.split('\n');
  const i = l.findIndex(x => /\b(jury|committee|commission d['’]examen)\b[^\n]{0,40}(:|compos)/i.test(x));
  const membres = [];
  if (i >= 0) {
    const meme = l[i].split(/:\s*/).slice(1).join(': ').trim();
    if (meme.length > 8) membres.push(...meme.split(/\s*;\s*/));
    for (const x of l.slice(i + 1, i + 16)) {
      const y = x.replace(/^\s*[-•*–]\s*/, '').trim();
      if (!y) { if (membres.length) break; continue; }
      if (!/^\p{Lu}/u.test(y) || y.length > 160 || /[.:]$/.test(y) && !/\)$/.test(y)) break;
      membres.push(y.replace(/,?\s*\(([^)]+)\)\s*$/, ' ($1)').replace(/\s+,/g, ','));
    }
  }
  const jury = membres.map(m => {
    // « Prénom Nom, Établissement, (rôle) » devient « Prénom Nom (Établissement, rôle) ».
    const [nom, ...reste] = m.split(/\s*,\s*/);
    const det = reste.join(', ').replace(/\s*\(([^)]+)\)$/, ', $1').replace(/[()]/g, '').replace(/^[,\s]+|[,\s]+$/g, '').replace(/,\s*,/g, ',').replace(/\s+/g, ' ').trim();
    return det ? `${nom} (${det})` : nom;
  }).filter(x => x.length >= 5);
  const tout = [ligne, jury.length ? `Jury : ${jury.join(', ')}` : ''].filter(Boolean).join(' ; ');
  return sansContacts(tout).slice(0, 600);
}

// Résumé : une ou deux phrases recopiées de la présentation (après « Résumé », « Argumentaire », « Abstract »), sinon du
// premier paragraphe qui décrit le sujet ; jamais la formule d'accueil, le lieu, les contacts ni la signature.
const PAS_RESUME = /^(cher|ch[èe]re|bonjour|hello|dear|chers|madame|monsieur|hi\b|cordialement|bien [àa] vous|best|merci|thank|pour (des soucis|vous inscrire|toute)|inscription|contact|lieu|date|heure|jury|le jury|programme|lien|zoom|https?:)/i;
export function resumeDuBloc(bloc) {
  const paras = bloc.split(/\n\s*\n/).map(p => p.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
  const titreSection = /^(voici (le |l['’]))?(r[ée]sum[ée]|argumentaire|pr[ée]sentation|abstract|summary|description)(?![\p{L}])[^:\n]{0,40}:\s*/iu;
  let i = paras.findIndex(p => titreSection.test(p));
  let texte = '';
  if (i >= 0) { texte = paras[i].replace(titreSection, ''); if (texte.length < 60) texte = paras[i + 1] ?? ''; }
  else texte = paras.find(p => p.length >= 140 && !PAS_RESUME.test(p) && !/@|https?:\/\//.test(p.slice(0, 80)) && (p.match(/\.\s/g) ?? []).length >= 1) ?? '';
  texte = sansContacts(texte);
  if (texte.length < 60) return '';
  const phrases = texte.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [texte];
  let r = '';
  for (const p of phrases) { if ((r + p).length > 420) break; r += p; }
  return (r || texte.slice(0, texte.lastIndexOf(' ', 400)) + '…').trim();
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
  // 14/12/2026 : sans lien public dans le message (soutenances, séminaires annoncés par simple courriel), l'événement n'a pas
  // de lien ; la fiche porte le contenu de l'annonce et le nom de la liste (c.annonce). Plus jamais la page de la liste.
  const type = devinerType(titre + ' ' + (seul ? c.sujet : '') + ' ' + bloc.slice(0, 400));
  const lieu = lieuDuBloc(bloc);
  const motif = evt.concat(lim).some(d => d.douteux) ? 'jour de la semaine en désaccord avec la date' : !titre ? 'titre introuvable' : (!liens.length && !c.annonce) ? 'aucun lien' : jours.length > 1 ? 'plusieurs dates' : lim.length > 1 ? 'plusieurs dates limites'
    : (!jours.length && !(type === 'appel' && lim.length)) ? 'aucune date à venir' : !type ? 'nature inconnue'
    // Sans lieu lisible ni visio, ni page publique pour le dire, la fiche serait vide : le message part au modèle.
    : (!lieu && type !== 'appel' && !VISIO.test(bloc) && !liens.length) ? 'lieu introuvable' : '';
  if (motif) return { motif };
  const [date, dateFin] = jours.length ? jours[0].split('|') : [lim[0].iso, ''];
  const pos = jours.length ? evt[0].index : lim[0].index;
  // Heure : la première écrite dans les 160 caractères qui suivent la date de l'événement.
  const heures = trouverHeures(bloc).filter(h => h.index >= pos && h.index - pos < 160);
  const interv = intervenantsDuBloc(bloc);
  return { evenement: {
    titre, type, date, date_fin: dateFin || '', date_limite: lim[0]?.iso ?? '', heure: heures[0]?.hhmm ?? '', fin: heures[1]?.hhmm ?? '',
    lieu, ville: villeDuBloc(lieu) || villeDuBloc(bloc), intervenants: interv, en_ligne: false, visio: VISIO.test(bloc) ? true : null, lien: liens[0] ?? '', themes: [],
    resume: resumeDuBloc(bloc),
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
  // 14/12/2026 : jamais une page réservée aux abonnés ; sans lien public, l'annonce de la liste suffit (c.annonce).
  if (e.lien && !lienUtile(e.lien)) e.lien = '';   // page fermée, salle de visio, désabonnement
  if (e.lien && !(liens.has(e.lien) || [...liens].some(u => u.startsWith(e.lien) || e.lien.startsWith(u)))) pb.push('lien absent du message');
  else if (!e.lien && !c.annonce) pb.push('aucun lien');
  if (pb.length) return pb.join(', ');
  if (e.heure && !heures.has(e.heure)) e.heure = '';
  if (e.fin && !heures.has(e.fin)) e.fin = '';
  e.lieu = sansContacts(e.lieu); e.intervenants = sansContacts(e.intervenants); e.resume = sansContacts(e.resume);
  if (e.lieu && !present(e.lieu, 0.7)) e.lieu = '';
  if (e.ville && !t.includes(norm(e.ville))) e.ville = '';
  if (!e.ville) e.ville = villeDuBloc(e.lieu);
  // Chaque morceau (séparé par « ; ») doit être écrit dans le message ; les virgules d'une parenthèse ne coupent plus un nom.
  if (e.intervenants) e.intervenants = String(e.intervenants).split(/\s*;\s*/).filter(m => m.replace(/^[^:]{0,20}:\s*/, '').split(/,\s*(?![^()]*\))/)
    .every(n => n.trim().length < 5 || present(n.replace(/\(.*?\)/g, ''), 1))).join(' ; ');
  if (e.resume && !present(e.resume, 0.8)) e.resume = '';
  if (e.resume && e.resume.length > 500) { const x = e.resume.slice(0, 500); e.resume = x.slice(0, Math.max(x.lastIndexOf('. ') + 1, x.lastIndexOf(' '))) + (x.lastIndexOf('. ') > 200 ? '' : '…'); }
  return '';
}

/** Met un événement contrôlé au format de collecte/importer-json.mjs. */
export function formater(e, c, liste, { aujourdhui, par }) {
  const reserve = liste?.droits !== 'libres';
  const id = 'listes-' + crypto.createHash('sha1').update(norm(e.titre) + '|' + e.date).digest('hex').slice(0, 12);
  return {
    id, titre: e.titre.slice(0, 300), type: e.type || devinerType(e.titre) || 'conference', date: e.date, heure: e.heure || '', fin: e.fin || '',
    date_fin: e.date_fin || '', date_limite: e.date_limite || '', seances: e.seances?.length > 1 ? e.seances : [],
    lieu: sansContacts(e.lieu), ville: e.ville || liste?.ville_defaut || '', pays: (e.pays || liste?.pays || (e.ville || liste?.ville_defaut ? 'FR' : '')).toUpperCase().slice(0, 2), en_ligne: !!e.en_ligne,
    // 14/12/2026 (demande de Nathan) : les archives d'une liste sont fermées, la fiche doit donc dire tout ce que disait
    // l'annonce. Le résumé (une ou deux phrases recopiées, 500 caractères au plus, sans adresse ni numéro) est gardé pour
    // toutes les listes ; le texte entier, lui, n'est gardé (pour le tri, jamais affiché) que pour les listes « libres ».
    intervenants: sansContacts(e.intervenants), resume: sansContacts(e.resume), langue: e.langue || 'fr',
    themes: (e.themes ?? []).slice(0, 4), disciplines: liste?.disciplines ?? [], lien: e.lien && lienUtile(e.lien) ? e.lien : '',
    source: 'listes-diffusion', source_url: '', visio: e.visio ?? null, visio_citation: '',
    ...(c.annonce ?? {}),
    texte_source: reserve ? '' : sansContacts(String(e.texte_bloc ?? '')).slice(0, 8000),
    // D8 (22/12/2026) : liste aux droits réservés, le texte ne va jamais en base ; il passe à l'import le temps d'en tirer
    // les faits pratiques par règles (horaire, inscription, prix, visio : collecte/importer-json.mjs, texte_faits).
    texte_faits: reserve ? sansContacts(String(e.texte_bloc ?? '')).slice(0, 8000) : '',
    verifie_le: aujourdhui, verifie_par: par,
  };
}

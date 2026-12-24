// E6 (passe à l'aveugle C2, 21/12/2026) : les sept testeurs ne trouvaient sur les fiches ni l'inscription (obligatoire ou
// non, lien), ni le prix, ni le lien de visio, souvent pas l'horaire ; pour un appel, ni la date ni le lieu de la journée.
// Ces faits sont relevés ici, par règles, dans le texte déjà collecté de la page source (texte_source, jamais affiché), le
// résumé et le titre. Aucun appel à un modèle, rien de déduit : un fait n'est gardé que s'il est écrit en toutes lettres
// (une heure, un prix, une adresse de formulaire, une date). Ce sont des faits, repris même d'une source sous licence fermée.
// Écrit par collecte/faits.ts dans la colonne faits (migration 066), lu par chargerEvenements (src/lib/tri.ts).

export type Inscription = 'obligatoire' | 'conseillee' | 'libre';
export type Faits = {
  heure_debut?: string; heure_fin?: string;
  inscription?: Inscription; inscription_lien?: string;
  gratuit?: boolean; prix?: string;
  visio_lien?: string;
  journee_debut?: string; journee_fin?: string; journee_lieu?: string;
  /** F3 (passe C3, 24/12/2026) : date de clôture des inscriptions (« End of registrations: February 8th, 2027 »). */
  inscription_avant?: string;
  /** F3 : lien de la visio donné sur demande (« lien sur demande », « on request ») ou envoyé aux inscrits, et l'adresse à
   *  qui le demander quand elle est écrite. */
  visio_demande?: 'demande' | 'inscription'; visio_contact?: string;
};
export type Source = {
  titre: string; type: string; source?: string | null; texte_source?: string | null; resume?: string | null; acces?: string | null; lien?: string | null;
  date_debut: string; date_fin?: string | null; date_limite?: string | null; seances?: string[] | null;
  heure_debut?: string | null; prix?: string | null; gratuit?: boolean | null; jauge?: string | null;
  lieu?: string | null; ville?: string | null; en_ligne?: boolean | null; visio?: boolean | null;
};

const plat = (s: string) => s.replace(/\s+/g, ' ').trim();
const URL_RE = /https?:\/\/[^\s<>"'()\[\]{}|\\^`]+[^\s<>"'()\[\]{}|\\^`.,;:!?»”’]/gi;
const urls = (t: string) => [...t.matchAll(URL_RE)].map(m => ({ url: m[0], i: m.index! }));

// ---------------------------------------------------------------------------------------------------- inscription
// Le plus fort l'emporte : « Entrée libre sur inscription » est une inscription obligatoire.
const OBLIGATOIRE = new RegExp([
  String.raw`inscriptions?\s*(?:\(\s*)?(?:est\s+|gratuite\s+(?:mais\s+|et\s+)?)?(?:obligatoire|requise|indispensable|n[ée]cessaire|pr[ée]alable|impérative)`,
  String.raw`(?:sur|après|apr[eè]s)\s+inscription`, String.raw`uniquement\s+sur\s+inscription`,
  String.raw`(?:il\s+est\s+)?(?:obligatoire|n[ée]cessaire|indispensable|impératif)\s+de\s+s.inscrire`,
  String.raw`(?:la\s+)?participation\s+(?:est\s+)?(?:soumise\s+[àa]\s+|n[ée]cessite\s+(?:une\s+)?|sur\s+)inscription`,
  String.raw`r[ée]servation\s+(?:obligatoire|requise|indispensable|n[ée]cessaire)`, String.raw`sur\s+r[ée]servation`,
  String.raw`(?:registration|reservations?|tickets?)\s+(?:is\s+|are\s+)?(?:required|mandatory|compulsory|essential|necessary)`, String.raw`(?:pre-?)?registration\s+(?:is\s+)?required`,
  String.raw`(?:you\s+)?must\s+(?:pre-?)?register`, String.raw`(?:by|upon|with)\s+(?:prior\s+)?registration\s+only`, String.raw`rsvp\s+(?:is\s+)?required`,
  String.raw`anmeldung\s+(?:ist\s+)?(?:erforderlich|notwendig|verpflichtend|zwingend)`, String.raw`nur\s+mit\s+anmeldung`, String.raw`um\s+(?:verbindliche\s+)?anmeldung\s+wird\s+gebeten`,
  String.raw`inscripci[óo]n\s+(?:previa\s+)?(?:obligatoria|necesaria|requerida|imprescindible)`, String.raw`previa\s+inscripci[óo]n`,
  String.raw`iscrizione\s+(?:è\s+)?(?:obbligatoria|necessaria|richiesta)`, String.raw`previa\s+iscrizione`,
].join('|'), 'i');
const CONSEILLEE = new RegExp([
  String.raw`inscriptions?\s+(?:est\s+)?(?:souhait[ée]e|recommand[ée]e|conseill[ée]e|vivement\s+conseill[ée]e|appr[ée]ci[ée]e|bienvenue|souhaitable)`,
  String.raw`merci\s+de\s+(?:bien\s+vouloir\s+)?vous\s+inscrire`, String.raw`(?:pour\s+)?s.inscrire\s*:`, String.raw`inscrivez-vous`, String.raw`inscriptions?\s*:\s*(?=https?:|\S+@)`,
  String.raw`registration\s+(?:is\s+)?(?:encouraged|recommended|appreciated|requested|welcome)`, String.raw`please\s+register`, String.raw`register\s+(?:here|now|online|at|via)\b`, String.raw`registration\s*:\s*(?=https?:)`, String.raw`rsvp\b`,
  String.raw`anmeldung\s+(?:wird\s+)?(?:erbeten|erwünscht|empfohlen)`, String.raw`bitte\s+(?:melden\s+sie\s+sich|anmelden)`, String.raw`anmeldung\s*:\s*(?=https?:|\S+@)`,
  String.raw`inscripci[óo]n\s+(?:recomendada|aconsejada)`, String.raw`iscrizione\s+(?:consigliata|gradita)`,
  // F3 (passe C3, 24/12/2026, GTMFS) : « Registration open: December, 2026 / End of registrations: February 8th, 2027 » ne
  // disait rien à la règle, qui attendait « registration required » ou une adresse. Des dates d'ouverture ou de clôture des
  // inscriptions disent qu'il faut s'inscrire.
  String.raw`registrations?\s+(?:is\s+|are\s+|will\s+be\s+)?(?:now\s+)?open(?:s|ed|ing)?\b`, String.raw`(?:end|close|closing)\s+of\s+(?:the\s+)?registrations?`, String.raw`registrations?\s+(?:deadline|closes?|closing|ends?|until)`,
  String.raw`(?:ouverture|cl[ôo]ture|fin|fermeture)\s+des\s+inscriptions`, String.raw`inscriptions?\s+(?:ouvertes|jusqu.(?:au|à)|avant\s+le|closes?)`, String.raw`date\s+limite\s+(?:d.inscription|des\s+inscriptions|pour\s+s.inscrire)`,
  String.raw`anmeldeschluss`, String.raw`anmeldung\s+(?:bis|ab)\s+(?:zum\s+)?\d`, String.raw`(?:plazo|cierre)\s+de\s+inscripci[óo]n`, String.raw`(?:scadenza|chiusura)\s+(?:delle\s+)?iscrizioni`,
].join('|'), 'i');
// F3 : la clôture des inscriptions, avec sa date (« End of registrations: February 8th, 2027 », « Clôture des inscriptions le 8 février 2027 »).
const CLOTURE = /(?:(?:end|close|closing)\s+of\s+(?:the\s+)?registrations?|registrations?\s+(?:deadline|closes?|closing|ends?|until)|(?:cl[ôo]ture|fin|fermeture)\s+des\s+inscriptions|inscriptions?\s+(?:jusqu.(?:au|à)|avant\s+le)|date\s+limite\s+(?:d.inscription|des\s+inscriptions|pour\s+s.inscrire)|anmeldeschluss|anmeldung\s+bis|(?:plazo|cierre)\s+de\s+inscripci[óo]n|(?:scadenza|chiusura)\s+(?:delle\s+)?iscrizioni)/gi;
// F3 (JE « Catégorisations du mal-logement ») : le lien de la fiche est lui-même le formulaire d'inscription (framaforms) ;
// la règle ne lisait que les adresses écrites dans le texte, vide pour une fiche des listes. Formulaires et billetteries
// seulement, ou une adresse dont un segment commence par « inscription » ou « register » : pas une page qui en parle.
const LIEN_FORMULAIRE = /^https?:\/\/(?:[\w-]+\.)*(?:framaforms\.org|forms\.gle|forms\.office\.com|forms\.microsoft\.com|eventbrite\.[a-z.]+|evento\.renater\.fr|helloasso\.com|weezevent\.com|billetweb\.fr|yurplan\.com|limesurvey\.[\w.]+|sondages?\.[\w.]+)\/|^https?:\/\/docs\.google\.com\/forms\/|^https?:\/\/[^/]+\/(?:[^?#]*\/)?(?:inscriptions?|register|registration|anmeldung|iscrizion[ei]|inscripci[óo]n)(?:[/?#.]|$)|zoom\.us\/(?:meeting|webinar)\/register/i;
// Une inscription niée (« sans inscription préalable », « Keine Anmeldung erforderlich ») l'emporte sur tout ; une entrée
// libre seule ne dit rien de l'inscription quand une inscription est demandée ailleurs (« Entrée libre sur inscription »).
const LIBRE = new RegExp([
  String.raw`sans\s+(?:aucune\s+)?(?:inscription|r[ée]servation)`, String.raw`pas\s+(?:besoin\s+)?d.inscription`, String.raw`aucune\s+inscription`, String.raw`(?:inscription|r[ée]servation)\s+(?:n.est\s+pas\s+|non\s+)(?:obligatoire|requise|n[ée]cessaire)`, String.raw`inscription\s+(?:facultative|libre)`,
  String.raw`no\s+(?:prior\s+|advance\s+)?(?:registration|reservations?|rsvp|tickets?)\s+(?:is\s+|are\s+)?(?:required|needed|necessary)`, String.raw`(?:registration|rsvp|reservations?)\s+(?:is\s+|are\s+)?not\s+(?:required|necessary|needed)`, String.raw`without\s+(?:prior\s+)?registration`, String.raw`just\s+(?:turn|show)\s+up`, String.raw`drop[- ]in`,
  String.raw`(?:eine\s+)?anmeldung\s+(?:ist\s+)?nicht\s+(?:erforderlich|notwendig|nötig)`, String.raw`ohne\s+(?:vorherige\s+)?anmeldung`, String.raw`keine\s+(?:vorherige\s+)?anmeldung`,
  String.raw`sin\s+(?:previa\s+)?inscripci[óo]n`, String.raw`no\s+es\s+necesari[ao]\s+(?:la\s+)?inscripci[óo]n`, String.raw`senza\s+(?:bisogno\s+di\s+)?(?:iscrizione|prenotazione)`, String.raw`non\s+(?:è\s+)?(?:richiesta|necessaria)\s+(?:l.)?iscrizione`,
].join('|'), 'i');
const LIBRE_FAIBLE = /entr[ée]e\s+libre|acc[eè]s\s+libre|eintritt\s+(?:ist\s+)?frei|entrada\s+libre|ingresso\s+libero|open\s+to\s+(?:all|everyone)\s+(?:without|with\s+no)/i;
// Adresses de formulaires et de billetteries : une inscription est demandée.
const FORMULAIRE = /(framaforms\.org|docs\.google\.com\/forms|forms\.gle\/|forms\.office\.com|forms\.microsoft\.com|eventbrite\.|evento\.renater\.fr|sondage\.|limesurvey|survey\.|helloasso\.com|weezevent\.com|billetweb\.fr|yurplan\.com|my\.weezevent|ticketing|tickets?\.|\/register(?:\b|_|\/)|\/registration\b|\/inscriptions?\b|inscription|registration|anmeldung|iscrizion|inscripci|zoom\.us\/(?:meeting|webinar)\/register)/i;
const MOT_INSCRIPTION = /inscri|regist|anmeld|iscriz|inscripc|rsvp|réserv|reserv/i;

function lireInscription(t: string, lienFiche = ''): { inscription?: Inscription; inscription_lien?: string; inscription_avant?: string } {
  const r: { inscription?: Inscription; inscription_lien?: string; inscription_avant?: string } = {};
  const li = LIBRE.exec(t), ob = li ? null : OBLIGATOIRE.exec(t), co = li || ob ? null : CONSEILLEE.exec(t);
  if (li) r.inscription = 'libre';
  else if (ob) r.inscription = 'obligatoire';
  else if (co) r.inscription = 'conseillee';
  else if (LIBRE_FAIBLE.test(t)) r.inscription = 'libre';
  const ancre = ob ?? co ?? null;
  // Lien : une adresse de formulaire, ou toute adresse écrite juste après la mention de l'inscription (200 caractères).
  // D8 (22/12/2026) : un lien d'abonnement à la lettre d'information (gabarit des pages relues) n'est pas une inscription.
  const tous = urls(t).filter(u => !/newsletter|lettre-d-?info|mailing-?list|listes?-de-diffusion|subscri|abonnement/i.test(u.url));
  let lien = tous.find(u => FORMULAIRE.test(u.url) && !/zoom\.us\/(j|w|s)\//i.test(u.url))?.url;
  if (!lien && ancre) lien = tous.find(u => u.i >= ancre.index && u.i - (ancre.index + ancre[0].length) <= 200)?.url;
  if (!lien) {
    // Adresse électronique écrite juste après le mot (« inscription auprès de nom@univ.fr »).
    const m = /(?:inscri|regist|anmeld|iscriz|inscripc|rsvp)[^@\n]{0,120}?([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/i.exec(t);
    if (m && (ancre || r.inscription !== 'libre')) lien = 'mailto:' + m[1].replace(/\.$/, '');
  }
  // F3 : sans lien dans le texte, le lien de la fiche quand c'est un formulaire d'inscription.
  if (!lien && LIEN_FORMULAIRE.test(lienFiche) && !/newsletter|lettre-d-?info|mailing-?list|subscri|abonnement/i.test(lienFiche)) lien = lienFiche;
  if (lien && r.inscription !== 'libre') {
    r.inscription_lien = lien;
    // Un formulaire d'inscription sans phrase explicite : l'organisateur demande de s'inscrire.
    if (!r.inscription && (FORMULAIRE.test(lien) || MOT_INSCRIPTION.test(t))) r.inscription = 'conseillee';
  }
  // F3 : date de clôture des inscriptions, écrite dans les 60 caractères qui suivent (« End of registrations: February 8th, 2027 »).
  if (r.inscription && r.inscription !== 'libre') for (const m of t.matchAll(CLOTURE)) {
    const apres = t.slice(m.index! + m[0].length, m.index! + m[0].length + 60);
    const d = datesDans(apres).find(x => x.i <= 25);
    if (d) { r.inscription_avant = d.fin ?? d.debut; break; }
  }
  return r;
}

// F3 (passe C3, 24/12/2026, « La responsabilité climatique ») : « Possibilité de suivre la conférence en visio (lien sur
// demande) » suivi des adresses de contact ; la fiche disait « Lien de la visio non indiqué par l'organisateur ». Le lien
// donné sur demande, ou envoyé aux inscrits, est un fait : on le dit, avec l'adresse à qui écrire si elle suit.
const VISIO_MOT = String.raw`(?:visio\w*|en\s+ligne|à\s+distance|distanciel|zoom|teams|webex|online|remote(?:ly)?|virtual(?:ly)?|hybrid\w*|live\s*stream\w*|retransmission|lien|link|connexion|connection)`;
const VISIO_DEMANDE = new RegExp(String.raw`${VISIO_MOT}[^.\n]{0,60}?(?:\(\s*)?(?:lien\s+|link\s+)?(?:sur|on|upon|by)\s+(?:simple\s+)?(?:demande|request)|${VISIO_MOT}[^.\n]{0,60}?(?:auf\s+anfrage|su\s+richiesta|bajo\s+petici[óo]n|previa\s+solicitud)|(?:demander|request|ask\s+for)\s+(?:le\s+|the\s+)?(?:lien|link)`, 'i');
// « a one-week link to the recording will be shared with all registered participants » (Stanford, 24/12/2026) : le lien
// de l'enregistrement n'est pas celui de la visio.
const VISIO_INSCRITS = new RegExp(String.raw`(?:lien|link|zoom|teams|connexion|connection|access)(?![^.\n]{0,30}?(?:recording|enregistrement|replay|aufzeichnung|registrazione|grabaci[óo]n))[^.\n]{0,60}?(?:envoy|communiqu|transmis|adress|sent|provided|shared|emailed|circulated|mitgeteilt|zugesandt|verschickt|inviat|enviad)[^.\n]{0,50}?(?:inscrit|registered|registrants|participants|registration|inscription|anmeldung|angemeldet|iscritt|inscrit)`, 'i');
function lireVisioDemande(t: string): { visio_demande?: 'demande' | 'inscription'; visio_contact?: string } {
  const m = VISIO_DEMANDE.exec(t), n = m ? null : VISIO_INSCRITS.exec(t);
  const x = m ?? n;
  if (!x) return {};
  const r: { visio_demande?: 'demande' | 'inscription'; visio_contact?: string } = { visio_demande: m ? 'demande' : 'inscription' };
  const mail = /([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/.exec(t.slice(x.index, x.index + x[0].length + 250));
  if (mail) r.visio_contact = 'mailto:' + mail[1].replace(/\.$/, '');
  return r;
}

// ---------------------------------------------------------------------------------------------------- prix
// La gratuité de l'événement lui-même, jamais un adjectif du sujet (« pour une éducation gratuite », « annonces gratuites »).
const ACCES_MOT = String.raw`(?:entr[ée]e|acc[eè]s|participation|inscription|conf[ée]rence|s[ée]ance|[ée]v[ée]nement|colloque|journ[ée]e|soir[ée]e|visite|atelier|manifestation|rencontre|projection|spectacle|tarifs?|prix|cours|s[ée]minaire|table[- ]ronde|lecture|d[ée]bat)`;
const GRATUIT = new RegExp([
  String.raw`\b${ACCES_MOT}s?\s*(?:est\s+|sont\s+|:\s*|\(\s*)?(?:libre\s+et\s+|enti[eè]rement\s+|totalement\s+)?gratuite?s?\b`,
  String.raw`\bgratuite?s?\s*(?:et\s+ouverte?s?|sur\s+inscription|pour\s+tou(?:s|tes)|,\s*ouverte?s?|dans\s+la\s+limite|sans\s+inscription|et\s+sans|,\s*sur\s+inscription)`,
  String.raw`(?:^|\n)\s*gratuit(?:e|s)?\s*(?:$|\n|[.,;])`, String.raw`\bentr[ée]e\s+libre\b`,
  String.raw`\bfree\s+(?:of\s+charge|admission|entry|and\s+open|to\s+attend|event|to\s+the\s+public|for\s+all|registration|for\s+(?:students|participants|attendees))`, String.raw`\b(?:admission|attendance|participation|registration|entry|event|conference|workshop|lecture|seminar)\s+(?:is\s+)?(?:free|without\s+charge)\b`,
  String.raw`\bno\s+(?:registration\s+|participation\s+|conference\s+|attendance\s+)?(?:fee|charge)s?\b`, String.raw`\bthis\s+(?:is\s+a\s+)?free\b`, String.raw`^\s*free\b`, String.raw`\badmission\s*:\s*free\b`,
  String.raw`\b(?:teilnahme|eintritt|veranstaltung|anmeldung|vortrag|tagung)\s+(?:ist\s+)?(?:kostenlos|kostenfrei|frei|geb[üu]hrenfrei)\b`, String.raw`\bkostenlose?n?\s+(?:veranstaltung|teilnahme|vortrag|f[üu]hrung)`, String.raw`\bder\s+eintritt\s+ist\s+frei\b`, String.raw`\beintritt\s*:\s*frei\b`,
  String.raw`\b(?:entrada|asistencia|participaci[óo]n|inscripci[óo]n|evento)\s+(?:es\s+)?(?:libre\s+y\s+)?gratuit[ao]\b`, String.raw`\bentrada\s+libre\b`,
  String.raw`\b(?:ingresso|partecipazione|iscrizione|evento)\s+(?:è\s+)?(?:libero\s+e\s+)?(?:libero|gratuit[oa])\b`,
].join('|'), 'im');

// « frais d'inscription » est un prix ; « gratuit pour les membres » laisse un prix ailleurs : le payant l'emporte, avec sa phrase.
const PAYANT = /(frais\s+d.(?:inscription|participation)|droits?\s+d.inscription|tarifs?\b|plein\s+tarif|participation\s+aux\s+frais|registration\s+fees?|conference\s+fees?|attendance\s+fees?|(?:early[- ]bird|standard|student)\s+(?:rate|fee)|teilnahmegeb[üu]hr|tagungsgeb[üu]hr|geb[üu]hr|cuota\s+de\s+inscripci[óo]n|quota\s+di\s+iscrizione|\d+(?:[.,]\d{2})?\s?(?:€|euros?\b|eur\b|chf\b|£|\$|usd\b)|(?:€|£|\$|chf)\s?\d+)/i;

// D13 (22/12/2026) : sept prix sur 130 étaient faux en production. « Aucuns frais d'inscription ne sont demandés » était cité
// à partir de « frais » et lu payant (sens inversé) ; « Tarif Gratuit » et « Le colloque est gratuit » étaient lus payants
// parce que le mot « tarif » ou « frais » l'emportait ; des phrases sans aucune somme (« tarifs non publiés », « des tarifs
// que les budgets ne permettent pas d'assumer », « date limite de paiement des frais : 20 mars ») passaient pour des tarifs.
// Règles : un tarif payant cite une somme ; une négation du prix (aucun frais, no fee, keine Gebühr, ningún coste, nessuna
// quota) ou « gratuit » met la fiche en gratuit, et sa citation commence au mot de la négation.
const SOMME = /\d{1,3}(?:[ \u00a0\u202f.,]\d{3})+(?:[.,]\d{1,2})?\s?(?:€|euros?\b|eur\b|chf\b|£|\$|usd\b|dh\b|dt\b|fcfa\b|cad\b)|\d+(?:[.,]\d{1,2})?\s?(?:€|euros?\b|eur\b|chf\b|£|\$|usd\b|dh\b|dt\b|fcfa\b|cad\b)|(?:€|£|\$|chf)\s?\d+(?:[.,]\d{1,2})?/gi;
// Les mots d'un prix à payer, dans les cinq langues des sources.
const MOTS_PRIX = /frais|droits?\s+d.(?:inscription|entr)|tarif|fee|geb[üu]hr|kosten|cuota|tasa|quota|tariff|costo|coste|co[uû]t|cost|participation|registration|inscri|cotisation|adh[ée]sion|membership|preis|precio|prezzo/i;
// Somme qui n'est pas un prix d'entrée : une bourse, un prix décerné, un livre en vente.
const PAS_UN_PRIX = /(bourse|prize|prix\s+(?:de|d['’]|du|d'un)|award|grant|stipend|financement|allocation|rémunér|honorair|dotation|dot[ée]|montant\s+(?:de|du)\s+(?:la\s+)?bourse|en\s+vente|vendu|for\s+sale|budget|rembours|reimburs|erstatt|subvention|soutien\s+financier|financial\s+support|funding|funds|pris\s+en\s+charge|covered|d[ée]placement|h[ée]bergement|travel|accommodation|lodging|[üu]bernachtung|reisekosten|viaje|alojamiento|viaggio|alloggio|r[ée]clam|dommages|damages|fahrkart|anreise|reisekost)/i;
// Négation du prix : la citation commence au premier mot (« Aucuns frais d'inscription ne sont demandés »).
const NEGATION_PRIX = new RegExp([
  String.raw`\b(?:aucuns?|aucunes?|pas\s+de|sans|ni)\s+(?:\S+\s+){0,2}(?:frais|droits?\s+d.inscription|tarif|co[uû]t|participation\s+financi[eè]re)`,
  String.raw`\b(?:il\s+n.y\s+a\s+pas|n.(?:est|y\s+a)\s+pas)\s+(?:de\s+)?(?:frais|payante?)`, String.raw`\b(?:ne\s+(?:sont|est)\s+pas|n.est\s+pas)\s+payante?s?`,
  String.raw`\bno\s+(?:\S+\s+){0,2}(?:fees?|charges?|costs?)\b`, String.raw`\bwithout\s+(?:any\s+)?(?:\S+\s+)?(?:fees?|charge)\b`, String.raw`\bfree\s+of\s+charge\b`,
  String.raw`\bkeine?\s+(?:\S+\s+){0,1}(?:geb[üu]hr\w*|teilnahmegeb[üu]hr\w*|tagungsgeb[üu]hr\w*|kosten)\b`, String.raw`\b(?:teilnahme|eintritt|anmeldung|tagung|veranstaltung)\w*\s+(?:ist\s+|sind\s+)?(?:geb[üu]hrenfrei|kostenfrei|kostenlos)\b`,
  String.raw`\b(?:ning[uú]n|ninguna|sin)\s+(?:\S+\s+){0,1}(?:coste|costo|cuota|tasa|pago|tarifa)\b`, String.raw`\bno\s+(?:tiene|hay|se\s+cobra)\s+(?:\S+\s+){0,2}(?:coste|costo|cuota|tasa|tarifa)\b`,
  String.raw`\b(?:nessun[ao]?|senza)\s+(?:\S+\s+){0,1}(?:costo|quota|tassa|tariffa|spesa)\b`,
].join('|'), 'i');
// Payant dit en toutes lettres sans somme (« Inscription payante (tarifs selon la catégorie) »).
const PAYANT_DIT = /\b(?:inscription|entr[ée]e|participation|acc[eè]s|s[ée]ance|visite)\s+payante\b|\bkostenpflichtig\b|\b(?:registration|attendance)\s+fees?\s+(?:applies|apply|is\s+required|are\s+required)\b/i;

const finPhrase = (s: string, depuis = 0) => {
  const k = s.slice(depuis).search(/[;\n]|\.(?!\d)\s|\s(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i);
  return k < 0 ? s.length : depuis + k;
};
const raccourcir = (s: string) => {
  let cit = plat(s).replace(/\s*\($/, '');
  if (cit.length > 120) cit = cit.replace(/\(([^()]{40,})\)/g, '(…)');
  if (cit.length > 120) { const c = cit.lastIndexOf(' ', 118); cit = cit.slice(0, c > 60 ? c : 118) + ' …'; }
  return cit;
};

function lirePrix(t: string): { gratuit?: boolean; prix?: string } {
  // 1. Une somme près des mots du prix : tarif payant, cité du mot du prix à la dernière somme de la phrase.
  for (const p of t.matchAll(SOMME)) {
    const fenetre = t.slice(Math.max(0, p.index! - 80), p.index! + p[0].length + 80);
    if (!MOTS_PRIX.test(fenetre)) continue;
    // Début de la phrase de la somme : dernière fin de phrase ou ligne vide dans les 160 caractères qui précèdent.
    const base = Math.max(0, p.index! - 160), avant = t.slice(base, p.index!);
    const coupe = Math.max(avant.lastIndexOf('\n\n'), avant.lastIndexOf('. '), avant.lastIndexOf('; '), avant.lastIndexOf('\n'));
    // Bourse, remboursement, frais de voyage : jugés dans la phrase de la somme seulement (pas « l'hébergement est pris en
    // charge. Frais d'inscription : 50 euros »).
    const apres = t.slice(p.index!, p.index! + 200);
    if (PAS_UN_PRIX.test(avant.slice(coupe + 1) + apres.slice(0, finPhrase(apres, p[0].length)))) continue;
    // Le mot du prix : le premier de la phrase de la somme, sinon le dernier de la phrase d'avant (« coût d'inscription à la
    // conférence. Celui-ci s'élève à 50 euros »), précédé de son qualificatif (« Registration fees », « Participation fees »).
    const FORT = /(frais|droits?\s+d.(?:inscription|entr)|tarifs?|fees?\b|teilnahmegeb\S*|tagungsgeb\S*|geb[üu]hr\w*|kosten|cuota|quota|co[uû]ts?|cotisation|adh[ée]sion|membership|mitgliedsbeitrag|prix|price|preis|precio|prezzo|costs?|(?:inscription|participation|entr[ée]e)\s*:)/gi;
    const mots = [...avant.matchAll(FORT)];
    const m = mots.find(x => x.index! > coupe) ?? mots[mots.length - 1];
    let debut = m ? base + m.index! : p.index!;
    const q = /(?:registration|conference|attendance|participation|early[- ]bird|student|regular)\s+$/i.exec(t.slice(Math.max(0, debut - 25), debut));
    if (q) debut -= q[0].length;
    const seg = t.slice(debut, Math.min(t.length, p.index! + p[0].length + 140));
    const bloc = seg.slice(0, finPhrase(seg, p.index! - debut + p[0].length));
    let der = -1;
    for (const m of bloc.matchAll(SOMME)) der = m.index! + m[0].length;
    let cit = bloc.slice(0, der);
    if ((cit.match(/\(/g) ?? []).length > (cit.match(/\)/g) ?? []).length) { const k = bloc.indexOf(')', der); if (k > 0 && k - der < 40) cit = bloc.slice(0, k + 1); }
    return { gratuit: false, prix: raccourcir(cit) };
  }
  // 2. Négation du prix : gratuit, cité à partir du mot qui porte la négation.
  // « pas de frais de déplacement remboursés », « no travel costs covered » ne disent rien du prix d'entrée.
  const VOYAGE = /d[ée]placement|h[ée]bergement|logement|transport|voyage|s[ée]jour|repas|travel|accommodation|lodging|meals?\b|reise|[üu]bernachtung|viaje|alojamiento|viaggio|alloggio|publication|publicaci|pubblicazione/i;
  const n = [...t.matchAll(new RegExp(NEGATION_PRIX.source, 'gi'))].find(m => !VOYAGE.test(t.slice(m.index!, m.index! + m[0].length + 30)));
  if (n) { const s = t.slice(n.index!, n.index! + 200); return { gratuit: true, prix: raccourcir(s.slice(0, finPhrase(s))) }; }
  // 3. « Gratuit » dit de l'événement (« Tarif Gratuit », « Le colloque est gratuit »).
  const g = GRATUIT.exec(t);
  // « accès libre et gratuit à 202 textes » parle d'une ressource, pas de l'événement.
  if (g && !/^\s*(?:à|aux|au|to|for)\s+(?:\d|des\s|les\s|l['’]|la\s|ces\s|ses\s|leurs\s|textes|ressources|données|corpus|archives|contenus|articles|the\s)/i.test(t.slice(g.index + g[0].length, g.index + g[0].length + 30)))
    return { gratuit: true };
  // 4. Payant dit sans somme : payant, avec sa phrase. Une phrase sans somme ni « payant » n'est jamais un tarif.
  const d = PAYANT_DIT.exec(t);
  if (d) { const s = t.slice(d.index, d.index + 200); return { gratuit: false, prix: raccourcir(s.slice(0, finPhrase(s))) }; }
  return {};
}

// ---------------------------------------------------------------------------------------------------- visio
export const VISIO_URL = /(zoom\.us\/(?:j|my|w|s|meeting\/register|webinar\/register)\/|meet\.google\.com\/[a-z]{3}-|teams\.(?:microsoft|live)\.com\/(?:l\/meetup-join|meet)|webex\.com\/(?:meet|join|.*\/j\.php|[\w.]*\/j)|meet\.jit\.si\/|bigbluebutton|\/b\/[a-z0-9]{3}-[a-z0-9]{3}-|rendez-vous\.renater\.fr\/|visio\.[\w-]+\.[a-z]{2,}\/|webconf\.|gotomeeting\.com\/join|whereby\.com\/|bbb\.[\w-]+\.[a-z]{2,}\/)/i;
const DIRECT = /(youtube\.com\/(?:live|watch|@[\w-]+\/live|channel\/[\w-]+\/live)|youtu\.be\/|twitch\.tv\/|vimeo\.com\/(?:event|\d+))/i;

function lireVisio(t: string, lien: string, aDistance: boolean): string | undefined {
  if (VISIO_URL.test(lien)) return undefined;  // le lien de la fiche est déjà la salle (D12)
  const tous = urls(t);
  const v = tous.find(u => VISIO_URL.test(u.url));
  if (v) return v.url;
  // Une retransmission en direct ne compte que si la fiche est suivie à distance et que le texte en parle.
  if (aDistance) {
    const d = tous.find(u => DIRECT.test(u.url) && /(direct|live|retransmi|diffus|stream|übertrag|diretta|en\s+vivo)/i.test(t.slice(Math.max(0, u.i - 160), u.i)));
    if (d) return d.url;
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------- horaires
const min = (h: number, m: number) => h * 60 + m;
const hhmm = (x: number) => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
type Plage = { d: number; f?: number; i: number };
function plages(t: string): Plage[] {
  const r: Plage[] = [];
  const ajoute = (d: number, f: number | undefined, i: number) => {
    if (d < min(7, 0) || d > min(22, 30)) return;
    if (f != null && (f <= d || f > min(23, 59) || f - d > 12 * 60)) f = undefined;
    r.push({ d, f, i });
  };
  let m: RegExpExecArray | null;
  // 14h30-17h, de 9 h à 12 h, 14h-16h30
  const fr = /(?<![\d:.,])([01]?\d|2[0-3])\s?h\s?([0-5]\d)?\s*(?:-|–|—|à|a|jusqu.[àa])\s*([01]?\d|2[0-3])\s?h\s?([0-5]\d)?(?![\d])/gi;
  while ((m = fr.exec(t))) ajoute(min(+m[1], +(m[2] ?? 0)), min(+m[3], +(m[4] ?? 0)), m.index);
  // 14:00-16:00, 14:00 – 16:00 Uhr, 9.30-12.00 Uhr
  const col = /(?<![\d:.,\/])([01]?\d|2[0-3])([:.])([0-5]\d)\s*(?:-|–|—|to|bis|à|a|al|alle)\s*([01]?\d|2[0-3])\2([0-5]\d)(\s*(?:uhr|h\b))?(?![\d:\/]|[.,]\d)/gi;
  while ((m = col.exec(t))) { if (m[2] === '.' && !m[6]) continue; ajoute(min(+m[1], +m[3]), min(+m[4], +m[5]), m.index); }
  // 4:00 pm - 6:00 pm, 4-6 pm, 10 a.m.–12 p.m.
  const am = /(?<![\d:])(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*(?:([ap])\.?\s?m\.?)?\s*(?:-|–|—|to)\s*(1[0-2]|0?[1-9])(?::([0-5]\d))?\s*([ap])\.?\s?m\.?(?![a-z])/gi;
  while ((m = am.exec(t))) {
    const p2 = m[6].toLowerCase(), p1 = (m[3] ?? p2).toLowerCase();
    const h = (x: number, p: string) => (x % 12) + (p === 'p' ? 12 : 0);
    let d = min(h(+m[1], p1), +(m[2] ?? 0)); const f = min(h(+m[4], p2), +(m[5] ?? 0));
    if (!m[3] && d > f) d -= 12 * 60;   // « 11-1 pm » : 11 h du matin
    ajoute(d, f, m.index);
  }
  return r.sort((a, b) => a.i - b.i);
}
// Heures qui ne disent pas le début de l'événement : ouverture des réservations, café d'accueil, fin des inscriptions.
const AUTOUR = /(rsvp|r[ée]serv|registration|regist|inscri|anmeld|kaffee|caf[ée]|coffee|tea\b|th[ée]\b|doors|portes|accueil|welcome|reception|r[ée]ception|ap[ée]ritif|cocktail|drinks|buffet|lunch|d[ée]jeuner|pause|deadline|limite|avant|before|until|bis\s+zum|jusqu)/i;
// « ab 16:30 Uhr ein gemeinsames Kaffeetrinken », « 18 h : accueil » : l'heure d'autre chose que l'événement.
const APRES = /^\s*(?::\s*)?(?:\S+\s+){0,4}?(kaffee|caf[ée]|coffee|tea\b|th[ée]\b|accueil|welcome|reception|r[ée]ception|ap[ée]ritif|cocktail|drinks|buffet|lunch|d[ée]jeuner|pause|doors|portes|ouverture\s+des\s+portes)/i;
function heuresSeules(t: string): Plage[] {
  const r: Plage[] = [];
  let m: RegExpExecArray | null;
  // à 14h30, dès 9h, à partir de 18 h, at 4 pm, at 16:00, um 18 Uhr, ab 14 Uhr, alle ore 15, a las 10:00 ;
  // et sans préposition : « mardi 12 janvier, 14h30 », « Mittwoch, 13.01.2027, 17 Uhr ».
  const re = /(?:(?<![\p{L}\d])(?:à|a|dès|des|à\s+partir\s+de|at|from|starting\s+at|um|ab|alle(?:\s+ore)?|a\s+las|ore)\s+)([01]?\d|2[0-3])(?:\s?(h|uhr)\s?([0-5]\d)?|([:.])([0-5]\d)(?:\s*(uhr|h))?|\s*([ap])\.?\s?m\.?)(?![\d:]|[.,]\d)|(?<![\d:.,\/])([01]?\d|2[0-3])(?:\s?h\s?([0-5]\d)|\s?(uhr)\b)(?![\d:]|[.,]\d)/giu;
  while ((m = re.exec(t))) {
    let h: number, mi: number;
    if (m[8] != null) { h = +m[8]; mi = +(m[9] ?? 0); }
    else {
      h = +m[1]; mi = +(m[3] ?? m[5] ?? 0);
      if (m[4] === '.' && !m[6]) continue;
      if (m[7]) { if (h > 12) continue; h = (h % 12) + (m[7].toLowerCase() === 'p' ? 12 : 0); }
    }
    const d = min(h, mi);
    if (d < min(7, 0) || d > min(22, 30)) continue;
    if (AUTOUR.test(t.slice(Math.max(0, m.index - 80), m.index)) || APRES.test(t.slice(m.index + m[0].length, m.index + m[0].length + 50))) continue;
    r.push({ d, i: m.index });
  }
  return r;
}

// Une heure précédée d'une autre date que celle de l'événement (« Film également programmé le dimanche 31 janvier à 18h »,
// « séance du 22.01 ») est celle d'un autre jour : écartée.
function autreJour(t: string, i: number, jours: Set<string>): boolean {
  const avant = t.slice(Math.max(0, i - 70), i);
  if (/(également|egalement|aussi\s+(?:le|programm)|also\s+(?:on|screen)|autres?\s+(?:dates?|séances?|seances?)|other\s+(?:dates?|screenings?|sessions?)|weitere\s+termine|reprise|rediffusion)/i.test(avant)) return true;
  const re = new RegExp(String.raw`(?<![\d\p{L}])(\d{1,2})(?:er|st|nd|rd|th|\.)?\s*(${NOM_MOIS})\b|(?<![\d\/.])(\d{1,2})[\/.](\d{1,2})(?:[\/.](20\d{2}))?(?![\d\/])|(?<![\p{L}])(${NOM_MOIS})\.?\s+(\d{1,2})(?!\d)`, 'giu');
  let m: RegExpExecArray | null, vu = false, bon = false;
  while ((m = re.exec(avant))) {
    const j = +(m[1] ?? m[3] ?? m[7]), mo = m[2] ? MOIS[m[2].toLowerCase()] : m[4] ? +m[4] : MOIS[(m[6] ?? '').toLowerCase()];
    if (!mo || mo > 12 || j < 1 || j > 31) continue;
    vu = true; bon = jours.has(`${String(mo).padStart(2, '0')}-${String(j).padStart(2, '0')}`);
  }
  return vu && !bon;
}
function joursDe(e: Source): Set<string> {
  const r = new Set<string>();
  const fin = e.date_fin && e.date_fin > e.date_debut ? e.date_fin : e.date_debut;
  for (let x = Date.parse(e.date_debut), k = 0; x <= Date.parse(fin) && k < 40; x += 86_400_000, k++) r.add(new Date(x).toISOString().slice(5, 10));
  for (const s of e.seances ?? []) r.add(s.slice(5, 10));
  return r;
}

function lireHoraire(texte: string, e: Source): { heure_debut?: string; heure_fin?: string } {
  // Pas d'heure pour un événement qui dure plusieurs semaines (exposition, école) : elle ne dirait rien de juste.
  const jours = e.date_fin ? (Date.parse(e.date_fin) - Date.parse(e.date_debut)) / 86_400_000 : 0;
  if (jours > 6 && !(e.seances && e.seances.length > 1)) return {};
  // Dates et heures ISO d'un agenda (« 2027-03-17T14:00:00+00:00 ») : celles du jour de l'événement font foi ; les autres
  // sont retirées du texte avant toute autre lecture (leurs « 14:00 » ne sont pas des horaires à lire).
  const isos = [...texte.matchAll(/(20\d{2}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g)];
  const duJour = isos.filter(m => m[1] === e.date_debut && !(m[2] === '00' && m[3] === '00') && !(m[2] === '23' && m[3] === '59'));
  if (duJour.length) {
    const d = min(+duJour[0][2], +duJour[0][3]), f = duJour[1] ? min(+duJour[1][2], +duJour[1][3]) : undefined;
    if (d >= min(6, 0)) return { heure_debut: hhmm(d), ...(f != null && f > d ? { heure_fin: hhmm(f) } : {}) };
  }
  const t = texte.replace(/(20\d{2}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g, '$1');
  const jdl = joursDe(e);
  // Seulement le début du texte : plus loin, ce sont les horaires d'autres séances, d'autres jours, d'autres événements.
  const debut = t.slice(0, 2500);
  const ps = plages(debut).filter(p => !autreJour(debut, p.i, jdl));
  if (ps.length) {
    const seances = (e.seances?.length ?? 0) > 1;
    if (seances || jours === 0) {
      // Séminaire en séances : la plage la plus fréquente ; journée seule : du premier début à la dernière fin, si le programme est court.
      const compte = new Map<string, { p: Plage; n: number }>();
      for (const p of ps) { const k = `${p.d}-${p.f ?? ''}`; const x = compte.get(k); if (x) x.n++; else compte.set(k, { p, n: 1 }); }
      const tri = [...compte.values()].sort((a, b) => b.n - a.n || a.p.i - b.p.i);
      if (seances || ps.length === 1 || tri[0].n >= 2) return { heure_debut: hhmm(tri[0].p.d), ...(tri[0].p.f != null ? { heure_fin: hhmm(tri[0].p.f) } : {}) };
      if (ps.length <= 15) {
        const d = Math.min(...ps.map(p => p.d)), fins = ps.map(p => p.f ?? p.d).filter(x => x > d);
        const f = fins.length ? Math.max(...fins) : undefined;
        return { heure_debut: hhmm(d), ...(f != null && f - d <= 12 * 60 ? { heure_fin: hhmm(f) } : {}) };
      }
      return {};
    }
    // Plusieurs jours : le début de la première plage du programme, sans fin (elle dépend du jour).
    return { heure_debut: hhmm(ps[0].d) };
  }
  const hs = heuresSeules(debut).filter(h => !autreJour(debut, h.i, jdl));
  // Une heure seule n'est gardée que si toutes les heures seules du début du texte disent la même chose.
  if (hs.length && hs.every(h => h.d === hs[0].d)) return { heure_debut: hhmm(hs[0].d) };
  return {};
}

// ---------------------------------------------------------------------------------------------------- journée d'un appel
const MOIS: Record<string, number> = {};
[
  ['janvier', 'janv', 'january', 'jan', 'januar', 'jänner', 'enero', 'ene', 'gennaio', 'genn', 'gen'],
  ['février', 'fevrier', 'févr', 'fevr', 'fév', 'fev', 'february', 'feb', 'februar', 'febrero', 'febbraio', 'febb'],
  ['mars', 'march', 'mar', 'märz', 'maerz', 'marzo'],
  ['avril', 'avr', 'april', 'apr', 'abril', 'abr', 'aprile'],
  ['mai', 'may', 'mayo', 'maggio', 'magg', 'mag'],
  ['juin', 'june', 'jun', 'juni', 'junio', 'giugno', 'giu'],
  ['juillet', 'juil', 'july', 'jul', 'juli', 'julio', 'luglio', 'lug'],
  ['août', 'aout', 'august', 'aug', 'agosto', 'ago'],
  ['septembre', 'sept', 'september', 'sep', 'septiembre', 'setiembre', 'settembre', 'sett', 'set'],
  ['octobre', 'oct', 'october', 'oktober', 'okt', 'octubre', 'ottobre', 'ott'],
  ['novembre', 'nov', 'november', 'noviembre'],
  ['décembre', 'decembre', 'déc', 'dec', 'december', 'dezember', 'dez', 'diciembre', 'dicembre', 'dic'],
].forEach((l, i) => l.forEach(m => { MOIS[m] = i + 1; }));
const NOM_MOIS = Object.keys(MOIS).sort((a, b) => b.length - a.length).join('|');
const iso = (a: number, m: number, j: number) => {
  if (m < 1 || m > 12 || j < 1 || j > 31) return '';
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCMonth() === m - 1 ? d.toISOString().slice(0, 10) : '';
};
const an = (x: string) => { const n = +x; return x.length === 2 ? 2000 + n : n; };
type DateLue = { debut: string; fin?: string; i: number; n: number };
function datesDans(t: string): DateLue[] {
  const r: DateLue[] = [];
  let m: RegExpExecArray | null;
  const J = String.raw`(?:1er|\d{1,2})(?:er|st|nd|rd|th|\.)?`;
  const SEP = String.raw`\s*(?:[-‐‑‒–—]|et|and|und|y|e|au|to|bis|al|&|,)\s*`;
  // 23 et 24 avril 2027 ; 12-14 mai 2027 ; du 12 au 14 mai 2027 ; 6–8 May 2027 ; 12.–14. März 2027 ; 8-10 Nov 27
  const jjMois = new RegExp(String.raw`(?<![\d\p{L}])(?:du\s+|le\s+|les\s+|vom\s+|am\s+|del\s+|dal\s+)?(${J})(?:(?:${SEP})(${J}))?(?:${SEP})?(?:(${J}))?\s*(?:de\s+)?(${NOM_MOIS})\.?\s*(?:de\s+|del\s+)?(?:(20\d{2})|(\d{2})(?!\d))`, 'giu');
  while ((m = jjMois.exec(t))) {
    const mo = MOIS[m[4].toLowerCase()], a = an(m[5] ?? m[6]);
    const j1 = parseInt(m[1]), j2 = m[3] ? parseInt(m[3]) : m[2] ? parseInt(m[2]) : 0;
    const d = iso(a, mo, j1); if (!d) continue;
    const f = j2 > j1 ? iso(a, mo, j2) : '';
    r.push({ debut: d, ...(f ? { fin: f } : {}), i: m.index, n: m[0].length });
  }
  // 12 mai - 2 juin 2027 (deux mois)
  const deuxMois = new RegExp(String.raw`(?<![\d\p{L}])(${J})\s*(${NOM_MOIS})\.?\s*(?:[-‐‑‒–—]|au|to|bis|al)\s*(${J})\s*(${NOM_MOIS})\.?\s*(20\d{2}|\d{2}(?!\d))`, 'giu');
  while ((m = deuxMois.exec(t))) {
    const a = an(m[5]), d = iso(a, MOIS[m[2].toLowerCase()], parseInt(m[1])), f = iso(a, MOIS[m[4].toLowerCase()], parseInt(m[3]));
    if (d && f && f > d) r.push({ debut: d, fin: f, i: m.index, n: m[0].length });
  }
  // May 6–8, 2027 ; March 12, 2027
  const moisJj = new RegExp(String.raw`(?<![\p{L}])(${NOM_MOIS})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*(?:-|–|—|to|and|&)\s*(\d{1,2})(?:st|nd|rd|th)?)?,?\s+(20\d{2})`, 'giu');
  while ((m = moisJj.exec(t))) {
    const a = +m[4], mo = MOIS[m[1].toLowerCase()], d = iso(a, mo, +m[2]); if (!d) continue;
    const f = m[3] && +m[3] > +m[2] ? iso(a, mo, +m[3]) : '';
    r.push({ debut: d, ...(f ? { fin: f } : {}), i: m.index, n: m[0].length });
  }
  // 23/04/2027, 23.04.2027 (jour d'abord)
  const num = /(?<![\d\/.])(\d{1,2})[\/.](\d{1,2})[\/.](20\d{2})(?:\s*(?:-|–|au|to|bis)\s*(\d{1,2})[\/.](\d{1,2})[\/.](20\d{2}))?(?![\d\/])/g;
  while ((m = num.exec(t))) {
    const d = iso(+m[3], +m[2], +m[1]); if (!d) continue;
    const f = m[4] ? iso(+m[6], +m[5], +m[4]) : '';
    r.push({ debut: d, ...(f && f > d ? { fin: f } : {}), i: m.index, n: m[0].length });
  }
  // « 31 Mar-2 Apr 27 » est lu aussi comme « 2 Apr 27 » : une date contenue dans une autre plus longue est retirée.
  return r.filter(x => !r.some(y => y !== x && y.i <= x.i && y.i + y.n >= x.i + x.n && y.n > x.n)).sort((a, b) => a.i - b.i);
}
// Mots de l'événement lui-même, et mots des échéances de l'appel (qu'il ne faut pas prendre pour la date de la journée).
const EVT = /(colloque|journ[ée]e|journ[ée]es|congr[eè]s|symposium|conf[ée]rence|conference|workshop|atelier|s[ée]minaire|rencontres?|table[s]?[- ]ronde|tagung|konferenz|kolloquium|jornadas?|congreso|coloquio|convegno|giornat[ae]|simposio|summer\s+school|[ée]cole\s+d.[ée]t[ée]|se\s+tiendr|aura\s+lieu|auront\s+lieu|se\s+d[ée]roulera|will\s+(?:take\s+place|be\s+held)|takes\s+place|to\s+be\s+held|held\s+(?:on|in|at)|findet|stattfind|tendr[áa]n?\s+lugar|si\s+terr|si\s+svolger|event|meeting|dates?\s+(?:du|de\s+la|of\s+the)\s+(?:colloque|journ|conf|congr|event|workshop))/i;
const ECHEANCE = /(limite|deadline|date\s+butoir|avant\s+le|au\s+plus\s+tard|jusqu.au|before|until|by\s*$|no\s+later|bis\s+(?:zum|spätestens)|spätestens|einsendeschluss|hasta|plazo|entro|scadenza|notification|notifi|acceptation|acceptance|r[ée]ponse|soumission|submission|submit|envoi|envoyer|send|r[ée]ception|propositions?|proposals?|abstracts?|r[ée]sum[ée]s|full\s+papers?|articles?|texte[s]?\s+(?:complet|définitif)|publication|parution|inscriptions?\s+(?:avant|jusqu)|registration\s+(?:deadline|closes|opens)|ouverture|open(?:s|ing)?\s+(?:on|of)|clôture|closes?|paiement|payment|retour|comit[ée]|programme|program|textes?\b|pages|manuscri|version|lancement|launch|diffusion)/i;

function lireJournee(t: string, e: Source): { journee_debut?: string; journee_fin?: string } {
  const limite = e.date_limite ?? e.date_debut;
  const max = new Date(Date.parse(limite) + 3 * 365 * 86_400_000).toISOString().slice(0, 10);
  for (const d of datesDans(t)) {
    if (d.debut <= limite || d.debut > max) continue;
    const avant = t.slice(Math.max(0, d.i - 140), d.i);
    const pres = t.slice(Math.max(0, d.i - 60), d.i);
    // Une échéance juste avant la date (« date limite : », « avant le ») : ce n'est pas la journée.
    if (ECHEANCE.test(pres.split(/[.;\n]/).pop() ?? '')) continue;
    if (!EVT.test(avant)) continue;
    return { journee_debut: d.debut, ...(d.fin ? { journee_fin: d.fin } : {}) };
  }
  return {};
}
// Titre d'une annonce d'arthist ou d'H-Net : « Fashion and Care (Ghent, 8-10 Nov 27) », « …, 6–8 May 2027 ».
function journeeDuTitre(titre: string, e: Source): { journee_debut?: string; journee_fin?: string; journee_lieu?: string } {
  const limite = e.date_limite ?? e.date_debut;
  const par = /\(([^()]{2,60}),\s*([^()]*\d{2}[^()]*)\)\s*$/.exec(titre);
  const ds = datesDans(par ? par[2] : titre).filter(d => d.debut > limite);
  if (!ds.length) return {};
  const d = ds.find(x => x.fin) ?? ds[0];
  const lieu = par && !/\d/.test(par[1]) ? (/^(?:online|en\s+ligne|virtual|digital|zoom)\b/i.test(par[1].trim()) ? 'en_ligne' : par[1].trim()) : '';
  return { journee_debut: d.debut, ...(d.fin ? { journee_fin: d.fin } : {}), ...(lieu ? { journee_lieu: lieu } : {}) };
}
// Lieu d'un appel sans lieu : la ligne « Lieu : … » de la page, sinon la ville écrite juste après « se tiendra à », « will
// take place in » (un à trois mots à majuscule, suivis d'une ponctuation ou d'une date). Les noms d'institution seuls
// (« Université », « Collège ») ne disent pas où : écartés.
const LIEU_LIGNE = /(?:^|\n)\s*(?:lieu|lieux|location|venue|ort|tagungsort|lugar|luogo|sede)\s*:\s*([^\n]{3,90})/i;
const LIEU_RE = /(?:aura\s+lieu|auront\s+lieu|se\s+tiendr(?:a|ont)|se\s+d[ée]roulera|will\s+(?:take\s+place|be\s+held)|takes\s+place|to\s+be\s+held|findet|tendr[áa]n?\s+lugar|si\s+terr[àa]|si\s+svolger[àa])[^.;\n]{0,50}?\s(?:à|in|en|a)\s+((?:[\p{Lu}][\p{L}'’-]+)(?:[\s-](?:(?:de|du|des|la|le|sur|en|am|an\s+der|del|di)\s)?[\p{Lu}][\p{L}'’-]+){0,2})(?=\s*(?:[,.;:(]|\s(?:le|les|du|on|from|the|vom|am|el|il|dal|del|between|entre)\b|\s\d))/u;
const INSTITUTION = /^(?:universit[ée]|university|universit[äa]t|universidad|universit[àa]|coll[eè]ge|college|institut[eo]?|instituto|facult[ée]|faculty|maison|centre|center|zentrum|[ée]cole|school|campus|biblioth[eè]que|library|mus[ée]e|museum|salle|room|amphi\w*|french|english|german|spanish|italian|however|zoom|teams|online|ligne|person|presence|pr[ée]sentiel)$/i;
const EN_LIGNE = /^(?:online|en\s+ligne|virtual|virtuel(?:le)?|digital|zoom|via\s+zoom|webinar|webinaire|en\s+visio\w*|distanciel)\b/i;
function lireLieu(t: string, titre: string, source: string): string {
  const l = LIEU_LIGNE.exec(t);
  if (l) {
    const x = plat(l[1]).replace(/[.;,]\s*$/, '');
    if (EN_LIGNE.test(x)) return 'en_ligne';
    if (!/^(?:à\s+(?:préciser|confirmer|venir)|tba|tbc|tbd)\b/i.test(x)) return x;
  }
  // Fabula et arthist écrivent le lieu entre parenthèses en fin de titre : « … (Montauban) », « (univ. Paris Est-Créteil) ».
  // Pas un sigle seul (« (RUCHE) »), ni une période, une maison d'édition, une revue.
  const p = (source === 'fabula' || source === 'ical-europe') ? /\(([^()]{3,60})\)\s*$/.exec(titre) : null;
  if (p && !/\d|revue|journal|num[ée]ro|dossier|ouvrage|volume|special|issue|collectif|hybride|appel|call|si[eè]cle|editor|[ée]dition|\/|:|classiques|presses/i.test(p[1])
    && /\p{Ll}/u.test(p[1])) return EN_LIGNE.test(p[1]) ? 'en_ligne' : p[1].trim();
  const m = LIEU_RE.exec(t);
  if (!m) return '';
  const x = plat(m[1]);
  if (INSTITUTION.test(x.split(' ')[0]) && !x.includes(' ')) return '';
  if (new RegExp(`^(${NOM_MOIS})\\b`, 'i').test(x) || INSTITUTION.test(x)) return '';
  return x;
}

// ---------------------------------------------------------------------------------------------------- ensemble
export function lireFaits(e: Source): Faits {
  const texte = [e.texte_source ?? '', e.resume ?? '', e.acces ?? '', e.jauge ?? ''].filter(Boolean).join('\n');
  const tout = `${e.titre}\n${texte}`;
  const appel = e.type === 'appel' || e.type === 'financement';
  const f: Faits = {};
  // Localist et les sources culture donnent l'heure dans leurs données ; sans heure, c'est une journée entière ou plusieurs
  // séances, et l'heure lue dans leur description n'était juste que 86 et 71 fois sur 100 (contre 97 à 100 ailleurs, mesure
  // du 21/12/2026 sur 4 275 fiches dont l'heure est connue) : rien n'y est lu.
  if (!appel && !e.heure_debut && e.source !== 'localist' && !String(e.source ?? '').startsWith('culture')) Object.assign(f, lireHoraire(texte, e));
  // Pour un appel, « inscription » parle surtout de l'envoi des propositions : rien n'est relevé.
  if (!appel) Object.assign(f, lireInscription(tout, e.lien ?? ''));
  if (e.gratuit == null && !e.prix) Object.assign(f, lirePrix(tout));
  const aDistance = !!e.en_ligne || e.visio === true;
  const v = lireVisio(tout, e.lien ?? '', aDistance);
  if (v) f.visio_lien = v;
  else if (!appel && !VISIO_URL.test(e.lien ?? '')) Object.assign(f, lireVisioDemande(tout));
  if (e.type === 'appel') {
    const connue = e.date_limite && e.date_debut && e.date_debut > e.date_limite;
    if (!connue) {
      const tj = journeeDuTitre(e.titre, e);
      Object.assign(f, tj.journee_debut ? tj : lireJournee(texte, e));
    }
    if (!e.lieu && !e.ville && !e.en_ligne && !f.journee_lieu) { const l = lireLieu(texte, e.titre, e.source ?? ''); if (l) f.journee_lieu = l; }
  }
  return f;
}

/** Pour les contrôles (travail/, tests) : les motifs de l'inscription et du prix. */
export const MOTIFS = { OBLIGATOIRE, CONSEILLEE, LIBRE, LIBRE_FAIBLE, GRATUIT, PAYANT };

// D8 (23/12/2026) : relues d'un même site, des pages qui portent exactement le même lien de visio, le même lien
// d'inscription ou la même phrase de prix lisent un gabarit (colonne « prochains événements », bandeau d'abonnement),
// pas l'événement. Mesuré : le même Meet sur 50 pages sur 50 d'idhes.cnrs.fr, le même formulaire de lettre sur 7 sur 10
// de minesparis. Au-delà de 5 pages et de la moitié des pages du site, le fait est retiré.
const CLES_GABARIT = ['visio_lien', 'inscription_lien', 'prix', 'visio_contact'] as const;
export function retirerGabarit<T extends { hote: string; f: Record<string, unknown> }>(lignes: T[]): { lignes: T[]; retires: number } {
  const n = new Map<string, number>(), c = new Map<string, number>();
  const cle = (h: string, k: string, v: unknown) => `${h}\u0000${k}\u0000${String(v)}`;
  for (const { hote, f } of lignes) {
    n.set(hote, (n.get(hote) ?? 0) + 1);
    for (const k of CLES_GABARIT) if (f[k] !== undefined) c.set(cle(hote, k, f[k]), (c.get(cle(hote, k, f[k])) ?? 0) + 1);
  }
  let retires = 0;
  for (const { hote, f } of lignes) for (const k of CLES_GABARIT) {
    if (f[k] === undefined) continue;
    const x = c.get(cle(hote, k, f[k]))!;
    if (x >= 5 && x / n.get(hote)! >= 0.5) {
      delete f[k]; retires++;
      if (k === 'prix') { delete f.gratuit; }
      if (k === 'inscription_lien' && f.inscription === 'conseillee') delete f.inscription;
    }
  }
  return { lignes, retires };
}

/** Pages lues dont le texte entier se répète sur 3 adresses différentes d'un même site au moins. */
export function pagesGeneriques<T extends { statut: string; texte: string; url: string }>(pages: T[]): Set<T> {
  const adresses = new Map<string, Set<string>>();
  const cle = (p: T) => { let h = ''; try { h = new URL(p.url).host; } catch { /* adresse illisible */ } return h + '\u0000' + p.texte; };
  for (const p of pages) if (p.statut === 'ok' && p.texte) { const k = cle(p); const s = adresses.get(k) ?? new Set(); s.add(p.url); adresses.set(k, s); }
  return new Set(pages.filter(p => p.statut === 'ok' && p.texte && (adresses.get(cle(p))?.size ?? 0) >= 3));
}

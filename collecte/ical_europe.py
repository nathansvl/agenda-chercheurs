"""Collecte des agendas publics d'universités et d'instituts européens publiés en iCal (.ics) ou en JSON ouvert, sans IA.
La liste des flux est dans collecte/ical_europe.json :
  [{"url": "...", "nom": "...", "ville": "...", "pays": "GB", "format": "ics", "nature": "recherche", "langue": "en"}]
  format : "ics" (défaut), "tribe" (WordPress The Events Calendar, /wp-json/tribe/events/v1/events), "localist" (/api/2/events),
           ou un des formats RSS, Atom et JSON de collecte/flux_ouverts.py : "rss", "ethz", "memento", "wp-events", "infoclio", "arthist" ;
  droits : "reserves" quand les mentions légales du site réservent les droits : faits et lien seulement (resume et texte_source vides) ;
  groupe : nom commun à plusieurs flux d'un même agenda (Innsbruck publie un flux Atom par mois), pour les doublons et les identifiants ;
  cat_ecartees : catégories de la source à écarter (sport, visites guidées...) ; options propres aux lecteurs RSS : date_de,
  titres_jsonld, lieu_colle (voir collecte/flux_ouverts.py) ; infoclio : rss (flux des descriptions) ;
  nature : "recherche" (agenda de recherche, tout est gardé sauf la vie pratique) ou "mixte" (on ne garde que ce qui
  se dit séminaire, conférence, colloque, soutenance... dans la langue de l'agenda) ;
  langue : langue par défaut des annonces (sinon devinée sur le texte).
Chaque flux est lu une fois par passage, au plus une requête par seconde et par site, robots.txt respecté (poli.py).
Seuls des faits sont repris (titre, date, heure, lieu, lien, intervenants nommés « Speaker: »), plus les deux premières
phrases de la description, recopiées sans réécriture. Les séries (RRULE) donnent leur prochaine séance seulement.
Usage : python collecte/ical_europe.py sortie.json [--deja ids.txt] [--flux autre-liste.json] [--seul motif]
        [--source nom] [--cache fichier.json]
01/12/2026 : format « fiches » (collecte/agendas_france.py) pour les agendas français sans flux daté (Ametys, K-Sup, SPIP,
WordPress) : liste des fiches, puis chaque fiche lue par JSON-LD, hCalendar ou date écrite en français. --source donne le
nom de la source en base (« agendas-france ») ; --cache garde d'un jour à l'autre les fiches passées, à ne plus rouvrir.
"""
import datetime as dt, hashlib, html, json, os, re, sys, time, urllib.parse
from zoneinfo import ZoneInfo
from poli import Poli, TropDeRequetes, nettoyer, dans_un_an, deux_phrases
from pays_europe import code_pays
import flux_ouverts
import agendas_france

try:
    from dateutil.rrule import rrulestr   # présent sur le PC et dans l'image GitHub (python-dateutil) ; sinon séries ignorées
except Exception:
    rrulestr = None

ICI = os.path.dirname(os.path.abspath(__file__))
FUSEAU = {'GB': 'Europe/London', 'IE': 'Europe/Dublin', 'PT': 'Europe/Lisbon', 'IS': 'Atlantic/Reykjavik', 'FI': 'Europe/Helsinki',
          'EE': 'Europe/Tallinn', 'LV': 'Europe/Riga', 'LT': 'Europe/Vilnius', 'GR': 'Europe/Athens', 'CY': 'Asia/Nicosia',
          'RO': 'Europe/Bucharest', 'BG': 'Europe/Sofia', 'UA': 'Europe/Kyiv', 'MD': 'Europe/Chisinau', 'TR': 'Europe/Istanbul',
          'GE': 'Asia/Tbilisi', 'AM': 'Asia/Yerevan', 'RU': 'Europe/Moscow', 'BY': 'Europe/Minsk'}   # ailleurs : Europe/Paris (UTC+1)
LANGUE_PAYS = {'GB': 'en', 'IE': 'en', 'MT': 'en', 'DE': 'de', 'AT': 'de', 'CH': 'de', 'LI': 'de', 'FR': 'fr', 'BE': 'fr', 'LU': 'fr',
               'IT': 'it', 'ES': 'es', 'PT': 'pt', 'NL': 'nl', 'SE': 'sv', 'NO': 'no', 'DK': 'da', 'FI': 'fi', 'IS': 'is', 'EE': 'et',
               'LV': 'lv', 'LT': 'lt', 'PL': 'pl', 'CZ': 'cs', 'SK': 'sk', 'HU': 'hu', 'RO': 'ro', 'BG': 'bg', 'GR': 'el', 'CY': 'el',
               'HR': 'hr', 'SI': 'sl', 'RS': 'sr', 'BA': 'bs', 'ME': 'sr', 'MK': 'mk', 'AL': 'sq', 'XK': 'sq', 'UA': 'uk', 'MD': 'ro',
               'TR': 'tr', 'GE': 'ka', 'AM': 'hy', 'RU': 'ru', 'BY': 'be'}

# Mots qui disent un événement de recherche, dans les langues d'Europe (titre ou catégories).
RECHERCHE = re.compile(r'(?i)semin|kolloq|colloqu|coloqu|symposi|konferen|conferen|congres|kongres|convegn|jornad|tagung|workshop|'
                       r'lecture|vorlesung|vortrag|lezione|leçon|lección|talk|keynote|round ?table|tavola rotonda|mesa redonda|'
                       r'journée d.étude|study day|giornata di studi|studientag|book launch|buchvorstellung|presentazione del libro|'
                       r'soutenance|viva|defen[cs]e|disputation|promotion|verdediging|promoc|doktor|phd|doctoral|thèse|tesi|'
                       r'disertac|dissertation|habilitation|forum|panel|debate|débat|dibattito|diskussion|podiumsdiskussion|'
                       r'wykład|konferencja|seminarium|přednáš|konference|előadás|konferencia|predavanj|konferenc|seminar|'
                       r'sempozyum|konferans|seminer|panel|söyleşi|семінар|конференц|лекці|круглий стіл|συνέδρ|σεμινάρ|διάλεξ|'
                       r'föreläsning|forelesning|foredrag|forelæsning|luento|seminaari|symposium|lezing|voordracht|research|'
                       r'recherche|forschung|ricerca|investigación|investigação|call for papers|appel à communication')
# Vie pratique, étudiante ou administrative : écartée même dans un agenda de recherche.
PRATIQUE = re.compile(r'(?i)open day|tag der offenen|\bcareers?\b|karriere|job fair|recruit|fitness|\byoga|\bsports?\b|\bpart(?:y|ies)\b|welcome week|'
                      r'graduation|ceremony|\bexams?\b|\bexamination|prüfung|\benrol|einschreib|inscription administrative|office hours|sprechstunde|'
                      r'\bclosed\b|geschlossen|\bfermé|\bholidays?\b|\bferien|\bvacances|chiusura|christmas market|weihnachtsmarkt|blood donation|'
                      r'campus tour|info session|informationsveranstaltung|deadline for (?:applications|registration)|'
                      r'mittagstisch|lunch menu|\bconcerts?\b|\bkonzert|cinema night|film night|quiz night|\bpub\b|\bchoir|\bchor\b|meditation|'
                      r'cancel+ed|abgesagt|annulé|annulation|portes ouvertes|annullato|cancelado|postponed|verschoben|ausschuss|\bsitzung|gremium|assemblea|'
                      r'committee meeting|board meeting|bewerbung|führungskompetenz|internal meeting|group meeting|\bweekly meeting|'
                      r'berufseinst|career[- ]service|selbstmanagement|zeitmanagement|weiterbildung|fortbildung|'
                      r'schulung|\btrainings?\b|im-studium|/verwaltung|personalentwicklung|studienberatung|studieninfo|'
                      r'blutspend|\bap[ée]ro\b|sprachtreff|sprachcaf|language caf|filmclub|schreibtreff|run club|bewegungseinheit|'
                      r'company insights|campusluft|festakt|verabschiedung|führung durch|lgbtqia\+? lunch|hoodie day|cycling workshop|information session|repair caf|food day|guided tour|stadtführung')
SOURCE = 'ical-europe'
ENLIGNE = re.compile(r'(?i)\b(online|virtual|zoom|teams|webex|webinar|livestream|digital|en ligne|in linea|en línea)\b')


class PoliRfc(Poli):
    """Comme Poli, mais un robots.txt en 401 vaut « pas de règle », comme le dit la RFC 9309 (2.3.1.3, tout 4xx),
    là où Poli le prend pour une interdiction : idapps.ethz.ch (API de l'agenda ETH) répond 401 sur /robots.txt.
    Une page HTML servie à la place du robots.txt (redirection vers l'accueil, uni.lu) vaut aussi « pas de règle ».
    Un 429, un 5xx ou une panne réseau restent une interdiction pour ce passage."""
    def _robots(self, site):
        if site not in self.robots:
            import urllib.request, urllib.error
            from poli import UA, LecteurRobots
            rp = LecteurRobots()   # RFC 9309 (21/12/2026) : « Disallow: /export/* » d'Indico enfin respecté
            try:
                self._attendre(site)
                with self.ouvreur.open(urllib.request.Request(site + '/robots.txt', headers={'User-Agent': UA}), timeout=30) as r:
                    corps = r.read().decode('utf-8', 'replace')
                    rp.parse([] if '<html' in corps[:2000].lower() else corps.splitlines())
            except urllib.error.HTTPError as e:
                # par prudence, seul 401 s'ajoute à 404 et 410 : un 403 peut être un blocage voulu des robots
                rp.parse([] if e.code in (401, 404, 410) else ['User-agent: *', 'Disallow: /'])
            except Exception:
                rp.parse(['User-agent: *', 'Disallow: /'])
            self.robots[site] = rp
        return self.robots[site]


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


# ---------- iCal (RFC 5545), lu à la main ----------

def lignes_ics(texte):
    """Déplie les lignes (une ligne qui commence par une espace ou une tabulation continue la précédente)."""
    out = []
    for l in re.split(r'\r?\n', texte):
        if l[:1] in (' ', '\t') and out: out[-1] += l[1:]
        elif l: out.append(l)
    return out


def propriete(l):
    """« DTSTART;TZID=Europe/Berlin:20261201T180000 » vers ('DTSTART', {'TZID': 'Europe/Berlin'}, '20261201T180000')."""
    m = re.match(r'([A-Za-z0-9-]+)((?:;[^:;]+=(?:"[^"]*"|[^:;]*))*):(.*)', l)
    if not m: return None, {}, ''
    params = {k.upper(): v.strip('"') for k, v in re.findall(r';([^=;]+)=("[^"]*"|[^;]*)', m[2])}
    return m[1].upper(), params, m[3]


def valeur(v):
    return v.replace('\\n', '\n').replace('\\N', '\n').replace('\\,', ',').replace('\\;', ';').replace('\\"', '"').replace('\\\\', '\\')


def instant(v, params, fuseau_flux):
    """Renvoie (datetime local au fuseau du flux, journée entière ?)."""
    v = v.strip()
    if params.get('VALUE') == 'DATE' or re.fullmatch(r'\d{8}', v):
        return dt.datetime.strptime(v[:8], '%Y%m%d').replace(tzinfo=fuseau_flux), True
    d = dt.datetime.strptime(v[:15], '%Y%m%dT%H%M%S')
    if v.endswith('Z'): d = d.replace(tzinfo=dt.timezone.utc)
    else:
        try: d = d.replace(tzinfo=ZoneInfo(params['TZID'])) if params.get('TZID') else d.replace(tzinfo=fuseau_flux)
        except Exception: d = d.replace(tzinfo=fuseau_flux)   # TZID Windows (« GMT Standard Time ») : fuseau du pays
    return d.astimezone(fuseau_flux), False


def evenements_ics(texte, fuseau_flux, maintenant):
    """Liste de dicts {uid, titre, debut, fin, journee, lieu, description, url, categories, statut}."""
    res, cur, dans = [], None, 0
    for l in lignes_ics(texte):
        if l.startswith('BEGIN:VEVENT'): cur, dans = {'cat': []}, 1; continue
        if l.startswith('BEGIN:') and cur is not None: dans += 1; continue
        if l.startswith('END:') and cur is not None:
            dans -= 1
            if l.startswith('END:VEVENT'):
                res.append(cur); cur = None
            continue
        if cur is None or dans != 1: continue   # on ignore les VALARM et les VTIMEZONE
        k, p, v = propriete(l)
        if k in ('DTSTART', 'DTEND'): cur[k] = (v, p)
        elif k == 'SUMMARY': cur['titre'] = valeur(v)
        elif k == 'DESCRIPTION': cur['description'] = valeur(v)
        elif k == 'X-ALT-DESC' and 'description' not in cur: cur['description'] = nettoyer(valeur(v))
        elif k == 'LOCATION': cur['lieu'] = valeur(v)
        elif k == 'URL': cur['url'] = valeur(v)
        elif k == 'UID': cur['uid'] = v
        elif k == 'CATEGORIES': cur['cat'] += [x.strip() for x in valeur(v).split(',') if x.strip()]
        elif k == 'STATUS': cur['statut'] = v.upper()
        elif k == 'RRULE': cur['rrule'] = v
        elif k == 'RECURRENCE-ID': cur['recid'] = v
    sortie = []
    for c in res:
        if 'DTSTART' not in c or not c.get('titre'): continue
        try:
            debut, journee = instant(*c['DTSTART'], fuseau_flux)
            fin = instant(*c['DTEND'], fuseau_flux)[0] if 'DTEND' in c else None
        except Exception:
            continue
        if journee and fin: fin = fin - dt.timedelta(days=1)   # DTEND d'une journée entière est exclusif
        if c.get('rrule') and rrulestr:
            try:
                regle = rrulestr(c['rrule'], dtstart=debut)
                prochain = regle.after(maintenant - dt.timedelta(hours=2), inc=True)
                if prochain is None: continue
                if fin: fin = prochain + (fin - debut)
                debut = prochain
            except Exception:
                pass
        sortie.append({**c, 'debut': debut, 'fin': fin, 'journee': journee})
    return sortie


# ---------- JSON ouverts ----------

def evenements_tribe(poli, url, fuseau_flux):
    """WordPress « The Events Calendar » : /wp-json/tribe/events/v1/events?start_date=...&per_page=50&page=N."""
    out, page = [], 1
    sep = '&' if '?' in url else '?'
    while page <= 10:
        j, _ = poli.lire_json(f'{url}{sep}start_date={time.strftime("%Y-%m-%d")}&per_page=50&page={page}', conditionnel=False)
        if not j or not j.get('events'): break
        for e in j['events']:
            try:
                debut = dt.datetime.strptime(e['start_date'], '%Y-%m-%d %H:%M:%S').replace(tzinfo=fuseau_flux)
                fin = dt.datetime.strptime(e['end_date'], '%Y-%m-%d %H:%M:%S').replace(tzinfo=fuseau_flux) if e.get('end_date') else None
            except Exception:
                continue
            v = e.get('venue') if isinstance(e.get('venue'), dict) else {}
            out.append({'uid': str(e.get('id')), 'titre': html.unescape(e.get('title') or ''), 'debut': debut, 'fin': fin,
                        'journee': bool(e.get('all_day')), 'description': nettoyer(e.get('description') or ''),
                        'url': e.get('url') or '', 'lieu': ', '.join(filter(None, [v.get('venue'), v.get('address')])),
                        'ville_lieu': v.get('city') or '', 'pays_lieu': v.get('country') or '',
                        'cat': [c.get('name', '') for c in e.get('categories') or []], 'prix': e.get('cost') or ''})
        if page >= int(j.get('total_pages') or 1): break
        page += 1
    return out


def evenements_localist(poli, url, fuseau_flux):
    """Localist : /api/2/events?days=365&pp=100&page=N."""
    out, page = [], 1
    sep = '&' if '?' in url else '?'
    while page <= 10:
        j, _ = poli.lire_json(f'{url}{sep}days=365&pp=100&page={page}', conditionnel=False)
        if not j or not j.get('events'): break
        for b in j['events']:
            e = b.get('event', {})
            for inst in (e.get('event_instances') or [])[:1]:
                i = inst.get('event_instance', {})
                try:
                    debut = dt.datetime.fromisoformat(i['start']).astimezone(fuseau_flux)
                    fin = dt.datetime.fromisoformat(i['end']).astimezone(fuseau_flux) if i.get('end') else None
                except Exception:
                    continue
                out.append({'uid': str(e.get('id')), 'titre': e.get('title') or '', 'debut': debut, 'fin': fin,
                            'journee': bool(i.get('all_day')), 'description': e.get('description_text') or '',
                            'url': e.get('localist_url') or e.get('url') or '',
                            'lieu': ', '.join(filter(None, [e.get('location_name'), e.get('room_number')])),
                            'cat': [t for t in (e.get('filters', {}) or {}).get('event_types', [])
                                    for t in [t.get('name', '')] if isinstance(t, dict)],
                            'experience': e.get('experience') or '', 'gratuit': e.get('free'), 'prix': e.get('ticket_cost') or ''})
        if page >= int((j.get('page') or {}).get('total') or 1): break
        page += 1
    return out


# ---------- vers le format d'Aux aguets ----------

def genre(t):
    t = t.lower()
    if re.search(r'soutenance|viva\b|defen[cs]e|disputation|promotionsverteidigung|verteidigung|dissertation zum thema|verdediging|doktorsavhandling|disputats|väitös|habilitation|obrona', t): return 'soutenance'
    # P9-05 (passe 9) : « Aàc ANIMALENFANT » (appel à contributions) rangé en conférence, en double de l'appel de Calenda.
    if re.search(r'call for papers|call for (?:abstracts|contributions|proposals)|appel à (?:communications?|contributions?|propositions?|articles?)|\baà[cp]\b|cfp\b', t): return 'appel'
    if re.search(r'summer school|winter school|école d.été|sommerschule|scuola estiva|escuela de verano', t): return 'ecole'
    if re.search(r'colloqu|coloqu|symposi|congres|kongres|konferen|conference(?! room)|convegno|tagung|journée d.étude|study day|giornata di studi|jornada', t): return 'colloque'
    if re.search(r'semin|sémin|kolloq|seminer|wykład', t): return 'seminaire'   # 01/12/2026 : « Séminaire » accentué était rangé en conférence
    if re.search(r'workshop|atelier|werkstatt', t): return 'atelier'
    if re.search(r'exhibition|ausstellung|exposition|mostra|exposición|exposição', t): return 'exposition'
    if re.search(r'screening|film|projection|proiezione|proyección', t): return 'projection'
    if re.search(r'book launch|round ?table|panel|debate|débat|dibattito|diskussion|rencontre|söyleşi', t): return 'rencontre'
    return 'conference'


MOTS_LANGUE = {'en': (' the ', ' and ', ' of ', ' with ', ' will ', ' is '), 'fr': (' le ', ' la ', ' les ', ' des ', ' et ', ' du '),
               'de': (' der ', ' die ', ' das ', ' und ', ' mit ', ' für '), 'it': (' il ', ' della ', ' delle ', ' e ', ' di ', ' per '),
               'es': (' el ', ' los ', ' las ', ' del ', ' y ', ' para '), 'pt': (' do ', ' da ', ' dos ', ' em ', ' uma ', ' com ')}


def langue_de(texte, defaut):
    """Langue devinée sur les mots les plus courants (anglais, français, allemand, italien, espagnol), sinon celle du flux."""
    t = ' ' + re.sub(r'[^\w]+', ' ', texte.lower()) + ' '
    scores = {l: sum(t.count(w) for w in mots) for l, mots in MOTS_LANGUE.items()}
    l, n = max(scores.items(), key=lambda x: x[1])
    if defaut in scores and n and scores[defaut] >= 0.8 * n: return defaut   # à égalité, la langue de l'agenda l'emporte
    return l if n >= 3 and n * 40 > len(t.split()) else defaut


def orateur_titre(titre, talk):
    """talks.cam : « Titre de l'exposé - Prénom Nom (Institution) »."""
    m = re.search(r' - ([^-]{3,120}\([^)]*\))\s*$', titre) if talk else None
    return m.group(1) if m else ''


def ligne_intervenants(desc):
    m = re.search(r'(?im)^\W*(?:speakers?|presenters?|referent(?:in|en)?|vortragende[rn]?|intervenant\w*|relator[ei]|relatrici|'
                  r'ponentes?|oradores?|prelegen\w*|konuşmacı\w*|sprekers?|föreläsare|foredragsholder|puhuja)\s*:.*$', desc or '')
    return m.group(0) if m else ''


def intervenants(desc):
    m = re.search(r'(?im)^\W*(?:speakers?|presenters?|referent(?:in|en)?|vortragende[rn]?|intervenant\w*|relator[ei]|relatrici|'
                  r'ponentes?|oradores?|prelegen\w*|konuşmacı\w*|sprekers?|föreläsare|foredragsholder|puhuja)\s*:\s*(.{3,200})$', desc or '')
    return m.group(1).strip() if m else ''


ABREV = re.compile(r'(?i)(?:^|\s)(?:prof|dr|mr|mrs|ms|st|univ|vs|ca|bzw|nr|no|dott|sig|doc|ing|mgr|hab|jr|sr|inst|dept|ed|eds|vol|p|pp|z\.b|u\.a|etc|e\.g|i\.e)\.$')


def resume(desc, retirer=''):
    """Deux premières phrases de la description, recopiées : sans la ligne des intervenants, et sans couper après
    « Prof. », « Dr. » ou un ordinal (« 15. Jahrhundert »)."""
    t = re.sub(r'\s+', ' ', desc.replace(retirer, ' ') if retirer else desc).strip()
    t = re.sub(r'^\W*(?:speakers?|referent(?:in|en)?|intervenant\w*|relator[ei])\s*:\s*', '', t, flags=re.I) if not retirer else t
    coupes, n = [], 0
    for m in re.finditer(r'[.!?](?=\s+["“«(]?[A-ZÀ-ÝÄÖÜ])', t):
        avant = t[max(0, m.start() - 12):m.end()]
        if re.search(r'\d\.$', avant) or ABREV.search(avant): continue
        coupes.append(m.end()); n += 1
        if n == 2: break
    r = t[:coupes[1]] if len(coupes) >= 2 else t
    return r if len(r) <= 400 else r[:400].rsplit(' ', 1)[0] + '…'


# LOG10 (revue du 14/12/2026) : « Titre - Eric Finster, Inria - Nantes » se coupait au dernier tiret (intervenant « Nantes »).
# On coupe au premier « - » suivi d'un nom de personne (deux mots ou plus à majuscule, puis une virgule, une parenthèse ou
# la fin), à défaut au dernier tiret comme avant.
NOM_ORATEUR = re.compile(r"[A-ZÀ-ÝŁŠŽ][\w'’.-]*(?:\s+(?:(?:de|du|des|van|von|der|den|da|di|del|le|la|el|al|ben)\s+)?[A-ZÀ-ÝŁŠŽ][\w'’.-]*){1,3}\s*(?:,|\(|$)")


def couper_orateur(titre):
    for m in re.finditer(r' - ', titre):
        droite = titre[m.end():].strip()
        if NOM_ORATEUR.match(droite):
            return titre[:m.start()].strip(), droite
    gauche, droite = titre.rsplit(' - ', 1)
    return gauche.strip(), droite.strip()


# LOG13 (revue du 14/12/2026) : flux en DokuWiki (IRIF) : « **gras** », « {{fichier.pdf|texte}} », « [[adresse|texte]] » restaient
# dans les titres et les lieux. Les liens de visio du lieu passent dans visio_citation.
VISIO_URL = re.compile(r'(?i)https?://[^\s|\[\]]*(?:zoom|teams|meet|webex|bbb|visio|jitsi|renater)[^\s|\[\]]*')
VISIO_LIEN = re.compile(r'(?i)\[\[\s*https?://[^\]|]*(?:zoom|teams|meet|webex|bbb|visio|jitsi|renater)[^\]]*\]\]')


def sans_dokuwiki(t):
    t = re.sub(r'\{\{[^{}]*\}\}', '', t)
    t = re.sub(r'\[\[([^\]|]*)\|([^\]]*)\]\]', lambda m: m.group(2).strip(), t)
    t = re.sub(r'\[\[([^\]]*)\]\]', lambda m: m.group(1).strip(), t)
    t = t.replace('**', '')
    t = re.sub(r'\(\s*\)', '', t)
    return re.sub(r'\s+', ' ', t).strip(' ,;')


# LOG13 : le complément d'adresse n'est ajouté qu'à une salle ; un lieu qui nomme un autre établissement ou une ville
# (« ENS Lyon », « Inria Saclay ») est gardé tel quel.
AUTRE_LIEU = re.compile(r'(?i)\b(?:ENS|Inria|CNRS|Universit\w*|Univ\.?|IHP|IHES|LIX|LSV|LIP|LaBRI|Coll[eè]ge|Campus|Institut|Ecole|École|Lyon|Paris|Saclay|Marseille|Grenoble|Bordeaux|Toulouse|Lille|Nantes|Rennes|Strasbourg|Nancy|Montpellier|Orsay|Cachan)\b')


def autre_lieu(lieu, complement):
    m = AUTRE_LIEU.search(lieu)
    return bool(m) and m.group(0).lower() not in complement.lower()


def convertir(f, e, aujourdhui):
    titre = re.sub(r'\s+', ' ', nettoyer(e.get('titre', '')) if '<' in e.get('titre', '') else e.get('titre', '')).strip()
    # 14/12/2026 (tests C1, D2, IRIF) : « titre_orateur »: « tiret » : la source écrit « Titre de l'exposé - Orateur, Affiliation »
    # (iCal des séminaires de l'IRIF) ; l'orateur passe dans les intervenants, et un titre encore inconnu (« TBD ») prend le
    # nom du séminaire.
    dokuwiki = bool(f.get('dokuwiki')) or 'irif.fr' in (f.get('url') or '')
    visio_lieu = ''
    if dokuwiki:
        titre = sans_dokuwiki(titre)
        m = VISIO_URL.search(e.get('lieu') or '')
        if m: visio_lieu = m.group(0)
        e = dict(e, lieu=sans_dokuwiki(VISIO_URL.sub('', VISIO_LIEN.sub('', e.get('lieu') or ''))))
    if f.get('titre_orateur') == 'tiret' and ' - ' in titre and not e.get('intervenants'):
        titre, orateur = couper_orateur(titre)
        e = dict(e, intervenants=orateur)
        if agendas_france.TITRE_VIDE.search(titre) or re.fullmatch(r'(?i)tbd|tba|tbc', titre):
            titre = f"{f.get('seminaire') or f.get('nom', '')} : {orateur}"
    desc = nettoyer(e.get('description') or '') if '<' in (e.get('description') or '') else (e.get('description') or '').strip()
    cats = ' '.join(e.get('cat') or [])
    if not titre or e.get('statut') == 'CANCELLED': return None
    if PRATIQUE.search(titre) or PRATIQUE.search(cats) or PRATIQUE.search(e.get('url') or ''): return None
    if set(e.get('cat') or []) & set(f.get('cat_ecartees') or []): return None   # catégories de la source écartées (sport, visites...)
    if f.get('nature', 'mixte') != 'recherche' and not RECHERCHE.search(titre + ' ' + cats): return None
    # 21/12/2026 (lot E3) : « ecarter » vaut aussi pour les iCal (réunions internes des Indico, « Weekly meeting »).
    if f.get('ecarter') and re.search(f['ecarter'], titre, re.I): return None
    debut, fin = e['debut'], e.get('fin')
    date = debut.strftime('%Y-%m-%d')
    date_fin = fin.strftime('%Y-%m-%d') if fin and fin.date() > debut.date() else None
    limite = e.get('date_limite')
    if not (dans_un_an(date, aujourdhui) or (date_fin or '') >= aujourdhui >= date or (limite and dans_un_an(limite, aujourdhui))): return None
    if date_fin and (fin.date() - debut.date()).days > 60: return None   # « événement » de plusieurs mois : exposition ou semestre
    lieu = re.sub(r'\s+', ' ', e.get('lieu') or '').strip()
    # 14/12/2026 (tests C1, D2, Y7) : « lieu_complement » : établissement et adresse de la source, ajoutés à une salle nommée
    # sans adresse (« Salle 3052 » à l'IRIF, « Amphithéâtre Mireille-Delmas-Marty » au Collège de France) ; un lieu en ligne,
    # vide ou qui porte déjà un code postal est gardé tel quel.
    if f.get('lieu_complement') and lieu and not re.search(r'\b\d{5}\b', lieu) and not ENLIGNE.search(lieu) \
            and not autre_lieu(lieu, f['lieu_complement']):
        lieu = f'{lieu}, {f["lieu_complement"]}'
    en_ligne = bool(ENLIGNE.search(lieu)) and not re.search(r'(?i)hybrid', lieu + ' ' + titre) or e.get('experience') == 'virtual'
    if e.get('en_ligne') is not None: en_ligne = bool(e['en_ligne'])   # le lecteur le sait (champ « online » de la source)
    lien = e.get('url') or ''
    talk = re.fullmatch(r'TALK(\d+)@talks\.cam\.ac\.uk', e.get('uid') or '')
    if talk: lien = f'https://talks.cam.ac.uk/talk/index/{talk.group(1)}'   # page de l'exposé, le flux ne donne pas d'URL
    if not lien.startswith('http'):
        m = re.search(r'https?://[^\s<>"\')]+', desc)
        lien = m.group(0) if m else f.get('site') or f['url']
    pays = f.get('pays', '??')
    ville = '' if en_ligne else (e.get('ville_lieu') or f.get('ville', ''))
    # 21/12/2026 (lot E3) : « villes_lieu » : agenda national (Indico des mathématiciens français, Indico de l'IN2P3) dont
    # chaque événement a lieu dans un laboratoire différent. La ville est lue dans le lieu (« Salle de séminaires IRMA »
    # -> Strasbourg) par une liste [motif, ville(, pays)] ; sans motif reconnu, ville vide : l'événement reste « lieu à
    # préciser » (ou situé plus tard par collecte/localiser.mjs si une ville est écrite), jamais placé au siège de la source.
    if f.get('villes_lieu') and not en_ligne:
        trouve = next((x for x in f['villes_lieu'] if re.search(x[0], lieu, re.I)), None)
        ville = trouve[1] if trouve else f.get('ville', '')
        if trouve and len(trouve) > 2: pays = trouve[2]
    if e.get('pays_lieu') and code_pays(e['pays_lieu']) != '??': pays = code_pays(e['pays_lieu'])
    uid = e.get('uid') or titre
    ident = e.get('ident') or 'icaleu-' + hashlib.sha1(f"{f.get('groupe') or f['url']}|{uid}|{date}".encode('utf-8')).hexdigest()[:14]
    r = {
        'id': ident, 'titre': titre[:300], 'type': e.get('type') or genre(titre + ' ' + cats), 'date': date,
        'heure': '' if e['journee'] or debut.strftime('%H:%M') == '00:00' else debut.strftime('%H:%M'),
        'fin': '' if e['journee'] or not fin or date_fin or fin.strftime('%H:%M') in ('23:59', '00:00', debut.strftime('%H:%M')) else fin.strftime('%H:%M'),
        'lieu': '' if en_ligne else lieu[:200], 'ville': ville, 'pays': pays, 'en_ligne': en_ligne,
        'intervenants': (e.get('intervenants') or intervenants(desc) or orateur_titre(titre, talk))[:300],
        'resume': resume(re.sub(r'^\s*(?:https?://\S+\s*)+', '', desc), ligne_intervenants(desc)),
        'langue': e.get('langue') or langue_de(titre + ' ' + desc, f.get('langue') or LANGUE_PAYS.get(pays, 'en')),
        # 01/12/2026 : discipline de l'agenda (laboratoire du RNSR, collecte/labos.py) posée devant les catégories de la source.
        # (seule, sans les catégories de la source, qui y mêlent « Agenda » ou « Salle de réunion »).
        # 28/12/2026 (K6, Formath) : « themes » de l'agenda, des faits écrits sur la page du séminaire et absents du flux (le
        # séminaire Formath de l'IRIF n'est nommé que sur sa page : son iCal « picube.ics » ne le dit nulle part) ; sans eux,
        # chercher « Formath » ne trouvait aucune de ses séances.
        'disciplines': list(f['disciplines'])[:6] if f.get('disciplines') else [c for c in (e.get('cat') or [])][:6], 'themes': list(f.get('themes') or [])[:8], 'lien': lien, 'source_url': f['url'],
        'source': SOURCE, 'verifie_par': SOURCE, 'verifie_le': aujourdhui,
        'texte_source': '\n'.join(filter(None, [f.get('nom', ''), e.get('citation', ''), titre, debut.isoformat(), fin.isoformat() if fin else '',
                                                lieu, cats, e.get('organisateur', ''), lien, desc]))[:8000],
    }
    # D8 (22/12/2026) : le texte lu (flux et, pour le format « fiches », page de la fiche) passe à l'import dans texte_faits,
    # le temps d'en tirer les faits pratiques par règles (horaire, inscription, prix, visio) ; il n'est jamais écrit en base.
    r['texte_faits'] = '\n'.join(filter(None, [r['texte_source'], e.get('texte_page', '')]))[:20000]
    if f.get('droits') == 'reserves': r['resume'] = ''; r['texte_source'] = ''   # mentions légales : droits réservés, faits et lien seulement
    elif not e.get('texte_page'): r['texte_faits'] = ''   # texte_source suffit (collecte/faits.ts)
    if date_fin: r['date_fin'] = date_fin
    if limite: r['date_limite'] = limite
    if visio_lieu:
        r['visio'] = True; r['visio_citation'] = visio_lieu
    if e.get('experience') == 'hybrid' or re.search(r'(?i)hybrid', lieu):
        r['visio'] = True; r['visio_citation'] = lieu or 'hybrid'
    elif en_ligne:
        r['visio'] = True; r['visio_citation'] = lieu or 'online'
    if e.get('prix'): r['prix'] = str(e['prix'])[:100]
    if e.get('gratuit') is True: r['gratuit'] = True
    return r


def main():
    debut_chrono = time.time()
    sortie = sys.argv[1]
    deja = set(open(arg('--deja'), encoding='utf-8').read().split()) if arg('--deja') else set()
    flux = json.load(open(arg('--flux', os.path.join(ICI, 'ical_europe.json')), encoding='utf-8'))
    if arg('--seul'): flux = [f for f in flux if re.search(arg('--seul'), f['url'] + ' ' + f.get('nom', ''), re.I)]
    # 01/12/2026 (robot des laboratoires) : --part k/n ne lit que la part k des agendas (répartis par site, pour que plusieurs
    # lectures en parallèle ne visitent jamais le même site) ; --rotation fichier reprend la liste où le passage précédent
    # s'est arrêté (avec --minutes, les derniers agendas de la liste ne restent pas toujours en attente).
    if arg('--part'):
        k, n = (int(x) for x in arg('--part').split('/'))
        flux = [f for f in flux if int(hashlib.sha1(urllib.parse.urlsplit(f['url']).netloc.lower().encode()).hexdigest(), 16) % n == k]
    rotation, depart = arg('--rotation'), 0
    if rotation and flux:
        try: depart = int(json.load(open(rotation, encoding='utf-8')).get('suivant', 0)) % len(flux)
        except Exception: depart = 0
        flux = flux[depart:] + flux[:depart]
    lus = 0
    global SOURCE
    SOURCE = arg('--source', 'ical-europe')
    cache_fiches = {}
    if arg('--cache') and os.path.exists(arg('--cache')):
        try: cache_fiches = json.load(open(arg('--cache'), encoding='utf-8'))
        except Exception: cache_fiches = {}
    poli = PoliRfc(delai=1.0)
    aujourdhui = time.strftime('%Y-%m-%d')
    resultats, bilan, vus = [], [], set()
    for f in flux:
        # 01/12/2026 : --minutes N, temps de lecture au plus ; les agendas restants attendent le passage suivant, et ce qui
        # a été lu est quand même écrit et importé (au lieu d'une étape coupée par GitHub sans rien rendre).
        if arg('--minutes') and time.time() - debut_chrono > 60 * float(arg('--minutes')):
            bilan.append((f.get('nom', f['url']), 'reporté au passage suivant (temps écoulé)')); continue
        lus += 1
        fuseau_flux = ZoneInfo(FUSEAU.get(f.get('pays'), 'Europe/Paris'))
        maintenant = dt.datetime.now(fuseau_flux)
        try:
            fmt = f.get('format', 'ics')
            if fmt == 'tribe': bruts = evenements_tribe(poli, f['url'], fuseau_flux)
            elif fmt == 'localist': bruts = evenements_localist(poli, f['url'], fuseau_flux)
            elif fmt == 'rss': bruts = flux_ouverts.evenements_rss(poli, f, fuseau_flux)
            elif fmt == 'ethz': bruts = flux_ouverts.evenements_ethz(poli, f, fuseau_flux)
            elif fmt == 'memento': bruts = flux_ouverts.evenements_memento(poli, f, fuseau_flux)
            elif fmt == 'wp-events': bruts = flux_ouverts.evenements_wp(poli, f, fuseau_flux)
            elif fmt == 'infoclio':
                bruts = flux_ouverts.evenements_infoclio(poli, f, fuseau_flux, lambda t: evenements_ics(t, fuseau_flux, maintenant))
            elif fmt == 'arthist': bruts = flux_ouverts.evenements_arthist(poli, f, fuseau_flux, deja)
            elif fmt == 'fiches': bruts = agendas_france.evenements_fiches(poli, f, fuseau_flux, deja, cache_fiches)
            else:
                texte, _ = poli.lire(f['url'], conditionnel=False)
                if not texte or 'BEGIN:VCALENDAR' not in texte[:2000].upper():
                    bilan.append((f.get('nom', f['url']), 'pas un iCal')); continue
                # 01/12/2026 (passe 3) : export K-Sup (ExportAgendaServlet de Lyon 2, Lyon 3, Nanterre) marqué Z alors que ce sont
                # des heures de Paris (08:45Z pour 8 h 45 sur la fiche) : « z_local » lit ces heures comme locales.
                if f.get('z_local'): texte = re.sub(r'(?m)(T\d{6})Z\s*$', r'\1', texte)
                bruts = evenements_ics(texte, fuseau_flux, maintenant)
        except TropDeRequetes as err:
            bilan.append((f.get('nom', f['url']), f'arrêt poli ({err})')); continue
        except Exception as err:
            bilan.append((f.get('nom', f['url']), f'échec : {str(err)[:80]}')); continue
        gardes = 0
        for e in bruts:
            r = convertir(f, e, aujourdhui)
            if not r or r['id'] in deja or r['id'] in vus: continue
            cle = (f.get('groupe') or f['url'], re.sub(r'\W+', '', r['titre'].lower()), r['date'])   # même annonce publiée deux fois
            if cle in vus: continue
            cle2 = (f.get('groupe'), e['doublon']) if f.get('groupe') and e.get('doublon') else None   # traductions d'une annonce
            if cle2 and cle2 in vus: continue
            vus.add(r['id']); vus.add(cle); resultats.append(r); gardes += 1
            if cle2: vus.add(cle2)
        bilan.append((f.get('nom', f['url']), f'{gardes} gardés sur {len(bruts)}'))
    json.dump({'evenements': resultats}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    if arg('--cache'): json.dump(cache_fiches, open(arg('--cache'), 'w', encoding='utf-8'), ensure_ascii=False)
    if rotation and flux:
        json.dump({'suivant': (depart + lus) % len(flux) if lus < len(flux) else 0}, open(rotation, 'w', encoding='utf-8'))
    for nom, etat in bilan: print(f'  {nom} : {etat}')
    pays = sorted({r['pays'] for r in resultats})
    print(f'{SOURCE} : {len(flux)} flux, {len(resultats)} événements à venir, {len(pays)} pays ({", ".join(pays)}) '
          f'({poli.requetes} requêtes, {time.time() - debut_chrono:.0f} s).')


if __name__ == '__main__':
    main()

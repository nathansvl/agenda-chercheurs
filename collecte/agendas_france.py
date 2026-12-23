"""Lecteur générique des agendas d'universités, de laboratoires et de MSH françaises, sans IA (01/12/2026).
Branché dans collecte/ical_europe.py (format « fiches »), avec la liste collecte/agendas_france.json :
  {"nom": "...", "url": "<page d'agenda ou flux RSS>", "format": "fiches", "ville": "Saint-Étienne", "pays": "FR",
   "listes": ["<autres pages ou flux qui donnent des liens>"], "motif": "<expression des adresses de fiches>",
   "nature": "recherche" | "mixte", "droits": "reserves", "max": 60}
Principe : chaque liste (page HTML ou flux RSS) donne des liens vers des fiches d'événement ; chaque fiche est ouverte
(une requête par seconde au plus, robots.txt respecté, poli.py) et lue dans cet ordre :
  1. JSON-LD schema.org Event (WordPress, Modern Events Calendar, Drupal...) ;
  2. microformat hCalendar (« vevent », abbr.dtstart avec title ISO : Ametys, utilisé par l'UJM et d'autres universités) ;
  3. sinon, la première date écrite en français près du titre (« 18 novembre 2026 de 18:30 à 20:00 », « Du 13 au 14 mai 2027 ») :
     K-Sup, SPIP, WordPress sans extension d'agenda. Une page sans date reconnaissable est ignorée (rien n'est deviné).
Seuls des faits sont repris (titre, dates, heures, lieu, lien). Par défaut les droits sont tenus pour réservés (« droits »
absent vaut « reserves ») : ni résumé ni texte de la page, faits et lien seulement.
Une fiche déjà en base (identifiant tiré de son adresse) n'est pas rouverte ; une fiche passée est notée dans le cache
(--cache) pour ne plus être rouverte les jours suivants.
"""
import datetime as dt, hashlib, html, json, re, urllib.parse
from poli import nettoyer

MOIS = {'janvier': 1, 'février': 2, 'fevrier': 2, 'mars': 3, 'avril': 4, 'mai': 5, 'juin': 6, 'juillet': 7, 'août': 8, 'aout': 8,
        'septembre': 9, 'octobre': 10, 'novembre': 11, 'décembre': 12, 'decembre': 12,
        'janv': 1, 'févr': 2, 'fév': 2, 'avr': 4, 'juil': 7, 'sept': 9, 'oct': 10, 'nov': 11, 'déc': 12}
NOM_MOIS = r'(janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre|janv\.?|f[ée]vr?\.?|avr\.?|juil\.?|sept\.?|oct\.?|nov\.?|d[ée]c\.?)'
JOUR = r'(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)?\s*'
# « du 13 au 14 mai 2027 », « du 30 novembre au 2 décembre 2026 », « 3 décembre 2026 », « le 1er décembre 2026 »
D_PLAGE = re.compile(r'(?i)\bdu\s+' + JOUR + r'(\d{1,2})(?:er)?(?:\s+' + NOM_MOIS + r')?(?:\s+(20\d\d))?\s+au\s+' + JOUR + r'(\d{1,2})(?:er)?\s+' + NOM_MOIS + r'\s+(20\d\d)')
D_SEULE = re.compile(r'(?i)\b' + JOUR + r'(\d{1,2})(?:er)?\s+' + NOM_MOIS + r'\s+(20\d\d)')
D_NUM = re.compile(r'\b(\d{1,2})[/.](\d{1,2})[/.]((?:20)?\d\d)\b')   # 08/04/2027, 08.04.27
HEURE = re.compile(r'(?i)\b(\d{1,2})\s*(?:h|:)\s*(\d{2})?\b(?:\s*(?:-|à|a|–)\s*(\d{1,2})\s*(?:h|:)\s*(\d{2})?)?')
EXCLU_AVANT = re.compile(r'(?i)(publi[ée]e?|mis[e]? à jour|modifi[ée]e?|date limite|deadline|avant le|jusqu.au|candidatures?|inscriptions?)\s*(?:le|:)?\s*$')
LIMITE = re.compile(r'(?i)(?:date limite|deadline|avant le|jusqu.au|au plus tard le|propositions?.{0,40}?le)\s*(?:de\s+\w+\s*)?:?\s*(?:le\s+)?' + JOUR + r'(\d{1,2})(?:er)?\s+' + NOM_MOIS + r'\s+(20\d\d)')
APPEL = re.compile(r"(?i)appels? (?:à|a) (?:communications?|contributions?|propositions?|articles?|candidatures?|posters?)|call for (?:papers|proposals|abstracts)")
# Titre de rubrique pris pour un titre, ou annonce pratique : pas un événement.
NON_EVENEMENT = re.compile(r"(?i)^\s*(agenda|événements?|evenements?|actualités?|manifestations)\b.{0,30}$|fermeture (du|des|de l|hivernale|estivale|annuelle|exceptionnelle)|congés|vacances (universitaires|de)|^\s*\[[^\]]*\]\s*$"
                           r"|^\s*appels? (?:à|a) (?:communications?|contributions?|projets?|candidatures?)\s*$")
GENERIQUE = re.compile(r"(?i)^\s*(agenda|événements?|évènements?|evenements?|actualités?|manifestations|page d.accueil|accueil|"
                       r"cherche[rz]? (un|une|dans).*|que recherchez.vous.*|rechercher?.{0,30}|menu|navigation)\s*$")
# D11 (22/12/2026) : une fiche de l'agenda dont le type affiché est « Publication » ou « Parution » annonce un livre, pas une
# rencontre (Institut des Amériques : « Citoyens atlantiques… de Marieke Polfliet », du 27/11 au 27/12, sans lieu). Le
# champ de type des agendas Drupal (« field--name-field-type-evenement ») le dit ; le titre et le JSON-LD (« Event ») non.
TYPE_PAGE_NON_EVENEMENT = re.compile(r'(?i)field--name-field-type-evenement[^>]*>\s*(?:publications?|parutions?|ouvrages?|livres?)\s*<')


def page_pas_un_evenement(h):
    """Vrai si la page de la fiche se déclare elle-même autre chose qu'un événement (parution d'un livre)."""
    return bool(TYPE_PAGE_NON_EVENEMENT.search(h or ''))


CP_VILLE = re.compile(r'\b(\d{2})\s?(\d{3})\s+([A-ZÉÈ][\wÀ-ÿ\'’ -]{1,40}?)(?:\s+(?:cedex|CEDEX)\b.*)?(?=\s*(?:$|[,|.<(]|\d))')


def _mois(m):
    return MOIS.get((m or '').lower().rstrip('.').replace('û', 'u'), MOIS.get((m or '').lower().rstrip('.'), 0))


def _date(a, m, j):
    try: return dt.date(int(a), int(m), int(j))
    except Exception: return None


def _texte(h, entete=False):
    h = re.sub(r'(?is)<(script|style|noscript|svg|nav|footer' + ('' if entete else '|header') + r')\b.*?</\1>', ' ', h)
    h = re.sub(r'(?i)<br\s*/?>|</(p|div|li|h\d|tr|dd|dt|span|abbr|time|a)>', ' | ', h)
    t = html.unescape(re.sub(r'<[^>]+>', ' ', h)).replace('\xa0', ' ')
    t = re.sub(r'\s+', ' ', t)
    return re.sub(r'(\s*\|\s*)+', ' | ', t)


def texte_page(h):
    """Texte lisible d'une page pour les faits pratiques (D8, 22/12/2026) : le contenu principal (main, article) quand il
    existe, sans menus ni pied de page (un « Inscription » ou « Tarifs » du menu n'est pas un fait de l'événement), une
    ligne par bloc, les liens suivis de leur adresse (lien d'inscription, de visio). Jamais écrit en base."""
    h = re.sub(r'(?is)<!--.*?-->', ' ', h)
    h = re.sub(r'(?is)<(script|style|noscript|svg|nav|footer|header|aside|form|iframe|template)\b.*?</\1\s*>', ' ', h)
    for balise in ('main', 'article'):
        m = re.search(rf'(?is)<{balise}\b[^>]*>(.*)</{balise}\s*>', h)
        if m and len(re.sub(r'<[^>]+>', '', m.group(1)).strip()) > 200:
            h = m.group(1); break
    h = re.sub(r'(?is)<a\b[^>]*?href\s*=\s*["\']([^"\']+)["\'][^>]*>(.*?)</a\s*>', lambda m: f'{m.group(2)} {m.group(1)} ', h)
    h = re.sub(r'(?i)<br\s*/?>|</?(p|div|li|ul|ol|h\d|tr|table|dd|dt|dl|section|blockquote)\b[^>]*>', '\n', h)
    t = html.unescape(re.sub(r'<[^>]+>', ' ', h)).replace('\xa0', ' ')
    lignes = [re.sub(r'[ \t\r\f\v]+', ' ', l).strip() for l in t.split('\n')]
    return '\n'.join(l for l in lignes if l)[:20000]


def dates_francaises(texte):
    """Première date (ou plage) d'événement écrite en français : (debut, fin) en dates, ou (None, None)."""
    trouves = []
    for m in D_PLAGE.finditer(texte):
        a2, m2 = int(m.group(6)), _mois(m.group(5))
        m1 = _mois(m.group(2)) if m.group(2) else m2
        a1 = int(m.group(3)) if m.group(3) else (a2 - 1 if m1 > m2 else a2)
        d1, d2 = _date(a1, m1, m.group(1)), _date(a2, m2, m.group(4))
        if d1 and d2 and d1 <= d2: trouves.append((m.start(), d1, d2, m.end()))
    for m in D_SEULE.finditer(texte):
        d = _date(m.group(3), _mois(m.group(2)), m.group(1))
        if d: trouves.append((m.start(), d, None, m.end()))
    for m in D_NUM.finditer(texte):
        a = m.group(3) if len(m.group(3)) == 4 else '20' + m.group(3)
        d = _date(a, m.group(2), m.group(1))
        if d: trouves.append((m.start(), d, None, m.end()))
    trouves.sort(key=lambda x: (x[0], x[2] is None))
    for pos, d1, d2, fin in trouves:
        if EXCLU_AVANT.search(texte[max(0, pos - 40):pos]): continue
        return d1, d2, fin
    return None, None, 0


def _heures(texte):
    m = HEURE.search(texte or '')
    if not m or int(m.group(1)) > 23: return None, None
    h1 = (int(m.group(1)), int(m.group(2) or 0))
    h2 = (int(m.group(3)), int(m.group(4) or 0)) if m.group(3) and int(m.group(3)) <= 23 else None
    return h1, h2


def _jsonld(h):
    out = []
    for m in re.finditer(r'(?is)<script[^>]*ld\+json[^>]*>(.*?)</script>', h):
        try: j = json.loads(m.group(1).strip())
        except Exception: continue
        pile = j if isinstance(j, list) else [j]
        while pile:
            x = pile.pop()
            if isinstance(x, list): pile.extend(x); continue
            if not isinstance(x, dict): continue
            if '@graph' in x: pile.extend(x['@graph'] if isinstance(x['@graph'], list) else [x['@graph']])
            t = x.get('@type')
            # 14/12/2026 (D2, Y7) : CourseInstance aussi (cours et séminaires du Collège de France, Drupal), qui porte la séance
            # datée, le titulaire de la chaire (director, performer) et la salle ; avant, ces fiches étaient lues par la date
            # écrite en français, sans intervenant ni lieu (« Logiques de programmes relationnelles » arrivait avec « Paris » seul).
            if (t in ('Event', 'CourseInstance') or (isinstance(t, list) and ('Event' in t or 'CourseInstance' in t))
                    or str(t).endswith('Event')) and x.get('startDate'):
                out.append(x)
    return out


def _iso(v, fuseau):
    v = (v or '').strip()
    if not v: return None, False
    try:
        if re.fullmatch(r'\d{4}-\d{2}-\d{2}', v): return dt.datetime.fromisoformat(v).replace(tzinfo=fuseau), True
        # Minuit UTC (« 2027-01-14T00:00:00Z ») : une date sans heure, pas un rendez-vous à 1 h du matin à Paris.
        if re.fullmatch(r'\d{4}-\d{2}-\d{2}T00:00(?::00)?(?:\.0+)?(?:Z|\+00:?00)', v):
            return dt.datetime.fromisoformat(v[:10]).replace(tzinfo=fuseau), True
        d = dt.datetime.fromisoformat(v.replace('Z', '+00:00'))
        d = d.replace(tzinfo=fuseau) if d.tzinfo is None else d.astimezone(fuseau)
        return d, False
    except Exception:
        return None, False


def _lieu_ld(loc):
    if isinstance(loc, list): loc = loc[0] if loc else {}
    if isinstance(loc, str): return loc, ''
    if not isinstance(loc, dict): return '', ''
    adr = loc.get('address') or ''
    ville = ''
    if isinstance(adr, dict):
        ville = adr.get('addressLocality') or ''
        adr = ', '.join(filter(None, [adr.get('streetAddress'), adr.get('postalCode'), adr.get('addressLocality')]))
    # 21/12/2026 (Institut des Amériques) : « name » en liste (Drupal, deux lieux) ; une seule fiche ainsi faisait échouer
    # tout l'agenda (TypeError dans join).
    nom = loc.get('name') or ''
    if isinstance(nom, list): nom = ', '.join(str(x) for x in nom if x)
    if isinstance(adr, list): adr = ', '.join(str(x) for x in adr if isinstance(x, str))
    return ', '.join(filter(None, [str(nom), str(adr)])), ville


def _personnes_ld(x):
    """Noms des intervenants d'un événement JSON-LD (performer, puis director d'un cours), sans doublon : des faits."""
    noms = []
    for cle in ('performer', 'director'):
        v = x.get(cle)
        for p in (v if isinstance(v, list) else [v]):
            n = html.unescape(str(p.get('name') or '') if isinstance(p, dict) else str(p or '')).strip()
            # Le Collège de France range aussi dans performer la qualité de l'invité (« Directrice de la photographie »,
            # « Historien, animateur… ») : on ne garde que des noms de personne (mots en capitale, hors particules).
            n = n.split(',')[0].strip()   # « Agnès Godard, Directrice de la photographie » : le nom, sans la qualité
            mots = re.findall(r"[\wÀ-ÿ'’.-]+", n)
            minus = [m for m in mots if m[:1].islower() and m.lower() not in ('de', 'du', 'des', 'd', "d'", 'von', 'van', 'der', 'den', 'le', 'la', 'di', 'da', 'del', 'dos', 'y', 'ben', 'bin', 'al', 'el')]
            if not n or len(n) > 60 or re.search(r'[,/;:()]', n) or minus or len(mots) < 2: continue
            if n.lower() not in [m.lower() for m in noms]: noms.append(n)
    return ', '.join(noms)[:300]


def _naif_utc(h, brut, debut, fuseau):
    """Heure JSON-LD sans fuseau qui est en fait de l'UTC (Collège de France : « 2026-12-17T08:30:00 » pour un cours à
    9 h 30) : vrai si la page n'écrit pas l'heure lue mais écrit bien l'heure convertie de l'UTC vers le fuseau local."""
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?', str(brut or '').strip()): return False
    u = dt.datetime.fromisoformat(str(brut).strip()).replace(tzinfo=dt.timezone.utc).astimezone(fuseau)
    if u.hour == debut.hour and u.minute == debut.minute: return False
    corps = _texte(h[h.find('<body'):] if '<body' in h else h)
    def ecrite(d): return re.search(r'(?<!\d)0?%d\s*(?:h|:)\s*%02d(?!\d)' % (d.hour, d.minute), corps) is not None
    return ecrite(u) and not ecrite(debut)


# Villes universitaires nommées dans un lieu sans code postal (« Université Paris Nanterre », « Grenoble, Inrae »).
VILLES = ['Saint-Étienne', 'Saint-Etienne', 'Lyon', 'Villeurbanne', 'Bron', 'Écully', 'Grenoble', "Saint-Martin-d'Hères", 'Gières',
          'Clermont-Ferrand', 'Paris', 'Nanterre', 'Aubervilliers', 'Saint-Denis', 'Créteil', 'Marne-la-Vallée', 'Champs-sur-Marne',
          'Rennes', 'Nantes', 'Angers', 'Brest', 'Bordeaux', 'Pessac', 'Talence', 'Toulouse', 'Montpellier', 'Strasbourg', 'Lille',
          "Villeneuve-d'Ascq", 'Marseille', 'Aix-en-Provence', 'Nice', 'Dijon', 'Besançon', 'Tours', 'Orléans', 'Poitiers', 'Limoges',
          'Caen', 'Rouen', 'Le Havre', 'Amiens', 'Reims', 'Metz', 'Nancy', 'Mulhouse', 'Avignon', 'Perpignan', 'Pau', 'La Rochelle',
          'Chambéry', 'Annecy', 'Valence', 'Roanne', 'Le Puy-en-Velay', 'Vichy', 'Moulins', 'Aurillac', 'Genève', 'Lausanne', 'Bruxelles']


def _ville(lieu):
    m = CP_VILLE.findall(lieu or '')
    if m:
        v = m[-1][2].strip(" -'’")
        # « 42100 Saint-Étienne - Bât. B », « Clermont-Ferrand - Amphithéâtre » : la ville s'arrête au tiret entouré d'espaces.
        v = re.split(r'\s+[-–]\s+', v)[0]
        return re.sub(r'(?i)\s+cedex.*$', '', v)
    for v in VILLES:
        if re.search(r'(?<![\w-])' + re.escape(v) + r'(?![\w-])', lieu or ''): return v
    return ''


INTERV_TITRE = re.compile(r'(?i)^\s*(intervenant|intervenante|intervenant\W?e?s?|intervenants?|intervenantes?|intervenant·e·s|orat(eur|rice)s?|conférencier|conférencière|conférenciers?|invité\W?e?s?)\s*:?\s*$')


def ametys_complements(h):
    """Fiche Ametys (UJM et autres universités) : sous-titre (« content-subtitle »), intervenants du bloc « Intervenant »
    (noms en gras et rattachement) et titre de l'exposé quand il est cité entre guillemets dans ce bloc. Des faits seulement.
    Renvoie (sous_titre, intervenants, expose), chaînes vides si absents."""
    net = lambda x: re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', x))).strip(' ,;:-')
    st = re.search(r'(?is)class="content-subtitle"[^>]*>(.*?)</span>', h)
    sous = net(st.group(1)) if st else ''
    if not (3 < len(sous) < 200): sous = ''
    interv, expose = '', ''
    for m in re.finditer(r'(?is)<h[2-5][^>]*>(.*?)</h[2-5]>', h):
        if not INTERV_TITRE.match(net(m.group(1))): continue
        suite = h[m.end():]
        fin = re.search(r'(?is)<h[1-5][\s>]|class="content-richtext-end"|class="contact"', suite)
        bloc = suite[:fin.start() if fin else 3000][:4000]
        # Un intervenant par paragraphe qui commence en gras : « Nom, rattachement », jusqu'au premier saut de ligne.
        noms = []
        for p in re.findall(r'(?is)<p[^>]*>\s*(<strong>.*?)</p>', bloc):
            x = net(re.split(r'(?i)<br\s*/?>', p)[0])
            if re.search(r'(?i)connexion|lien |mot de passe|réunion|inscription|programme|résumé|entrée libre', x): break
            if 3 < len(x) < 250: noms.append(x)
        interv = ' ; '.join(noms)[:300]
        cite = re.search(r'(?is)(?:intitulée?s?|sur le thème|portant sur|titre)\s*:?\s*(?:"|«|“)\s*(.{12,220}?)\s*(?:"|»|”)', html.unescape(bloc))
        if cite: expose = net(cite.group(1))
        break
    return sous, interv, expose


TITRE_VIDE = re.compile(r'(?i)^\s*(to be (announced|confirmed|determined)|tba|tbc|titre (à venir|à préciser|à confirmer|non communiqué)|à venir|à préciser)\s*\.?\s*$')


def entete_evenement(h):
    """Fiche Drupal à en-tête d'événement (TSE, « heading-event ») : série du séminaire (étiquette) et orateur, des faits.
    Renvoie (serie, orateur), chaînes vides si absents."""
    def un(motif):
        m = re.search(motif, h)
        return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', m.group(1)))).strip() if m else ''
    zone = h[h.find('heading-event'):] if 'heading-event' in h else ''
    if not zone: return '', ''
    serie = un(r'(?is)class="heading-event-tag".*?<a[^>]*>(.*?)</a>') if 'heading-event-tag' in zone else ''
    orateur = un(r'(?is)class="heading-event-speaker[^"]*"[^>]*>(.*?)</p>')
    return serie[:150], orateur[:300]


def lire_fiche(h, url, fuseau):
    e = _lire_fiche(h, url, fuseau)
    if e:
        # 14/12/2026 (D2, Y4) : séminaires de la TSE titrés « To be announced » ; la série et l'orateur, écrits en tête de la
        # fiche, deviennent le titre (« Econometrics and Empirical Economics Seminar : Andres Santos (UCLA) ») et l'intervenant.
        serie, orateur = entete_evenement(h)
        if orateur and not e.get('intervenants'): e['intervenants'] = orateur
        if TITRE_VIDE.search(e.get('titre') or ''):
            titre = ' : '.join(filter(None, [serie, orateur]))
            if not titre: return None
            e['titre'] = titre
    return e


def _lire_fiche(h, url, fuseau):
    """Un événement lu dans une fiche (dict au format du connecteur), ou None si la page n'a pas de date reconnaissable."""
    # Plusieurs <h1> possibles (SPIP en cache un tronqué « (…) » pour la synthèse vocale) : le premier entier, sinon le premier.
    h1s = [re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', x))).strip() for x in re.findall(r'(?is)<h1[^>]*>(.*?)</h1>', h)]
    # 01/12/2026 : <h1> de gabarit écartés (logo, « Agenda », « Page d'accueil », champ de recherche : Pop'Sciences, EHESS),
    # et lettrine en double retirée (« D De vive voix »).
    h1s = [re.sub(r'^([A-ZÀ-Ý]) (?=\1)', '', x) for x in h1s if x and not GENERIQUE.search(x)]
    RUBRIQUE = r'(?i)^(les |la |le )?(rencontres?|séminaires?|conférences?|événements?|colloques?|manifestations?)\b.{0,25}$'
    if len(h1s) > 1 and any(not re.search(RUBRIQUE, x) for x in h1s):
        h1s = [x for x in h1s if not re.search(RUBRIQUE, x)]   # « Les rencontres du LUHCIE » puis le vrai titre
    # 01/12/2026 (passe 3, P3-06) : premier <h1> = nom du site (Ifé, ATIEF) ; le <h1> que reprend le <title> de la page
    # (« Table ronde Marc Bloch | ife ») est le titre de l'événement et passe devant.
    tp = re.search(r'(?is)<title[^>]*>(.*?)</title>', h)
    tp = re.split(r'\s+[|–-]\s+', html.unescape(re.sub(r'<[^>]+>', '', tp.group(1))).strip())[0].strip().lower() if tp else ''
    if tp and len(h1s) > 1:
        h1s = sorted(h1s, key=lambda x: x.lower() != tp)
    entiers = [x for x in h1s if not re.search(r'\(…\)|\(\.\.\.\)|…$', x)]
    titre_h1 = (entiers or h1s or [''])[0]
    titre_long = ''
    if titre_h1.rstrip().endswith(':'):
        # Titre en deux temps (MSH Lyon Saint-Étienne : <h1> « La ville à hauteur d'enfants : » puis <h2> du sous-titre).
        h2 = re.search(r'(?is)<h2[^>]*>(.*?)</h2>', h[h.find(titre_h1[:20]) if titre_h1[:20] in h else 0:])
        h2 = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', h2.group(1)))).strip() if h2 else ''
        if 3 < len(h2) < 200: titre_long = titre_h1.rstrip() + ' ' + h2
    og = re.search(r'<meta[^>]+property="og:title"[^>]+content="([^"]*)"', h)
    titre_og = html.unescape(og.group(1)).strip() if og else ''
    titre_og = re.sub(r'\s+[-|–]\s+[^-|–]{2,60}$', '', titre_og)   # sans le nom du site
    # Titre de rubrique répété sur chaque fiche (« Les rencontres du LUHCIE ») ou titre coupé (« La ville à hauteur d'enfants : »),
    # alors que og:title porte le titre entier : og:title l'emporte.
    if titre_og and len(titre_og) > len(titre_h1) + 3 and (not titre_h1 or titre_og.lower().startswith(titre_h1.rstrip(' :').lower())
                                                       or re.search(r'(?i)^(les |la |le )?(rencontres?|séminaires?|conférences?|événements?)\b.{0,25}$', titre_h1)):
        titre_h1 = titre_og
    # 1. JSON-LD
    for x in _jsonld(h):
        debut, journee = _iso(x.get('startDate'), fuseau)
        if not debut: continue
        fin, _ = _iso(x.get('endDate'), fuseau)
        if not journee and _naif_utc(h, x.get('startDate'), debut, fuseau):
            debut = _iso(x['startDate'] + 'Z', fuseau)[0]
            if fin and x.get('endDate') and re.fullmatch(r'[\d-]+T[\d:.]+', str(x['endDate']).strip()): fin = _iso(str(x['endDate']).strip() + 'Z', fuseau)[0]
        lieu, ville = _lieu_ld(x.get('location'))
        mode = str(x.get('eventAttendanceMode') or '')
        en_ligne = True if 'OnlineEventAttendanceMode' in mode else (False if 'Offline' in mode else None)
        if str(x.get('eventStatus') or '').endswith('EventCancelled'): return None
        titre = html.unescape(str(x.get('name') or '')).strip() or titre_long or titre_h1 or titre_og
        return {'uid': url, 'titre': titre, 'debut': debut, 'fin': fin, 'journee': journee, 'url': x.get('url') if str(x.get('url') or '').startswith('http') else url,
                'lieu': lieu, 'ville_lieu': ville or _ville(lieu), 'description': '', 'en_ligne': en_ligne,
                'hybride': 'MixedEventAttendanceMode' in mode, 'intervenants': _personnes_ld(x)}
    # 2. hCalendar (Ametys et autres)
    m = re.search(r'(?is)class="dtstart"[^>]*>\s*<span[^>]*title="([^"]+)"', h) or re.search(r'(?is)class="dtstart"[^>]*(?:title|datetime)="([^"]+)"', h)
    # 02/12/2026 (P7-05) : une page qui porte plusieurs dates hCalendar est une liste d'événements (« Actualités 2026-2027 »
    # du CERCRID), pas une fiche ; elle donnait un double du premier événement sous l'adresse de la liste.
    if m and len(re.findall(r'class="dtstart"', h)) > 2: return None
    if m:
        d1, _ = _iso(m.group(1), fuseau)
        m2 = re.search(r'(?is)class="dtend"[^>]*>\s*<span[^>]*title="([^"]+)"', h) or re.search(r'(?is)class="dtend"[^>]*(?:title|datetime)="([^"]+)"', h)
        d2 = _iso(m2.group(1), fuseau)[0] if m2 else None
        if d1:
            # Ametys pose minuit heure de Paris en UTC : la date utile est celle de Paris, l'heure est dans « complement-date ».
            bloc = re.search(r'(?is)class="date-place".*?(?=<p class="content-abstract|<h[2-4]|$)', h)
            bloc_t = _texte(bloc.group(0))[:600] if bloc else ''
            h1, h2 = _heures(re.sub(r'\b20\d\d\b', '', re.split(r'(?i)lieu|universit', bloc_t)[0]))
            journee = not h1
            debut = dt.datetime.combine(d1.date(), dt.time(*(h1 or (0, 0))), fuseau)
            fin = dt.datetime.combine((d2 or d1).date(), dt.time(*(h2 or (0, 0))), fuseau) if (d2 or h2) else None
            place = re.search(r'(?is)class="content-place"[^>]*>(.*?)</div>', h)
            lieu = _texte(place.group(1)).strip(' |').replace(' | ', ', ')[:200] if place else ''
            summ = re.search(r'(?is)class="[^"]*\bsummary\b[^"]*"[^>]*>(.*?)</', h)
            titre = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', summ.group(1)))).strip() if summ else (titre_h1 or titre_og)
            # 02/12/2026 (passe 7, P7-05) : le sous-titre d'Ametys (« content-subtitle ») et le bloc « Intervenant » sont des faits
            # que la fiche ne reprenait pas : « Digital Tuesdays » (CERCRID) arrivait sans rien qui dise son sujet, alors que
            # la page dit « Rencontre avec les jeunes chercheurs en droit du numérique » et nomme l'intervenant et sa thèse.
            sous, interv, expose = ametys_complements(h)
            if sous and sous.lower() not in titre.lower(): titre = f'{titre} : {sous[0].lower() + sous[1:] if sous[:2].istitle() else sous}'
            if expose and expose.lower() not in titre.lower(): titre = f'{titre}. « {expose} »'
            return {'uid': url, 'titre': titre[:300], 'debut': debut, 'fin': fin, 'journee': journee, 'url': url,
                    'lieu': lieu, 'ville_lieu': _ville(lieu), 'description': '', 'texte': bloc_t, 'intervenants': interv}
    # 3. date écrite en français près du titre
    corps = h[h.find('<body'):] if '<body' in h else h
    texte = _texte(corps)
    if not titre_h1:
        # Fiche sans <h1> (certains gabarits SPIP) : le <title>, sans le nom du site.
        tt = re.search(r'(?is)<title>(.*?)</title>', h)
        tt = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', tt.group(1)))).strip() if tt else ''
        titre_h1 = re.sub(r'\s+[-|–]\s+[^-|–]{2,60}$', '', tt) or titre_og
    pos = texte.find(titre_h1[:40]) if titre_h1 else -1
    zone = texte[max(0, pos - 300):pos + 2500] if pos >= 0 else ''
    if pos < 0 and titre_h1:
        # Titre et date dans un <header> (Pop'Sciences, WordPress) : le même texte, en gardant l'en-tête de la fiche.
        texte_e = _texte(corps, entete=True)
        pos = texte_e.find(titre_h1[:40])
        if pos >= 0: zone = texte_e[max(0, pos - 300):pos + 2500]
    if pos < 0:
        # Titre hors du texte lu (<h1> dans le <header>, retiré, ou titre pris dans <title>) : le texte qui suit le <h1>,
        # sinon celui du <main> ou de l'<article>.
        m = re.search(r'(?is)<h1[^>]*>', corps) or re.search(r'(?is)<main\b|<article\b', corps)
        zone = _texte(corps[m.start():])[:2800] if m else ''
        pos = 0
    # Date coupée par des balises (« Jeudi | 03 | décembre | 2026 ») : les dates se lisent sur le texte sans séparateurs.
    zone_d = re.sub(r'\s*\|\s*', ' ', zone)
    p0 = min(300, pos) if pos >= 0 else 0
    # Priorité : une date annoncée par « Date : », puis une plage « du ... au ... » juste sous le titre (la date de
    # publication est souvent écrite avant la date de l'événement), puis la première date du texte.
    d1 = d2 = None
    lab = re.search(r'(?i)(?:^|\s)dates?\s*:\s*', zone_d)
    if lab: d1, d2, _ = dates_francaises(zone_d[lab.end():lab.end() + 200])
    if not d1:
        pl = D_PLAGE.search(zone_d[p0:p0 + 700])
        if pl: d1, d2, _ = dates_francaises(pl.group(0))
    if not d1: d1, d2, _ = dates_francaises(zone_d)
    if not d1 and titre_h1 and '<header' in corps:
        # Date rangée dans le <header> de l'article, retiré du texte lu (Pop'Sciences) : on relit en le gardant.
        texte_e = _texte(corps, entete=True)
        pe = texte_e.find(titre_h1[:40])
        if pe >= 0:
            zone = texte_e[max(0, pe - 300):pe + 2500]
            zone_d = re.sub(r'\s*\|\s*', ' ', zone)
            d1, d2, _ = dates_francaises(zone_d)
    if not d1: return None
    suite = zone_d[lab.end():lab.end() + 200] if lab else zone_d[zone_d.find(str(d1.year)) if str(d1.year) in zone_d else 0:][:160]
    h1, h2 = _heures(suite)
    journee = not h1
    debut = dt.datetime.combine(d1, dt.time(*(h1 or (0, 0))), fuseau)
    fin = dt.datetime.combine(d2 or d1, dt.time(*(h2 or (0, 0))), fuseau) if (d2 or h2) else None
    lm = re.search(r'(?:^|\|)\s*(?:Lieu|LIEU|Adresse|ADRESSE)\s*:?\s*\|?\s*([^|]{4,160})', zone)
    lieu = lm.group(1).strip() if lm else ''
    return {'uid': url, 'titre': titre_long or titre_h1 or titre_og, 'debut': debut, 'fin': fin, 'journee': journee, 'url': url,
            'lieu': lieu, 'ville_lieu': _ville(lieu), 'description': '', 'texte': zone[:6000]}


def prochaine_seance(texte, aujourdhui):
    """Première date à venir (dans l'année) écrite dans le texte d'une fiche, avec l'heure qui la suit : (date, h1, h2) ou None."""
    t = re.sub(r'\s*\|\s*', ' ', texte)
    borne = (dt.date.fromisoformat(aujourdhui) + dt.timedelta(days=365)).isoformat()
    cands = []
    for m in D_SEULE.finditer(t):
        d = _date(m.group(3), _mois(m.group(2)), m.group(1))
        if d and aujourdhui <= d.isoformat() <= borne and not EXCLU_AVANT.search(t[max(0, m.start() - 40):m.start()]):
            cands.append((d, m.end()))
    if not cands: return None
    d, fin = min(cands)
    h1, h2 = _heures(t[fin:fin + 60])
    return d, h1, h2


def liens(texte, base, motif):
    """Adresses de fiches dans une page HTML ou un flux RSS, dans l'ordre, sans doublon."""
    vus, out = set(), []
    # Flux RSS (<link>), plan du site (<loc>), page HTML (href), API WordPress (« "link": "..." »).
    # P5-03 (passe 5, 02/12/2026) : le plan du site du LAS (EHESS) donne ses fiches des plus anciennes aux plus récentes ;
    # les 40 premières ouvertes étaient toutes passées (0 gardée sur 40). Un plan du site avec <lastmod> est lu du plus
    # récemment modifié au plus ancien.
    locs = re.findall(r'<loc>\s*([^<\s]+)\s*</loc>', texte)
    if '<lastmod>' in texte:
        paires = [(m.group(1), (re.search(r'<lastmod>\s*([^<\s]+)', bloc) or re.match('()', '')).group(1)) for bloc in re.findall(r'(?s)<url>(.*?)</url>', texte) for m in [re.search(r'<loc>\s*([^<\s]+)\s*</loc>', bloc)] if m]
        if paires: locs = [u for u, _ in sorted(paires, key=lambda p: p[1], reverse=True)] + [u for u in locs if u not in {x for x, _ in paires}]
    bruts = (re.findall(r'<link>\s*([^<\s]+)\s*</link>', texte) + locs
             # 01/12/2026 : liens entre apostrophes aussi (href='…', IHTP, Modern Events Calendar).
             + re.findall(r'(?i)href="([^"#]+)"', texte) + re.findall(r"(?i)href='([^'#]+)'", texte) + [x.replace('\\/', '/') for x in re.findall(r'"link"\s*:\s*"([^"]+)"', texte)])
    for u in bruts:
        u = urllib.parse.urljoin(base, html.unescape(u.strip()))
        # Adresses accentuées (/events/évènement/...) encodées ; paramètre de rang « nc » (Université de Rennes) retiré.
        u = urllib.parse.quote(u, safe=":/?&=%#+,;@!$'()*~")
        u = re.sub(r'[?&]nc=[^&#]*$', '', u)
        # Liens de partage (facebook.com/sharer…?u=<fiche>) : le motif reconnaît la fiche dans le paramètre, on les écarte.
        if any(x in u for x in ('sharer', 'shareArticle', 'share?', 'intent/tweet', '?url=http', '&url=http', '&u=http', '?u=http')): continue
        if not u.startswith('http') or u in vus or not re.search(motif, u): continue
        if re.search(r'(?i)\.(pdf|jpe?g|png|docx?|ics|xml)(\?|$)|/(rss|feed)\b|[?&](page|pagination|lang)=', u): continue
        vus.add(u); out.append(u)
    return out


def ident(url):
    return 'frag-' + hashlib.sha1(url.encode('utf-8')).hexdigest()[:14]


def evenements_fiches(poli, f, fuseau, deja, cache):
    """Lit les listes de f, ouvre les fiches nouvelles, renvoie les événements au format du connecteur."""
    aujourdhui = dt.date.today().isoformat()
    candidats = []
    for liste in [f['url']] + list(f.get('listes') or []):
        # 14/12/2026 (D2, TSE) : « {aujourdhui} » dans l'adresse d'une liste : filtre « à partir d'aujourd'hui » de la source
        # (TSE trie 1 380 événements depuis 2003 ; filtrés sur la date du jour, il en reste 35, en trois pages).
        liste = liste.replace('{aujourdhui}', aujourdhui)
        texte, _ = poli.lire(liste, conditionnel=False)
        if not texte: continue
        # 14/12/2026 (D2, TSE) : « zone_debut » et « zone_fin » bornent la partie de la liste où chercher les fiches : le menu
        # de la TSE porte 120 liens de même forme que ses fiches (/fr/<titre>), lus avant les résultats et ouverts pour rien.
        if f.get('zone_debut'):
            m = re.search(f['zone_debut'], texte)
            texte = texte[m.end():] if m else ''
        if f.get('zone_fin'):
            m = re.search(f['zone_fin'], texte)
            if m: texte = texte[:m.start()]
        for u in liens(texte, liste, f.get('motif') or re.escape(urllib.parse.urlsplit(liste).netloc)):
            if u not in candidats and u != liste and u not in (f.get('listes') or []) and u != f['url']: candidats.append(u)
    out = []
    # 01/12/2026 (passe 3, P3-06) : « max » borne les fiches OUVERTES, et non plus les liens de la liste. Avant, une liste
    # plus longue que « max » (IRM Bordeaux : 41 liens, 30 lus) ne lisait jamais sa fin, où sont souvent les annonces
    # nouvelles ; les fiches déjà en base ou passées (cache) sont sautées sans compter, la suite est lue le jour suivant.
    ouvertes = 0
    for u in candidats:
        i = ident(u)
        if i in deja or (cache.get(u) or '9999') < aujourdhui: continue
        if ouvertes >= int(f.get('max', 60)): break
        ouvertes += 1
        try:
            h, _ = poli.lire(u, conditionnel=False)
        except Exception:
            continue
        if not h: continue
        e = None if page_pas_un_evenement(h) else lire_fiche(h, u, fuseau)
        # D8 (22/12/2026) : texte de la page pour les faits pratiques (horaire, inscription, prix), jamais écrit en base.
        if e: e['texte_page'] = texte_page(h)
        # Attribut HTML resté collé au titre (« … " onclick="window.open(…) », IEA de Paris).
        if e: e['titre'] = re.sub(r'"\s*[\w-]+\s*=\s*["\'].*$', '', e['titre']).strip()
        if e and (NON_EVENEMENT.search(e['titre']) or len(e['titre']) < 6): e = None
        # « ecarter » : titres propres à une source qui ne sont pas des rencontres savantes (formations aux outils, vœux, visites).
        if e and f.get('ecarter') and re.search(f['ecarter'], e['titre'], re.I): e = None
        if e and not re.search(r'\w{3}', e.get('lieu') or ''): e['lieu'] = ''   # « (x) », « - » : pas un lieu
        if not e or not e['titre']:
            cache[u] = '0000-00-00'   # pas une fiche d'événement : n'est plus rouverte
            continue
        fin = (e.get('fin') or e['debut']).date().isoformat()
        texte = e.pop('texte', '') or ''
        # 01/12/2026 (robot des laboratoires, option « seances ») : une fiche de cycle de séminaires porte toutes ses séances,
        # la première est souvent passée (CRESPPA) : on garde la prochaine séance écrite dans la fiche.
        if f.get('seances') and fin < aujourdhui and re.search(r'(?i)s[ée]minaire|cycle|s[ée]ances?|programme|rencontres|atelier|journ[ée]es', e['titre'] + ' ' + texte[:400]):
            prochaine = prochaine_seance(texte, aujourdhui)
            if prochaine:
                d, h1, h2 = prochaine
                e['debut'] = dt.datetime.combine(d, dt.time(*(h1 or (0, 0))), fuseau)
                e['fin'] = dt.datetime.combine(d, dt.time(*h2), fuseau) if h2 else None
                e['journee'] = not h1
                fin = d.isoformat()
        if APPEL.search(e['titre']):
            e['type'] = 'appel'
            lm = LIMITE.search(texte)
            if lm:
                d = _date(lm.group(3), _mois(lm.group(2)), lm.group(1))
                if d: e['date_limite'] = d.isoformat(); fin = max(fin, e['date_limite'])
        if re.search(r'(?i)soutenance|soutien[t]? sa thèse|soutiendra sa thèse|\bHDR\b', e['titre']): e['type'] = 'soutenance'
        if re.search(r'(?i)\b(à confirmer|à venir|à préciser|non communiqué)\b', e.get('lieu') or ''): e['lieu'] = ''
        cache[u] = fin
        e['ident'] = i
        e['description'] = ''
        out.append(e)
    return out

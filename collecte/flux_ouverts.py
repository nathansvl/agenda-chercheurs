"""Lecteurs des agendas publiés en RSS, Atom ou JSON ouvert, pour collecte/ical_europe.py, sans IA.
Chaque lecteur renvoie des dicts au format commun du connecteur :
  {uid, titre, debut, fin, journee, description, url, lieu, ville_lieu, pays_lieu, cat, prix, gratuit, experience}
et, s'il les connaît, des champs facultatifs : intervenants, en_ligne, type, date_limite, langue, ident (identifiant stable,
pour sauter une annonce déjà connue avant de l'ouvrir), citation (référence à garder dans texte_source).
Formats (clé « format » de collecte/ical_europe.json) :
  rss      : RSS 2.0 ou Atom portant la date de l'événement (eventDate, schema:startDate, ev:startdate),
             ou la date de publication si le flux la donne pour date de l'événement (« date_de »: "pubDate", agenda UZH) ;
             « titres_jsonld » : page HTML dont le JSON-LD schema.org Event donne les titres complets (Innsbruck tronque) ;
  ethz     : API publique de l'agenda ETH Zürich (idapps.ethz.ch/pcm-pub-services/v2/entries) ;
  memento  : API de Memento EPFL (memento.epfl.ch/api/v1/events/) ;
  wp-events: type de contenu WordPress « events » avec meta event_start_date (Université du Luxembourg) ;
  infoclio : pages de l'agenda infoclio.ch (une iCal par événement) et son flux RSS (description, organisateur) ;
  arthist  : flux Atom d'ArtHist.net puis chaque annonce CONF, CFP ou ANN (date, lieu, organisateur).
Toutes les requêtes passent par Poli (robots.txt, une requête par seconde au plus, Crawl-delay respecté : 10 s pour ArtHist).
"""
import datetime as dt, html, json, re, time, urllib.parse
import xml.etree.ElementTree as ET
from zoneinfo import ZoneInfo
from poli import nettoyer
from pays_europe import code_pays

NS = {'atom': 'http://www.w3.org/2005/Atom', 'content': 'http://purl.org/rss/1.0/modules/content/',
      'schema': 'https://schema.org/', 'dc': 'http://purl.org/dc/elements/1.1/', 'ev': 'http://purl.org/rss/1.0/modules/event/'}
TIMIDE = '\xad'   # césure conditionnelle (Innsbruck en met dans tous les mots)


def propre(s):
    return re.sub(r'\s+', ' ', html.unescape((s or '').replace(TIMIDE, ''))).strip()


def texte_html(s):
    return nettoyer((s or '').replace(TIMIDE, ''))


def _enfant(el, *noms):
    """Premier enfant non vide parmi des noms « prefixe:nom » ou « nom » (sans espace de noms)."""
    for n in noms:
        if ':' in n:
            p, l = n.split(':', 1)
            x = el.find(f'{{{NS[p]}}}{l}')
        else:
            x = el.find(n)
        if x is not None and (x.text or '').strip(): return x.text.strip()
    return ''


def _date_rss(v, fuseau):
    """RFC 822 (« Mon, 30 Nov 2026 16:45:00 +0100 ») ou ISO 8601 (« 2026-12-17T16:00:00Z »)."""
    v = (v or '').strip()
    if not v: return None
    try:
        from email.utils import parsedate_to_datetime
        d = parsedate_to_datetime(v)
    except Exception:
        try: d = dt.datetime.fromisoformat(v.replace('Z', '+00:00'))
        except Exception: return None
    if d.tzinfo is None: d = d.replace(tzinfo=fuseau)
    return d.astimezone(fuseau)


MOIS_DE = {'jänner': 1, 'januar': 1, 'februar': 2, 'märz': 3, 'april': 4, 'mai': 5, 'juni': 6, 'juli': 7, 'august': 8,
           'september': 9, 'oktober': 10, 'november': 11, 'dezember': 12}


def _titres_jsonld(poli, url):
    """{url de l'événement: nom complet} lus dans le JSON-LD schema.org d'une page."""
    h, _ = poli.lire(url, conditionnel=False)
    out = {}
    for m in re.finditer(r'<script type="application/ld\+json">(.*?)</script>', h or '', re.S):
        try: j = json.loads(m.group(1))
        except Exception: continue
        for x in j if isinstance(j, list) else [j]:
            if isinstance(x, dict) and x.get('@type') == 'Event' and x.get('url') and x.get('name'):
                out[x['url']] = propre(x['name'])
    return out


def evenements_rss(poli, f, fuseau):
    texte, _ = poli.lire(f['url'], conditionnel=False)
    if not texte: return []
    racine = ET.fromstring(texte.encode('utf-8'))
    atom = racine.tag == f'{{{NS["atom"]}}}feed'
    items = racine.findall('atom:entry', NS) if atom else racine.findall('./channel/item')
    complets = _titres_jsonld(poli, f['titres_jsonld']) if f.get('titres_jsonld') else {}
    out = []
    for it in items:
        if atom:
            titre = _enfant(it, 'atom:title')
            l = it.find('atom:link[@rel="alternate"]', NS)
            lien = l.get('href') if l is not None else ''
            desc = _enfant(it, 'atom:content', 'atom:summary')
            uid = _enfant(it, 'atom:id') or lien
        else:
            titre, lien = _enfant(it, 'title'), _enfant(it, 'link')
            desc = _enfant(it, 'content:encoded', 'description')
            uid = _enfant(it, 'guid') or lien
        debut = _date_rss(_enfant(it, 'eventDate', 'schema:startDate', 'ev:startdate'), fuseau)
        limite = None
        fin = _date_rss(_enfant(it, 'eventEndDate', 'schema:endDate', 'ev:enddate'), fuseau)
        if not debut and f.get('date_de') == 'pubDate':
            debut = _date_rss(_enfant(it, 'pubDate', 'atom:published'), fuseau)
        if not debut and f.get('date_de') == 'texte':
            # 01/12/2026 (passe 3, P3-06) : carnets Hypothèses (Animots, RUCHE...) dont le flux ne date que la publication.
            # On garde un billet seulement si son titre annonce une rencontre (« garder ») et qu'une date d'événement est
            # écrite en français dans le titre ou le début du texte, postérieure à la publication ; rien n'est deviné.
            import agendas_france as AF, unicodedata
            titre = unicodedata.normalize('NFC', titre or '')
            if f.get('garder') and not re.search(f['garder'], titre or '', re.I): continue
            pub = _date_rss(_enfant(it, 'pubDate', 'atom:published'), fuseau)
            brut = propre(titre) + ' | ' + texte_html(desc or '')[:800]
            if f.get('ecarter') and re.search(f['ecarter'], titre or '', re.I): continue
            limite = None
            if AF.APPEL.search(brut[:200]) or re.search(r'(?i)\ba[aà]c\b|\bcfp\b|\bappels? (?:à|a) ', titre or ''):
                lm = AF.LIMITE.search(brut)
                # appel sans date limite écrite : gardé seulement par la date de la rencontre annoncée, s'il y en a une
                limite = AF._date(lm.group(3), AF._mois(lm.group(2)), lm.group(1)) if lm else None
            d1, d2, _ = AF.dates_francaises(brut)
            if d1 and (not pub or d1 >= pub.date()):
                debut = dt.datetime.combine(d1, dt.time(0, 0), fuseau)
                fin = dt.datetime.combine(d2, dt.time(23, 59), fuseau) if d2 else None
            if limite:
                appel_limite = limite.isoformat()
                if not debut: debut = dt.datetime.combine(limite, dt.time(0, 0), fuseau)
        if not debut or not titre: continue
        titre = propre(titre)
        if titre.endswith('...') and complets.get(lien): titre = complets[lien]
        e = {'uid': uid, 'titre': titre, 'debut': debut, 'fin': fin, 'journee': False, 'url': lien,
             'lieu': propre(_enfant(it, 'schema:location')), 'cat': [], 'description': ''}
        if f.get('date_de') == 'texte':
            e['journee'] = True
            if limite: e['type'], e['date_limite'] = 'appel', appel_limite
        cats = [propre(c.text) for c in it.findall('category') if c.text] + [propre(_enfant(it, 'schema:eventType'))]
        e['cat'] = [x.strip() for c in cats for x in c.split(',') if x.strip()]
        if '<p' in (desc or '') and '<strong>' in desc and 'kalender.univie' in f['url']:
            # Universität Wien : 1er paragraphe = lieu (en gras, puis adresse), 2e = date et heures, puis la description
            ps = re.findall(r'<p[^>]*>(.*?)</p>', desc, re.S)
            if ps:
                e['lieu'] = ', '.join(x for x in (propre(s) for s in re.split(r'<br\s*/?>', re.sub(r'</?strong>', '', ps[0]))) if x)
            if len(ps) > 1:
                quand = propre(re.sub(r'<[^>]+>', ' ', ps[1]))
                h = re.findall(r'(\d{1,2}):(\d{2})', quand)
                jours = re.findall(r'(\d{1,2})\. (\w+) (\d{4})', quand)
                if len(jours) >= 2 and jours[-1][1].lower() in MOIS_DE:
                    j, m, a = jours[-1]
                    e['fin'] = dt.datetime(int(a), MOIS_DE[m.lower()], int(j), 23, 59, tzinfo=fuseau)
                elif len(h) >= 2:
                    e['fin'] = debut.replace(hour=int(h[-1][0]), minute=int(h[-1][1]))
            desc = '\n'.join(ps[2:])
        desc = texte_html(re.sub(r'</p>\s*\S\s*$', '</p>', desc or ''))
        if f.get('date_de') == 'pubDate' and '; Ort: ' in ('; ' + desc):
            # agenda UZH : « Intervenant (institution); Ort: bâtiment, adresse; Raum: salle »
            morceaux = [m.strip() for m in desc.split(';')]
            avant = [m for m in morceaux if not re.match(r'(Ort|Raum|Location|Room):', m)]
            lieu = [re.sub(r'^(Ort|Raum|Location|Room):\s*', '', m) for m in morceaux if re.match(r'(Ort|Raum|Location|Room):', m)]
            e['intervenants'] = ' ; '.join(avant)
            e['lieu'] = ', '.join(reversed(lieu)) if len(lieu) == 2 else ', '.join(lieu)
            desc = ''
        if f.get('lieu_colle') and e['lieu']:
            # Innsbruck colle les lignes de l'adresse (« Campus InnrainÁgnes-Heller-HausKleiner Hörsaal ») : on les sépare
            e['lieu'] = re.sub(r'(?<=[a-zäöüß)])(?=[A-ZÄÖÜÁÉ][a-zäöüáé])', ', ', e['lieu'])
            e['lieu'] = re.sub(r'(?<=\))(?=\w)|(?<=[a-z])(?=\d{4} )', ', ', e['lieu'])
        e['ville_lieu'] = ville_postale(e['lieu'])
        e['description'] = desc
        out.append(e)
    return out


def ville_postale(lieu):
    """Dernière « 8001 Zürich » ou « 6020 Innsbruck » d'une adresse suisse ou autrichienne, sinon ''."""
    m = re.findall(r'\b\d{4}\s+([A-ZÄÖÜ][a-zäöüéèàß-]+(?:\s(?:am|an|bei|im)\s[A-ZÄÖÜ][a-zäöüß]+)?)', lieu or '')
    return m[-1] if m else ''


# ---------- ETH Zürich ----------

TYPES_ETH_ECARTES = {'Guided tour', 'Information meeting', 'Social event', 'Sports event', 'Farewell event', 'Celebration',
                     'Deadline', 'Vernissage', 'Course', 'Training', 'Excursion', 'Concert', 'Party', 'Fair'}
PUBLICS_ETH = {None, 'Public', 'Doctoral students', 'Researchers', 'Scientists', 'Specialists'}
LANGUES_ETH = {'German': 'de', 'English': 'en', 'French': 'fr', 'Italian': 'it'}


def _lien_eth(titre, ident):
    slug = re.sub(r'[^a-z0-9]+', '-', titre.lower()).strip('-')[:60].strip('-') or 'event'
    return f'https://ethz.ch/en/news-and-events/events/details.{slug}.{ident}.html'


def evenements_ethz(poli, f, fuseau):
    j, _ = poli.lire_json(f['url'], conditionnel=False)
    out = []
    maintenant = dt.datetime.now(fuseau)
    for e in (j or {}).get('entry-array', []):
        c = e.get('classification', {}) or {}
        if e.get('status-code') not in (2, None) or c.get('entry-type-desc') in TYPES_ETH_ECARTES: continue
        if c.get('target-group-desc') not in PUBLICS_ETH: continue
        org = json.dumps(e.get('organizers') or {}, ensure_ascii=False)
        if re.search(r'Sprachenzentrum|Language Center|Language Centre', org): continue   # cours et tandems de langues
        co = e.get('content', {}) or {}
        titre = propre(co.get('title'))
        quand = (e.get('date-time-indication') or {})
        creneaux = []
        for d in quand.get('date-with-times-array') or []:
            try:
                deb = dt.datetime.strptime(d['date'] + ' ' + (d.get('time-from') or '00:00'), '%Y-%m-%d %H:%M').replace(tzinfo=fuseau)
                fin = dt.datetime.strptime(d['date'] + ' ' + d['time-to'], '%Y-%m-%d %H:%M').replace(tzinfo=fuseau) if d.get('time-to') else None
                creneaux.append((deb, fin, not d.get('time-from')))
            except Exception: pass
        if not creneaux and quand.get('opening-hours'):
            o = quand['opening-hours']
            try:
                creneaux.append((dt.datetime.strptime(o['date-from'], '%Y-%m-%d').replace(tzinfo=fuseau),
                                 dt.datetime.strptime(o['date-to'], '%Y-%m-%d').replace(tzinfo=fuseau), True))
            except Exception: pass
        avenir = [x for x in creneaux if (x[1] or x[0]) >= maintenant - dt.timedelta(hours=2)]
        if not titre or not avenir: continue
        deb, fin, journee = avenir[0]   # séance la plus proche d'une série
        if len(creneaux) > 1 and all(x[0].date() == y[0].date() - dt.timedelta(days=1) for x, y in zip(creneaux, creneaux[1:])):
            deb, fin = creneaux[0][0], creneaux[-1][1] or creneaux[-1][0]   # plusieurs jours de suite : un seul événement
        loc = e.get('location') or {}
        i, a = loc.get('internal') or {}, loc.get('address') or {}
        salle = ' '.join(x for x in [i.get('building'), i.get('floor'), i.get('room')] if x)
        lieu = ', '.join(x for x in [a.get('1st-line'), a.get('2nd-line'), a.get('3rd-line')] if x) or \
            ', '.join(x for x in ['ETH Zürich ' + salle if salle else '', i.get('addition'), i.get('area-desc')] if x)
        orateurs = []
        for p in e.get('function-owner-array') or []:
            if p.get('function-desc') in ('Speaker', 'Referent', 'Referentin', 'Doctoral candidate', 'Moderator', 'Moderation', None):
                nom = ' '.join(x for x in [p.get('title-desc'), p.get('first-name'), p.get('last-name')] if x)
                orateurs.append(nom + (f" ({p['institution-name']})" if p.get('institution-name') else ''))
        typ = c.get('entry-type-desc') or ''
        out.append({'uid': str(e.get('id')), 'titre': titre, 'debut': deb, 'fin': fin, 'journee': journee,
                    'description': co.get('description') or '', 'url': _lien_eth(titre, e.get('id')), 'lieu': lieu,
                    'ville_lieu': ville_postale(lieu) or 'Zürich',
                    'pays_lieu': a.get('country-desc') or '', 'cat': [x for x in [typ, c.get('series-name')] if x],
                    'intervenants': ', '.join(orateurs), 'langue': LANGUES_ETH.get(c.get('entry-lang-desc')),
                    'type': 'soutenance' if typ == 'Doctoral examination' else None,
                    'en_ligne': typ == 'Webinar'})
    return out


# ---------- Memento EPFL ----------

CATEGORIES_EPFL_ECARTEES = {'FORM', 'YOUTHSCIENCE', 'DEADLINE', 'PROP', 'MANIF', 'SPORT', 'CAMPUS'}


def orateur_memento(s):
    """Champ libre « speaker » : parfois une biographie entière. On garde la première ligne, coupée avant la biographie."""
    premiere = re.split(r'<br\s*/?>|</p>|\n', s or '')[0]
    t = propre(re.sub(r'<[^>]+>', ' ', premiere))
    return re.split(r'(?<=[a-z)])\.\s|\s(?:joined|is an?|is the|has been|received)\s', t)[0][:200]


def evenements_memento(poli, f, fuseau):
    out, url = [], f['url']
    for _ in range(10):
        j, _ = poli.lire_json(url, conditionnel=False)
        if not j: break
        for e in j.get('results') or []:
            cat = e.get('category') or {}
            if e.get('is_internal') == 'True' or e.get('canceled') == 'True' or cat.get('code') in CATEGORIES_EPFL_ECARTEES: continue
            try:
                deb = dt.datetime.strptime(e['start_date'] + ' ' + (e.get('start_time') or '00:00:00'), '%Y-%m-%d %H:%M:%S').replace(tzinfo=fuseau)
                fin_j = e.get('end_date') or e['start_date']
                fin = dt.datetime.strptime(fin_j + ' ' + (e.get('end_time') or '23:59:00'), '%Y-%m-%d %H:%M:%S').replace(tzinfo=fuseau)
            except Exception:
                continue
            en_ligne = bool(e.get('url_online_room')) and not e.get('place_and_room')
            out.append({'uid': str(e.get('id')), 'titre': propre(e.get('title')), 'debut': deb, 'fin': fin,
                        'journee': not e.get('start_time'), 'description': e.get('description') or '',
                        'url': e.get('event_url') or '', 'lieu': 'EPFL, ' + e['place_and_room'] if e.get('place_and_room') else '',
                        'ville_lieu': 'Lausanne', 'cat': [x for x in [cat.get('en_label'), e.get('keywords')] if x],
                        'intervenants': orateur_memento(e.get('speaker')),
                        'type': 'soutenance' if cat.get('code') == 'SOUTE' else None, 'en_ligne': en_ligne,
                        'experience': 'hybrid' if e.get('url_online_room') and e.get('place_and_room') else '',
                        'gratuit': True if (e.get('registration') or {}).get('en_label') == 'Free' else None})
        url = j.get('next')
        if not url: break
    return out


# ---------- WordPress, type de contenu « events » (Université du Luxembourg) ----------

# slugs des types « conférences », « cours publics et séminaires », « soutenances », en anglais, français et allemand
TYPES_WP_RECHERCHE = {'conferences', 'lectures-and-seminars', 'doctoral-defences', 'conferences-et-seminaires', 'soutenances-de-these',
                      'vorlesungen-und-seminare', 'vortraege', 'verteidigung-von-doktorarbeiten'}
SOUTENANCES_WP = {'doctoral-defences', 'soutenances-de-these', 'verteidigung-von-doktorarbeiten'}
VIRTUEL_WP, PRESENTIEL_WP = {'virtual-event', 'evenement-virtuel', 'virtuelle-veranstaltungen'}, {'in-person-event', 'evenement-en-personne', 'praesenzveranstaltungen'}
GRATUIT_WP = {'free-of-charge', 'gratuit', 'kostenfrei'}


def _cle_nom(nom):
    import unicodedata
    t = unicodedata.normalize('NFKD', html.unescape(nom or '')).encode('ascii', 'ignore').decode().lower()
    t = re.sub(r'\b(?:dr|prof|mr|mrs|ms|mme|m|univ)\b\.?', ' ', t)
    return re.sub(r'[^a-z]+', '', t)


def evenements_wp(poli, f, fuseau):
    base = f['url'].split('?')[0]
    racine = base.rsplit('/wp/v2/', 1)[0]
    types, _ = poli.lire_json(racine + '/wp/v2/events-type?per_page=100&_fields=id,slug,name', conditionnel=False)
    types = {t['id']: t for t in types or []}
    sujets, _ = poli.lire_json(racine + '/wp/v2/events-topic?per_page=100&_fields=id,name', conditionnel=False)
    sujets = {t['id']: t['name'] for t in sujets or []}
    out, limite = [], (dt.date.today() - dt.timedelta(days=540)).isoformat()
    champs = '_fields=id,date,link,title,content,meta,parent,events-type,events-topic'
    for page in range(1, 16):
        try:
            j, _ = poli.lire_json(f'{base}?per_page=100&orderby=date&order=desc&page={page}&{champs}', conditionnel=False)
        except Exception:
            if page == 1: raise
            break   # WordPress répond 400 au-delà de la dernière page
        if not j: break
        for e in j:
            m = e.get('meta') or {}
            ty = [types[t] for t in e.get('events-type') or [] if t in types]
            slugs = {t['slug'] for t in ty}
            if e.get('parent'): continue   # sous-page d'un événement (programme, informations pratiques, FAQ)
            # on ne garde que ce que la source classe elle-même en conférence, cours public et séminaire, ou soutenance
            if not slugs & TYPES_WP_RECHERCHE: continue
            try:
                deb = dt.datetime.strptime(m['event_start_date'], '%Y-%m-%d %H:%M:%S').replace(tzinfo=fuseau)
                fin = dt.datetime.strptime(m['event_end_date'], '%Y-%m-%d %H:%M:%S').replace(tzinfo=fuseau) if m.get('event_end_date') else None
            except Exception:
                continue
            en_ligne = bool(m.get('event_is_online')) or (bool(slugs & VIRTUEL_WP) and not slugs & PRESENTIEL_WP)
            out.append({'uid': str(e['id']), 'titre': propre(e['title']['rendered']), 'debut': deb, 'fin': fin, 'journee': False,
                        # paragraphes seulement : le haut de la page porte des menus d'onglets (« Overview Programme… »),
                        # sans les fiches pratiques « Speaker … Location … » répétées en tête
                        'description': '\n'.join(p for p in re.findall(r'<p[^>]*>(.*?)</p>', (e.get('content') or {}).get('rendered') or '', re.S)
                                                 if not re.match(r'\s*(?:<[^>]+>\s*)*(?:Speakers?|Location|Conférenci\w+|Lieu|Referent\w*|Ort|'
                                                                 r'Supervisor|Event website|Date|Time|Heure)\b', p)),
                        'url': e.get('link') or '',
                        'lieu': ', '.join(x for x in [m.get('event_location'), m.get('event_street'),
                                                      ' '.join(x for x in [m.get('event_zip_code'), m.get('event_city')] if x)] if x),
                        'ville_lieu': m.get('event_city') or '', 'pays_lieu': m.get('event_country') or '',
                        'cat': [t['name'] for t in ty if t['slug'] in TYPES_WP_RECHERCHE]
                               + [sujets[t] for t in e.get('events-topic') or [] if t in sujets],
                        'intervenants': propre(m.get('event_speaker_name')), 'en_ligne': en_ligne,
                        # même événement publié en anglais, français et allemand : même début et même intervenant
                        'doublon': f"{m['event_start_date']}|{_cle_nom(m.get('event_speaker_name'))}" if _cle_nom(m.get('event_speaker_name')) else '',
                        'type': 'soutenance' if slugs & SOUTENANCES_WP else None,
                        'experience': 'hybrid' if slugs & VIRTUEL_WP and slugs & PRESENTIEL_WP else '',
                        'gratuit': True if slugs & GRATUIT_WP else None})
        if not j or max(e.get('date', '') for e in j) < limite: break   # pages suivantes : annonces publiées il y a plus de 18 mois
    return out


# ---------- infoclio.ch ----------

def evenements_infoclio(poli, f, fuseau, lire_ics):
    """f['url'] : page de l'agenda (…/fr/calendar) ; f['rss'] : flux RSS des événements (descriptions)."""
    descriptions = {}
    if f.get('rss'):
        t, _ = poli.lire(f['rss'], conditionnel=False)
        for it in re.findall(r'<item>(.*?)</item>', t or '', re.S):
            lien = re.search(r'<link>([^<]+)</link>', it)
            d = re.search(r'<description>(.*?)</description>', it, re.S)
            if not (lien and d): continue
            d = html.unescape(d.group(1))
            court = re.search(r'field--name-field-event-short-description[^>]*>(.*?)</div>', d, re.S)
            orga = re.search(r'field--name-field-event-organizer.*?field__item">(.*?)</div>', d, re.S)
            cout = re.search(r'field--name-field-event-cost[^>]*>(.*?)</div>', d, re.S)
            langue = re.findall(r'field--name-field-event-language.*?</div>\s*</div>', d, re.S)
            slug = urllib.parse.unquote(lien.group(1)).rstrip('/').rsplit('/', 1)[-1]
            descriptions[slug] = {'description': texte_html(court.group(1)) if court else '',
                                  'organisateur': propre(re.sub(r'<[^>]+>', ' ', orga.group(1))) if orga else '',
                                  'prix': propre(re.sub(r'<[^>]+>', ' ', cout.group(1))) if cout else '',
                                  'langues': re.findall(r'field__item">([A-Za-z]+)<', langue[0]) if langue else []}
    ids = []
    for page in range(0, 6):
        h, _ = poli.lire(f['url'] + (f'?page={page}' if page else ''), conditionnel=False)
        nouveaux = [x for x in dict.fromkeys(re.findall(r'href="(/[a-z]{2}/event-ics/\d+)"', h or '')) if x not in ids]
        if not nouveaux: break
        ids += nouveaux
    site = '{0.scheme}://{0.netloc}'.format(urllib.parse.urlsplit(f['url']))
    out = []
    for chemin in ids:
        t, _ = poli.lire(site + chemin, conditionnel=False)
        if not t or 'BEGIN:VCALENDAR' not in t[:200]: continue
        for e in lire_ics(t):
            slug = urllib.parse.unquote(e.get('url') or '').rstrip('/').rsplit('/', 1)[-1]
            d = descriptions.get(slug, {})
            e['uid'] = chemin.rsplit('/', 1)[-1]
            e['description'] = d.get('description', '')
            if d.get('prix'): e['prix'] = d['prix']
            if d.get('organisateur'): e['cat'] = e.get('cat', []); e['organisateur'] = d['organisateur']
            if d.get('langues'): e['langue'] = {'German': 'de', 'French': 'fr', 'Italian': 'it', 'English': 'en'}.get(d['langues'][0])
            lieu = ', '.join(x.strip() for x in (e.get('lieu') or '').split(',') if x.strip())   # « Salle,Genève » ou « , »
            e['lieu'] = lieu
            m = re.match(r'(.*?),\s*([^,]+)$', lieu)
            if m and not re.search(r'\d', m.group(2)): e['ville_lieu'] = m.group(2).strip()   # pas une salle (« E712 »)
            out.append(e)
    return out


# ---------- ArtHist.net ----------

# Villes fréquentes des annonces d'histoire de l'art, quand l'annonce ne nomme pas le pays (code ISO).
VILLES_PAYS = {v: c for c, vs in {
    'IT': ['florence', 'firenze', 'venice', 'venezia', 'rome', 'roma', 'milan', 'milano', 'naples', 'napoli', 'bologna', 'turin',
           'torino', 'padua', 'padova', 'pisa', 'siena', 'macerata', 'genoa', 'genova', 'verona', 'urbino', 'palermo', 'perugia'],
    'FR': ['paris', 'lyon', 'marseille', 'toulouse', 'bordeaux', 'lille', 'strasbourg', 'rennes', 'nantes', 'dijon', 'tours', 'éveux'],
    'DE': ['berlin', 'munich', 'münchen', 'hamburg', 'cologne', 'köln', 'frankfurt', 'frankfurt am main', 'leipzig', 'dresden',
           'bonn', 'heidelberg', 'aachen', 'oldenburg', 'göttingen', 'marburg', 'weimar', 'stuttgart', 'düsseldorf', 'kassel', 'bamberg'],
    'AT': ['vienna', 'wien', 'graz', 'salzburg', 'innsbruck', 'linz'], 'CH': ['zurich', 'zürich', 'basel', 'bern', 'geneva', 'genève',
           'lausanne', 'fribourg', 'lugano', 'mendrisio'],
    'GB': ['london', 'oxford', 'cambridge', 'edinburgh', 'glasgow', 'manchester', 'york'], 'NL': ['amsterdam', 'leiden', 'utrecht',
           'the hague', 'den haag', 'rotterdam'], 'BE': ['brussels', 'bruxelles', 'ghent', 'gent', 'antwerp', 'leuven', 'liège'],
    'ES': ['madrid', 'barcelona', 'seville', 'sevilla', 'valencia', 'granada', 'salamanca'], 'PT': ['lisbon', 'lisboa', 'porto'],
    'PL': ['warsaw', 'warszawa', 'krakow', 'kraków', 'wrocław', 'poznań'], 'CZ': ['prague', 'praha', 'brno'],
    'HU': ['budapest'], 'DK': ['copenhagen'], 'SE': ['stockholm', 'uppsala', 'lund'], 'NO': ['oslo'], 'FI': ['helsinki'],
    'US': ['new york', 'washington', 'los angeles', 'chicago', 'boston', 'philadelphia', 'princeton', 'new haven'],
}.items() for v in vs}

MOIS_EN = {m: i + 1 for i, m in enumerate(['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'])}


def _dates_info(info):
    """« …, 03.–04.12.2026 », « 30.11.–02.12.2026 », « 28.11.2026–02.01.2027 », « 03.12.2026 » vers (début, fin)."""
    m = re.search(r'(\d{1,2})\.(?:(\d{1,2})\.(\d{4})?)?\s*[–-]\s*(\d{1,2})\.(\d{1,2})\.(\d{4})\s*$', info)
    if m:
        j1, m1, a1, j2, m2, a2 = m.groups()
        return dt.date(int(a1 or a2), int(m1 or m2), int(j1)), dt.date(int(a2), int(m2), int(j2)), info[:m.start()]
    m = re.search(r'(\d{1,2})\.(\d{1,2})\.(\d{4})\s*$', info)
    if m:
        d = dt.date(int(m[3]), int(m[2]), int(m[1]))
        return d, d, info[:m.start()]
    return None, None, info


def _date_limite(texte):
    m = re.search(r'(?i)(?:deadline|einsendeschluss|bewerbungsschluss|date limite|scadenza|abstracts? (?:are )?due)[^.\n]{0,60}?'
                  r'(?:(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4})|(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})|'
                  r'([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4}))', texte)
    if not m: return None
    try:
        if m[1]: return dt.date(int(m[3]), int(m[2]), int(m[1]))
        if m[4] and m[5].lower() in MOIS_EN: return dt.date(int(m[6]), MOIS_EN[m[5].lower()], int(m[4]))
        if m[7] and m[7].lower() in MOIS_EN: return dt.date(int(m[9]), MOIS_EN[m[7].lower()], int(m[8]))
    except ValueError:
        return None
    return None


def evenements_arthist(poli, f, fuseau, deja):
    """Flux Atom (20 dernières annonces, toutes rubriques), puis la page de chaque CONF, CFP ou ANN pas encore connue."""
    t, _ = poli.lire(f['url'], conditionnel=False)
    out = []
    for m in re.finditer(r'<entry>.*?<title type="html"><!\[CDATA\[([A-Z-]+):\s*(.*?)\]\]></title>.*?'
                         r'href="(https://arthist\.net/archive/(\d+))"', t or '', re.S):
        rubrique, titre, lien, num = m.groups()
        if rubrique not in ('CONF', 'CFP', 'ANN') or f'arthist-{num}' in deja: continue
        h, _ = poli.lire(lien, conditionnel=False)
        if not h: continue
        info = re.search(r'<p id="info">(.*?)</p>', h, re.S)
        info = propre(re.sub(r'<[^>]+>', ' ', info.group(1))) if info else ''
        titre_page = re.search(r'<div class="message-meta">.*?<h2>(.*?)</h2>', h, re.S)
        titre = propre(re.sub(r'<[^>]+>', '', titre_page.group(1))) if titre_page else propre(titre)
        auteur = re.search(r'<span class="contributor">(.*?)</span>', h, re.S)
        publie = re.search(r'<span class="meta-date">([\d.]+)</span>', h)
        corps = re.search(r'<div id="body">(.*?)<p id="citation">', h, re.S) or re.search(r'<div id="body">(.*?)</div>', h, re.S)
        corps = texte_html(corps.group(1)) if corps else ''
        citation = re.search(r'<p id="citation">(.*?)</p>', h, re.S)
        # « Lieu, ville, pays, 24.–26.02.2027 Eingabeschluss : 15.12.2026 » : la date limite vient après le mot-clé
        coupe = re.split(r'(?i)\s*(?:Eingabeschluss|Anmeldeschluss|Bewerbungsschluss|Deadline(?:/Anmeldeschluss)?)\s*:\s*', info, maxsplit=1)
        deb, fin, reste = _dates_info(coupe[0])
        limite = None
        if rubrique == 'CFP':
            if len(coupe) > 1:
                d = _dates_info(coupe[1])[0]
                limite = d
            limite = limite or _date_limite(corps)
            if deb and fin and (fin - deb).days > 60: deb = fin = None   # période de dépôt d'une revue, pas un colloque
        if not deb and not limite: continue
        lieu = re.sub(r'[,\s]+$', '', reste).strip()
        ville = re.search(r'\(([^()]+?),\s*(?:\d|[A-Z][a-z]{2} )[^()]*\)\s*$', titre)   # « (Florence/online, 3-4 Dec 26) »
        ville = ville.group(1).split('/')[0].strip() if ville else ''
        en_ligne = bool(re.search(r'(?i)^(online|digital|virtual)', ville)) or (bool(re.search(r'(?i)\bonline\b', lieu)) and not ville)
        pays = ''
        for morceau in reversed([m.strip() for m in lieu.split(',')]):
            if code_pays(morceau) != '??': pays = morceau; break
        if not pays and ville: pays = VILLES_PAYS.get(ville.lower(), '')
        out.append({'uid': num, 'ident': f'arthist-{num}', 'titre': titre,
                    'debut': dt.datetime.combine(deb or limite, dt.time(), fuseau),
                    'fin': dt.datetime.combine(fin, dt.time(), fuseau) if fin and fin != deb else None, 'journee': True,
                    'description': re.sub(r'^\s*\[[^\]]{0,40}\]\s*', '', corps), 'url': lien, 'lieu': '' if en_ligne else lieu,
                    'ville_lieu': '' if en_ligne else ville, 'pays_lieu': pays, 'cat': [rubrique], 'en_ligne': en_ligne,
                    'type': 'appel' if rubrique == 'CFP' else None,
                    'date_limite': limite.isoformat() if limite else None,
                    'citation': ' '.join(x for x in [propre(re.sub(r'<[^>]+>', ' ', auteur.group(1))) if auteur else '',
                                                     'ArtHist.net', publie.group(1) if publie else '',
                                                     html.unescape(re.sub(r'<[^>]+>', ' ', citation.group(1))).strip() if citation else ''] if x)})
    return out

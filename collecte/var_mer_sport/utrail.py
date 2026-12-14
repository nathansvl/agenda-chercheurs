"""M02 u-Trail, calendrier des trails du Var : https://www2.u-trail.com/agenda/par-departement/83/ (pages ?page=N).

Relu le 14/12/2026 : robots.txt « Allow: / » avec Crawl-delay de 3 s (respecté par Web.get) ; aucune page de mentions
légales ni de conditions (404 sur /mentions-legales/, /cgu/, /conditions-generales-d-utilisation/) ; contact :
https://www2.u-trail.com/contact-u-trail/. C'est un agrégateur dont les textes sont rédigés par le site : on n'en garde
que les faits (titre, date, commune, distances) et le lien de la fiche, jamais le texte. Les dates « (à confirmer) » sont
laissées de côté. Une course déjà donnée par Kikourou (M01) est fusionnée par var-importer.mjs (même titre, même jour).
"""
import datetime as dt
import html
import re
import unicodedata

from . import commun

BASE = 'https://www2.u-trail.com'
LISTE = BASE + '/agenda/par-departement/83/'
SOURCE = 'utrail'
PAGES_MAX = 4
MOIS = {m: i + 1 for i, m in enumerate(['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre',
                                        'octobre', 'novembre', 'decembre'])}


def _sa(s):
    s = ''.join(c for c in unicodedata.normalize('NFD', s or '') if unicodedata.category(c) != 'Mn').lower()
    return re.sub(r'\s+', ' ', s).strip()


def dates_de(texte):
    """« 10 janvier 2027 » -> (d, d) ; « 3 et 4 avril 2027 », « 23 au 25 avril 2027 », « 28 avril au 2 mai 2027 » -> (début, fin).
    None si la date est « à confirmer » ou illisible (fonction pure)."""
    t = _sa(html.unescape(texte))
    if 'confirmer' in t:
        return None
    jetons = re.findall(r'(\d{1,2})(?:er)?(?:\s+([a-z]+))?(?:\s+(\d{4}))?', t)
    jetons = [(int(j), m if m in MOIS else '', int(a) if a else 0) for j, m, a in jetons if 1 <= int(j) <= 31]
    if not jetons:
        return None
    mois, an, plein = '', 0, []
    for j, m, a in reversed(jetons):  # le mois et l'année se lisent sur le dernier jeton
        mois, an = m or mois, a or an
        plein.append((j, mois, an))
    plein.reverse()
    try:
        d = [dt.date(a, MOIS[m], j) for j, m, a in plein if m and a]
    except ValueError:
        return None
    return (d[0], d[-1]) if d else None


def cartes(page):
    for a in re.findall(r'<article class="race-card[^"]*">(.*?)</article>', page or '', re.S):
        date = re.search(r'class="card-date".*?<span>([^<]+)</span>', a, re.S)
        lien = re.search(r'<h3><a class="card-main-link" href="([^"]+)">(.*?)</a></h3>', a, re.S)
        lieu = re.search(r'class="card-location">.*?</svg>([^<]+)</p>', a, re.S)
        dist = re.findall(r'aria-label="[^"]*?(\d+(?:[.,]\d+)?) km"', a)
        if date and lien:
            yield {'date': date.group(1), 'lien': lien.group(1), 'titre': html.unescape(re.sub(r'<[^>]+>', '', lien.group(2))).strip(),
                   'lieu': html.unescape(lieu.group(1)).strip() if lieu else '', 'distances': dist}


def lire(pages, vc):
    """Pages HTML de la liste -> sorties (fonction pure)."""
    sortie, vus = [], set()
    for page in pages:
        for c in cartes(page):
            dd0 = dates_de(c['date'])
            if not dd0 or dd0[1] < vc.AUJ:
                continue
            m = re.match(r'^(.*?)\s*\((\d{2,3})\)\s*$', c['lieu'])
            if m and m.group(2) != '83':
                continue
            com = commun.commune(m.group(1) if m else c['lieu'])
            if not com:
                continue
            num = re.search(r'/courses/(\d+)-', c['lien'])
            if not num or num.group(1) in vus:
                continue
            vus.add(num.group(1))
            dd = vc.periodes_vers_dates([(dd0[0], dd0[1] if dd0[1] > dd0[0] else None, '', '')])
            if not dd:
                continue
            distances = ', '.join(x.replace('.', ',') + ' km' for x in sorted(set(c['distances']), key=lambda v: -float(v.replace(',', '.'))))
            titre = c['titre'] if not c['titre'].isupper() else c['titre'].capitalize()
            e = {'id': f'var-{SOURCE}-{num.group(1)}', 'titre': titre, **dd, 'lieu': '', 'ville': com['ville'],
                 'lat': com['lat'], 'lon': com['lon'], 'resume': f'Distances : {distances}.' if distances else '',
                 'lien': BASE + c['lien'] if c['lien'].startswith('/') else c['lien'], 'prix': '', 'gratuit': None,
                 'producteur': 'u-Trail, calendrier des trails', 'source_url': LISTE}
            e = vc.finir(e, SOURCE, commun.themes_sport(titre), '')
            e['type'] = 'sport'
            if 'sport' not in e['familles']:
                e['familles'] = ['sport'] + [f for f in e['familles'] if f != 'marches']
            e['_ferme'] = True
            sortie.append(e)
    return sortie


def collecter(web, journal, vc):
    pages = []
    for n in range(1, PAGES_MAX + 1):
        p = web.get(LISTE + (f'?page={n}' if n > 1 else ''), garder=True)
        if p is None:
            break
        pages.append(p)
        if f'page={n + 1}' not in p:
            break
    if not pages:
        return [], {SOURCE: 'liste illisible ou interdite'}
    x = lire(pages, vc)
    journal(f'  {SOURCE} : {len(x)} courses à date confirmée ({len(pages)} pages)')
    return x, {}

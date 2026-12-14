"""C35 Villa Noailles, Hyères (centre d'art d'intérêt national) : expositions et rendez-vous.

Relu le 14/12/2026 :
- robots.txt : « User-agent: * / Crawl-delay: 10 », rien d'interdit, aucun robot d'IA nommé ;
- conditions : le site ne publie ni mentions légales ni conditions d'utilisation (/mentions-legales en 404, aucun lien
  dans les pages) ; la page contact (/informations-pratiques/contact) donne administration@villanoailles.com ;
- format : la page /agenda est un calendrier (FullCalendar) nourri par /agenda.json, un tableau
  {uid, url, start, end, title} de tout l'historique (471 entrées le 14/12, dont 248 datées). Une seule adresse lue
  pour la liste ; les sous-pages d'un festival (expositions des lauréats) y figurent avec une date « 1970-01-01 » :
  elles prennent les dates de leur festival (« Expositions jusqu'au 28 février 2027 » sur la page du festival).
Ce qui est pris : rubriques /expositions/ et /festivals/ (et une entrée /agenda/ de plus de deux jours) en exposition
(début, fin), les autres entrées /agenda/ de un ou deux jours en rencontre ; jours fériés et visites guidées écartés.
Synopsis (tri seulement) : la meta description de la fiche, lue pour au plus 15 fiches (Crawl-delay de 10 s).
Lieu : villa Noailles, Montée Noailles, Hyères ; un titre qui dit « Toulon » (Design Parade Toulon) part à Toulon.
"""
import datetime as dt
import html
import re

from . import commun as c

CODE = 'C35'
BASE = 'https://villanoailles.com'
LIEU = 'Villa Noailles, Montée Noailles, 83400 Hyères'
MAX_FICHES = 15
ECARTER = re.compile(r'jour f[ée]ri[ée]|visites? guid[ée]es?|recrutement|^annonces? officielles?', re.I)


def _date(s):
    d = c.date_iso(s)
    return None if not d or d.year < 2000 else d


def _description(page):
    m = re.search(r'<meta name="description" content="([^"]*)"', page or '')
    return html.unescape(m.group(1)).strip() if m else ''


def collecter(web, journal):
    ia = web.ia_permise(BASE + '/')
    j = web.json(BASE + '/agenda.json', garder=False)
    if not isinstance(j, list):
        journal(f'  {CODE} Villa Noailles : agenda.json illisible')
        return []
    dates = {x.get('url', ''): (_date(x.get('start')), _date(x.get('end'))) for x in j if isinstance(x, dict)}
    retenus = []
    for x in j:
        if not isinstance(x, dict):
            continue
        url, titre = x.get('url', ''), c.ligne(x.get('title', ''))
        if not url.startswith(BASE + '/') or not titre or ECARTER.search(titre):
            continue
        d1, d2 = dates.get(url, (None, None))
        if not d1:
            # Sous-page d'un festival : dates du festival parent (URL la plus longue qui la préfixe).
            parents = [u for u in dates if u != url and url.startswith(u + '/') and dates[u][0]]
            if not parents:
                continue
            d1, d2 = dates[max(parents, key=len)]
        d2 = d2 if d2 and d2 >= d1 else d1
        if d2 < c.AUJ:
            continue
        rubrique = url[len(BASE) + 1:].split('/')[0]
        est_expo = rubrique in ('expositions', 'festivals') or (d2 - d1).days > 2
        retenus.append((url, titre, d1, d2, est_expo))

    sortie, fiches = [], 0
    for url, titre, d1, d2, est_expo in retenus:
        if web.epuise():
            break
        syn = ''
        if ia and fiches < MAX_FICHES:
            fiches += 1
            syn = _description(web.get(url))
        ville = 'Toulon' if re.search(r'\btoulon\b', titre, re.I) else 'Hyères'
        lieu = 'Toulon' if ville == 'Toulon' else LIEU
        ident = url[len(BASE) + 1:]
        if est_expo:
            e = c.expo(CODE, titre, d1, d2, url, lieu=lieu, ville=ville, source_url=BASE + '/agenda', synopsis=syn,
                       ia=ia, ident=ident)
            if e:
                sortie.append(e)
        else:
            for k in range((d2 - d1).days + 1):
                jour = d1 + dt.timedelta(k)
                e = c.rencontre(CODE, titre, jour, url, lieu=lieu, ville=ville, typ='rencontre',
                                source_url=BASE + '/agenda', synopsis=syn, ia=ia, ident=f'{ident}-{jour}')
                if e:
                    sortie.append(e)
    journal(f'  {CODE} Villa Noailles : {len(j)} entrées, {len(retenus)} à venir, {len(sortie)} événements, {fiches} fiches')
    return sortie

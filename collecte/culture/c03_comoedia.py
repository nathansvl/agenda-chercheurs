"""C03 Cinéma Comoedia, Lyon 7e (SAS Plein Champ) : ciné-débats, rencontres, avant-premières en présence des équipes.

Accord écrit de la directrice le 15/12/2026 (« C'est ok pour moi », demande DA26 de cadrage/relances-inscrits/
accords-culture.json, fil Gmail 1a2793de55082cda de la boîte du robot). Conditions de notre demande, tenues ici : faits
seulement (titre, date, heure, lieu) et lien vers la page de l'événement ; aucun texte ni aucune image du site affichés ;
le résumé de l'événement sert au tri seulement (texte_source, jamais publié).

Relu le 21/12/2026 :
- robots.txt vide (0 octet) : rien d'interdit, aucun robot d'IA banni.
- Site Gatsby (Webedia) : la page /tous-les-evenements/ liste les événements (/events/<id>-<titre>/) ; chaque événement a
  ses données en JSON à /page-data/events/<id>-<titre>/page-data.json (type, titre, startAt, endAt, résumé court). Une
  requête par événement, une seconde au moins entre deux (commun.Web).
Types gardés : rencontres, avant-premières, séances spéciales, « Bobines de Sciences » (séances avec un chercheur),
ciné-clubs, conférences et expositions. Écartés : séances jeune public (Ciné-Goûter, Ciné-Serein), soirées d'humour
(Comœdia Club), reprises de classiques (Ma Comœdiathèque) et festivals entiers (leurs séances avec invités sont déjà des
événements à part).
"""
import re

from . import commun as c

CODE = 'C03'
SITE = 'https://www.cinema-comoedia.com'
LIEU = 'Cinéma Comoedia, 13 avenue Berthelot, 69007 Lyon'
VILLE = 'Lyon'
LAT, LON = 45.7477, 4.8392
GARDER = re.compile(r'rencontre|avant.premi|s[ée]ance sp[ée]ciale|bobines|cin[ée].?club|cin[ée].?d[ée]bat|conf[ée]rence|exposition|d[ée]bat',
                    re.I)
MAX_FICHES = 80


def _jour(s):
    return c.date_iso(s) if s else None


def collecter(web, journal):
    ia = web.ia_permise(SITE + '/')
    page = web.get(f'{SITE}/tous-les-evenements/', garder=False) or ''
    chemins = list(dict.fromkeys(re.findall(r'href="(/events/[^"#?]+/)"', page)))
    sortie, lus, ecartes = [], 0, 0
    for chemin in chemins:
        if lus >= MAX_FICHES or web.epuise():
            break
        d = web.json(f'{SITE}/page-data{chemin}page-data.json')
        lus += 1
        ev = (((d or {}).get('result') or {}).get('data') or {}).get('event')
        if not ev or not ev.get('title') or not ev.get('startAt'):
            continue
        typ = re.sub(r'\s+', ' ', ev.get('type') or '').strip()
        if not GARDER.search(typ):
            ecartes += 1
            continue
        lien = SITE + chemin
        syn = ' '.join(x for x in [c.ligne(ev.get('shortDescription') or ''), c.ligne(ev.get('description') or '')] if x)
        ident = chemin.strip('/').rsplit('/', 1)[-1]
        debut = _jour(ev['startAt'])
        if re.search(r'exposition', typ, re.I):
            fin = _jour(ev.get('endAt')) or _jour(ev.get('visibleEndAt'))
            e = c.expo(CODE, ev['title'], debut, fin, lien, lieu=LIEU, ville=VILLE, lat=LAT, lon=LON, synopsis=syn, ia=ia,
                       ident=ident)
        else:
            heure = ev['startAt'][11:16] if len(ev['startAt']) > 11 else ''
            e = c.debat(CODE, ev['title'], debut, lien, lieu=LIEU, ville=VILLE, heure=heure, lat=LAT, lon=LON, synopsis=syn,
                        ia=ia, ident=ident)
        if e:
            sortie.append(e)
    journal(f'  {CODE} Comoedia : {len(sortie)} événements gardés ({lus} lus, {ecartes} écartés par leur type)')
    return sortie

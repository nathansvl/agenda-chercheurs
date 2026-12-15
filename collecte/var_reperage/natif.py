"""S23 NATIF Festival, Hyères (Hippodrome de la Plage) : musique électronique, une édition par an (repérage du 14/12/2026).

Relu le 15/12/2026 : robots.txt « Allow: / » pour tous, aucun robot d'IA nommé ; mentions légales : « Les textes, photos,
vidéos, logos et visuels du site appartiennent à l'association [...] Toute reproduction sans autorisation écrite est
interdite » : la clause vise les œuvres du site, pas les faits ; on ne garde que titre, dates, lieu et lien, aucun texte.
Format : objet schema.org MusicEvent dans le JSON-LD de la page d'accueil (une seule requête par passage).
"""
import json
import re

PAGE = 'https://www.natif-festival.com/'
SOURCE = 'natif-festival'
LIEU = {'lieu': 'Hippodrome de la Plage', 'ville': 'Hyères', 'lat': 43.0956, 'lon': 6.1660}


def musicevents(page):
    out = []
    for bloc in re.findall(r'<script[^>]+application/ld\+json[^>]*>(.*?)</script>', page or '', re.S):
        try:
            j = json.loads(bloc)
        except ValueError:
            continue
        objets = j.get('@graph', [j]) if isinstance(j, dict) else j
        out += [o for o in objets if isinstance(o, dict) and o.get('@type') in ('MusicEvent', 'Festival', 'Event')]
    return out


def sorties_de(page, vc):
    out = []
    for o in musicevents(page):
        d1, d2 = vc.date_de(o.get('startDate')), vc.date_de(o.get('endDate'))
        if not d1:
            continue
        dd = vc.periodes_vers_dates([(d1, d2 if d2 and d2 > d1 else None, '', '')])
        if not dd:
            continue
        titre = re.sub(r'\s+', ' ', o.get('name') or '').strip()
        e = {'id': f'var-natif-{d1.year}', 'titre': titre, **dd, **LIEU, 'resume': '', 'lien': o.get('url') or PAGE,
             'producteur': 'Association NATIF Festival', 'source_url': PAGE, 'pays': 'FR'}
        vc.finir(e, SOURCE, ['Musique électronique', 'Électro', 'Festival', 'Concert'])
        e.pop('_texte_source', None)
        out.append(e)
    return out


def collecter(web, journal, vc):
    page = web.get(PAGE, garder=True)
    if page is None:
        return [], {SOURCE: 'page illisible ou refusée'}
    x = sorties_de(page, vc)
    journal(f'  natif-festival : {len(x)} édition(s) à venir')
    return x, {}

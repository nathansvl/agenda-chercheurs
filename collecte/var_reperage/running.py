"""Courses à pied et trails du Var : calendrier de running.life (et de son site jumeau gotrail.run), ajouté le 15/12/2026.

Demande de Nathan du 15/12/2026 : la course à pied dans le Var (Finishers refuse les mails et son formulaire n'a pas de
champ libre). Relu le 15/12/2026 : robots.txt de running.life permet tout aux robots ordinaires, sauf les filtres
« ?period= » (non utilisés), avec un Crawl-delay de 5 s (respecté par le socle) ; aucune condition d'utilisation publiée
(seulement une politique de confidentialité), aucune clause qui réserve la reprise. Faits et lien seulement : la
présentation du site n'est ni affichée ni gardée ; on n'en tire que les distances (« 14 km et 8,5 km »), qui sont des faits.
Le calendrier de gotrail.run est le même jeu (mêmes fiches, trails seulement) : il n'est pas lu en plus.

Format : la page /calendrier-course-a-pied/france/var porte un ItemList schema.org de SportsEvent (nom, dates, commune,
coordonnées, adresse de la fiche) ; pages suivantes par « ?page=N », lues tant qu'elles apportent des courses. Zone : moins
d'une heure d'Hyères ou d'une commune de la matrice (var_pro/commun.py).
Intérêts : sport.course.trail (trail, course nature, montée, kilomètre vertical), sport.course.route (le reste),
nature.randonnee pour une marche ou une randonnée (var-thematiques.json, par les catégories passées à finir()).
"""
import json
import re

from var_pro import commun as pc

LISTE = 'https://running.life/calendrier-course-a-pied/france/var'
SOURCE = 'running-life'
PAGES_MAX = 12
TRAIL = re.compile(r'\btrail|course nature|mont[ée]e|kilom[èe]tre vertical|\bkv\b|\bcross\b|ultra|skyrace|des cr[êe]tes|vertical|\bt24\b', re.I)
MARCHE = re.compile(r'\bmarche\b|randonn|\brando\b|nordique', re.I)


def evenements(page):
    out = []
    for bloc in re.findall(r'<script[^>]+ld\+json[^>]*>(.*?)</script>', page or '', re.S):
        try:
            j = json.loads(bloc)
        except ValueError:
            continue
        if isinstance(j, dict) and j.get('@type') == 'ItemList':
            out += [it.get('item') or {} for it in j.get('itemListElement') or []]
    return [e for e in out if e.get('@type') == 'SportsEvent']


def distances(texte):
    """Distances citées dans la présentation, en km, dans l'ordre et sans doublon (fait, pas texte)."""
    vus = []
    for m in re.finditer(r'\b(\d{1,3}(?:[.,]\d{1,2})?)\s?km\b', texte or '', re.I):
        v = m.group(1).replace('.', ',')
        if v not in vus:
            vus.append(v)
    return vus[:6]


ROUTE = re.compile(r'\bsemi|marathon|\b\d+ ?km\b|foul[ée]e|corrida|classic|boucle|ekiden|course sur route|10 ?000', re.I)
MULTI = re.compile(r'triathlon|swim ?run|duathlon|aquathlon|natureman|spartan', re.I)
VELO = re.compile(r'\broc d.azur\b|\bvtt\b|v[ée]lo|cyclo', re.I)


def categories(nom, desc):
    """Catégories passées à finir() : elles décident des intérêts. Le nom compte d'abord ; la présentation ne range en
    trail qu'une course dont le nom ne dit rien (« La Thoronéenne »), jamais un semi ou un 10 km."""
    if VELO.search(nom):
        return ['VTT', 'Vélo']
    if MULTI.search(nom):
        return ['Triathlon', 'Multisport']
    if MARCHE.search(nom) and not TRAIL.search(nom):
        return ['Randonnée', 'Marche']
    if TRAIL.search(nom) or (not ROUTE.search(nom) and re.search(r'\btrail|course nature|d[ée]nivel', desc or '', re.I)):
        return ['Trail', 'Course à pied']
    return ['Course sur route', 'Course à pied']


def sortie_de(o, vc):
    d1, d2 = vc.date_de(o.get('startDate')), vc.date_de(o.get('endDate'))
    if not d1 or (o.get('eventStatus') or '').endswith(('Cancelled', 'Postponed')):
        return None
    loc = o.get('location') or {}
    geo, adr = loc.get('geo') or {}, loc.get('address') or {}
    lat, lon = geo.get('latitude'), geo.get('longitude')
    if lat is None or lon is None or not pc.dans_zone(lat, lon):
        return None
    dd = vc.periodes_vers_dates([(d1, d2 if d2 and d2 > d1 else None, '', '')])
    if not dd:
        return None
    nom = re.sub(r'\s+', ' ', o.get('name') or '').strip()
    desc = o.get('description') or ''
    ds = distances(desc)
    ville = adr.get('addressLocality') or loc.get('name') or ''
    c = pc.commune_var(ville) or pc.commune_dans_texte(ville)
    slug = re.sub(r'\W+', '-', (o.get('url') or nom).rstrip('/').rsplit('/', 1)[-1])[:60]
    e = {'id': f'var-running-{slug}-{d1.isoformat()}', 'titre': nom, **dd, 'lieu': '', 'ville': c['nom'] if c else ville,
         'lat': lat, 'lon': lon, 'resume': ('Distances : ' + ', '.join(f'{x} km' for x in ds) + '.') if ds else '',
         'lien': o.get('url') or LISTE, 'producteur': 'running.life (calendrier des courses)', 'source_url': LISTE, 'pays': 'FR'}
    cats = categories(nom, desc)
    vc.finir(e, SOURCE, cats, e['resume'])
    e.pop('_texte_source', None)
    if cats[0] != 'Randonnée':  # le classeur général prend « course » pour une fête de village
        e['type'], e['familles'] = 'sport', ['sport']
    return e


def collecter(web, journal, vc):
    sortie, vus, lues = [], set(), 0
    for n in range(1, PAGES_MAX + 1):
        page = web.get(LISTE + (f'?page={n}' if n > 1 else ''), garder=True)
        if not page:
            break
        lues += 1
        evs = evenements(page)
        neufs = 0
        for o in evs:
            k = (o.get('url'), o.get('startDate'))
            if k in vus:
                continue
            vus.add(k)
            neufs += 1
            e = sortie_de(o, vc)
            if e and not e.get('_exclu'):
                sortie.append(e)
        if not evs or not neufs or f'page={n + 1}' not in page:
            break
    journal(f'  running-life : {lues} pages, {len(vus)} courses du Var lues, {len(sortie)} dans la zone')
    return sortie, ({} if lues else {SOURCE: 'calendrier illisible ou refusé'})

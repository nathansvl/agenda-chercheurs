"""S15 Destinations Vins de Provence (Conseil interprofessionnel des vins de Provence) : agenda des domaines viticoles.

Relu le 14/12/2026 : robots.txt autorise tout (sauf /wp-admin/ et la recherche « ?s= ») ; mentions légales : « La
reproduction des informations de ce site, à l'exception de l'iconographie, est autorisée à la condition d'en mentionner la
source et de créer un lien », jamais à des fins commerciales ou publicitaires. On ne prend donc aucune image, on nomme la
source (producteur) et on lie chaque fiche ; Aux aguets est gratuit et sans publicité.

L'API WordPress du site (/wp-json/wp/v2/sit) n'a pas les dates : on lit l'agenda paginé (/agenda/, /agenda/page/N/, 24 cartes
par page, environ 8 pages), puis la fiche de chaque sortie de la zone par var_fiches (horaires, adresse, tarif, réservation),
comme pour les offices de tourisme. L'agenda couvre toute la Provence (Bouches-du-Rhône, Alpes-Maritimes) : on ne garde que
ce qui est à 75 min de voiture d'Hyères au plus, et on écarte les « événements » de plus de 120 jours (escape game et marchés
affichés toute l'année). Chaque carte porte l'identifiant Apidae de la fiche (data-id) : cle_externe « apidae:<id> »
dédoublonne avec les offices et DATAtourisme qui publient la même fiche.
"""
import datetime as dt
import html
import re

SITE = 'https://destinationsvinsdeprovence.com'
SOURCE = 'vins-provence'
PRODUCTEUR = 'Destinations Vins de Provence'
PAGES_MAX = 12
VITICOLE = re.compile(r'ch[âa]teau|domaine|cave|cellier|vign|vin\b|vins\b|d[ée]gust|mill[ée]sime|assemblage|chai', re.I)


def cartes(page):
    """[{lien, id, lat, lon, domaine, debut, fin, titre, ville}] d'une page de l'agenda (fonction pure)."""
    out = []
    for m in re.finditer(r'<a href="([^"]+/sit/[^"]+)"\s+class="card card-agenda"(.*?)</a>', page or '', re.S):
        lien, bloc = m.group(1), m.group(0)

        def attr(nom):
            x = re.search(rf'data-{nom}="([^"]*)"', bloc)
            return x.group(1) if x else ''

        def span(cl):
            x = re.search(rf'<span class="[^"]*\b{cl}\b[^"]*">(.*?)</span>', bloc, re.S)
            return html.unescape(re.sub(r'<[^>]+>|\s+', ' ', x.group(1))).strip() if x else ''
        d1 = re.search(r'class="dt dtstart" datetime="([\d-]+)"', bloc)
        d2 = re.search(r'class="dt dtend" datetime="([\d-]+)"', bloc)
        try:
            lat, lon = float(attr('lat')), float(attr('lng'))
        except ValueError:
            lat = lon = None
        out.append({'lien': lien, 'id': attr('id'), 'lat': lat, 'lon': lon, 'domaine': span('tag-domain-name'),
                    'debut': d1.group(1) if d1 else '', 'fin': d2.group(1) if d2 else '', 'titre': span('title-card'),
                    'ville': span('location')})
    return out


def derniere_page(page):
    n = [int(x) for x in re.findall(r'/agenda/page/(\d+)/', page or '')]
    return max(n) if n else 1


def sortie_de(c, vc):
    """Sortie d'une carte, ou (None, raison)."""
    k = vc.km(c['lat'], c['lon'])
    if k is None or vc.voiture_min(k) > 75:
        return None, 'hors_zone'
    d1, d2 = vc.date_de(c['debut']), vc.date_de(c['fin'])
    if d1 and d2 and (d2 - d1).days > 120:
        return None, 'permanent'
    dd = vc.periodes_vers_dates([(d1, d2 if d2 and d1 and d2 > d1 else None, '', '')])
    if not dd or not c['titre']:
        return None, 'passe'
    titre = c['titre']
    mots_domaine = [m for m in re.findall(r'\w{5,}', c['domaine'].lower()) if m not in ('chateau', 'château', 'domaine')]
    if c['domaine'] and mots_domaine and not any(m in titre.lower() for m in mots_domaine):
        nom = re.sub(r'\s+(SA|SCEA|SAS|EARL|GFA)$', '', c['domaine'])
        titre = f'{titre} ({nom})'
    ident = c['id'] or re.sub(r'\W+', '-', c['lien'])[-40:]
    e = {'id': f'var-vins-{ident}', 'titre': titre, **dd,
         'lieu': c['domaine'], 'ville': c['ville'], 'lat': c['lat'], 'lon': c['lon'], 'resume': '', 'lien': c['lien'],
         'prix': '', 'gratuit': None, 'producteur': PRODUCTEUR, 'source_url': SITE + '/agenda/', 'pays': 'FR',
         'cle_externe': f"apidae:{c['id']}" if c['id'] else ''}
    # « domaine viticole » et « vins de Provence » rangent la sortie dans terroir.vin (var-thematiques.json), mais seulement
    # quand elle a lieu chez un vigneron : l'agenda reprend aussi des visites d'offices de tourisme (Toulon, Six-Fours) et
    # des brocantes, qui n'ont rien de viticole.
    viticole = bool(c['domaine']) or bool(VITICOLE.search(titre + ' ' + c['domaine']))
    cats = ['Vins de Provence', 'Domaine viticole'] if viticole else []
    if re.search(r'd[ée]gust', titre, re.I):
        cats.append('Dégustation')
    vc.finir(e, SOURCE, cats, '')
    return e, ''


def collecter(web, journal, vc):
    sortie, ecartes, n_pages = [], {'hors_zone': 0, 'permanent': 0, 'passe': 0}, 0
    vus = set()
    dernier = 1
    p = 1
    while p <= min(dernier, PAGES_MAX):
        url = SITE + '/agenda/' if p == 1 else f'{SITE}/agenda/page/{p}/'
        page = web.get(url, garder=True)
        if page is None:
            break
        n_pages += 1
        dernier = max(dernier, derniere_page(page))
        for c in cartes(page):
            cle = (c['id'], c['debut'])
            if cle in vus:  # un événement de plusieurs jours revient sur chaque page de jour
                continue
            vus.add(cle)
            e, raison = sortie_de(c, vc)
            if e:
                if any(x['id'] == e['id'] for x in sortie):
                    continue
                sortie.append(e)
                vc.lire_fiche(e, e['lien'])
            else:
                ecartes[raison] += 1
        p += 1
    journal(f"  vins-provence : {n_pages} pages, {len(sortie)} sorties dans la zone ; écartées : {ecartes['hors_zone']} hors "
            f"zone, {ecartes['permanent']} permanentes")
    return sortie, ({SOURCE: 'agenda illisible ou refusé'} if not n_pages else {})

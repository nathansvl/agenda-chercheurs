"""C23 MuAM, Musée des Arts et Métiers (Cnam), Paris 3e : expositions, conférences, « Jeudis du Cnam ».

Accord écrit du 17/12/2026 de Juliette Baudin, chargée de communication (demande DA43 de cadrage/relances-inscrits/
accords-culture.json, faite par le formulaire du site ; réponse 1a2837e43cdc0723 dans la boîte du robot) : « vous pouvez
aisément reprendre les informations issues de notre site web comme le titre, la date, le lieu ainsi que le lien vers la
page web ». Tenu ici : titre, date, lieu et lien seulement ; aucun texte ni aucune image affichés ; le résumé de la liste
sert au tri seulement (texte_source, jamais publié). Elle a demandé les liens des premières fiches publiées pour valider.

Relu le 21/12/2026 :
- robots.txt (Drupal standard) : /search/ et les dossiers techniques interdits ; /agenda/recherche est permis ; aucun robot
  d'IA banni.
- /agenda/recherche?page=N (4 pages, 10 éléments chacune) : lien, titre, « manifestation » (catégorie), dates en clair
  (« Du 22 septembre 2026 au 1er août 2027 », « Jeudi 28 janvier 2027 18h30 », « Vendredi 19 mars 19h »), résumé.
  Aucune fiche à ouvrir : la liste suffit.
Gardés : expositions temporaires, expos capsules, accrochages, installations, conférences et débats, Jeudis du Cnam,
événements. Écartés : toutes les « Animations » (ateliers, contes, visites en famille, stages, spectacles pour enfants) et
les visites régulières sans date (« Tous les samedis »).
"""
import re
import urllib.parse

from . import commun as c

CODE = 'C23'
SITE = 'https://www.arts-et-metiers.net'
LIEU = 'Musée des Arts et Métiers, 60 rue Réaumur, 75003 Paris'
VILLE = 'Paris'
LAT, LON = 48.8665, 2.3555
EXPO = re.compile(r'expo|accrochage|installation', re.I)
GARDER = re.compile(r'conf[ée]rence|d[ée]bat|jeudis du cnam|[ée]v[ée]nement|rencontre|colloque|journ[ée]e d.[ée]tude|projection|nocturne',
                    re.I)
MAX_PAGES = 10


def _ligne(x):
    # « 1 er août » (exposant séparé par le HTML) -> « 1er août »
    return re.sub(r'\b(\d{1,2}) er\b', r'\1er', c.ligne(x))


def collecter(web, journal):
    ia = web.ia_permise(SITE + '/')
    elements, vus = [], set()
    for p in range(MAX_PAGES):
        h = web.get(f'{SITE}/agenda/recherche' + (f'?page={p}' if p else ''), garder=False) or ''
        k = h.find('class="view-content')
        nouveaux = 0
        for lien, bloc in re.findall(r'<div class="views-row"><a href="([^"]+)">(.*?)</a></div>', h[k:] if k >= 0 else '', re.S):
            lien = urllib.parse.urljoin(SITE, lien)
            if lien in vus:
                continue
            vus.add(lien)
            nouveaux += 1
            g = lambda rx: _ligne((re.search(rx, bloc, re.S) or re.match('()', '')).group(1))  # noqa: E731
            elements.append({'lien': lien, 'titre': g(r'views-field-title.*?>(.*?)</h2>'),
                             'cat': g(r'field-manifestation.*?field-content">(.*?)</span>'),
                             'dates': g(r'field-affichage-dates.*?field-content">(.*?)</span></div>'),
                             'resume': g(r'field-resume.*?field-content">(.*?)</span></div>')})
        if not nouveaux or f'page={p + 1}' not in h:
            break
    sortie = []
    for x in elements:
        cat, titre = x['cat'], x['titre']
        if not titre or cat.lower().startswith('animation'):
            continue
        syn = ' '.join(v for v in [cat, x['resume']] if v)
        ident = x['lien'].rstrip('/').rsplit('/', 1)[-1]
        if EXPO.search(cat):
            debut, fin = c.periode_fr(x['dates'])
            e = c.expo(CODE, titre, debut, fin, x['lien'], lieu=LIEU, ville=VILLE, lat=LAT, lon=LON, synopsis=syn, ia=ia,
                       ident=ident)
        elif GARDER.search(cat) or (not cat and c.dates_fr(x['dates'])):
            ds = [d for d in c.dates_fr(x['dates']) if d >= c.AUJ]
            if not ds:
                continue
            typ = 'conference' if re.search(r'conf|jeudis', cat, re.I) else 'rencontre'
            e = c.rencontre(CODE, titre, ds[0], x['lien'], lieu=LIEU, ville=VILLE, typ=typ, heure=c.hhmm(x['dates']),
                            lat=LAT, lon=LON, synopsis=syn, ia=ia, ident=ident)
        else:
            continue
        if e:
            sortie.append(e)
    journal(f'  {CODE} MuAM : {len(sortie)} gardés sur {len(elements)} éléments de l\'agenda')
    return sortie

"""C21 MAMC+, Musée d'art moderne et contemporain de Saint-Étienne Métropole (Saint-Priest-en-Jarez).

Relu le 15/12/2026 :
- robots.txt (Drupal standard) : seuls les fichiers techniques et /media/oembed sont interdits ; aucun robot d'IA nommé.
- Mentions légales (https://mamc.saint-etienne.fr/fr/mentions-legales) : liens permis « dès lors qu'il ne crée pas de
  confusion sur la source », sans imbrication (« deep linking » au sens de cadre), en citant la source ; « Les informations
  utilisées ne doivent l'être qu'à des fins personnelles, associatives ou professionnelles ; toute utilisation à des fins
  commerciales ou publicitaires est exclue. » Aux aguets est gratuit et sans publicité : reprise des faits et lien permis.
  Contact pour d'autres usages : mamc@saint-etienne-metropole.fr.
Format : HTML (Drupal). On ne prend que les EXPOSITIONS : l'agenda du musée (/fr/agenda : conférences, projections,
visites) est déjà lu par le lecteur générique collecte/agendas_france.py (« Musée d'art moderne et contemporain de
Saint-Étienne, agenda »), le relire ici ferait des doublons.
Pages lues : /fr/expositions (cartes « En cours » et « À venir » : titre, sous-titre, « 27 juin 2026 au 3 jan 2027 »,
lien ; les expositions « Hors les murs » sont laissées de côté, faute de lieu sur la carte), puis la fiche de chaque
exposition à venir (texte de présentation, pour le tri seulement).
Adresse (page contact) : rue Fernand Léger, 42270 Saint-Priest-en-Jarez.
"""
import re
import urllib.parse

from . import commun as c

CODE = 'C21'
SITE = 'https://mamc.saint-etienne.fr'
LIEU = 'MAMC+, rue Fernand Léger, 42270 Saint-Priest-en-Jarez'
VILLE = 'Saint-Priest-en-Jarez'
LAT, LON = 45.4609, 4.3787
MAX_FICHES = 150
# Mois abrégés du site, y compris à l'anglaise (« 19 Sep 2026 »).
MOIS_SITE = dict(c.MOIS, sep=9, jan=1, feb=2, mar=3, apr=4, may=5, jun=6, jul=7, aug=8, oct=10, nov=11, dec=12,
                 juin=6, mai=5, aout=8)


def dates_site(s):
    """Dates d'une carte « 27 juin 2026 au 3 jan 2027 » ou « 8 juin au 22 Sep 2019 » : (début, fin)."""
    t = c.sans_accents(s or '')
    vus = []
    for m in re.finditer(r'(\d{1,2})(?:er)?\s+([a-z]+)\.?(?:\s+(\d{4}))?', t):
        mo = MOIS_SITE.get(m.group(2)) or MOIS_SITE.get(m.group(2)[:4]) or MOIS_SITE.get(m.group(2)[:3])
        if mo:
            vus.append([int(m.group(1)), mo, int(m.group(3)) if m.group(3) else None])
    if not vus:
        return None, None
    if len(vus) == 1:
        vus.append(list(vus[0]))
    a, b = vus[0], vus[-1]
    if b[2] is None:
        b[2] = c.AUJ.year
    if a[2] is None:
        a[2] = b[2] if (a[1], a[0]) <= (b[1], b[0]) else b[2] - 1
    try:
        return c.dt.date(a[2], a[1], a[0]), c.dt.date(b[2], b[1], b[0])
    except ValueError:
        return None, None


def collecter(web, journal):
    ia = web.ia_permise(SITE + '/')
    h = web.get(f'{SITE}/fr/expositions', garder=False) or ''
    sortie, fiches = [], 0
    for art in re.findall(r'<article[^>]*Expo-item[^>]*>(.*?)</article>', h, re.S):
        etiq = [c.sans_accents(c.ligne(x)) for x in re.findall(r'loop-item-status[^>]*>([^<]+)<', art)]
        if 'terminees' in etiq or 'hors les murs' in etiq:
            continue
        lien = re.search(r'<a href="([^"]+)"', art)
        titre = re.search(r'loop-item-title">(.*?)</h3>', art, re.S)
        date = re.search(r'loop-item-date">(.*?)</p>', art, re.S)
        if not (lien and titre and date):
            continue
        debut, fin = dates_site(c.ligne(date.group(1)))
        if not fin or fin < c.AUJ:
            continue
        sous = re.search(r'loop-item-cat">([^<]+)<', art)
        t = c.ligne(titre.group(1)) + (f'. {c.ligne(sous.group(1))}' if sous else '')
        url = urllib.parse.urljoin(SITE, lien.group(1))
        syn = ''
        if ia and fiches < MAX_FICHES and not web.epuise():
            page = web.get(url) or ''
            fiches += 1
            corps = re.search(r'<article[^>]*class="wysiwyg"[^>]*>(.*?)</article>', page, re.S)
            syn = c.ligne(corps.group(1)) if corps else ''
        lieu = LIEU
        if any('bibliotheque' in x for x in etiq):
            lieu = 'Bibliothèque Jean Laude, ' + LIEU
        e = c.expo(CODE, t, debut, fin, url, lieu=lieu, ville=VILLE, lat=LAT, lon=LON, synopsis=syn, ia=ia,
                   ident=lien.group(1).rstrip('/').rsplit('/', 1)[-1])
        if e:
            sortie.append(e)
    journal(f'  {CODE} MAMC+ : {len(sortie)} expositions à venir ({fiches} fiches lues)')
    return sortie

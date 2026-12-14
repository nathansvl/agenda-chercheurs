"""C19 Palais de la Porte Dorée (Musée national de l'histoire de l'immigration), Paris.

Relu le 15/12/2026 :
- robots.txt de palais-portedoree.fr et de histoire-immigration.fr : seuls les filtres (?f[...]) et /search/ sont
  interdits ; la pagination de l'agenda (?page=) est permise ; aucun robot d'IA nommé.
- Mentions légales (https://www.palais-portedoree.fr/mentions-legales) : « Sauf mentions contraires, le contenu éditorial
  (textes, images, sons, vidéos) est propriété de l'Établissement public du Palais de la Porte Dorée. Toute reproduction
  est interdite sans l'accord écrit de l'Établissement (demandes à formuler à web@palais-portedoree.fr). » La clause vise
  les textes et les images, pas les faits : comme pour les autres sources aux droits réservés (univdroit.py,
  « droits : reserves » d'agendas_france.json), on ne reprend que des faits (titre, date, heure, salle, noms des
  intervenants présentés sur la fiche) et le lien ; aucun texte de présentation n'est gardé (synopsis vide).
  Réserve TDM de l'ADAGP signalée sur la même page : elle vise les œuvres de son répertoire, qu'on ne reprend pas.
Format : HTML (Drupal). Pages lues :
- /expositions : cartes des expositions temporaires (titre, « Du ... au ... », lien) ; l'Aquarium est laissé de côté ;
- /agenda?occurrence_start=<jour>&page=N : une ligne par occurrence (date, type, titre, salle, heure) ;
- fiche de chaque conférence, colloque ou rencontre à venir (150 au plus) : noms des intervenants (encadrés portrait).
Types : colloques, conférences, débats, UniverCité, rencontres -> c.rencontre ; cinéma -> c.debat (séance unique
dans l'auditorium) ; concert, danse, théâtre, spectacle, performance, cirque -> c.spectacle (toutes les dates) ;
visites, ateliers, ciné-mômes, Aquarium et « Événement » (cycles qui renvoient aux séances) : laissés de côté.
"""
import re
import urllib.parse

from . import commun as c

CODE = 'C19'
SITE = 'https://www.palais-portedoree.fr'
ADRESSE = 'Palais de la Porte Dorée, 293 avenue Daumesnil, 75012 Paris'
LAT, LON = 48.8352, 2.4093
MAX_FICHES = 150
MAX_PAGES = 15

RENCONTRE = {'colloques et seminaires': 'conference', 'conferences et debats': 'conference',
             "l'univercite": 'conference', "debats d'actualite": 'rencontre', 'rencontre litteraire': 'rencontre',
             'rencontres': 'rencontre'}
SCENE = {'concert', 'danse', 'theatre', 'spectacles et performances', 'performance', 'cirque'}


def _absolu(lien):
    return urllib.parse.urljoin(SITE + '/', lien or '')


def _lieu(salle):
    salle = (salle or '').strip()
    if not salle or c.sans_accents(salle) in ('musee', 'palais de la porte doree'):
        return ADRESSE
    return f'{salle}, {ADRESSE}'


def lire_agenda(web, journal):
    """Occurrences de l'agenda : [{lien, titre, type, domaine, jour, heure, salle}]."""
    out, page = [], 0
    while page < MAX_PAGES and not web.epuise():
        url = f'{SITE}/agenda?occurrence_start={c.AUJ.isoformat()}&page={page}'
        h = web.get(url, garder=False)
        if not h:
            break
        lignes = re.split(r'<div class="views-row">', h)[1:]
        for b in lignes:
            m = re.search(r'remonte-agenda__title">\s*<a href="([^"]+)">(.*?)</a>', b, re.S)
            t = re.search(r'<time datetime="(\d{4}-\d{2}-\d{2})', b)
            if not m or not t:
                continue
            typ = re.search(r'field--name-field-type-event[^>]*>([^<]+)<', b)
            dom = re.search(r'<div class="domaine ([^"]*)">', b)
            salle = re.search(r'field--name-field-lieu[^>]*>([^<]+)<', b)
            heure = re.search(r'class="heure-debut">([^<]+)<', b)
            out.append({'lien': _absolu(m.group(1)), 'titre': c.ligne(m.group(2)),
                        'type': c.sans_accents(c.ligne(typ.group(1))) if typ else '',
                        'domaine': dom.group(1).strip() if dom else '', 'jour': c.date_iso(t.group(1)),
                        'heure': c.hhmm(heure.group(1)) if heure else '', 'salle': c.ligne(salle.group(1)) if salle else ''})
        if 'rel="next"' not in h:
            break
        page += 1
    journal(f'  {CODE} agenda : {page + 1} pages, {len(out)} occurrences')
    return out


def intervenants_de(page):
    """Noms des encadrés portrait de la fiche (paragraphe « texte-image ») et de « animée par <strong>Nom</strong> »."""
    noms = re.findall(r'paragraph--type--texte-image[^>]*>\s*<h2 class="title">([^<]{3,80})</h2>', page or '')
    noms += re.findall(r'anim[ée]+e? par\s*<strong>([^<]{3,80})</strong>', page or '')
    vus = []
    for n in (c.ligne(x) for x in noms):
        if n and n not in vus and re.search(r'[A-ZÉÈ]\S*\s+\S', n):
            vus.append(n)
    return ', '.join(vus)[:300]


def collecter(web, journal):
    sortie = []
    # Expositions temporaires (le synopsis n'est pas repris : droits réservés sur les textes).
    h = web.get(f'{SITE}/expositions', garder=False) or ''
    for carte in re.findall(r'<a class="node__link" href="([^"]+)"><h3 class="title">(.*?)</h3></a>(.*?)</article>', h, re.S):
        lien, titre, reste = carte
        dom = re.search(r'tag-domain__domain-text">([^<]+)<', reste)
        if dom and c.sans_accents(dom.group(1)).strip() == 'aquarium':
            continue
        d = re.search(r'node__date">([^<]+)<', reste)
        if not d:
            continue
        debut, fin = c.periode_fr(d.group(1))
        sous = re.search(r'node__subtitle">([^<]+)<', reste)
        t = c.ligne(titre) + (f'. {c.ligne(sous.group(1))}' if sous else '')
        e = c.expo(CODE, t, debut, fin, _absolu(lien), lieu=ADRESSE, ville='Paris', lat=LAT, lon=LON, ia=False,
                   ident=c.ligne(titre))
        if e:
            sortie.append(e)

    occ = lire_agenda(web, journal)
    groupes = {}
    for o in occ:
        if o['domaine'].startswith('aquarium') or 'aquarium-tropical.fr' in o['lien'] or not o['jour'] or o['jour'] < c.AUJ:
            continue
        groupes.setdefault(o['lien'], []).append(o)

    fiches = 0
    for lien, os_ in groupes.items():
        o = os_[0]
        typ = o['type']
        if typ in RENCONTRE:
            for x in os_:
                interv = ''
                if fiches < MAX_FICHES and not web.epuise():
                    page = web.get(lien)
                    fiches += 1
                    interv = intervenants_de(page)
                e = c.rencontre(CODE, x['titre'], x['jour'], lien, lieu=_lieu(x['salle']), ville='Paris',
                                typ=RENCONTRE[typ], heure=x['heure'], lat=LAT, lon=LON, ia=False, intervenants=interv,
                                ident=f"{lien.rstrip('/').rsplit('/', 1)[-1]}-{x['jour']}")
                if e:
                    sortie.append(e)
        elif typ == 'cinema':
            for x in os_:
                e = c.debat(CODE, x['titre'], x['jour'], lien, lieu=_lieu(x['salle']), ville='Paris', heure=x['heure'],
                            lat=LAT, lon=LON, ia=False, ident=lien.rstrip('/').rsplit('/', 1)[-1], film_titre=x['titre'])
                if e:
                    sortie.append(e)
        elif typ in SCENE:
            e = c.spectacle(CODE, o['titre'], [x['jour'] for x in os_], lien, lieu=_lieu(o['salle']), ville='Paris',
                            heure=o['heure'], lat=LAT, lon=LON, ia=False, ident=lien.rstrip('/').rsplit('/', 1)[-1])
            if e:
                sortie.append(e)
    journal(f'  {CODE} Porte Dorée : {len(sortie)} événements à venir ({fiches} fiches lues)')
    return sortie

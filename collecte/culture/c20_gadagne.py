"""C20 Musées Gadagne, Lyon 5e : Musée d'histoire de Lyon (MHL) et Musée des arts de la marionnette (MAM).

Accord écrit du 16/12/2026 de la webmestre (« Vous pouvez bien sûr reprendre nos expositions et nos activités sur le site
auxaguets.org », demande DA42 de cadrage/relances-inscrits/accords-culture.json, fil Gmail 1a279280a1188762 de la boîte
du robot). Conditions de notre demande, tenues ici : faits seulement (titre, date, lieu) et lien vers la page ; aucun texte
ni aucune image affichés ; la présentation sert au tri seulement (texte_source, jamais publiée).
Le code C20 du repérage couvrait aussi le CHRD (même gabarit, demande DA41 sans réponse) : le CHRD n'est PAS lu.

Relu le 21/12/2026 :
- robots.txt (Drupal standard) : seuls les fichiers techniques et /search/ sont interdits ; aucun robot d'IA banni.
- /agenda?page=N : cartes « node--type-event » (musée, catégorie, titre, « Samedi 23 janvier 2027, 10h45 », lien) ; une
  carte par séance. Expositions temporaires : liens « Exposition temporaire » du menu, dates en tête de leur page.
Gardés : conférences, rencontres (« Événement »), visites guidées et balades urbaines pour adultes, spectacles pour
adultes. Écartés : ateliers, stages, visites contées et tout ce qui vise les enfants ou les familles, versions LSF (mêmes
visites, en double), enquête-jeu.
"""
import re
import urllib.parse

from . import commun as c

CODE = 'C20'
SITE = 'https://www.gadagne-lyon.fr'
LIEU = 'Musées Gadagne, 1 place du Petit Collège, 69005 Lyon'
VILLE = 'Lyon'
LAT, LON = 45.7633, 4.8273
MUSEE = {'MHL': "Musée d'histoire de Lyon", 'MAM': 'Musée des arts de la marionnette', 'GADAGNE': 'Musées Gadagne'}
GARDER = re.compile(r'conf[ée]rence|[ée]v[ée]nement|rencontre|visite guid[ée]e|balade|spectacle|d[ée]bat|table ronde|projection', re.I)
ECARTER = re.compile(r'enfant|famille|parents|\d+\s*(?:mois)?\s*[-–à]\s*\d+\s*ans|d[èe]s \d+ ans|jeune public|\bLSF\b|enqu[êe]te.jeu',
                     re.I)
# Âge minimal écrit sur la fiche (« dès 5 ans », « à partir de 3 ans ») sous 12 ans : spectacle ou visite pour enfants.
AGE = re.compile(r"(?:d[èe]s|[àa] partir de)\s*(\d{1,2})\s*ans", re.I)
MAX_PAGES = 12
MAX_FICHES = 60


def jour_carte(s):
    """« Samedi 23 janvier 2027, 10h45 » : (date, « 10:45 »)."""
    ds = c.dates_fr(s)
    return (ds[0] if ds else None), c.hhmm(s.split(',', 1)[1] if ',' in s else '')


def _expositions(web, ia, page_accueil):
    out = []
    for chemin in dict.fromkeys(re.findall(r'<a [^>]*href="(/[^"]+)"[^>]*>\s*Exposition temporaire[^<]*<', page_accueil)):
        url = urllib.parse.urljoin(SITE, chemin)
        h = web.get(url) or ''
        titre = re.search(r'<h1[^>]*>(.*?)</h1>', h, re.S)
        if not titre:
            continue
        corps = c.texte(h[h.find('<main'):] if '<main' in h else h)
        lignes = [x.strip() for x in corps.split('\n') if x.strip()]
        # La ligne des dates suit le titre : « Du 18 avril 2025 jusqu'à fin 2028 », « Exposition à voir à partir d'octobre 2027 ».
        tete = ' '.join(lignes[:6])
        debut, fin = c.periode_fr(tete)
        m = re.search(r"jusqu.(?:à|a) fin (20\d\d)", c.sans_accents(tete))
        if m:
            fin = c.dt.date(int(m.group(1)), 12, 31)
            ds = c.dates_fr(tete)
            debut = ds[0] if ds else debut
        if not fin or not debut or fin <= debut:
            continue   # ouverture annoncée sans date de fin (« à partir d'octobre 2027 ») : prise quand le musée la publie
        e = c.expo(CODE, c.ligne(titre.group(1)), debut, fin, url, lieu=LIEU, ville=VILLE, lat=LAT, lon=LON,
                   synopsis=' '.join(lignes[1:40]), ia=ia, ident=chemin.strip('/').replace('/', '-'))
        if e:
            out.append(e)
    return out


def collecter(web, journal):
    ia = web.ia_permise(SITE + '/')
    vus, cartes = set(), []
    premiere = ''
    for p in range(MAX_PAGES):
        h = web.get(f'{SITE}/agenda' + (f'?page={p}' if p else ''), garder=False) or ''
        if not p:
            premiere = h
        nouvelles = 0
        for chemin, art in re.findall(r'<article about="([^"]+)" class="node node--type-event[^"]*"(.*?)</article>', h, re.S):
            g = lambda rx: c.ligne((re.search(rx, art, re.S) or re.match('()', '')).group(1))  # noqa: E731
            date = g(r'class="date">(.*?)</p>')
            cle = (chemin, date)
            if cle in vus:
                continue
            vus.add(cle)
            nouvelles += 1
            cartes.append({'chemin': chemin, 'date': date, 'musee': g(r'name-musee">(.*?)</span>'),
                           'cat': g(r'class="encart">(.*?)</span>'), 'titre': g(r'field--name-title[^>]*>(.*?)</span>'),
                           'sous': g(r'class="date">.*?</p>\s*<p>(.*?)</p>')})
        # La dernière page se répète quand on dépasse la fin : on s'arrête dès qu'une page n'apporte rien.
        if not nouvelles or 'page=' + str(p + 1) not in h:
            break
    sortie, fiches, deja, spectacles = [], {}, set(), {}
    for k in cartes:
        if not GARDER.search(k['cat']) or ECARTER.search(f"{k['titre']} {k['sous']}"):
            continue
        jour, heure = jour_carte(k['date'])
        if not jour or jour < c.AUJ:
            continue
        cat = k['cat'].lower()
        visite = 'visite' in cat or 'balade' in cat
        # Une visite ou une balade revient plusieurs fois : seule la prochaine séance est reprise, la suivante au passage d'après.
        if visite and k['chemin'] in deja:
            continue
        deja.add(k['chemin'])
        url = urllib.parse.urljoin(SITE, k['chemin'])
        if url not in fiches and ia and len(fiches) < MAX_FICHES and not web.epuise():
            page = web.get(url) or ''
            corps = re.search(r'<main.*?</main>', page, re.S)
            fiches[url] = c.ligne(corps.group(0)) if corps else ''
        syn = ' '.join(x for x in [k['cat'], k['sous'], fiches.get(url, '')] if x)
        if any(int(a) < 12 for a in AGE.findall(syn)):
            continue
        musee = k['musee'].upper()
        lieu = ('Balade urbaine des Musées Gadagne, départ à Lyon' if 'balade' in cat
                else LIEU if musee not in ('MHL', 'MAM') else f'{MUSEE[musee]}, {LIEU}')
        if 'spectacle' in cat:
            # Un spectacle = un événement par production, ses séances dans « seances » (commun.spectacle).
            sp = spectacles.setdefault(url, {'titre': k['titre'], 'jours': [], 'heure': heure, 'lieu': lieu, 'syn': syn})
            sp['jours'].append(jour)
            continue
        else:
            typ = 'visite' if visite else ('conference' if 'conf' in cat else 'rencontre')
            e = c.rencontre(CODE, k['titre'], jour, url, lieu=lieu, ville=VILLE, typ=typ, heure=heure, lat=LAT, lon=LON,
                            synopsis=syn, ia=ia, ident=f"{k['chemin']}-{jour}")
        if e:
            sortie.append(e)
    for url, sp in spectacles.items():
        e = c.spectacle(CODE, sp['titre'], sp['jours'], url, lieu=sp['lieu'], ville=VILLE, heure=sp['heure'], lat=LAT,
                        lon=LON, synopsis=sp['syn'], ia=ia, ident=urllib.parse.urlsplit(url).path)
        if e:
            sortie.append(e)
    expos = _expositions(web, ia, premiere)
    journal(f'  {CODE} Gadagne : {len(sortie)} rendez-vous gardés sur {len(cartes)} séances, {len(expos)} expositions')
    return sortie + expos

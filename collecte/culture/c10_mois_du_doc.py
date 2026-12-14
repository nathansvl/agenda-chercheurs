"""C10 Mois du film documentaire (Images en bibliothèques), séances dans toute la France en novembre.

Relu le 14/12/2026 :
- robots.txt (Drupal standard) : seuls /core/, /profiles/, /admin/, /search/, /user/... et les fichiers techniques sont
  interdits ; la pagination « ?page=N » du programme est permise ; aucun robot d'IA nommé, pas de Crawl-delay.
- Mentions légales (https://moisdudoc.com/index.php/mentions-legales, mises à jour le 13/07/2020) : éditeur Images en
  bibliothèques, hébergeur, données personnelles. Aucune clause sur la reprise des contenus ni sur les robots.
  Contact : https://moisdudoc.com/index.php/contact

Format : HTML (Drupal). La liste « Tout le programme à venir » (/programme/tout-le-programme, 10 séances par page,
« ?page=N ») donne pour chaque séance : type (« Projection »...), picto « Projection accompagnée », titre, lien vers la
fiche, date et heure (« 03 novembre 2026 à 20h30 »), structure et « (Ville, Région) ». La fiche (plafond PLAFOND, les
séances accompagnées d'abord) ajoute l'adresse (« 10 rue Dumont , 69004 Lyon »), la phrase d'accompagnement
(« En présence de Naguib Allam de l'Association... ») et la présentation du film (pour le tri seulement). Les séances
sans fiche lue gardent la structure et la ville de la liste.
Ce qui est pris : chaque séance comme projection à date unique (c.debat : séance spéciale dans une bibliothèque ou une
salle, souvent avec débat), intervenants seulement si la fiche nomme une personne ; rencontres et conférences en
c.rencontre.

Saison : 27e édition en novembre 2026 (thème « Contre-courant ») : la liste « à venir » est vide au 14/12/2026 (0 sans
erreur). Prochaine édition : 28e, novembre 2027, thème « Passages » (page « La thématique 2027 ») ; dates exactes non
publiées sur le site (le mois entier, d'ordinaire du 1er au 30 novembre). Anomalie relevée : le « programme complet »
2026 du site ne compte que 20 séances, loin des 3 000 annoncées par le CNC ; la saisie se fait peut-être ailleurs
(imagesenbibliotheques.fr), à revérifier à l'ouverture du programme 2027.
"""
import re

from . import commun as c

CODE = 'C10'
SITE = 'https://moisdudoc.com/'
LISTE = SITE + 'programme/tout-le-programme'
PAGES_MAX = 120
PLAFOND = 150
RX_LIGNE = re.compile(r'<div class="views-row">(.*?)</article>', re.S)
RX_DATE = re.compile(r'(\d{1,2})\s+([a-z]+)\s+(\d{4})(?:\s+a\s+(\d{1,2})h(\d{2})?)?', re.I)  # texte sans accents
RENCONTRE = re.compile(r'rencontre|conf[ée]rence|table ronde|d[ée]bat', re.I)


def _date(s):
    m = RX_DATE.search(c.sans_accents(s))
    if not m or m.group(2) not in c.MOIS:
        return None, ''
    try:
        d = c.dt.date(int(m.group(3)), c.MOIS[m.group(2)], int(m.group(1)))
    except ValueError:
        return None, ''
    return d, f'{int(m.group(4)):02d}:{m.group(5) or "00"}' if m.group(4) else ''


def _ville(v):
    """« TOULOUSE » -> « Toulouse », « SAINT-JEAN-DE-LUZ » -> « Saint-Jean-de-Luz » ; une ville déjà en casse mixte reste telle."""
    if v != v.upper():
        return v
    v = v.title()
    return re.sub(r"(?<=[ -])(Le|La|Les|De|Du|Des|Et|Sur|En|Sous|Lès|L'|D')(?=[ -]|')", lambda m: m.group(1).lower(), v)


def _ligne(bloc):
    lien = re.search(r'<h2 class="node-title"><a href="([^"]+)"[^>]*>(.*?)</a>', bloc, re.S)
    if not lien:
        return None
    jour, heure = _date(c.ligne((re.search(r'<time[^>]*>(.*?)</time>', bloc, re.S) or [None, ''])[1]))
    loc = re.search(r'location-title-accroche">\s*<span class="name-loca">(.*?)</span>\s*\(([^,()]+),\s*([^()]+)\)', bloc, re.S)
    return {'lien': c.urllib.parse.urljoin(SITE, lien.group(1)), 'titre': c.ligne(lien.group(2)), 'jour': jour,
            'heure': heure, 'type': c.ligne((re.search(r'field-event-type.*?<p>(.*?)</p>', bloc, re.S) or [None, ''])[1]),
            'accompagnee': 'evenement-picto-accompagne' in bloc,
            'structure': c.ligne(loc.group(1)) if loc else '',
            'ville': _ville(c.ligne(loc.group(2))) if loc else '', 'region': c.ligne(loc.group(3)) if loc else ''}


def _fiche(h):
    """Adresse, phrase d'accompagnement et présentation d'une fiche de séance."""
    i = h.find('You are here')
    t = c.texte(h[i if i >= 0 else 0:])
    lignes = [l.strip() for l in t.split('\n') if l.strip()]
    adresse = next((l for l in lignes if re.search(r'\b\d{5}\s+\S', l) and len(l) < 120), '')
    adresse = re.sub(r'\s+,', ',', adresse)
    phrase = next((l for l in lignes if re.match(r'(en pr[ée]sence|avec|rencontre|d[ée]bat|anim[ée])', l, re.I)), '')
    j = t.find('Pays de production')
    pres = t[j:j + 1500].split('\n', 2)[-1] if j >= 0 else ''
    pres = pres.split('Voir la fiche')[0]
    return adresse, phrase, pres


def _intervenants(phrase):
    m = re.search(r'(?:en pr[ée]sence de|avec|anim[ée]e? par)\s+(.{3,200})', phrase, re.I)
    if not m:
        return ''
    s = m.group(1).strip(' ,;:.')
    return s[:200] if re.search(r'\b[A-ZÉÈ][a-zéèëïç\-]+\s+[A-ZÉÈ][\w\-]+', s) else ''


def collecter(web, journal):
    ia = web.ia_permise(SITE)
    seances, vus = [], set()
    for p in range(PAGES_MAX):
        if web.epuise():
            break
        h = web.get(LISTE + (f'?page={p}' if p else ''), garder=False)
        if not h:
            break
        lignes = [x for x in (_ligne(b) for b in RX_LIGNE.findall(h)) if x and x['lien'] not in vus]
        if not lignes:
            break
        for x in lignes:
            vus.add(x['lien'])
            if x['jour'] and x['jour'] >= c.AUJ:
                seances.append(x)
        if f'?page={p + 1}"' not in h:
            break
    # Fiches : les séances accompagnées d'abord, puis les plus proches dans le temps.
    a_lire = {x['lien'] for x in sorted(seances, key=lambda x: (not x['accompagnee'], x['jour']))[:PLAFOND]}
    sortie = []
    for x in seances:
        adresse, phrase, pres = '', '', ''
        if x['lien'] in a_lire and not web.epuise():
            adresse, phrase, pres = _fiche(web.get(x['lien'], garder=False) or '')
        cp = re.search(r'\b\d{5}\s+(.+)$', adresse)
        ville = x['ville'] or (_ville(cp.group(1).strip()) if cp else '')
        lieu = ', '.join(s for s in [x['structure'], adresse] if s) or x['ville']
        ident = x['lien'].rstrip('/').rsplit('/', 1)[-1]
        if RENCONTRE.search(x['type']):
            e = c.rencontre(CODE, x['titre'], x['jour'], x['lien'], lieu=lieu, ville=ville, typ='rencontre',
                            heure=x['heure'], synopsis=' '.join([phrase, pres]), ia=ia,
                            intervenants=_intervenants(phrase), ident=ident)
        else:
            e = c.debat(CODE, x['titre'], x['jour'], x['lien'], lieu=lieu, ville=ville, heure=x['heure'],
                        synopsis=' '.join([phrase, pres]), ia=ia, intervenants=_intervenants(phrase), ident=ident,
                        film_titre=x['titre'])
        if e:
            sortie.append(e)
    journal(f'  {CODE} Mois du doc : {len(vus)} séances listées, {len(seances)} à venir, {len(a_lire)} fiches lues, '
            f'{len(sortie)} gardées')
    return sortie

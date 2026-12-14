"""C22 Jardin des sciences de l'Université de Strasbourg (Planétarium, musées et jardins universitaires).

Relu le 15/12/2026 :
- robots.txt : « Allow: / », seuls /typo3/ et /typo3conf/ sont interdits ; aucun robot d'IA nommé.
- Mentions légales (https://jardin-sciences.unistra.fr/mentions-legales/) : « Toute reproduction sans autorisation de la
  totalité ou d'une partie qualitativement ou quantitativement substantielle du contenu du site [...] ainsi que la
  réutilisation [...] de la totalité ou d'une partie qualitativement ou quantitativement substantielle du contenu du site
  [...] est illicite. » Même clause que le site central de l'université, déjà lu avec « droits : reserves »
  (agendas_france.json) : on ne reprend que des faits (titre, date, heures, lieu, intervenant nommé) et le lien vers la
  fiche, jamais le texte de présentation (synopsis vide), et seulement les conférences et rencontres, pas tout l'agenda.
Format : HTML (TYPO3, extension news). Pages lues : /programmation/agenda/ et ses pages suivantes (/page-2/ ...) :
thèmes, titre, date (« 16 février 2027 », « 20 février → 7 mars 2027 »), heures, lieu ; puis la fiche de chaque
conférence à venir (150 au plus) pour le nom de l'intervenant (« présentation par Prénom Nom »).
Le flux RSS (/programmation/agenda/feed.xml) ne donne ni thème ni lieu : non retenu.
Pris : thèmes Conférence, Rencontre, Concours (Ma thèse en 180 secondes) -> c.rencontre ; Exposition -> c.expo.
Laissés de côté : séances du Planétarium (spectacles, projections, concerts sous le dôme), visites, ateliers.
"""
import re
import urllib.parse

from . import commun as c

CODE = 'C22'
SITE = 'https://jardin-sciences.unistra.fr'
LIEU_DEFAUT = 'Jardin des sciences, 27 boulevard de la Victoire, 67000 Strasbourg'
MAX_FICHES = 150
MAX_PAGES = 10
RENCONTRE = {'conference': 'conference', 'rencontre': 'rencontre', 'concours': 'rencontre'}
RX_MOIS = '|'.join(sorted(c.MOIS, key=len, reverse=True))


def _date(morceau, annee_defaut=None):
    """« 16 février 2027 », « 20 février », « 25 2027 » : (jour, mois ou None, année ou None)."""
    t = c.sans_accents(morceau)
    j = re.search(r'\b(\d{1,2})\b(?!\d)', t)
    mo = re.search(r'\b(' + RX_MOIS + r')\b', t)
    an = re.search(r'\b(20\d\d)\b', t)
    return (int(j.group(1)) if j else None, c.MOIS[mo.group(1)] if mo else None,
            int(an.group(1)) if an else annee_defaut)


def periode(bloc):
    """Début et fin du bloc « event-date-container » (flèche = période)."""
    parts = re.split(r'us-arrow-right', bloc)
    a = _date(c.ligne(parts[0]))
    b = _date(c.ligne(parts[1])) if len(parts) > 1 else (None, None, None)
    jour, mois, an = a
    mois = mois or b[1]
    an = an or b[2]
    if not (jour and mois and an):
        return None, None
    try:
        debut = c.dt.date(an, mois, jour)
        fin = c.dt.date(b[2] or an, b[1] or mois, b[0]) if b[0] else debut
    except ValueError:
        return None, None
    if fin < debut:
        # « 20 février → 7 mars 2027 » : l'année lue est celle de la fin ; incohérence du site (fin avant début) : date seule.
        if len(parts) > 1 and a[2] is None:
            try:
                debut = debut.replace(year=debut.year - 1)
            except ValueError:
                pass
        if fin < debut:
            fin = debut
    return debut, fin


def lire_liste(web, journal):
    out, url, n = [], f'{SITE}/programmation/agenda/', 0
    while url and n < MAX_PAGES and not web.epuise():
        h = web.get(url, garder=False)
        n += 1
        if not h:
            break
        for art in re.split(r'<article', h)[1:]:
            m = re.search(r'class="news-title">\s*<a href="([^"]+)">(.*?)</a>', art, re.S)
            d = re.search(r'event-date-container">(.*?)</div>', art, re.S)
            if not m or not d:
                continue
            themes = [c.sans_accents(x) for x in re.findall(r'title="Filtrer sur : ([^"]+)"', art)]
            heures = re.search(r'event-hour">(.*?)</div>', art, re.S)
            hh = re.findall(r'\d{1,2}h\d{0,2}', c.ligne(heures.group(1))) if heures else []
            lieu = re.search(r'event-place"[^>]*>(.*?)</div>', art, re.S)
            debut, fin = periode(d.group(1))
            titre = re.sub(r'<span class="invisible-link".*', '', m.group(2), flags=re.S)
            out.append({'lien': urllib.parse.urljoin(SITE, m.group(1)), 'titre': c.ligne(titre), 'themes': themes,
                        'debut': debut, 'fin': fin, 'heure': c.hhmm(hh[0]) if hh else '',
                        'heure_fin': c.hhmm(hh[1]) if len(hh) > 1 else '', 'lieu': c.ligne(lieu.group(1)) if lieu else ''})
        prochaine = [p for p in re.findall(r'href="(/programmation/agenda/page-(\d+)/)"', h) if int(p[1]) == n + 1]
        url = urllib.parse.urljoin(SITE, prochaine[0][0]) if prochaine else None
    journal(f'  {CODE} agenda : {n} pages, {len(out)} dates')
    return out


def ville_de(lieu):
    m = re.search(r'(?:,|\bà)\s*([A-ZÉÈ][^,]+)$', lieu or '')
    return m.group(1).strip() if m else 'Strasbourg'


def intervenant(titre, page):
    """Nom cité « Par Prénom Nom » (titre) ou « présentation par Prénom Nom » / « Avec : ... » (fiche)."""
    for s in (titre, re.sub(r'\s+', ' ', page or '')):
        m = re.search(r'\b(?:[Pp]ar|[Aa]vec\s*:?|anim[ée]+e? par)\s+((?:[A-ZÉÈ][a-zéèëïç\-]+\s+){1,2}[A-ZÉÈ][\w\-]+)', s)
        if m:
            return m.group(1).strip()
    return ''


def collecter(web, journal):
    sortie, fiches, vus = [], 0, set()
    for x in lire_liste(web, journal):
        if (x['lien'], x['debut']) in vus:
            continue
        vus.add((x['lien'], x['debut']))
        if not x['debut'] or (x['fin'] or x['debut']) < c.AUJ:
            continue
        lieu = x['lieu'] or LIEU_DEFAUT
        if 'strasbourg' in c.sans_accents(lieu) and 'jardin des sciences' not in c.sans_accents(lieu) \
                and 'victoire' in c.sans_accents(lieu):
            lieu = 'Jardin des sciences, ' + lieu
        ville = ville_de(lieu)
        if 'annulation' in c.sans_accents(x['titre']) or 'annule' in c.sans_accents(x['titre']):
            continue
        if 'exposition' in x['themes']:
            e = c.expo(CODE, x['titre'], x['debut'], x['fin'], x['lien'], lieu=lieu, ville=ville, ia=False)
            if e:
                sortie.append(e)
            continue
        typ = next((RENCONTRE[t] for t in x['themes'] if t in RENCONTRE), None)
        if not typ or x['debut'] < c.AUJ:
            continue
        page = ''
        if fiches < MAX_FICHES and not web.epuise() and '#' not in x['lien']:
            t = c.texte(web.get(x['lien']) or '')
            fiches += 1
            i = t.find('Vous êtes ici')
            t = t[i:] if i >= 0 else ''
            j = t.find('Informations pratiques')
            page = t[:j] if j > 0 else t[:4000]
        e = c.rencontre(CODE, x['titre'], x['debut'], x['lien'], lieu=lieu, ville=ville, typ=typ, heure=x['heure'],
                        fin=x['heure_fin'], ia=False, intervenants=intervenant(x['titre'], page),
                        ident=f"{x['lien'].rstrip('/').rsplit('/', 1)[-1]}-{x['debut']}")
        if e:
            sortie.append(e)
    journal(f'  {CODE} Jardin des sciences : {len(sortie)} événements à venir ({fiches} fiches lues)')
    return sortie

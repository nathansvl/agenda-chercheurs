"""SP14 Métropole Toulon Provence Méditerranée : concertations et réunions publiques de l'agenda de metropoletpm.fr.

Accord écrit de la Métropole, reçu le 14/12/2026 (service de la Métropole, en réponse à la demande DA02 du 09/12/2026) :
« vous pouvez sans problème récupérer les informations pour les concertations et réunions publiques. Nous ne disposons pas
de flux RSS. » Périmètre tenu ici : ces deux natures et rien d'autre. Spectacles, expositions, dons du sang, séances du
conseil métropolitain (rangées « Congrès » par la Métropole) restent hors de l'accord et ne sont jamais repris.

Lecture, sans IA (robots.txt relu le 14/12/2026 : /agenda?* interdit, donc aucune pagination de la liste ; /sitemap.xml et
les fiches /agenda/<nom> permis ; pas de Crawl-delay, une page par seconde au plus par la classe Web) :
  1. le plan du site donne toutes les fiches /agenda/… (72 le 14/12/2026) et leur date de mise à jour ;
  2. une fiche dont la date n'a pas bougé depuis le passage précédent, et qui n'était pas retenue, n'est pas relue ;
  3. les autres sont lues (cache ETag, 304 sinon) : en-tête (titre, date, natures, commune) et blocs à pictogramme
     (#time : horaires, #marker : lieu).
Retenue si une nature de l'en-tête ou le titre dit « concertation » ou « réunion publique ».
Faits seulement : titre, date, heure, lieu, commune, lien vers la fiche de la Métropole (http ou https). Aucun texte
recopié, aucun résumé. Le 14/12/2026, aucune concertation ni réunion publique n'était à venir dans l'agenda : la source
rapportera dès la première.
"""
import html
import re

from . import commun

BASE = 'https://metropoletpm.fr'
PLAN = BASE + '/sitemap.xml'
PRODUCTEUR = 'Métropole Toulon Provence Méditerranée'
CLE_ETAT = '__sp14_metropoletpm__'  # dans le cache de Web : {url: [lastmod, retenue]}
NATURE = re.compile(r'\bconcertations?\b|\breunions? publiques?\b')


def plan_agenda(xml):
    """[(url, lastmod)] des fiches /agenda/<nom> du plan du site (http ou https seulement, sur metropoletpm.fr)."""
    out = []
    for bloc in re.findall(r'<url>(.*?)</url>', xml or '', re.S):
        loc = re.search(r'<loc>\s*(.*?)\s*</loc>', bloc, re.S)
        if not loc:
            continue
        u = html.unescape(loc.group(1)).strip()
        if not re.fullmatch(r'https?://(www\.)?metropoletpm\.fr/agenda/[A-Za-z0-9_-]+', u):
            continue
        lm = re.search(r'<lastmod>\s*(.*?)\s*</lastmod>', bloc, re.S)
        out.append((u, lm.group(1).strip() if lm else ''))
    return out


def _texte(h):
    h = re.sub(r'<br\s*/?>', '\n', h or '')
    h = html.unescape(re.sub(r'<[^>]+>', ' ', h)).replace('\xa0', ' ')
    return '\n'.join(re.sub(r'\s+', ' ', l).strip() for l in h.split('\n') if l.strip())


def lire_fiche(url, page):
    """Faits de la fiche : {titre, quand, natures, commune, horaires, lieu}, ou None si la page n'a pas l'en-tête attendu."""
    m = re.search(r'<main\b.*?</main>', page or '', re.S)
    s = m.group(0) if m else (page or '')
    h1 = re.search(r'<h1\b[^>]*>(.*?)</h1>', s, re.S)
    if not h1:
        return None
    titre = commun.ligne(_texte(h1.group(1)))
    reste = s[h1.end():]
    fin_tete = reste.find('</section>')
    tete = reste[:fin_tete] if fin_tete >= 0 else reste[:6000]
    quand = re.search(r'<div[^>]*>\s*([^<]*\d{4})\s*</div>', tete)
    paras = [commun.ligne(_texte(p)) for p in re.findall(r'<p\b[^>]*>(.*?)</p>', tete, re.S)]
    paras = [p for p in paras if p]
    # En-tête : natures, puis la commune (ou « Plusieurs communes »), puis parfois l'organisateur.
    natures, commune = [], ''
    for p in paras:
        if commune_de(p) or commun.normaliser(p) == 'plusieurs communes':
            commune = p
            break
        natures.append(p)
    corps = reste[fin_tete:] if fin_tete >= 0 else ''
    blocs = {}
    for nom, contenu in re.findall(r'<svg\b[^>]*>\s*<use[^>]*#([a-z-]+)["\'][^>]*>.*?</svg>(.*?)(?=<svg\b|$)', corps[:20000], re.S):
        if nom not in blocs:
            # Le bloc s'arrête à son premier paragraphe (ou à son premier lien) : le texte de présentation qui suit le
            # dernier pictogramme n'en fait pas partie.
            fin = re.search(r'</p>|<a\b', contenu)
            blocs[nom] = _texte(contenu[:fin.start()] if fin else contenu[:2000])
    return {'titre': titre, 'quand': commun.ligne(quand.group(1)) if quand else '', 'natures': natures, 'commune': commune,
            'horaires': blocs.get('time', ''), 'lieu': commun.ligne(blocs.get('marker', '').replace('\n', ', '))}


def commune_de(t):
    return commun.commune_var(t) or None


def retenue(faits):
    """Concertation ou réunion publique, d'après les natures données par la Métropole ou le titre."""
    if not faits:
        return False
    return any(NATURE.search(commun.normaliser(x)) for x in faits['natures'] + [faits['titre']])


def sortie_de(url, faits):
    """Une sortie pro (format de commun.sortie), ou None si la fiche n'est pas retenue ou si rien n'est à venir."""
    if not retenue(faits) or not re.match(r'https?://', url):
        return None
    periodes = commun.dates_texte(faits['quand']) or commun.dates_texte(faits['horaires'])
    if not periodes:
        return None
    h1, h2 = commun.heures(re.sub(r'\b\d{4}\b', '', faits['horaires']))
    c = commun.commune_var(faits['commune']) or commun.commune_dans_texte(faits['lieu'])
    if not c:
        return None  # « Plusieurs communes » sans lieu nommé : rien à placer sur la carte
    return commun.sortie('sp14', url.rstrip('/').rsplit('/', 1)[-1], faits['titre'],
                         [(a, b, h1, h2 if a == b else '') for a, b in periodes], lien=url, producteur=PRODUCTEUR,
                         source_url=BASE + '/agenda', lieu=faits['lieu'], ville=c['nom'], lat=c['lat'], lon=c['lon'],
                         categories=faits['natures'], theme_defaut='pro.institutions')


def collecter(web, geo, journal):
    from .html_simple import _trop_long
    xml = web.get(PLAN, garder=True)
    if xml is None:
        return [], {'sp14': 'plan du site illisible ou refusé'}
    fiches = plan_agenda(xml)
    etat = web.cache.get(CLE_ETAT) if isinstance(web.cache.get(CLE_ETAT), dict) else {}
    nouvel, sortie, lues, gardees = {}, [], 0, 0
    for url, lastmod in fiches:
        avant = etat.get(url)
        if avant and lastmod and avant[0] == lastmod and not avant[1]:
            nouvel[url] = avant  # inchangée depuis le passage précédent et hors périmètre : pas relue
            continue
        if _trop_long():
            break
        page = web.get(url, garder=True)
        lues += 1
        faits = lire_fiche(url, page) if page else None
        ok = retenue(faits)
        if page is not None:
            nouvel[url] = [lastmod, ok]
        if ok:
            gardees += 1
            e = sortie_de(url, faits)
            if e:
                sortie.append(e)
    web.cache[CLE_ETAT] = nouvel
    journal(f'  sp14 Métropole TPM : {len(fiches)} fiches au plan, {lues} lues, {gardees} concertations ou réunions publiques, '
            f'{len(sortie)} à venir')
    return sortie, {}

"""SP09 CFA du Bâtiment PACA : flux RSS des actualités (09/12/2026), en faits et lien seulement.

Le flux publie des articles, pas des événements : seuls deux genres d'articles annoncent des dates, lues dans leur texte.
- « journées portes ouvertes » qui nomment le centre de Toulon : chaque ligne « Mercredi 17 février 2027 : 9h-16h » est une
  séance ;
- « remises de diplômes » : la ligne « Toulon : 15 décembre ».
Le lieu est l'adresse du CFA de Toulon, lue sur sa page (« 450 rue François Arago … 83130 La Garde »).
(Le flux du Pôle Mer, SP11, ne donne que la date de publication : il est lu en HTML, html_simple.py.)
"""
import html
import re

from . import commun

CFA = 'https://www.cfadubatiment.fr'


def items(flux):
    sortie = []
    for it in re.findall(r'<item>(.*?)</item>', flux or '', re.S):
        def b(n):
            m = re.search(r'<' + n + r'[^>]*>(.*?)</' + n + '>', it, re.S)
            v = m.group(1) if m else ''
            v = re.sub(r'^\s*<!\[CDATA\[(.*)\]\]>\s*$', r'\1', v, flags=re.S)
            return html.unescape(v).strip()
        sortie.append({'titre': commun.ligne(b('title')), 'lien': b('link'), 'texte': commun.ligne(b('content:encoded') or b('description')),
                       'categories': [commun.ligne(re.sub(r'<!\[CDATA\[(.*?)\]\]>', r'\1', c)) for c in re.findall(r'<category>(.*?)</category>', it, re.S)]})
    return sortie


def adresse_toulon(page):
    m = re.search(r'CFA du Bâtiment Toulon\s+(\d+[^<]{5,80}?)\s+(83\d{3})\s+([A-Za-zÀ-ÿ\' -]+?)\s*\(Var\)', commun.ligne(page or ''))
    if not m:
        return None
    c = commun.commune_var(m.group(3).strip(), m.group(2))
    return (f'CFA du Bâtiment Toulon, {m.group(1).strip()}, {m.group(2)} {m.group(3).strip()}', c) if c else None


_LIGNE_JPO = re.compile(r'\b(\d{1,2})(?:er)?\s+(' + '|'.join(sorted(commun.MOIS, key=len, reverse=True)) + r')\s+(\d{4})\s*[:|]\s*'
                        r'(\d{1,2})\s*h\s*(\d{2})?\s*[-–]\s*(\d{1,2})\s*h\s*(\d{2})?')


def sorties(flux, adresse):
    if not adresse:
        return []
    lieu, c = adresse
    out = []
    for it in items(flux):
        t = commun.normaliser(it['titre'])
        txt = it['texte']
        if 'portes ouvertes' in t and 'toulon' in commun.normaliser(txt + ' ' + ' '.join(it['categories'])):
            periodes = []
            for m in _LIGNE_JPO.finditer(commun.sans_accents(txt)):
                try:
                    d = commun.dt.date(int(m.group(3)), commun.MOIS[m.group(2)], int(m.group(1)))
                except ValueError:
                    continue
                periodes.append((d, d, f'{int(m.group(4)):02d}:{int(m.group(5) or 0):02d}', f'{int(m.group(6)):02d}:{int(m.group(7) or 0):02d}'))
            titre = 'Journées portes ouvertes du CFA du Bâtiment de Toulon'
        elif re.search(r'remises? de diplomes', t):
            m = re.search(r'\bToulon\s*:\s*([^A-Z]{3,30}?)(?=\s+[A-Z]|$)', txt)
            periodes = [(a, b, '', '') for a, b in commun.dates_texte(m.group(1))] if m else []
            titre = 'Remise des diplômes du CFA du Bâtiment de Toulon'
        else:
            continue
        slug = it['lien'].rstrip('/').rsplit('/', 1)[-1][:60]
        e = commun.sortie('sp09', slug, titre, periodes, lien=it['lien'], producteur='CFA du Bâtiment Provence-Alpes-Côte d\'Azur',
                          source_url=CFA + '/actualites-toulon/', lieu=lieu, ville=c['nom'], lat=c['lat'], lon=c['lon'],
                          categories=['bâtiment', 'apprentissage'], theme_defaut='pro.formation.alternance')
        if e:
            out.append(e)
    return out


def cfa(web, geo, journal):
    flux = web.get(CFA + '/feed/', garder=True)
    if flux is None:
        return [], {'sp09': 'flux illisible'}
    page = web.get(CFA + '/btp-cfa-toulon/', garder=True)
    adr = adresse_toulon(page)
    if not adr:
        return [], {'sp09': 'adresse du CFA de Toulon introuvable'}
    x = sorties(flux, adr)
    journal(f'  sp09 CFA du Bâtiment : {len(x)} annonces datées pour Toulon')
    return x, {}

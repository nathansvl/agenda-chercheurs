"""S21 Club Antarès, observatoire astronomique de La Seyne-sur-Mer : flux RSS du site WordPress.

Relu le 14/12/2026 : robots.txt n'interdit que /wp-admin/ ; pas de conditions d'utilisation publiées. Environ six soirées
publiques par an ; aucune à venir le 14/12/2026 (la dernière annoncée : 19/09/2026), la source rapportera dès la suivante.

Le flux donne seulement le titre daté (« Soirée astronomie samedi 19 septembre 2026 », parfois sans l'année : on la tire de
la date de publication) ; l'horaire, le programme et la réservation sont dans l'article, lu seulement pour une soirée à venir.
Lieu par défaut : l'observatoire, 193 chemin des Eaux (page /ou-sommes-nous/) ; « Sablettes » dans l'article la déplace sur
la plage des Sablettes (soirée On the Moon again).
"""
import datetime as dt
import html
import re

FLUX = 'http://observatoireantares.fr/feed/'
SOURCE = 'club-antares'
OBSERVATOIRE = {'lieu': 'Observatoire du club Antarès, 193 chemin des Eaux', 'ville': 'La Seyne-sur-Mer',
                'lat': 43.09992, 'lon': 5.87281}
SABLETTES = {'lieu': 'Plage des Sablettes', 'ville': 'La Seyne-sur-Mer', 'lat': None, 'lon': None}  # point de la commune
MOIS = {m: i + 1 for i, m in enumerate(['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout',
                                        'septembre', 'octobre', 'novembre', 'decembre'])}


def _sa(s):
    return (s or '').lower().replace('é', 'e').replace('è', 'e').replace('û', 'u').replace('ô', 'o').replace('à', 'a')


def date_du_titre(titre, publie):
    """« … samedi 19 septembre 2026 » -> date ; sans année, celle de la publication (ou la suivante si le mois est passé)."""
    m = re.search(r'\b(\d{1,2})(?:er)?\s+(' + '|'.join(MOIS) + r')\b(?:\s+(\d{4}))?', _sa(titre))
    if not m:
        return None
    j, mo = int(m.group(1)), MOIS[m.group(2)]
    an = int(m.group(3)) if m.group(3) else (publie.year + (1 if publie and mo < publie.month else 0) if publie else None)
    try:
        return dt.date(an, mo, j)
    except (TypeError, ValueError):
        return None


def article_texte(page):
    a = re.search(r'<article\b.*?</article>', page or '', re.S)
    s = re.sub(r'<(script|style)\b.*?</\1>', ' ', a.group(0) if a else '', flags=re.S)
    s = re.sub(r'<br\s*/?>|</p>|</li>|</h\d>', '\n', s)
    s = html.unescape(re.sub(r'<[^>]+>', ' ', s))
    s = re.sub(r'Cette entrée a été publiée.*', '', s, flags=re.S)
    return '\n'.join(re.sub(r'\s+', ' ', l).strip() for l in s.split('\n') if l.strip())


def faits_article(texte, vc):
    """heure, prix, gratuit, lien de réservation, lieu (fonction pure)."""
    h = re.search(r'\b(?:à|a|dès|des)\s*(\d{1,2}\s*h\s*\d{0,2})', texte)
    prix = ''
    tarifs = re.findall(r'\d+(?:[.,]\d+)?\s*€[^.\n]{0,40}', texte)
    if tarifs:
        prix = ', '.join(t.strip(' ,;') for t in tarifs[:3])
    gratuit = True if re.search(r'\bgratuit', texte, re.I) and not tarifs else (False if tarifs else None)
    resa = re.search(r'https?://(?:www\.)?helloasso\.com/\S+', texte)
    lieu = SABLETTES if re.search(r'sablettes', texte, re.I) else OBSERVATOIRE
    return {'heure': vc.hhmm(h.group(1).replace(' ', '')) if h else '', 'prix': prix, 'gratuit': gratuit,
            'reservation_lien': resa.group(0).rstrip('.,)') if resa else '', **lieu}


def items(flux):
    out = []
    for it in re.findall(r'<item>(.*?)</item>', flux or '', re.S):
        def b(nom):
            m = re.search(rf'<{nom}>(?:<!\[CDATA\[)?(.*?)(?:\]\]>)?</{nom}>', it, re.S)
            return html.unescape(m.group(1).strip()) if m else ''
        try:
            publie = dt.datetime.strptime(b('pubDate')[5:16], '%d %b %Y').date()
        except ValueError:
            publie = None
        out.append({'titre': b('title'), 'lien': b('link'), 'publie': publie})
    return out


def sortie_de(it, page, vc):
    d = date_du_titre(it['titre'], it['publie'])
    if not d or d < vc.AUJ:
        return None
    texte = article_texte(page) if page else ''
    f = faits_article(texte, vc)
    dd = vc.periodes_vers_dates([(d, None, f['heure'], '')])
    if not dd:
        return None
    slug = re.sub(r'\W+', '-', it['lien'].rstrip('/').rsplit('/', 1)[-1])[:60]
    titre = it['titre'] if not it['titre'].isupper() else it['titre'].capitalize()
    e = {'id': f'var-antares-{slug}', 'titre': titre, **dd, 'lieu': f['lieu'], 'ville': f['ville'],
         'lat': f['lat'], 'lon': f['lon'], 'resume': vc.couper(texte), 'lien': it['lien'], 'prix': f['prix'],
         'gratuit': f['gratuit'], 'producteur': 'Club Antarès, observatoire astronomique de La Seyne',
         'source_url': 'http://observatoireantares.fr/', 'source_maj': it['publie'].isoformat() if it['publie'] else None,
         'pays': 'FR'}
    if f['reservation_lien']:
        e['reservation'], e['reservation_lien'] = 'reservation', f['reservation_lien']
    # « astronomie » et « observation du ciel » rangent la soirée dans sciences.astronomie (var-thematiques.json).
    vc.finir(e, SOURCE, ['Astronomie', 'Observation du ciel', 'Soirée astronomie'], texte)
    if e['type'] not in ('conference', 'nature'):
        e['type'] = 'conference'
        e['familles'] = ['expos']
    return e


def collecter(web, journal, vc):
    flux = web.get(FLUX, garder=True)
    if flux is None:
        return [], {SOURCE: 'flux illisible ou refusé'}
    sortie = []
    tous = items(flux)
    for it in tous:
        d = date_du_titre(it['titre'], it['publie'])
        if not d or d < vc.AUJ:
            continue
        page = web.get(it['lien'], garder=True)
        e = sortie_de(it, page, vc)
        if e:
            sortie.append(e)
    journal(f'  club-antares : {len(tous)} articles dans le flux, {len(sortie)} soirées à venir')
    return sortie, {}

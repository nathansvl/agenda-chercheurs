"""M04 Ville de Pierrefeu-du-Var, rendez-vous sportifs : flux RSS https://www.pierrefeu-du-var.fr/feed/rss-evenements
(une requête, dates dans ev:startdate et ev:enddate).

Relu le 14/12/2026 : robots.txt « Disallow: » vide (tout permis). Mentions légales : la reproduction « des données du
site » est réservée à l'usage privé ; aucune exigence d'accord écrit pour des faits, donc on ne reprend que les faits
(titre, date, heure) et le lien de la fiche, aucun texte ni image ; source ajoutée à SANS_IA.
Seuls les rendez-vous sportifs sont gardés (matchs à domicile, tournois, course, jeu provençal) : le reste de l'agenda
(cinéma, lotos, cérémonies) sort du périmètre mer et sport.
"""
import datetime as dt
import html
import re

from . import commun

FLUX = 'https://www.pierrefeu-du-var.fr/feed/rss-evenements'
SOURCE = 'ville-pierrefeu'
SPORT = re.compile(r'\b(football|rugby|basket|volley|handball|tennis|tournoi|semi|marathon|trail|course|cross|rando|vtt|velo|'
                   r'cyclo|jeu provencal|petanque|boules|tete a tete|triathlon|natation|judo|karate|gym|match|vs|face (a|au|aux))\b')
# LOG20 (revue du 14/12/2026) : une course aux œufs ou de caisses à savon n'est pas une épreuve sportive.
PAS_SPORT = re.compile(r'\bloto\b|\bbourse\b|\bforum\b|\bcourses? aux\b|\bcaisses? a savon\b|\bgarcons de cafe\b|\bchasses? aux oeufs\b')
CATEGORIES = [('jeu provencal|petanque|tete a tete|boules', 'Pétanque'), ('football', 'Football'), ('rugby', 'Rugby'),
              ('basket', 'Basket'), ('volley', 'Volley-ball'), ('handball', 'Handball')]


def _sa(s):
    return commun.sans_accents(s).lower()


def date_heure(v):
    """« Sun, 20 Dec 2026 15:00:00 +0100 » -> (date, '15:00'), heure de Paris telle que publiée."""
    m = re.search(r'(\d{1,2}) (\w{3}) (\d{4}) (\d{2}):(\d{2})', v or '')
    if not m:
        return None, ''
    mois = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].index(m.group(2)) + 1
    return dt.date(int(m.group(3)), mois, int(m.group(1))), f'{m.group(4)}:{m.group(5)}'


def lire(xml, vc):
    """Flux RSS -> sorties sportives à venir (fonction pure)."""
    vc.SANS_IA.add(SOURCE)
    com = commun.commune('Pierrefeu-du-Var')
    sortie = []
    for it in re.findall(r'<item>(.*?)</item>', xml or '', re.S):
        t = re.search(r'<title>(.*?)</title>', it, re.S)
        lien = re.search(r'<link>(.*?)</link>', it, re.S)
        guid = re.search(r'event-(\d+)-', it)
        if not (t and lien and guid):
            continue
        titre = html.unescape(re.sub(r'<!\[CDATA\[|\]\]>', '', t.group(1))).strip()
        cle = _sa(titre)
        if not SPORT.search(cle) or PAS_SPORT.search(cle):
            continue
        d1, h1 = date_heure((re.search(r'<ev:startdate>(.*?)<', it) or [None, ''])[1])
        d2, h2 = date_heure((re.search(r'<ev:enddate>(.*?)<', it) or [None, ''])[1])
        dd = vc.periodes_vers_dates([(d1, d2, h1, h2 if d2 == d1 else '')])
        if not dd:
            continue
        cats = [c for motif, c in CATEGORIES if re.search(motif, cle)] + commun.themes_sport(titre, defaut=False)
        e = {'id': f'var-{SOURCE}-{guid.group(1)}', 'titre': titre, **dd, 'lieu': '', 'ville': com['ville'],
             'lat': com['lat'], 'lon': com['lon'], 'resume': '', 'lien': lien.group(1).strip(), 'prix': '', 'gratuit': None,
             'producteur': 'Ville de Pierrefeu-du-Var', 'source_url': 'https://www.pierrefeu-du-var.fr/agenda/'}
        e = vc.finir(e, SOURCE, cats, '')
        e['type'] = 'sport'
        if 'sport' not in e['familles']:
            e['familles'] = ['sport'] + [f for f in e['familles'] if f != 'marches']
        e['_ferme'] = True
        sortie.append(e)
    return sortie


def collecter(web, journal, vc):
    xml = web.get(FLUX, {'Accept': 'application/rss+xml'}, garder=True)
    if xml is None:
        return [], {SOURCE: 'flux illisible ou interdit'}
    x = lire(xml, vc)
    journal(f'  {SOURCE} : {len(x)} rendez-vous sportifs à venir')
    return x, {}

"""M05 Ville de Bandol, rendez-vous de mer et de sport : API WordPress https://www.bandol.fr/wp-json/wp/v2/evenement, puis
la fiche de chaque titre retenu (date et heure dans son lien « ajouter à Google Agenda », lieu dans son étiquette).

Relu le 14/12/2026 : robots.txt « Disallow: » vide (tout permis). Mentions légales (gabarit Inovagora, comme Bormes) :
la reproduction du contenu (logo, photos, images, textes) est réservée à la copie privée ; on ne reprend que les faits
(titre, date, heure, lieu) et le lien, aucun texte ni image ; source ajoutée à SANS_IA.
Seuls les titres de mer ou de sport sont gardés (surf, régate, foil, nettoyage de plage, cross, course, pétanque...) : on
n'ouvre la fiche que pour eux (une dizaine de requêtes). Un titre « ANNULÉ » ou « Reporté » est écarté.
"""
import datetime as dt
import html
import json
import re

from . import commun

BASE = 'https://www.bandol.fr'
API = BASE + '/wp-json/wp/v2/evenement?per_page=100&_fields=id,link,title,modified&page='
SOURCE = 'ville-bandol'
MER_SPORT = re.compile(r'\b(surf|regates?|voile|foil|kayak|paddle|plongee|nage|baignade|bain|plage|nettoyage|mer|nautique|'
                       r'cross|course|run|trail|marathon|rando\w*|marche|velo|cyclo|vtt|rollers?|petanque|tournoi|triathlon|'
                       r'swimrun|aviron|peche)\b')
EXCLU = re.compile(r'\b(annulee?|reporte|promenade en mer)\b')  # promenade en mer : sortie commerciale, ici annulée
CATS = [(r'surf|foil', 'Surf'), (r'regate|voile', 'Voile'), (r'nettoyage', 'Nettoyage de plage'), (r'petanque', 'Pétanque'),
        (r'rollers?', 'Roller'), (r'peche', 'Pêche')]


def _cle(s):
    return re.sub(r'\s+', ' ', commun.sans_accents(s).lower())


def retenu(titre):
    t = _cle(titre)
    return bool(MER_SPORT.search(t)) and not EXCLU.search(t)


def faits_de(page):
    """Fiche -> (date début, date fin, heure, lieu) d'après le lien Google Agenda et l'étiquette de lieu (fonction pure).
    Le site écrit l'heure locale suivie d'un « Z UTC » de façade : 20h30 affiché donne 20270210T203000Z."""
    m = re.search(r'google\.com/calendar/event\?[^"]*?dates=(\d{8})(?:T(\d{2})(\d{2}))?[^/"]*/(\d{8})?', page or '')
    if not m:
        return None
    d1 = dt.datetime.strptime(m.group(1), '%Y%m%d').date()
    d2 = dt.datetime.strptime(m.group(4), '%Y%m%d').date() if m.group(4) else d1
    if m.group(4) and not m.group(2):
        d2 = d2 - dt.timedelta(days=1)  # fin exclusive d'une journée entière
    if m.group(2) and d2 == d1 + dt.timedelta(days=1):
        d2 = d1  # « jusqu'au lendemain » sans heure : une soirée, pas deux jours
    heure = f'{m.group(2)}:{m.group(3)}' if m.group(2) and m.group(2) + m.group(3) != '0000' else ''
    lieu = re.search(r'class="tag tag-place[^"]*">([^<]+)<', page)
    return d1, max(d1, d2), heure, html.unescape(lieu.group(1)).strip() if lieu else ''


def sortie_de(item, page, vc):
    titre = html.unescape(re.sub(r'<[^>]+>', '', item['title']['rendered'])).replace('\xa0', ' ').strip()
    f = faits_de(page)
    if not f or not retenu(titre):
        return None
    d1, d2, heure, lieu = f
    dd = vc.periodes_vers_dates([(d1, d2, heure, '')])
    if not dd:
        return None
    com = commun.commune('Bandol')
    t = _cle(titre)
    cats = [c for motif, c in CATS if re.search(motif, t)]
    if re.search(r'cross|course|run|trail|marathon|rando|marche|velo|cyclo|vtt|triathlon|swimrun', t):
        cats += commun.themes_sport(titre, defaut=False)
    e = {'id': f'var-{SOURCE}-{item["id"]}', 'titre': titre, **dd, 'lieu': lieu, 'ville': com['ville'], 'lat': com['lat'],
         'lon': com['lon'], 'resume': '', 'lien': item['link'], 'prix': '', 'gratuit': None, 'producteur': 'Ville de Bandol',
         'source_maj': str(item.get('modified', ''))[:10] or None, 'source_url': BASE + '/agenda/'}
    e = vc.finir(e, SOURCE, cats, '')
    commun.marquer_mer(e)
    if re.search(r'cross|course|run|trail|regate|surf|foil|petanque|tournoi|rollers?|triathlon', t) and 'sport' not in e['familles']:
        e['familles'] = ['sport'] + [x for x in e['familles'] if x != 'marches']
    e['_ferme'] = True
    return e


def collecter(web, journal, vc):
    vc.SANS_IA.add(SOURCE)
    items = []
    for n in range(1, 5):
        corps = web.get(API + str(n), {'Accept': 'application/json'})
        try:
            lot = json.loads(corps) if corps else []
        except ValueError:
            lot = []
        if not isinstance(lot, list) or not lot:
            break
        items += lot
        if len(lot) < 100:
            break
    if not items:
        return [], {SOURCE: 'API illisible ou interdite'}
    garde = [it for it in items if retenu(html.unescape(it['title']['rendered']))]
    sortie = []
    for it in garde:
        e = sortie_de(it, web.get(it['link'], garder=True), vc)
        if e:
            sortie.append(e)
    journal(f'  {SOURCE} : {len(sortie)} à venir sur {len(garde)} titres de mer ou de sport ({len(items)} fiches)')
    return sortie, {}

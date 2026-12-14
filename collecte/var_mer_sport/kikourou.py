"""M01 Kikourou, calendrier des courses à pied : export iCal public du Var (https://www.kikourou.net/calendrier/export.php?dep=83).

Relu le 14/12/2026 : robots.txt permet /calendrier/ pour « * » ; il interdit nommément des robots d'IA et d'indexation
(anthropic, claude, ChatGPT, gptbot, perplexity, crawler, spider, curl, wget...), pas notre robot. Mentions légales sans
clause contre la reprise. Le site se méfie des robots d'IA : on le traite comme les villes de Bormes et du Lavandou,
faits et lien seulement (titre, date, heure, commune, distances, lien de la fiche), aucune page lue, aucun texte pour un
modèle (source ajoutée à SANS_IA de var_collecte.py). Contact : webmaster@kikourou.net.

L'export donne une ligne par distance (« Trail du Fenouillet - 14 km », « Trail du Fenouillet - 8.5 km ») : une seule
sortie par épreuve, jour et commune, avec la liste des distances. Heures en UTC (« Z ») ramenées à l'heure de Paris. Les
épreuves sans date (1970-01-01) sont laissées de côté. Environ cinq mois d'avance.
"""
import datetime as dt
import re

from . import commun

URL = 'https://www.kikourou.net/calendrier/export.php?dep=83'
SOURCE = 'kikourou'


def lire(corps, vc):
    """Texte iCal -> sorties (fonction pure, testée dans tests/var_mer_sport_test.py)."""
    vc.SANS_IA.add(SOURCE)
    groupes = {}
    for ev in vc.ics_evenements(corps):
        v = ev.get('DTSTART', ('', ''))[1]
        m = re.match(r'(\d{8})T(\d{6})(Z?)', v)
        if not m or v.startswith('1970'):
            continue
        d = dt.datetime.strptime(m.group(1) + m.group(2), '%Y%m%d%H%M%S')
        if m.group(3):
            d = commun.utc_vers_paris(d)
        if d.date() < vc.AUJ:
            continue
        resume = commun.demojibake(vc.ics_texte(ev.get('SUMMARY', ('', ''))[1]))
        # « Nom - 14 km (Commune - Var) »
        mm = re.match(r'^(.*?)\s*\(([^()]*?)\s*-\s*Var\)\s*$', resume)
        nom, lieu = (mm.group(1), mm.group(2)) if mm else (resume, commun.demojibake(vc.ics_texte(ev.get('LOCATION', ('', ''))[1])).replace('(Var)', ''))
        md = re.match(r'^(.*?)\s+-\s+(\d+(?:[.,]\d+)?\s*km.*|Classic|Half|Ultra|Duo.*)$', nom)
        base, distance = (md.group(1), md.group(2)) if md else (nom, '')
        lien = ev.get('DESCRIPTION', ('', ''))[1].strip()
        if not re.match(r'https?://', lien):
            continue
        k = (commun.cle(base), d.date(), commun.cle(lieu))
        g = groupes.setdefault(k, {'noms': [], 'distances': [], 'heures': [], 'liens': [], 'uids': [], 'lieu': lieu.strip(),
                                    'maj': ev.get('LAST-MODIFIED', ('', ''))[1][:8]})
        g['noms'].append(base.strip())
        if distance:
            g['distances'].append(distance.strip())
        g['heures'].append(d.strftime('%H:%M'))
        g['liens'].append(lien)
        g['uids'].append(ev.get('UID', ('', ''))[1])
    sortie = []
    for (_, jour, _), g in sorted(groupes.items(), key=lambda x: (x[0][1], x[0][0])):
        titre = commun.plus_accentue(g['noms'])
        c = commun.commune(g['lieu'])
        if not c:
            continue  # hors du Var ou commune inconnue
        dd = vc.periodes_vers_dates([(jour, None, min(g['heures']) if min(g['heures']) != '00:00' else '', '')])
        if not dd:
            continue
        distances = ', '.join(dict.fromkeys(x.replace('.', ',') for x in g['distances'] if re.search(r'\d\s*km', x)))
        maj = g['maj']
        e = {'id': f'var-{SOURCE}-{g["uids"][0]}', 'titre': titre, **dd, 'lieu': '', 'ville': c['ville'], 'lat': c['lat'],
             'lon': c['lon'], 'resume': f'Distances : {distances}.' if distances else '', 'lien': g['liens'][0], 'prix': '',
             'gratuit': None, 'producteur': 'Kikourou, calendrier des courses à pied',
             'source_maj': f'{maj[0:4]}-{maj[4:6]}-{maj[6:8]}' if len(maj) == 8 else None,
             'source_url': 'https://www.kikourou.net/calendrier/'}
        e = vc.finir(e, SOURCE, commun.themes_sport(titre + ' ' + distances), '')
        if e['type'] not in ('sport', 'nature'):
            e['type'] = 'sport'
        if 'sport' not in e['familles']:
            e['familles'] = ['sport'] + [f for f in e['familles'] if f != 'marches']
        e['_ferme'] = True
        sortie.append(e)
    return sortie


def collecter(web, journal, vc):
    corps = web.get(URL, {'Accept': 'text/calendar'}, garder=True)
    if corps is None:
        return [], {SOURCE: 'export iCal illisible ou interdit'}
    x = lire(corps, vc)
    journal(f'  {SOURCE} : {len(x)} épreuves à venir')
    return x, {}

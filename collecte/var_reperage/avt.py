"""S14 Société des Amis du Vieux Toulon et de sa région : visites guidées et conférences (site Wix).

Relu le 14/12/2026 : robots.txt autorise tout (sauf les adresses « ?lightbox= ») ; aucune condition d'utilisation publiée.
Le site n'a ni flux ni iCal : les événements sont écrits en JSON dans la page même (<script id="wix-warmup-data">), avec la
date en heure de Paris déjà mise en forme (« 20 avril 2027 », « 18:00 ») qu'on lit telle quelle.
Le 14/12/2026 : 4 visites (gratuites, sur réservation) et 5 conférences à venir, page « sorties » vide.

Les conférences s'appellent « Conférence 2704 » sur le site : le vrai sujet est entre guillemets dans la description
(« “Les canons de la Convention…” par David Brugiati… »), il devient le titre.
"""
import json
import re

SITE = 'https://www.amisduvieuxtoulon.fr'
PAGES = [('visites', SITE + '/visites-guid%C3%A9es'), ('conferences', SITE + '/conf%C3%A9rences'), ('sorties', SITE + '/sorties')]
SOURCE = 'amis-vieux-toulon'
PRODUCTEUR = 'Société des Amis du Vieux Toulon et de sa région'
MOIS = {m: i + 1 for i, m in enumerate(['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
                                        'septembre', 'octobre', 'novembre', 'décembre'])}


def evenements_wix(page):
    m = re.search(r'<script type="application/json" id="wix-warmup-data">(.*?)</script>', page or '', re.S)
    if not m:
        return []
    try:
        j = json.loads(m.group(1))
    except ValueError:
        return []
    out = []

    def walk(x):
        if isinstance(x, dict):
            if isinstance(x.get('events'), dict) and isinstance(x['events'].get('events'), list):
                out.extend(x['events']['events'])
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    walk(j.get('appsWarmupData', {}))
    vus, uniques = set(), []
    for e in out:
        if e.get('id') not in vus:
            vus.add(e.get('id'))
            uniques.append(e)
    return uniques


def date_fr(s):
    import datetime as dt
    m = re.match(r'(\d{1,2})(?:er)?\s+(\S+)\s+(\d{4})', (s or '').strip().lower())
    if not m or m.group(2) not in MOIS:
        return None
    try:
        return dt.date(int(m.group(3)), MOIS[m.group(2)], int(m.group(1)))
    except ValueError:
        return None


def titre_conference(titre, description):
    """« Conférence 2704 » + description « “Sujet” , par X » -> « Sujet, par X »."""
    if not re.match(r'conf[ée]rence\s*\d*\s*$', titre or '', re.I):
        return titre
    m = re.search(r'[“"«]\s*(.+?)\s*[”"»]', description or '')
    if not m:
        return titre
    sujet = m.group(1).strip(' ,')
    par = re.search(r'[”"»]\s*,?\s*(par\s+[^,.]+)', description or '')
    if par:
        auteur = re.sub(r'\b([A-ZÉÈ]{2,})\b', lambda x: x.group(1).capitalize(), par.group(1).strip())
        return f'Conférence : {sujet}, {auteur}'
    return f'Conférence : {sujet}'


def sortie_de(ev, rubrique, vc):
    sch = (ev.get('scheduling') or {})
    if (sch.get('config') or {}).get('scheduleTbd'):
        return None
    d = date_fr(sch.get('startDateFormatted'))
    d2 = date_fr(sch.get('endDateFormatted')) if sch.get('endDateFormatted') else None
    h1 = vc.hhmm(sch.get('startTimeFormatted'))
    h2 = vc.hhmm(sch.get('endTimeFormatted')) if not (sch.get('config') or {}).get('endDateHidden') else ''
    dd = vc.periodes_vers_dates([(d, d2 if d2 and d and d2 > d else None, h1, h2)])
    if not dd:
        return None
    loc = ev.get('location') or {}
    fa = loc.get('fullAddress') or {}
    geo = (loc.get('coordinates') or {})
    desc = re.sub(r'\s+\n', '\n', (ev.get('description') or '') + ('\n' + ev['about'] if ev.get('about') else '')).strip()
    titre = titre_conference(ev.get('title') or '', desc)
    nom_lieu = (fa.get('streetAddress') or {}).get('apt') or loc.get('name') or ''
    adresse = loc.get('address') or ''
    lieu = ', '.join(x for x in [nom_lieu, adresse.split(', 83')[0] if adresse else ''] if x and x != fa.get('city'))
    tk = (ev.get('registration') or {}).get('ticketing') or {}
    gratuit = True if tk.get('lowestPrice') in ('€0', '0 €', '0') or re.search(r'\bgratuit', desc, re.I) else None
    lien = f"{SITE}/event-details/{ev.get('slug')}"
    e = {'id': f"var-avt-{ev.get('slug') or ev.get('id')}", 'titre': titre, **dd, 'lieu': lieu,
         'ville': fa.get('city') or 'Toulon', 'lat': geo.get('lat'), 'lon': geo.get('lng'),
         'resume': vc.couper(desc), 'lien': lien, 'prix': 'Gratuit' if gratuit else '', 'gratuit': gratuit,
         'reservation': 'reservation' if (ev.get('registration') or {}).get('type') in (1, 2) else '',
         'reservation_lien': lien, 'producteur': PRODUCTEUR, 'source_url': dict(PAGES)[rubrique],
         'source_maj': (ev.get('modified') or '')[:10] or None, 'pays': 'FR'}
    if rubrique == 'conferences':
        cats = ['Conférence', 'Histoire de Toulon', 'Patrimoine']
    else:
        cats = ['Visite guidée', 'Patrimoine', 'Histoire de Toulon']
    vc.finir(e, SOURCE, cats, desc)
    e['type'] = 'conference' if rubrique == 'conferences' else 'visite'
    e['familles'] = ['expos']
    return e


def collecter(web, journal, vc):
    sortie, notes = [], {}
    for rubrique, url in PAGES:
        page = web.get(url, garder=True)
        if page is None:
            notes[f'{SOURCE}-{rubrique}'] = 'page illisible ou refusée'
            continue
        n = 0
        for ev in evenements_wix(page):
            e = sortie_de(ev, rubrique, vc)
            if e:
                sortie.append(e)
                n += 1
        journal(f'  amis-vieux-toulon {rubrique} : {n} à venir')
    return sortie, notes

"""Agendas OpenAgenda (JSON), contenu complet sous Licence Ouverte 2.0 (09/12/2026).

SP01 France Travail (agenda 38495884) et SP02 Chambres d'agriculture PACA (agenda 5708242) : par le JSON public de la
  page de l'agenda (events.v2.json), sans clé, filtré sur le Var. Chaque événement y déclare « Licence Ouverte 2.0 »
  (rights.license, relevé le 09/12/2026) ; un événement sous une autre licence est écarté.
  Option : si OPENAGENDA_KEY est posée, SP01 passe par l'API officielle api.openagenda.com (clé dans l'en-tête « key »,
  jamais dans l'adresse) ; elle n'est pas nécessaire.
robots.txt : openagenda.com « Disallow » vide ; api.openagenda.com sert une page HTML à la place (aucune règle).
Repris : titre, dates et heures, lieu, prix (« conditions »), résumé coupé vers 300 signes, producteur (licensor), date de mise à
jour, licence. Filtre : lieu dans la zone (commun.dans_zone), ou événement en ligne d'un agenda d'organisme du Var.
"""
import json
import os
import re
import urllib.parse

from . import commun

AGENDAS = {
    'sp01': {'uid': 38495884, 'slug': 'francetravail', 'nom': 'France Travail', 'cle': 'option', 'defaut': 'pro.emploi'},
    'sp02': {'uid': 5708242, 'slug': 'chambres-agriculture-paca', 'nom': "Chambres d'agriculture Provence-Alpes-Côte d'Azur",
             'cle': False, 'defaut': 'pro.agriculture'},
}


def _fr(v):
    if isinstance(v, dict):
        return v.get('fr') or next((x for x in v.values() if isinstance(x, str)), '')
    return v or ''


def url_page(code, avec_cle=False):
    """La clé ne va jamais dans l'adresse (journaux, liste des pages refusées) : elle part dans l'en-tête « key »."""
    a = AGENDAS[code]
    if a['cle'] and avec_cle:
        q = [('relative[]', 'current'), ('relative[]', 'upcoming'), ('detailed', '1'), ('size', '100'),
             ('monolingual', 'fr')]
        return f"https://api.openagenda.com/v2/agendas/{a['uid']}/events?" + urllib.parse.urlencode(q)
    q = [('relative[]', 'upcoming'), ('relative[]', 'current'), ('department[]', 'Var'), ('size', '100')]
    return f"https://openagenda.com/agendas/{a['uid']}/events.v2.json?" + urllib.parse.urlencode(q)


def lire(code, corps, journal=print):
    """Sorties d'une réponse JSON (fonction pure, testée dans tests/var_pro_test.py)."""
    a = AGENDAS[code]
    j = json.loads(corps)
    sortie, hors = [], 0
    for ev in j.get('events') or []:
        # Les marchés de producteurs sont des ventes au public, pas des rendez-vous professionnels.
        if re.search(r'march[ée]s? (des|de) producteurs', (_fr(ev.get('title')) or '').lower()):
            continue
        if ev.get('status') in (5, 6) or ev.get('state', 2) != 2:  # 5 reporté sans date, 6 annulé ; state 2 = publié
            continue
        titre = _fr(ev.get('title'))
        loc = ev.get('location') or {}
        mode = ev.get('attendanceMode') or 1  # 1 sur place, 2 en ligne, 3 les deux
        lat, lon = loc.get('latitude'), loc.get('longitude')
        en_ligne = mode == 2
        dep = (loc.get('department') or loc.get('adminLevel2') or '').strip().lower()
        if en_ligne:
            ok = True  # agendas d'organismes de la région, filtrés sur le Var côté source pour SP02
        elif lat is not None and lon is not None:
            ok = commun.dans_zone(float(lat), float(lon))
        else:
            ok = dep == 'var'
        if not ok:
            hors += 1
            continue
        periodes = []
        for t in ev.get('timings') or []:
            d1, d2 = commun.date_iso(t.get('begin')), commun.date_iso(t.get('end'))
            h1 = t.get('begin', '')[11:16] if len(t.get('begin', '')) > 15 else ''
            h2 = t.get('end', '')[11:16] if len(t.get('end', '')) > 15 else ''
            periodes.append((d1, d2 if d2 and d1 and d2 >= d1 else d1, h1, h2 if d2 == d1 else ''))
        rue = loc.get('address') or ''
        nom_lieu = loc.get('name') or ''
        lieu = ', '.join([x for x in [nom_lieu] if x] + [x for x in [rue] if x and x not in nom_lieu])
        if en_ligne:
            lieu = 'En ligne'
        desc = _fr(ev.get('description')) or re.sub(r'[*_#>]+', '', _fr(ev.get('longDescription')))
        cats = [k for k in (_fr(ev.get('keywords')) or []) if isinstance(k, str)] if isinstance(ev.get('keywords'), dict) else []
        droits = ev.get('rights') or {}
        licence = ((droits.get('license') or {}).get('name') or 'Licence Ouverte 2.0').strip()
        if 'ouverte' not in licence.lower() and 'etalab' not in licence.lower():
            continue  # contenu complet repris seulement sous licence ouverte
        lic = droits.get('licensor') or {}
        prod = lic.get('name') or (ev.get('originAgenda') or {}).get('title') or a['nom']
        slug = ev.get('slug') or str(ev.get('uid'))
        lien = ev.get('canonicalUrl') or f"https://openagenda.com/{a['slug']}/events/{slug}"
        e = commun.sortie(code, ev.get('uid'), titre, periodes, lien=lien, producteur=prod,
                          source_url=f"https://openagenda.com/{a['slug']}", lieu=lieu, ville='' if en_ligne else (loc.get('city') or ''),
                          lat=None if en_ligne or lat is None else float(lat), lon=None if en_ligne or lon is None else float(lon),
                          prix=_fr(ev.get('conditions')), resume=commun.couper(desc), categories=cats,
                          description_themes=desc, theme_defaut=a['defaut'], en_ligne=en_ligne,
                          source_maj=(ev.get('updatedAt') or '')[:10] or None, licence=licence)
        if e:
            sortie.append(e)
    journal(f'  {code} OpenAgenda : {len(sortie)} à venir dans la zone, {hors} hors zone')
    return sortie, j.get('after')


def collecter(web, code, journal=print):
    a = AGENDAS[code]
    cle = os.environ.get('OPENAGENDA_KEY', '').strip() if a['cle'] else ''
    url, tout, pages = url_page(code, bool(cle)), [], 0
    entetes = {'Accept': 'application/json', **({'key': cle} if cle else {})}
    while url and pages < 5:
        corps = web.get(url, entetes, garder=not cle)
        pages += 1
        if corps is None:
            return tout, {code: 'réponse illisible ou refusée'}
        try:
            x, apres = lire(code, corps, journal)
        except ValueError:
            return tout, {code: 'réponse non JSON'}
        tout += x
        url = None
        if apres and cle:
            q = urllib.parse.urlencode([('after[]', str(v)) for v in (apres if isinstance(apres, list) else [apres])])
            url = url_page(code, True) + '&' + q
    return tout, {}

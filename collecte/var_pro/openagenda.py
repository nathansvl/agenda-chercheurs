"""Agendas OpenAgenda (JSON), contenu complet sous Licence Ouverte 2.0 (09/12/2026).

SP01 France Travail (agenda 38495884) et SP02 Chambres d'agriculture PACA (agenda 5708242) : par le JSON public de la
  page de l'agenda (events.v2.json), sans clé, filtré sur le Var. Chaque événement y déclare « Licence Ouverte 2.0 »
  (rights.license, relevé le 09/12/2026) ; un événement sous une autre licence est écarté.
  Option : si OPENAGENDA_KEY est posée, SP01 passe par l'API officielle api.openagenda.com (clé dans l'en-tête « key »,
  jamais dans l'adresse) ; elle n'est pas nécessaire.
SP12 Semaine de l'industrie et SP13 Semaine des métiers du tourisme (14/12/2026, repérage grand-public/sources-reperage,
  codes S02 et S03) : un agenda par édition (« semaine-industrie-2026 », « semaine-des-metiers-du-tourisme-2027 »). Son
  identifiant est lu chaque jour sur la page publique de l'agenda de l'année en cours et de la suivante (uid_annuel), si
  bien que l'édition suivante est prise dès que l'État l'ouvre, sans toucher au code. Licence Ouverte 2.0 sur les 98
  événements du Var relevés le 14/12/2026. Forums métiers et de l'emploi saisonnier (Job in Hyères), visites d'usines ;
  les job datings sont écartés (choix de Nathan du 14/12/2026).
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
    'sp12': {'uid': None, 'slug': '', 'annuel': 'semaine-industrie-{an}', 'connus': {2026: 9474190},
             'nom': "Semaine de l'industrie", 'cle': False, 'defaut': 'pro.industrie'},
    'sp13': {'uid': None, 'slug': '', 'annuel': 'semaine-des-metiers-du-tourisme-{an}', 'connus': {2026: 60528321, 2027: 6703377},
             'nom': 'Semaine des métiers du tourisme', 'cle': False, 'defaut': 'pro.tourisme'},
}


def _fr(v):
    if isinstance(v, dict):
        return v.get('fr') or next((x for x in v.values() if isinstance(x, str)), '')
    return v or ''


# Job datings et séances de recrutement d'un employeur (« X recrute », méthode de recrutement par simulation) : écartés ;
# un titre qui dit « forum » reste (forum des métiers, forum de l'emploi saisonnier).
JOB_DATING = re.compile(r'job ?dating|speed ?(job|recrutement)|recrutement express|\brecrute\b|\brecrutements?\b(?!.*forum)'
                        r'|methode de recrutement par simulation|\bmrs\b')

SCOLAIRE = re.compile(r'\b(dedie|dediee|destine|destinee|reserve|reservee)s?\s+(a une trentaine de vos |aux |a vos |a des )?'
                      r'(collegiens|lyceens|eleves|scolaires|classes)')


def uid_de_page(page, slug):
    """Identifiant d'un agenda lu sur sa page publique openagenda.com/fr/<slug> (fonction pure) : le dernier « uid » écrit
    avant « "slug":"<slug>" » dans les données de la page. None si la page ne nomme pas cet agenda (édition pas encore
    ouverte : OpenAgenda sert alors une page générique)."""
    t = (page or '').replace('\\"', '"')
    i = t.find('"slug":"%s"' % slug)
    if i < 0:
        return None
    u = re.findall(r'"uid":(\d+)', t[max(0, i - 8000):i])
    return int(u[-1]) if u else None


def uids_annuels(web, code, an):
    """[(uid, slug)] des éditions de l'année an et de la suivante : uid lu sur la page de l'agenda, sinon celui relevé à la
    main (« connus »)."""
    a = AGENDAS[code]
    out = []
    for x in (an, an + 1):
        slug = a['annuel'].format(an=x)
        page = web.get('https://openagenda.com/fr/' + slug, garder=True)
        uid = uid_de_page(page, slug) if page else None
        uid = uid or a['connus'].get(x)
        if uid:
            out.append((uid, slug))
    return out


def url_page(code, avec_cle=False, uid=None):
    """La clé ne va jamais dans l'adresse (journaux, liste des pages refusées) : elle part dans l'en-tête « key »."""
    a = AGENDAS[code]
    uid = uid or a['uid']
    if a['cle'] and avec_cle:
        q = [('relative[]', 'current'), ('relative[]', 'upcoming'), ('detailed', '1'), ('size', '100'),
             ('monolingual', 'fr')]
        return f"https://api.openagenda.com/v2/agendas/{uid}/events?" + urllib.parse.urlencode(q)
    q = [('relative[]', 'upcoming'), ('relative[]', 'current'), ('department[]', 'Var'), ('size', '100')]
    return f"https://openagenda.com/agendas/{uid}/events.v2.json?" + urllib.parse.urlencode(q)


def lire(code, corps, journal=print, slug=None):
    """Sorties d'une réponse JSON (fonction pure, testée dans tests/var_pro_test.py)."""
    a = dict(AGENDAS[code])
    if slug:
        a['slug'] = slug
    j = json.loads(corps)
    sortie, hors = [], 0
    for ev in j.get('events') or []:
        # Les marchés de producteurs sont des ventes au public, pas des rendez-vous professionnels.
        if re.search(r'march[ée]s? (des|de) producteurs', (_fr(ev.get('title')) or '').lower()):
            continue
        if ev.get('status') in (5, 6) or ev.get('state', 2) != 2:  # 5 reporté sans date, 6 annulé ; state 2 = publié
            continue
        # Choix de Nathan du 14/12/2026 : pas de job datings venus des deux Semaines (les forums métiers restent).
        t_norm = commun.normaliser(_fr(ev.get('title')) or '')
        if code in ('sp12', 'sp13') and JOB_DATING.search(t_norm) and 'forum' not in t_norm:
            continue
        titre = _fr(ev.get('title'))
        loc = ev.get('location') or {}
        mode = ev.get('attendanceMode') or 1  # 1 sur place, 2 en ligne, 3 les deux
        lat, lon = loc.get('latitude'), loc.get('longitude')
        if str(loc.get('postalCode') or '').startswith('97'):
            continue  # outre-mer avec des coordonnées fausses dans le Var (Albioma, Saint-André 97440, Semaine de l'industrie 2026)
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
        if code in ('sp12', 'sp13') and SCOLAIRE.search(commun.normaliser(
                _fr(ev.get('description')) + ' ' + _fr(ev.get('longDescription')))):
            continue  # défis et conférences réservés aux classes (FORINDUSTRIE, « Terre et Ciel ») : pas ouverts au public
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
        if e and code == 'sp12' and re.search(r'\bvisites?\b', commun.normaliser(titre)):
            e['type'] = 'visite'  # visite d'usine ou de navire : une sortie qu'on peut faire, pas une conférence
        if e:
            sortie.append(e)
    journal(f'  {code} OpenAgenda : {len(sortie)} à venir dans la zone, {hors} hors zone')
    return sortie, j.get('after')


def collecter(web, code, journal=print):
    a = AGENDAS[code]
    if a.get('annuel'):  # un agenda par édition
        tout, notes = [], {}
        eds = uids_annuels(web, code, commun.AUJ.year)
        for uid, slug in eds:
            corps = web.get(url_page(code, False, uid), {'Accept': 'application/json'}, garder=True)
            if corps is None:
                notes[code] = f'{slug} : réponse illisible ou refusée'
                continue
            try:
                x, _ = lire(code, corps, journal, slug)
            except ValueError:
                notes[code] = f'{slug} : réponse non JSON'
                continue
            tout += x
        if not eds:
            notes[code] = 'aucune édition ouverte'
        return tout, notes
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

"""C45 OpenAgenda, agendas nationaux de la culture (côté chercheurs), 15/12/2026.

Relu le 14/12/2026 :
- robots.txt d'openagenda.com : « User-agent: * / Disallow: » (rien d'interdit, aucun robot d'IA nommé) ; doc.openagenda.com
  idem. Seul le miroir d'Opendatasoft est interdit (non lu ici).
- Conditions générales d'utilisation (https://doc.openagenda.com/fr/article/conditions-generales-dutilisation-xq325m/) :
  « Les annonces d'événements publiées sur un agenda public sont diffusées sous la Licence Ouverte 2.0 (Etalab). Elles sont
  librement téléchargeables et réutilisables par des tiers, y compris à des fins commerciales, à la condition d'en
  mentionner la source dans les termes de cette licence. » La clause « Toute utilisation, reproduction ou exploitation de
  la plateforme ou de ses éléments protégés [...] est interdite sans autorisation » vise la plateforme (bases, marques),
  pas les annonces, expressément concédées.
- Licence relue événement par événement (rights.license) : 100 % « Licence Ouverte 2.0 » sur les agendas retenus. Un
  événement sous une autre licence garde ses faits et son lien, sans aucun texte (pas de synopsis pour le tri).

Format : l'export JSON public de chaque agenda (openagenda.com/agendas/<uid>/events.v2.json), sans clé, comme
collecte/var_pro/openagenda.py ; pagination par le curseur « sort » renvoyé (after[]). Les agendas annuels (Nuit
européenne des musées, un agenda par région et par année, « ndm-<année>-<région> ») sont résolus par leur slug à chaque
passage (openagenda.com/api/agendas?slug[]=..., une requête), si bien que l'édition suivante est prise dès son ouverture.

Agendas retenus (uid, nom, licence) :
- 86244142 « Ministère de la culture - Tous les événements » (slug culture) : agrège les opérations nationales du
  ministère, dont les Journées européennes du patrimoine (30 095 événements passés en 2026), Saison Méditerranée, Maisons
  des illustres, architecture. Licence Ouverte 2.0.
- 87270972 « Échosciences » : réseau national de culture scientifique (Cité des sciences, Palais de la découverte, Quai
  des savoirs, universités, muséums). Licence Ouverte 2.0.
- 90014930 « Agenda annuel de l'architecture - Ministère de la Culture ». Licence Ouverte 2.0.
- 6068900 « Centre des monuments nationaux ». Licence Ouverte 2.0.
- ndm-<année>-<région> « Nuit européenne des musées <année> : <région> » (19 régions et l'agenda « europe »). Licence
  Ouverte 2.0 (344 événements de 2026 relus en Auvergne-Rhône-Alpes).
Écartés : 76126842 Cité des sciences (déjà dans Échosciences) ; 2568169 Bicentenaire de la photographie (1 122 annonces,
surtout des expositions photo grand public qui satureraient le plafond) ; Fête de la science (plus sur OpenAgenda depuis
2019) ; Mois du film documentaire (agendas 2025 et Occitanie seulement, rien d'ouvert pour 2026) ; INHA (58503441) et
Festival de l'histoire de l'art 2026 (7393592) : agendas vides.

Pris : conférences, colloques, tables rondes, soutenances, rencontres et débats, projections suivies d'un débat,
expositions temporaires (moins de 400 jours). Écartés par règles : visites, ateliers, jeune public, spectacles (théâtre,
danse, cirque, marionnettes, cabaret), concerts, planétarium, jeux. Plafond : 300 événements par passage (priorité aux
conférences et rencontres, puis débats, puis expositions), 10 pages de 100 par agenda.

Saisonnier : Nuit européenne des musées 2027, en mai (date pas encore publiée le 14/12/2026 ; 2026 : samedi 23 mai) ;
Journées européennes du patrimoine 2027, samedi 18 et dimanche 19 septembre 2027 (troisième week-end de septembre).
Hors saison, les agendas « ndm-2027-* » n'existent pas encore : le lecteur renvoie 0 pour eux, sans erreur.
"""
import re
import urllib.parse

from . import commun as c

CODE = 'C45'
PLAFOND = 300
PAGES_MAX = 10
AGENDAS = [
    (86244142, 'Ministère de la culture - Tous les événements'),
    (87270972, 'Échosciences'),
    (90014930, "Agenda annuel de l'architecture - Ministère de la Culture"),
    (6068900, 'Centre des monuments nationaux'),
]
REGIONS_NDM = ['auvergne-rhone-alpes', 'bourgogne-franche-comte', 'bretagne', 'centre-val-de-loire', 'corse', 'grand-est',
               'hauts-de-france', 'ile-de-france', 'normandie', 'nouvelle-aquitaine', 'occitanie', 'pays-de-la-loire',
               'provence-alpes-cote-dazur', 'guadeloupe', 'guyane', 'martinique', 'la-reunion', 'mayotte', 'europe']

EXCLU = re.compile(r'\bvisites?\b|atelier|jeune public|jeunesse|enfant|tout-petits|famil(le|ial)|b[ée]b[ée]s?\b|'
                   r'\d+\s*[-à]\s*\d+\s*ans\b|scolaire|[ée]l[èe]ves|enseignant|concert|spectacle|th[ée][âa]tr|danse|cirque|'
                   r'marionnette|cabaret|humour|magie|\bbal\b|\bdj\b|plan[ée]tarium|observation du ciel|jeux? vid[ée]o|escape|'
                   r'chasse au tr[ée]sor|enqu[êe]te|stage|d[ée]gustation|march[ée] de no[ëe]l|lumi[èe]res|performance', re.I)
CONF = re.compile(r'conf[ée]rence|colloque|s[ée]minaire|table[- ]ronde|journ[ée]es? d.[ée]tudes?|soutenance|cours public|'
                  r'causerie|cycle de conf|amphi|universit[ée] populaire', re.I)
RENC = re.compile(r'rencontre|d[ée]bat|discussion|dialogue|entretien|caf[ée][- ]?(science|philo|histoire)|bar des sciences|'
                  r'lecture[- ]rencontre|signature|pr[ée]sentation (du|de l)', re.I)
FILM = re.compile(r'projection|cin[ée]|film|documentaire', re.I)
EXPO = re.compile(r'exposition|\bexpo\b', re.I)
DEBAT_DESC = re.compile(r'suivie? d.une? (d[ée]bat|[ée]change|rencontre|discussion)|en pr[ée]sence d|projection[- ]d[ée]bat|cin[ée][- ]d[ée]bat', re.I)


def _fr(v):
    if isinstance(v, dict):
        return v.get('fr') or next((x for x in v.values() if isinstance(x, str)), '')
    return v or ''


def genre(titre, desc, mots, court=''):
    """« conference », « rencontre », « debat », « expo » ou None (fonction pure). titre et mots-clés décident ; la
    présentation courte (champ description d'OpenAgenda) sert à écarter (« pour les tout-petits », « spectacle »)."""
    t = f'{titre} | {" ".join(mots)}'
    if re.search(r'visite[- ]conf|conf[ée]rence[- ](spectacle|performance|th[ée][âa]trale)', t, re.I):
        return None
    if EXCLU.search(f'{t} | {court}') and not (CONF.search(titre) and not EXCLU.search(titre)):
        return None
    if CONF.search(titre):
        return 'conference'
    if EXPO.search(t):
        return 'expo'
    if FILM.search(titre) and (RENC.search(titre) or DEBAT_DESC.search(desc)):
        return 'debat'
    if CONF.search(t):
        return 'conference'
    if RENC.search(titre):
        return 'rencontre'
    if CONF.search(court):  # « cette conférence nous embarque... » : titre sans le mot
        return 'conference'
    return None


def _jour_heure(s):
    d = c.date_iso(s)
    h = (s or '')[11:16]
    return d, ('' if h in ('', '00:00') else h)


def evenements(ev, ia, source_url):
    """Événements au format chercheurs tirés d'une annonce OpenAgenda (fonction pure)."""
    if ev.get('status') in (5, 6) or ev.get('state', 2) != 2:
        return []
    titre = c.ligne(_fr(ev.get('title')))
    desc = _fr(ev.get('description')) + ' ' + re.sub(r'[*_#>]+', '', _fr(ev.get('longDescription')))
    mots = [k for k in (_fr(ev.get('keywords')) or []) if isinstance(k, str)] if isinstance(ev.get('keywords'), dict) else []
    g = genre(titre, desc, mots, c.ligne(_fr(ev.get('description'))))
    if not g:
        return []
    licence = (((ev.get('rights') or {}).get('license') or {}).get('name') or '')
    ouverte = 'ouverte' in licence.lower() or 'etalab' in licence.lower()
    syn = desc if ouverte else ''
    loc = ev.get('location') or {}
    en_ligne = ev.get('attendanceMode') == 2
    nom, rue = loc.get('name') or '', loc.get('address') or ''
    lieu = 'En ligne' if en_ligne else ', '.join([x for x in [nom] if x] + [x for x in [rue] if x and x not in nom])
    ville = '' if en_ligne else (loc.get('city') or '')
    lat = None if en_ligne or loc.get('latitude') is None else float(loc['latitude'])
    lon = None if en_ligne or loc.get('longitude') is None else float(loc['longitude'])
    pays = loc.get('countryCode') or 'FR'
    lien = ev.get('canonicalUrl') or f"https://openagenda.com/agendas/{(ev.get('originAgenda') or {}).get('uid')}/events/{ev.get('uid')}"
    commun_args = dict(lieu=lieu, ville=ville, lat=lat, lon=lon, pays=pays, source_url=source_url, synopsis=syn, ia=ia)
    timings = sorted(ev.get('timings') or [], key=lambda t: t.get('begin', ''))
    if g == 'expo':
        d1, _ = _jour_heure((ev.get('firstTiming') or (timings[0] if timings else {})).get('begin'))
        d2, _ = _jour_heure((ev.get('lastTiming') or (timings[-1] if timings else {})).get('end')
                            or (ev.get('lastTiming') or {}).get('begin'))
        if not d1 or not d2 or (d2 - d1).days > 400:  # exposition permanente ou annonce de lieu : écartée
            return []
        e = c.expo(CODE, titre, d1, d2, lien, ident=str(ev.get('uid')), **commun_args)
        return [e] if e else []
    out = []
    for t in timings:
        jour, heure = _jour_heure(t.get('begin'))
        if not jour or jour < c.AUJ:
            continue
        j2, h2 = _jour_heure(t.get('end'))
        fin = h2 if j2 == jour and h2 != '23:59' else ''
        ident = f"{ev.get('uid')}-{jour.isoformat()}"
        if g == 'debat':
            e = c.debat(CODE, titre, jour, lien, heure=heure, ident=ident, **commun_args)
        else:
            e = c.rencontre(CODE, titre, jour, lien, typ=g, heure=heure, fin=fin, ident=ident, **commun_args)
        if e:
            out.append(e)
        if len(out) >= 6:  # une série longue : les six prochaines dates suffisent
            break
    return out


def url_evenements(uid, apres=None):
    q = [('relative[]', 'upcoming'), ('relative[]', 'current'), ('size', '100')]
    q += [('after[]', str(a)) for a in (apres or [])]
    return f'https://openagenda.com/agendas/{uid}/events.v2.json?' + urllib.parse.urlencode(q)


def agendas_ndm(web, an):
    """[(uid, titre)] des agendas régionaux de la Nuit européenne des musées : l'année en cours jusqu'en juin (la Nuit
    a lieu en mai), et la suivante dès qu'elle est ouverte."""
    annees = (an, an + 1) if c.AUJ.month <= 6 else (an + 1,)
    q = [('size', '100')] + [('slug[]', f'ndm-{a}-{r}') for a in annees for r in REGIONS_NDM]
    j = web.json('https://openagenda.com/api/agendas?' + urllib.parse.urlencode(q), garder=False)
    return [(a['uid'], a.get('title') or a.get('slug')) for a in (j or {}).get('agendas') or [] if a.get('uid')]


def collecter(web, journal):
    ia = web.ia_permise('https://openagenda.com/')
    agendas = list(AGENDAS) + agendas_ndm(web, c.AUJ.year)
    vus, lus, sortie, uids = 0, 0, [], set()
    for uid, nom in agendas:
        if web.epuise():
            break
        apres, n = None, 0
        for _ in range(PAGES_MAX):
            j = web.json(url_evenements(uid, apres), garder=False)
            if not j:
                break
            evs = j.get('events') or []
            for ev in evs:
                lus += 1
                if ev.get('uid') in uids:  # même annonce relayée par deux agendas
                    continue
                uids.add(ev.get('uid'))
                x = evenements(ev, ia, f'https://openagenda.com/agendas/{uid}')
                n += len(x)
                sortie += x
            if len(evs) < 100 or not j.get('sort') or web.epuise():
                break
            apres = j['sort']
        vus += 1
        journal(f'  {CODE} {nom} ({uid}) : {n} retenus')
    sortie = list({e['id']: e for e in sortie}.values())  # deux horaires le même jour : un seul événement
    rang = {'conference': 0, 'rencontre': 1, 'projection': 2, 'exposition': 3}
    sortie.sort(key=lambda e: (rang.get(e['type'], 4), e['date']))
    if len(sortie) > PLAFOND:
        journal(f'  {CODE} : plafond de {PLAFOND} atteint ({len(sortie)} retenus)')
        sortie = sorted(sortie[:PLAFOND], key=lambda e: e['date'])
    journal(f'  {CODE} OpenAgenda : {vus} agendas, {lus} annonces lues, {len(sortie)} événements')
    return sortie

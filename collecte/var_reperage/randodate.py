"""S01 RandoDate : randonnées entre célibataires, agenda OpenAgenda public 8276243 (slug randodate).

Relu le 14/12/2026 : robots.txt d'openagenda.com sans interdiction ; chaque événement porte la Licence Ouverte 2.0
(rights.license, concédant RandoDate). 37 sorties à venir dans le Var ce jour-là, dont une partie hors de la zone (Draguignan,
Aups, Fréjus...), écartées ici comme DATAtourisme (plus de 75 min de voiture depuis Hyères).

Ce qu'on garde et comment on le montre :
- seulement les randonnées : les « Apéro des randonneurs » n'ont pas de lieu (bar choisi après l'inscription) ;
- RandoDate est un service de rencontres : le titre le dit toujours (« Randonnée entre célibataires : … »), pour que personne
  ne prenne la sortie pour celle d'un club de marche, et le producteur s'affiche « RandoDate (rencontres entre célibataires) » ;
- lieu : le point de départ du parcours, avec ses coordonnées ; inscription gratuite sur randodate.fr (lien de la sortie).
"""
import json
import os
import re

_COMMUNES = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'data', 'communes-var.json')
try:
    INSEE = {c['code']: c['nom'] for c in json.load(open(_COMMUNES, encoding='utf-8'))['communes']}
except (OSError, ValueError, KeyError):
    INSEE = {}

UID = 8276243
URL = (f'https://openagenda.com/agendas/{UID}/events.v2.json?relative[]=upcoming&relative[]=current'
       '&department[]=Var&size=100')
SOURCE = 'randodate'
PRODUCTEUR = 'RandoDate (rencontres entre célibataires)'
GENRES = [  # préfixe du titre RandoDate -> titre affiché
    (r'rando[- ]resto', 'Randonnée et restaurant entre célibataires'),
    (r'rando pique[- ]nique', 'Randonnée pique-nique entre célibataires'),
    (r'rando de groupe', 'Randonnée de groupe entre célibataires'),
    (r'rando c[ée]libataires?', 'Randonnée entre célibataires'),
    (r'rando', 'Randonnée entre célibataires'),
]


def _fr(v):
    if isinstance(v, dict):
        return v.get('fr') or next((x for x in v.values() if x), '')
    return v or ''


def titre_affiche(titre, parcours=''):
    """« Rando pique-nique — Chapelle X » -> « Randonnée pique-nique entre célibataires : Chapelle X ». None si ce n'est
    pas une randonnée (apéro, soirée)."""
    t = (titre or '').strip()
    tete, _, reste = t.partition(' — ')
    if not reste:
        tete, _, reste = t.partition(' - ')
    if re.search(r'ap[ée]ro|soir[ée]e', tete, re.I):
        return None
    for motif, nom in GENRES:
        if re.match(motif, tete.strip(), re.I):
            # « Rando-resto — Toulon » nomme le groupe et pas le parcours : on prend le parcours du lieu quand il est connu.
            cible = parcours if (parcours and re.match(r'rando[- ]resto', tete, re.I)) else (reste.strip() or parcours)
            return f'{nom} : {cible}' if cible else nom
    return None


def texte_propre(s):
    s = re.sub(r'\*\*', '', s or '')
    s = re.sub(r'(?m)^.*https?://\S+.*$', '', s)  # lignes de liens (inscription, autres sorties)
    s = re.sub(r'[\U0001F300-\U0001FAFF☀-➿]️?', '', s)
    return re.sub(r'\n{3,}', '\n\n', s).strip()


def lire(corps, vc):
    """Sorties d'une réponse events.v2.json (fonction pure hors vc.lire_fiche, testée dans tests/var_reperage_test.py)."""
    j = json.loads(corps)
    sortie, ecartes = [], {'pas_une_randonnee': 0, 'hors_zone': 0, 'sans_licence': 0}
    for ev in j.get('events') or []:
        if ev.get('status') in (5, 6) or ev.get('state', 2) != 2:
            continue
        lic = ((ev.get('rights') or {}).get('license') or {}).get('id', '')
        if lic != 'etalab-2.0':
            ecartes['sans_licence'] += 1
            continue
        loc = ev.get('location') or {}
        parcours = re.sub(r'^D[ée]part du parcours\s*', '', loc.get('name') or '').strip(' «»"')
        titre = titre_affiche(_fr(ev.get('title')), parcours)
        if not titre:
            ecartes['pas_une_randonnee'] += 1
            continue
        lat, lon = loc.get('latitude'), loc.get('longitude')
        k = vc.km(lat, lon)
        if k is None or vc.voiture_min(k) > 75:
            ecartes['hors_zone'] += 1
            continue
        periodes = []
        for t in ev.get('timings') or []:
            d1, d2 = vc.date_de(t.get('begin')), vc.date_de(t.get('end'))
            periodes.append((d1, d2 if d2 and d2 > d1 else None, vc.hhmm((t.get('begin') or '')[11:16]),
                             vc.hhmm((t.get('end') or '')[11:16])))
        dd = vc.periodes_vers_dates(periodes)
        if not dd:
            continue
        # Le code INSEE donne le vrai nom (« Saint-Martin (Var) » est Saint-Martin-de-Pallières, 83114).
        ville = INSEE.get(loc.get('insee') or '') or re.sub(r'\s*\(Var\)\s*$', '', loc.get('city') or '').strip()
        desc = texte_propre(_fr(ev.get('longDescription')) or _fr(ev.get('description')))
        resto = bool(re.search(r'resto', _fr(ev.get('title')), re.I))
        liens = [x.get('link') for x in ev.get('links') or [] if x.get('link')]
        lien = next((x for x in liens if '/sortie/' in x), None) or ev.get('canonicalUrl') or 'https://www.randodate.fr'
        e = {'id': f"var-randodate-{ev['uid']}", 'titre': titre, **dd,
             'lieu': loc.get('name') or '', 'ville': ville, 'lat': lat, 'lon': lon,
             'resume': vc.couper(desc), 'lien': lien,
             'prix': 'Inscription gratuite, repas à la charge de chacun' if resto else 'Inscription gratuite',
             'gratuit': None if resto else True, 'reservation': 'reservation', 'reservation_lien': lien,
             'producteur': PRODUCTEUR, 'source_url': 'https://openagenda.com/randodate',
             'source_maj': (ev.get('updatedAt') or '')[:10] or None, 'pays': 'FR'}
        # Catégories : « randonnée » range la sortie dans nature.randonnee (var-thematiques.json) ; pas « marche », que la
        # taxonomie lit sans accent comme « marché » (terroir) ;
        # « entre célibataires » dit à qui elle s'adresse (pas « rencontre » : le classement en ferait une conférence).
        cats = ['Randonnée pédestre', 'Entre célibataires'] + (['Restaurant'] if resto else [])
        vc.finir(e, SOURCE, cats, desc)
        e['type'], e['familles'], e['enfants'] = 'nature', ['nature'], False
        sortie.append(e)
    return sortie, ecartes


def collecter(web, journal, vc):
    corps = web.get(URL, {'Accept': 'application/json'}, garder=True)  # robots.txt vérifié par Web.get
    if corps is None:
        return [], {SOURCE: 'réponse illisible ou refusée (ou robots.txt)'}
    try:
        sortie, ecartes = lire(corps, vc)
    except ValueError:
        return [], {SOURCE: 'réponse non JSON'}
    journal(f"  randodate : {len(sortie)} randonnées dans la zone ; écartées : {ecartes['pas_une_randonnee']} apéros, "
            f"{ecartes['hors_zone']} hors zone, {ecartes['sans_licence']} sans licence ouverte")
    return sortie, {SOURCE: ecartes}

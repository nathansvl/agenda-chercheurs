"""Collecte culture (cinéma, théâtre, expositions, musées) des deux espaces, 15/12/2026.

Sources C01 à C56 du repérage (cadrage/culture-reperage, donnees.js) ; seules celles au verdict « lisible » sont branchées,
une par module « cNN_nom.py » qui expose CODE et collecter(web, journal) -> [événements au format de la collecte des
chercheurs, fabriqués par commun.film / debat / expo / spectacle / rencontre].

- Chercheurs : python collecte/culture_collecte.py sortie.json [--cache f] [--minutes M] [--codes C01,C02]
  puis node collecte/importer-json.mjs sortie.json (collecte.yml).
- Var : source « cult » de collecte/var_collecte.py (collecter_var), même lecteurs, convertis au format des sorties du Var
  par vers_var() (identifiant « var-cult-… », familles et catégories posées par les règles du Var).
Une source cassée n'arrête pas les autres. Détail des choix et des sources écartées : ETAT-DE-L-ART.md, « Culture ».
"""
import importlib
import time

# (code, espace, module) ; l'ordre est celui de la lecture (les plus lentes, Crawl-delay long, en dernier).
SOURCES = [
    ('C01', 'chercheurs', 'c01_melies'),
    ('C03', 'chercheurs', 'c03_comoedia'),           # accord du 15/12/2026 (DA26)
    ('C20', 'chercheurs', 'c20_gadagne'),            # accord du 16/12/2026 (DA42) ; Gadagne seul, pas le CHRD
    ('C23', 'chercheurs', 'c23_arts_et_metiers'),    # accord du 17/12/2026 (DA43)
    ('C21', 'chercheurs', 'c21_mamc'),
    ('C22', 'chercheurs', 'c22_jardin_sciences'),
    ('C24', 'chercheurs', 'c24_quai_savoirs'),
    ('C08', 'chercheurs', 'c08_jean_rouch'),
    ('C28', 'chercheurs', 'c28_avignon_recherche'),   # festival de juillet
    ('C06', 'chercheurs', 'c06_pariscience'),        # octobre ; site piraté : ia=False, règles seules
    ('C07', 'chercheurs', 'c07_cinema_du_reel'),     # mars
    ('C17', 'chercheurs', 'c17_archives_nationales'),
    ('C12', 'chercheurs', 'c12_mucem'),               # Crawl-delay 2 s
    ('C14', 'chercheurs', 'c14_bnf'),
    ('C45', 'chercheurs', 'c45_openagenda'),         # agendas publics nationaux, Licence Ouverte, 300 au plus
    ('C04', 'chercheurs', 'c04_forum_images'),       # jusqu'à 150 fiches
    ('C10', 'chercheurs', 'c10_mois_du_doc'),        # novembre ; jusqu'à 150 fiches
    ('C46', 'chercheurs', 'c46_datatourisme'),       # conférences, ciné-débats, expositions des musées ; 300 au plus
    ('C37', 'var', 'c37_olbia'),
    ('C38', 'var', 'c38_royal'),                # accord du 15/12/2026 (DA31) ; événements seulement
    ('C29', 'var', 'c29_chateauvallon'),
    ('C35', 'var', 'c35_villa_noailles'),            # Crawl-delay 10 s
]
# Branchés après accord écrit (21/12/2026) : C03 Comoedia (DA26), C20 Musées Gadagne (DA42), C23 MuAM (DA43) ; le 24/12/2026 :
# C38 Cinéma Le Royal (DA31, Toulon).
# Lecteurs écrits mais NON branchés, en attente d'un accord (cadrage/relances-inscrits/accords-culture.json) :
#   C19 c19_porte_doree (DA40, reproduction soumise à accord écrit), C31 c31_le_pole (DA38, liens soumis à validation).


def _charger(nom):
    return importlib.import_module(f'{__name__}.{nom}')


def lire(web, journal, espace, codes=None):
    """Événements des sources de l'espace (format chercheurs), et notes par source."""
    tout, notes = [], {}
    for code, esp, nom in SOURCES:
        if esp != espace or (codes and code not in codes):
            continue
        if web.epuise():
            notes[code] = 'budget de temps épuisé : au passage suivant'
            continue
        t0 = time.time()
        try:
            x = _charger(nom).collecter(web, journal)
            notes[code] = len(x)
        except Exception as e:  # une source cassée n'arrête pas les autres
            x = []
            notes[code] = f'erreur {type(e).__name__} : {e}'
            journal(f'  {code} : erreur {type(e).__name__} : {e}')
        journal(f'  culture {code} : {len(x)} événements ({round(time.time() - t0)} s)')
        tout += x
    return tout, notes


# ---------------------------------------------------------------- Var
CATEGORIES = {'projection': ['Cinéma', 'Projection'], 'spectacle': ['Spectacle', 'Théâtre'], 'exposition': ['Exposition'],
              'conference': ['Conférence'], 'rencontre': ['Rencontre'], 'concert': ['Concert'], 'visite': ['Visite guidée']}


def vers_var(e, vc):
    """Événement au format chercheurs -> sortie du Var (var_collecte.py), sans le synopsis dans le texte affiché ni dans
    la phrase : il part seulement dans « synopsis » (texte_source en base, pour le juge)."""
    from .commun import date_iso
    seances = e.get('seances') or [e['date']]
    if e['type'] == 'exposition':
        periodes = [(date_iso(e['date']), date_iso(e.get('date_fin') or e['date']), '', '')]
    else:
        periodes = [(date_iso(d), None, e.get('heure', ''), e.get('fin', '')) for d in seances]
    dd = vc.periodes_vers_dates(periodes)
    if not dd:
        return None
    s = {'id': 'var-' + e['id'], 'titre': e['titre'], **dd, 'lieu': e.get('lieu', ''), 'ville': e.get('ville', ''),
         'lat': e.get('lat'), 'lon': e.get('lon'), 'resume': '', 'lien': e['lien'], 'prix': e.get('prix', ''),
         'gratuit': e.get('gratuit'), 'producteur': e.get('producteur', ''), 'source_url': e.get('source_url', ''),
         'source_maj': None, 'pays': 'FR'}
    typ = e['type']
    cats = list(e.get('categories') or CATEGORIES.get(typ, []))
    # finir() sans description : ni phrase tirée du texte, ni texte confié au modèle des phrases.
    vc.finir(s, e['source'], cats, '')
    if typ in ('projection', 'spectacle', 'exposition', 'concert'):
        s['type'] = typ
    if e.get('texte_source'):
        s['synopsis'] = e['texte_source']
    s['oeuvre'] = e.get('oeuvre')
    if e.get('faits_var'):
        s['faits_var'] = e['faits_var']
    if e.get('intervenants'):
        s['intervenants'] = e['intervenants']
    return s


def collecter_var(journal, vc, cache_fichier=None, minutes=20, codes=None):
    """Source « cult » de var_collecte.py : son propre lecteur poli (mêmes règles), cache à côté de celui du Var."""
    from . import commun
    w = commun.Web(cache_fichier, budget_s=minutes * 60)
    evs, notes = lire(w, journal, 'var', codes)
    w.sauver()
    sortie = [s for s in (vers_var(e, vc) for e in evs) if s]
    return sortie, {'culture': notes, 'culture_bloques': w.bloques}

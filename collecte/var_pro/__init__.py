"""Événements professionnels du Var (09/12/2026) : les 11 sources marquées « brancher » dans
grand-public/sources-pro/decisions.json, appelées par collecte/var_collecte.py (source « pro » de --sources).

Seul point d'entrée : collecter(web, journal, minutes=0, cache_geo=None) -> (sorties, notes).
Un module par famille de format :
  openagenda.py  SP01 France Travail, SP02 Chambres d'agriculture, SP12 Semaine de l'industrie et SP13 Semaine des métiers du
                 tourisme (JSON public, clé OPENAGENDA_KEY en option pour SP01) : contenu complet
  html_simple.py SP03 CMA, SP04 INPACT, SP05 Université de Toulon, SP06 CAUE, SP08 Orientation, SP10 CRESS, SP11 Pôle Mer
  ical.py        SP07 La Seyne-sur-Mer, réunions publiques (export iCal The Events Calendar, dit « Tribe »)
  rss.py         SP09 CFA du Bâtiment (flux d'actualités)
  tpm.py         SP14 Métropole TPM : concertations et réunions publiques seulement (accord écrit du 14/12/2026), plan du
                 site puis fiches /agenda/<nom>
  jsonld.py      extracteur Event schema.org, en repli des fiches HTML
  commun.py      dates en toutes lettres, zone, thèmes de la branche Professionnel, fabrication d'une sortie
Toutes les sorties portent le domaine Professionnel (familles ['expos'], la famille la plus neutre du Var, et les codes
« pro.… » de la taxonomie dans themes_codes). Les sources en faits et lien n'ont aucun résumé.
"""
import os
import time

from . import commun, html_simple, ical, openagenda, rss, tpm

SOURCES = [
    # ('sp01', ...) France Travail coupée le 14/12/2026 à la demande de Nathan (ni France Travail ni job datings) ; fiches masquées en base.
    ('sp02', lambda w, g, j: openagenda.collecter(w, 'sp02', j)),
    ('sp12', lambda w, g, j: openagenda.collecter(w, 'sp12', j)),  # Semaine de l'industrie (repérage S02, 14/12/2026)
    ('sp13', lambda w, g, j: openagenda.collecter(w, 'sp13', j)),  # Semaine des métiers du tourisme (repérage S03)
    ('sp07', ical.seyne),
    ('sp14', tpm.collecter),  # Métropole TPM : concertations et réunions publiques seulement (accord écrit du 14/12/2026)
    ('sp05', html_simple.utln),
    ('sp06', html_simple.caue),
    ('sp08', html_simple.orientation),
    ('sp09', rss.cfa),
    ('sp10', html_simple.cress),
    ('sp11', html_simple.polemer),
    ('sp04', html_simple.inpact),
    ('sp03', html_simple.cma),  # la plus longue (un plan de 216 fiches) en dernier, sous le budget de temps
]


def collecter(web, journal=print, minutes=0, cache_geo=None, seulement=None):
    """minutes : budget de la collecte pro (les fiches au-delà sont laissées au passage suivant). seulement : codes à lancer."""
    html_simple.DEBUT_BUDGET[:] = [time.time(), minutes]
    geo = commun.Geocodeur(web, cache_geo)
    tout, notes = [], {}
    for code, f in SOURCES:
        if seulement and code not in seulement:
            continue
        try:
            x, n = f(web, geo, journal)
        except Exception as e:  # une source cassée n'arrête pas les autres
            x, n = [], {code: f'erreur {type(e).__name__} : {e}'}
            journal(f'  {code} : erreur {type(e).__name__} : {e}')
        tout += x
        notes.update(n)
    geo.sauver()
    # Les sources pro ne repassent pas par EXCLURE de var_collecte.py : réunions publiques et forums de l'emploi y sont le but.
    notes['pro'] = {code: sum(1 for e in tout if e['source'] == 'pro-' + code) for code, _ in SOURCES}
    return tout, notes


def chemin_cache_geo(cache_web):
    return os.path.join(os.path.dirname(os.path.abspath(cache_web)), 'geo-pro.json') if cache_web else None

"""Sorties grand public du Var tirées du repérage par goûts du 14/12/2026 (grand-public/sources-reperage, codes S01 à S60).

Seul point d'entrée : collecter(web, journal, vc) -> (sorties, notes), appelé par collecte/var_collecte.py (source « reperage »
de --sources). vc est le module var_collecte lui-même : ses règles de classement (finir), sa lecture des fiches (lire_fiche) et
ses dates (periodes_vers_dates) servent telles quelles, comme pour les villes et les offices.

Branchées (robots.txt et conditions relus le 14/12/2026) :
  S01 randodate.py  RandoDate, agenda OpenAgenda 8276243 (Licence Ouverte 2.0) : randonnées entre célibataires, étiquetées
                    comme telles dans le titre (offre commerciale de rencontres, à ne pas faire passer pour un club)
  S05 tpm.py        Métropole TPM, programme « Rendez-vous biodivertissants » (PDF par édition, extrait une fois à la main
                    dans tpm-rdv-biodivertissants.json, date d'édition notée)
  S14 avt.py        Société des Amis du Vieux Toulon (Wix : données des événements dans la page) : visites guidées, conférences
  S15 vins.py       Destinations Vins de Provence (CIVP) : agenda paginé, puis fiche de chaque sortie (var_fiches)
  S21 antares.py    Club Antarès, observatoire de La Seyne : flux RSS, date dans le titre, horaire et tarif dans l'article
Ajoutées le 15/12/2026 (robots.txt et conditions relus ce jour-là ; faits et lien seulement, aucun texte affiché) :
  S18 meetup.py     Meetup, iCal public du groupe English Social Club (Toulon)
  S22 routevins.py  La Route des Vins du Sud : actualités datées, commune dans la zone
  S23 natif.py      NATIF Festival (Hyères), JSON-LD MusicEvent
  S29 oagc.py       Observatoire du Gros Cerveau (Ollioules) : conférences publiques d'astrophysiciens
  S36 roseline.py   Château Sainte-Roseline (Les Arcs) : ateliers et expositions du domaine
      running.py    courses à pied et trails du Var (running.life, JSON-LD SportsEvent)
Ajoutées le 24/12/2026, après accord écrit (faits et lien seulement, aucun texte affiché ni confié à un modèle) :
  DA24 pradet.py  Ville du Pradet, API WordPress des événements (accord du 15/12/2026)
  DA20 retrace.py Retrace (Surfrider, ex-Initiatives Océanes), collectes de déchets ouvertes au public (accord du 15/12/2026)
Les deux Semaines de l'État (S02, S03) sont des sources pro : collecte/var_pro/openagenda.py (SP12, SP13).
Non branchées : raison de chacune dans grand-public/SOURCES.md (« Repérage par goûts : revue du 15/12/2026 »).

Chaque sortie porte un identifiant « var-<source>-… », sa source datée (source_maj quand la source la donne), son lien
d'origine et, dans « themes », des catégories choisies pour que la taxonomie du Var (src/data/var-thematiques.json, règles de
src/lib/var-themes.ts) la range : randonnée, astronomie, visite guidée, vin, sortie nature.
"""
import time

from . import antares, avt, meetup, natif, oagc, pradet, randodate, retrace, roseline, routevins, running, tpm, vins

SOURCES = [
    ('randodate', randodate.collecter),
    ('antares', antares.collecter),
    ('avt', avt.collecter),
    ('tpm', tpm.collecter),
    ('natif', natif.collecter),        # S23, ajoutés le 15/12/2026
    ('oagc', oagc.collecter),          # S29
    ('meetup', meetup.collecter),      # S18
    ('roseline', roseline.collecter),  # S36
    ('routevins', routevins.collecter),  # S22
    ('running', running.collecter),    # courses à pied et trails (running.life), demande du 15/12/2026
    ('pradet', pradet.collecter),      # DA24, accord du 15/12/2026, branché le 24/12/2026
    ('retrace', retrace.collecter),    # DA20, accord du 15/12/2026, branché le 24/12/2026
    ('vins', vins.collecter),  # la plus longue (une fiche par sortie) en dernier
]


def collecter(web, journal, vc, seulement=None):
    tout, notes = [], {}
    for code, f in SOURCES:
        if seulement and code not in seulement:
            continue
        t0 = time.time()
        try:
            x, n = f(web, journal, vc)
        except Exception as e:  # une source cassée n'arrête pas les autres
            x, n = [], {code: f'erreur {type(e).__name__} : {e}'}
            journal(f'  {code} : erreur {type(e).__name__} : {e}')
        journal(f'  reperage {code} : {len(x)} sorties ({round(time.time() - t0)} s)')
        tout += x
        notes.update(n)
    par_source = {}
    for e in tout:
        par_source[e['source']] = par_source.get(e['source'], 0) + 1
    notes['reperage'] = par_source
    return tout, notes

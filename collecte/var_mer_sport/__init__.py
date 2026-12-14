"""Sorties mer et sport du Var (14/12/2026, demande de Nathan : « ratisse plus large, va chercher dans les moindres recoins »).

Mesuré le 14/12/2026 avant ce paquet : 548 sorties à venir dans l'espace Var, dont 16 étiquetées mer, 27 sport et 3 randonnée ;
sur les 1 016 fiches de l'office Provence Méditerranée, 0 kayak, 0 paddle, 1 voile, 0 randonnée.

Seul point d'entrée : collecter(web, journal, vc) -> (sorties, notes), appelé par collecte/var_collecte.py (source « mer » de
--sources, lancée aussi quand --sources n'est pas donné). vc est le module var_collecte lui-même : ses règles de classement
(finir), ses dates (periodes_vers_dates), sa lecture des fiches (lire_fiche) servent telles quelles.

Codes M01, M02... : cadrage/var-mer-sport/resultat.html (une carte par source, branchée ou non et pourquoi).
Chaque sortie porte un identifiant « var-<source>-… », sa source datée (source_maj quand la source la donne), son lien
d'origine et, dans « themes », des catégories choisies pour que la taxonomie du Var (src/data/var-thematiques.json, règles de
src/lib/var-themes.ts) la range sous mer.* ou sport.*.
"""
import time

SOURCES = []  # (code, fonction(web, journal, vc) -> (sorties, notes)), rempli par les modules ci-dessous


def _charger():
    from . import modules  # noqa: F401  (chaque module s'inscrit dans SOURCES)


def collecter(web, journal, vc, seulement=None):
    _charger()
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
        journal(f'  mer-sport {code} : {len(x)} sorties ({round(time.time() - t0)} s)')
        tout += x
        notes.update(n)
    par_source = {}
    for e in tout:
        par_source[e['source']] = par_source.get(e['source'], 0) + 1
    notes['mer_sport'] = par_source
    return tout, notes

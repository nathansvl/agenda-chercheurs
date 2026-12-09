"""Événements schema.org (JSON-LD) d'une page HTML (09/12/2026).

Aucun extracteur JSON-LD générique n'existait sur main (collecte/var_collecte.py n'a que completer_jsonld(), qui complète une
fiche de l'office) : celui-ci rend les faits d'un ou plusieurs Event, sans la description. Utilisé en complément par
html_simple.py quand une fiche en publie (aucune des 11 sources du 09/12/2026 n'en publie encore).
"""
import json
import re

from . import commun


def _objets(j):
    if isinstance(j, list):
        for x in j:
            yield from _objets(x)
    elif isinstance(j, dict):
        if '@graph' in j:
            yield from _objets(j['@graph'])
        else:
            yield j


def evenements(page):
    """[{titre, debut, fin, heure, heure_fin, lieu, ville, cp, lat, lon, prix, gratuit, url, en_ligne}] lus dans la page."""
    sortie = []
    for bloc in re.findall(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', page or '', re.S | re.I):
        try:
            j = json.loads(bloc.strip())
        except Exception:
            continue
        for o in _objets(j):
            if not isinstance(o, dict) or not re.search(r'Event\b', str(o.get('@type', ''))):
                continue
            s, f = str(o.get('startDate', '')), str(o.get('endDate', ''))
            loc = o.get('location') or {}
            if isinstance(loc, list):
                loc = next((x for x in loc if isinstance(x, dict) and x.get('@type') != 'VirtualLocation'), loc[0] if loc else {})
            adr = loc.get('address') if isinstance(loc, dict) else ''
            if isinstance(adr, dict):
                rue, cp, ville = adr.get('streetAddress', ''), adr.get('postalCode', ''), adr.get('addressLocality', '')
            else:
                rue, cp, ville = str(adr or ''), '', ''
            nom = loc.get('name', '') if isinstance(loc, dict) else ''
            geo = (loc.get('geo') or {}) if isinstance(loc, dict) else {}
            offres = o.get('offers') or []
            offres = offres if isinstance(offres, list) else [offres]
            prix = [str(x.get('price')) for x in offres if isinstance(x, dict) and x.get('price') not in (None, '')]
            mode = str(o.get('eventAttendanceMode', ''))
            try:
                lat, lon = float(geo.get('latitude')), float(geo.get('longitude'))
            except (TypeError, ValueError):
                lat = lon = None
            sortie.append({
                'titre': commun.ligne(str(o.get('name', ''))),
                'debut': commun.date_iso(s), 'fin': commun.date_iso(f) or commun.date_iso(s),
                'heure': commun.hhmm(s[11:16]) if 'T' in s and s[11:16] != '00:00' else '',
                'heure_fin': commun.hhmm(f[11:16]) if 'T' in f and f[11:16] != '00:00' else '',
                'lieu': ', '.join(x for x in [commun.ligne(nom), commun.ligne(rue), ' '.join(x for x in [cp, ville] if x)] if x),
                'ville': ville, 'cp': cp, 'lat': lat, 'lon': lon,
                'prix': ' / '.join(p + ' €' for p in prix if p not in ('0', '0.0', '0.00')),
                'gratuit': True if prix and all(p in ('0', '0.0', '0.00') for p in prix) else None,
                'url': o.get('url', ''), 'en_ligne': 'Online' in mode and 'Mixed' not in mode,
            })
    return sortie

"""SP07 Ville de La Seyne-sur-Mer : réunions publiques (09/12/2026), en faits et lien seulement.

Même export iCal (The Events Calendar, « Tribe ») que ical_seyne() de collecte/var_collecte.py, qui garde les sorties et écarte
la catégorie « Réunion publique » (EXCLURE) : ici on ne garde QUE celle-là, donc aucun doublon entre les deux.
Lecteur iCal repris de var_collecte.py (ics_evenements, ics_texte, ics_date).
"""
import re

from . import commun


def sorties(corps, ics_evenements, ics_texte, ics_date):
    out = []
    for ev in ics_evenements(corps):
        cats = [c.strip() for c in ics_texte(ev.get('CATEGORIES', ('', ''))[1]).split(',') if c.strip()]
        if not any(commun.normaliser(c) == 'reunion publique' for c in cats) or 'DTSTART' not in ev:
            continue
        d1, h1 = ics_date(ev['DTSTART'])
        d2, h2 = ics_date(ev['DTEND']) if 'DTEND' in ev else (d1, '')
        if d2 and d1 and 'VALUE=DATE' in ev.get('DTEND', ('', ''))[0] and d2 > d1:
            d2 = d2 - commun.dt.timedelta(1)
        titre = ics_texte(ev.get('SUMMARY', ('', ''))[1])
        # Une enquête publique ouverte des semaines est une démarche, pas une réunion où se rendre.
        if d1 and d2 and (d2 - d1).days > 7:
            continue
        lieu = ics_texte(ev.get('LOCATION', ('', ''))[1])
        uid = re.sub(r'\W+', '', ev.get('UID', ('', titre))[1])[:40]
        lat = lon = None
        g = ev.get('GEO', ('', ''))[1].split(';')
        if len(g) == 2:
            try:
                lat, lon = float(g[0]), float(g[1])
            except ValueError:
                pass
        c = commun.commune_var('La Seyne-sur-Mer')
        e = commun.sortie('sp07', uid, commun.ligne(titre), [(d1, d2, h1, h2 if d1 == d2 else '')],
                          lien=ev.get('URL', ('', 'https://www.la-seyne.fr/agenda'))[1], producteur='Ville de La Seyne-sur-Mer',
                          source_url='https://www.la-seyne.fr/agenda', lieu=lieu, ville='La Seyne-sur-Mer',
                          lat=lat if lat is not None else c['lat'], lon=lon if lon is not None else c['lon'],
                          categories=cats, theme_defaut='pro.institutions',
                          source_maj=(lambda v: f'{v[0:4]}-{v[4:6]}-{v[6:8]}' if len(v) >= 8 else None)(ev.get('LAST-MODIFIED', ('', ''))[1]))
        if e:
            out.append(e)
    return out


def seyne(web, geo, journal):
    import var_collecte as vc
    corps = web.get('https://www.la-seyne.fr/evenements/?ical=1', garder=True)
    if corps is None:
        return [], {'sp07': 'export iCal illisible'}
    x = sorties(corps, vc.ics_evenements, vc.ics_texte, vc.ics_date)
    journal(f'  sp07 La Seyne-sur-Mer : {len(x)} réunions publiques à venir')
    return x, {}

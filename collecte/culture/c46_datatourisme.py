"""C46 DATAtourisme, conférences, ciné-débats et expositions des musées partout en France (côté chercheurs), 15/12/2026.

Relu le 15/12/2026 :
- données sous Licence Ouverte Etalab 2.0 (datatourisme.fr), déjà lues pour le Var (collecte/var_collecte.py, D01) avec la
  même clé (DATATOURISME_API_KEY, jamais écrite ni affichée) ; 1 000 requêtes par heure au plus, ici 45 environ ;
- api.datatourisme.fr n'a pas de robots.txt (404) : rien d'interdit ; le lecteur passe quand même par commun.Web.
La licence permet de garder la présentation pour le tri (texte_source) ; source et producteur sont notés.

Pris (mesuré le 15/12 : 758 conférences, 658 projections, 2 703 expositions à venir en France) :
- toute « Conference » (conférences, cafés philo, causeries d'histoire locale), sauf ce que les règles de C45 écartent ;
- une « ScreeningEvent » seulement si elle est suivie d'un débat ou en présence d'un intervenant (ciné-débat) ;
- une « Exhibition » seulement si elle se tient dans un musée, un muséum, des archives, une bibliothèque, un centre d'art ou
  un centre de culture scientifique (le lieu, le producteur ou le titre le disent), et dure moins de 400 jours.
Écartés : théâtre, concerts, visites, ateliers, jeune public (même règle EXCLU que C45). Une fiche sans page publique
(hasContact.homepage) n'entre pas : un lien vers l'API n'est pas un lien pour le lecteur.
Plafond : 300 événements par passage (200 conférences, 30 ciné-débats, 70 expositions, les plus proches dans le temps).
Billetteries (Fever, Billetweb...) et pages Facebook écartées comme liens.
"""
import os
import re
import urllib.parse

from . import commun as c
from .c45_openagenda import EXCLU, DEBAT_DESC

CODE = 'C46'
PLAFOND = 300
PARTS = (200, 30, 70)  # conférences, ciné-débats, expositions (somme = PLAFOND)
PAGES_MAX = 30
SOURCE = 'https://api.datatourisme.fr/v1/entertainmentAndEvent'
CHAMPS = ('uuid,label,type,takesPlaceAt,isLocatedAt.geo,isLocatedAt.address,hasContact.homepage,'
          'hasBeenCreatedBy.legalName,hasDescription.shortDescription,hasDescription.description')
LIEU_SAVANT = re.compile(r'mus[ée]e|mus[ée]um|archives|biblioth[èe]que|m[ée]diath[èe]que|centre d.art|\bfrac\b|'
                         r'culture scientifique|\bccsti\b|universit[ée]|institut|fondation|abbaye|ch[âa]teau|cit[ée] de', re.I)


def _fr(v):
    if isinstance(v, dict):
        return v.get('@fr') or next((x for x in v.values() if isinstance(x, str)), '')
    if isinstance(v, list):
        return _fr(v[0]) if v else ''
    return v or ''


def genre(types, titre, court):
    """« conference », « debat », « expo » ou None (fonction pure)."""
    t = set(types or [])
    conf_titre = re.search(r'conf[ée]rence|caf[ée][- ]?(philo|science|histoire)|causerie|colloque|table[- ]ronde', titre, re.I)
    if EXCLU.search(titre) and not conf_titre:
        return None
    if 'Exhibition' in t or re.match(r'\s*expo(sition)?\b', titre, re.I):
        return None if EXCLU.search(court) and not conf_titre else ('conference' if conf_titre else 'expo')
    if 'Conference' in t:
        return None if EXCLU.search(court) and not conf_titre else 'conference'
    if 'ScreeningEvent' in t and DEBAT_DESC.search(f'{titre} {court}'):
        return 'debat'
    return None


def evenements(o):
    """Événements au format chercheurs tirés d'une fiche DATAtourisme (fonction pure)."""
    titre = c.ligne(_fr(o.get('label')))
    descs = (o.get('hasDescription') or [{}])[0] if o.get('hasDescription') else {}
    court, long_ = c.ligne(_fr(descs.get('shortDescription'))), c.texte(_fr(descs.get('description')))
    g = genre(o.get('type'), titre, court)
    if not titre or not g:
        return []
    lien = ''
    for ct in o.get('hasContact') or []:
        lien = next((str(h) for h in ct.get('homepage') or [] if str(h).startswith('http')), '')
        if lien:
            break
    if not lien or re.search(r'feverup|billetweb|weezevent|helloasso|ticketmaster|fnacspectacles|facebook\.com|instagram\.com', lien, re.I):
        return []  # billetterie ou réseau social : ni page de l'événement, ni source qui permette la reprise
    loc = (o.get('isLocatedAt') or [{}])[0]
    geo, adr = loc.get('geo') or {}, (loc.get('address') or [{}])[0]
    rue = ' '.join(adr.get('streetAddress') or [])
    ville = adr.get('addressLocality') or _fr((adr.get('hasAddressCity') or {}).get('label'))
    prod = (o.get('hasBeenCreatedBy') or {}).get('legalName', '')
    if g == 'expo' and not LIEU_SAVANT.search(f'{rue} {prod} {titre}'):
        return []
    syn = long_ if len(long_) > len(court) else court
    args = dict(lieu=rue, ville=ville, lat=geo.get('latitude'), lon=geo.get('longitude'), pays='FR', source_url=SOURCE,
                synopsis=syn, ia=True)
    periodes = sorted(o.get('takesPlaceAt') or [], key=lambda p: p.get('startDate') or '')
    if g == 'expo':
        d1 = min((c.date_iso(p.get('startDate')) for p in periodes if p.get('startDate')), default=None)
        d2 = max((c.date_iso(p.get('endDate') or p.get('startDate')) for p in periodes), default=None)
        if not d1 or not d2 or (d2 - d1).days > 400:
            return []
        e = c.expo(CODE, titre, d1, d2, lien, ident=o['uuid'], **args)
        return [dict(e, producteur=prod)] if e else []
    out = []
    for p in periodes:
        jour = c.date_iso(p.get('startDate'))
        fin_p = c.date_iso(p.get('endDate')) if p.get('endDate') else None
        if not jour or jour < c.AUJ or (fin_p and (fin_p - jour).days > 3):
            continue  # une « conférence » de plusieurs semaines est une annonce de lieu, pas une date
        h = c.hhmm(p.get('startTime') or '')
        h = '' if h == '00:00' else h
        fin = c.hhmm(p.get('endTime') or '')
        ident = f"{o['uuid']}-{jour.isoformat()}"
        if g == 'debat':
            e = c.debat(CODE, titre, jour, lien, heure=h, ident=ident, **args)
        else:
            e = c.rencontre(CODE, titre, jour, lien, typ='conference', heure=h, fin='' if fin in ('', '23:59') else fin,
                            ident=ident, **args)
        if e:
            out.append(dict(e, producteur=prod))
        if len(out) >= 6:
            break
    return out


def url(type_, apres=None):
    if apres:
        return apres
    q = {'page_size': 100, 'lang': 'fr', 'fields': CHAMPS,
         'filters': f'type[in]={type_} AND takesPlaceAt.endDate[gte]={c.AUJ.isoformat()}'}
    return SOURCE + '?' + urllib.parse.urlencode(q)


def collecter(web, journal):
    cle = os.environ.get('DATATOURISME_API_KEY', '').strip()
    if not cle:
        journal(f'  {CODE} : DATATOURISME_API_KEY absente, source sautée.')
        return []
    sortie, lus = [], 0
    for type_ in ('Conference', 'ScreeningEvent', 'Exhibition'):
        suivant, n = None, 0
        for _ in range(PAGES_MAX):
            if web.epuise():
                break
            t = web.get(url(type_, suivant), entetes={'X-API-Key': cle, 'Accept': 'application/json'}, garder=False,
                        delai_min=0.25)
            try:
                j = c.json.loads(t) if t else None
            except ValueError:
                j = None
            if not j:
                break
            for o in j.get('objects') or []:
                lus += 1
                x = evenements(o)
                n += len(x)
                sortie += x
            suivant = (j.get('meta') or {}).get('next')
            if not suivant:
                break
        journal(f'  {CODE} {type_} : {n} retenus')
    sortie = list({e['id']: e for e in sortie}.values())
    # Plafond par genre, au plus près dans le temps : 200 conférences, 30 ciné-débats, 70 expositions.
    garde = []
    for typ, n in (('conference', PARTS[0]), ('projection', PARTS[1]), ('exposition', PARTS[2])):
        x = sorted((e for e in sortie if e['type'] == typ), key=lambda e: e['date'])
        if len(x) > n:
            journal(f'  {CODE} : {typ}, {len(x)} retenus, {n} gardés (les plus proches)')
        garde += x[:n]
    sortie = sorted(garde, key=lambda e: e['date'])
    journal(f'  {CODE} DATAtourisme : {lus} fiches lues, {len(sortie)} événements')
    return sortie

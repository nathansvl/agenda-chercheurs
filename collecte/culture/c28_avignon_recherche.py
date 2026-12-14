"""C28 Festival d'Avignon : seulement les Rencontres Recherche et Création (avec l'Agence nationale de la recherche).

Relu le 14/12/2026 :
- robots.txt : « User-agent: * / Disallow: » (vide), tout permis, aucun robot d'IA nommé, pas de Crawl-delay.
- Mentions légales (https://festival-avignon.com/fr/mentions-legales-protection-donnees-616) : « L'ensemble des textes,
  vidéos, photographies et documents sonores publiés sur ce site sont la propriété du Festival d'Avignon ou d'un tiers
  dont il a été obtenu les droits d'exploitation. Ils ne peuvent donc être utilisés sans autorisation préalable. » La
  clause vise les œuvres publiées (textes, vidéos, photos, sons) : aucune n'est reprise ici, seulement les faits (titre,
  date, heure, lieu, noms des intervenants) et le lien vers la page de la rencontre. Le résumé ne sert qu'au tri, jamais
  affiché. Point limite signalé : si on lit la clause comme visant aussi les données, demander l'accord (contact par
  le lien « courriel » de la même page).

Format : la page du programme de l'édition (lien « /fr/edition-AAAA/programmation/... » trouvé sur l'accueil) embarque
tout le programme en JSON dans l'attribut « :initial-panel » d'un composant Vue (3,3 Mo, 195 événements en 2026) :
titre, sous-titre, « typology », « mainCredits », « credits » (intervenants), « summary », et « calendar » (début, fin,
lieu avec adresse, latitude, longitude). Aucune autre page n'est lue.
Ce qui est pris : les événements dont le titre contient « Recherche et Création », et les rencontres ou forums
(typology « meeting » ou « pro ») co-organisés par l'ANR (« Agence nationale de la recherche » ou « ANR » dans
mainCredits) : en 2026, la 13e édition (9 juillet, cloître Saint-Louis et salle des colloques) et le 7e Forum « La
création comme liberté(s) » (10 juillet). Chaque séance (entrée du calendrier) est une rencontre à date unique, lien
« /fr/edition-AAAA/programmation/<slug>-<id> ».

Saison : 80e Festival du 4 au 25 juillet 2026 (passé). Prochain Festival : du 3 au 24 juillet 2027 (accueil du site,
« Le prochain Festival d'Avignon aura lieu du 3 au 24 juillet 2027 ») ; programme publié d'ordinaire au printemps.
Hors saison, le programme 2026 reste en ligne : 0 événement.
"""
import json
import re
import urllib.parse

from . import commun as c

CODE = 'C28'
SITE = 'https://festival-avignon.com/'
PROGRAMME_DEFAUT = SITE + 'fr/edition-{an}/programmation/par-categorie?cat=1001'
RX_ANR = re.compile(r'Agence nationale de la recherche|\bANR\b')


def _programme(web):
    """Adresse du programme de l'édition la plus récente annoncée sur l'accueil."""
    accueil = web.get(SITE + 'fr', garder=False) or ''
    liens = re.findall(r'href="(/fr/edition-(\d{4})/programmation[^"]*)"', accueil)
    if liens:
        lien = max(liens, key=lambda x: x[1])[0]
        return urllib.parse.urljoin(SITE, c.html.unescape(lien))
    return PROGRAMME_DEFAUT.format(an=c.AUJ.year)


def _evenements(page):
    m = re.search(r":initial-panel='(.*?)'", page or '', re.S)
    if not m:
        return []
    try:
        j = json.loads(c.html.unescape(m.group(1)))
    except ValueError:
        return []
    return (j.get('props') or {}).get('events') or []


def _retenu(e):
    titre = e.get('title') or ''
    if re.search(r'recherche et cr[ée]ation', titre, re.I):
        return True
    return e.get('typology') in ('meeting', 'pro') and bool(RX_ANR.search(c.ligne(e.get('mainCredits') or '')))


def _intervenants(credits):
    """« Ouverture par Claire Giry, présidente-directrice générale de l'ANR [...] Avec Julien Gosselin, metteur en
    scène [...] » : les noms et qualités tels que la page les donne."""
    t = re.sub(r'\s+', ' ', c.ligne(credits or '')).strip()
    return t[:400]


def collecter(web, journal):
    ia = web.ia_permise(SITE)
    url = _programme(web)
    page = web.get(url, garder=False)
    evts = _evenements(page)
    an = (re.search(r'/edition-(\d{4})/', url) or [None, str(c.AUJ.year)])[1]
    retenus = [e for e in evts if _retenu(e)]
    sortie = []
    for e in retenus:
        titre = c.ligne(e.get('title') or '')
        sous = c.ligne(e.get('subtitle') or '')
        lien = urllib.parse.urljoin(SITE, f'fr/edition-{an}/programmation/'
                                    f'{urllib.parse.quote(e.get("titleSlug") or c.slug(titre))}-{e.get("id")}')
        syn = ' '.join(s for s in [sous, c.ligne(e.get('summary') or ''), c.ligne(e.get('description') or '')] if s)
        for s in e.get('calendar') or []:
            d = (s.get('date') or {})
            jour = c.date_iso(d.get('begin'))
            p = s.get('place') or {}
            loc = p.get('location') or {}
            adresse = loc.get('address') or ''
            cp = re.search(r'\b\d{5}\s+(.+)$', adresse)
            x = c.rencontre(CODE, f'{titre} : {sous}' if sous else titre, jour, lien,
                            lieu=', '.join(v for v in [p.get('title') or '', adresse] if v),
                            ville=cp.group(1).strip() if cp else 'Avignon', typ='rencontre',
                            heure=(d.get('begin') or '')[11:16], fin=(d.get('end') or '')[11:16],
                            lat=loc.get('latitude'), lon=loc.get('longitude'), synopsis=syn, ia=ia,
                            intervenants=_intervenants(e.get('credits')), ident=f'{e.get("id")}-{s.get("id")}')
            if x:
                sortie.append(x)
    journal(f'  {CODE} Avignon (édition {an}) : {len(evts)} événements au programme, {len(retenus)} Recherche et '
            f'Création ou ANR, {len(sortie)} séances à venir')
    return sortie

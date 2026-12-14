"""C24 Quai des Savoirs, Toulouse (culture scientifique, Toulouse Métropole).

Relu le 15/12/2026 :
- www.quaidessavoirs.fr n'a pas de robots.txt (la page d'accueil répond à sa place) et renvoie vers le vrai site,
  quaidessavoirs.toulouse-metropole.fr, dont le robots.txt (Yoast) n'interdit rien ; aucun robot d'IA nommé.
- Crédits et mentions légales (https://quaidessavoirs.toulouse-metropole.fr/credits-et-mentions-legales/) : « Le contenu
  multimédia de ce site Internet est la propriété exclusive de Toulouse Métropole. Ainsi, pour toute utilisation de ce
  contenu une autorisation expresse doit être formulée via le formulaire de contact » ; liens permis vers toute page, sans
  imbrication, en indiquant l'adresse exacte, pas à des fins commerciales ou publicitaires. On ne reprend donc que des
  faits (titre, dates, heures, lieu, coordonnées, intervenants de la ligne « Avec : ») et le lien vers la fiche ; aucun
  texte de présentation (synopsis vide).
Format : HTML (WordPress, fiches alimentées par OpenAgenda, microdonnées schema.org Event). Pages lues :
/agenda/ (cartes : titre, startDate, « 17 octobre → 20 décembre 2026 », types, lien ; tout tient sur une page), puis la
fiche de chaque exposition, conférence ou rencontre à venir (150 au plus) : adresse et coordonnées (data-map-config),
heure de fin, intervenants.
Pris : Expositions -> c.expo ; Conférences - débats, Rencontres -> c.rencontre. Laissés : ateliers, stages, visites seules.
Echosciences Occitanie (sciences-en-occitanie.fr, déjà lu par collecte/echosciences.py) reprend une partie de ces
rendez-vous : les doublons titre et date sont écartés à l'import.
"""
import html as html_mod
import json
import re

from . import commun as c

CODE = 'C24'
SITE = 'https://quaidessavoirs.toulouse-metropole.fr'
LIEU_DEFAUT = 'Quai des Savoirs, allée Matilda, 31000 Toulouse'
LAT, LON = 43.594931, 1.450916
MAX_FICHES = 150


def fiche(web, url):
    """(lieu, lat, lon, heure de fin, intervenants) lus sur la fiche."""
    h = web.get(url) or ''
    lieu, lat, lon, fin, interv = '', None, None, '', ''
    a = re.search(r'<address>(.*?)</address>', h, re.S)
    if a:
        lieu = re.sub(r'\s*,\s*,', ',', c.ligne(a.group(1).replace('<br>', ', ')))
    m = re.search(r'data-map-config="([^"]+)"', h)
    if m:
        try:
            j = json.loads(html_mod.unescape(m.group(1)))
            lat, lon = float(j['lat']), float(j['lng'])
        except Exception:
            pass
    t = c.texte(h)
    hf = re.search(r'\b\d{1,2}:\d{2}\s*-\s*(\d{1,2}:\d{2})\b', t)
    if hf:
        fin = c.hhmm(hf.group(1))
    av = re.search(r'\bAvec\s*:\s*([^\n]{3,400})', t)
    if av:
        # Noms seulement (« Prénom Nom » en tête de liste ou après une virgule, un point-virgule ou « et ») ; le rôle
        # qui suit n'est pas repris.
        noms = []
        for n in re.findall(r"(?:^|[,;]\s*|\bet\s+)([A-ZÉÈ][a-zéèëïç\-]+(?:\s+[A-ZÉÈ][\w\-]+){1,2})(?=\s*(?:[,;.]|$|\bet\b))",
                            av.group(1)):
            if n not in noms:
                noms.append(n)
        interv = ', '.join(noms)[:300]
    return lieu, lat, lon, fin, interv


def collecter(web, journal):
    h = web.get(f'{SITE}/agenda/', garder=False) or ''
    sortie, fiches = [], 0
    cartes = re.split(r'<div class="card-item"', h)[1:]
    for b in cartes:
        titre = re.search(r'itemprop="name">(.*?)</h3>', b, re.S)
        debut = re.search(r'itemprop="startDate"\s+content="(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})', b)
        lien = re.search(r'class="card-item-link" href="([^"]+)"', b)
        texte_date = re.search(r'card-item-date-date">(.*?)</p>', b, re.S)
        if not (titre and debut and lien):
            continue
        types = [c.sans_accents(c.ligne(x)) for x in re.findall(r'<li>([^<]+)</li>', b.split('card-item-taxonomies', 1)[-1])]
        est_expo = 'expositions' in types
        typ = 'conference' if 'conferences - debats' in types else ('rencontre' if 'rencontres' in types else None)
        if not est_expo and not typ:
            continue
        jour = c.date_iso(debut.group(1))
        td = html_mod.unescape(c.ligne(texte_date.group(1))) if texte_date else ''
        fin_expo = None
        if '→' in td:
            fin_expo = (c.dates_fr(td.split('→', 1)[1]) or [None])[-1]
        if (fin_expo or jour) < c.AUJ:
            continue
        lieu, lat, lon, hfin, interv = LIEU_DEFAUT, LAT, LON, '', ''
        if fiches < MAX_FICHES and not web.epuise():
            l2, la, lo, hfin, interv = fiche(web, lien.group(1))
            fiches += 1
            if l2:
                lieu, lat, lon = l2, la, lo
        ville = 'Toulouse'
        m = re.search(r'\d{5}\s+([^,]+)$', lieu)
        if m:
            ville = m.group(1).strip()
        t = c.ligne(titre.group(1))
        ident = lien.group(1).rstrip('/').rsplit('/', 1)[-1]
        if est_expo:
            e = c.expo(CODE, t, jour, fin_expo or jour, lien.group(1), lieu=lieu, ville=ville, lat=lat, lon=lon, ia=False,
                       ident=ident)
        else:
            e = c.rencontre(CODE, t, jour, lien.group(1), lieu=lieu, ville=ville, typ=typ, heure=debut.group(2),
                            fin=hfin, lat=lat, lon=lon, ia=False, intervenants=interv, ident=f'{ident}-{jour}')
        if e:
            sortie.append(e)
    journal(f'  {CODE} Quai des Savoirs : {len(cartes)} cartes, {len(sortie)} événements à venir ({fiches} fiches lues)')
    return sortie

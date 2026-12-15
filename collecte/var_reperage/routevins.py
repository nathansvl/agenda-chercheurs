"""S22 La Route des Vins du Sud (Chambre régionale d'agriculture) : fêtes et salons du vin annoncés en actualités.

Relu le 15/12/2026 : robots.txt n'interdit que /wp-admin/ ; mentions légales sans clause qui réserve la reprise. Faits et
lien seulement. Format : API WordPress publique, type « actualite » (/wp-json/wp/v2/actualite), date dans le titre
(« Fête de la Saint Vincent – 31 janvier 2027 », « Salon … du 11 au 13 décembre 2026 ») ; la commune est cherchée dans le
titre puis dans l'article (communes du Var et lieux-dits connus, var_pro/commun.py) ; hors du Var ou au-delà d'une heure
d'Hyères ou d'une commune de la matrice : écarté (Montpellier, Paris, Saint-Maximin…). Un article sans date : écarté
(articles de fond : sentiers, jardins).
"""
import json
import re

from culture import commun as cc
from var_pro import commun as pc

API = 'https://www.routedesvinsdusud.com/wp-json/wp/v2/actualite?per_page=30&_fields=id,link,title,modified'
SOURCE = 'route-vins-sud'


def collecter(web, journal, vc):
    corps = web.get(API, garder=True)
    try:
        items = json.loads(corps) if corps else []
    except ValueError:
        items = []
    if not items:
        return [], {SOURCE: 'API illisible ou refusée'}
    sortie, vus = [], 0
    for it in items:
        titre = vc.texte(it.get('title', {}).get('rendered', ''))
        a, b = cc.periode_fr(titre, vc.AUJ)
        if not b or b < vc.AUJ or not re.search(r'\d{4}', titre):
            continue
        vus += 1
        page = web.get(it['link'], garder=True) or ''
        art = vc.texte(page)
        c = pc.commune_dans_texte(titre) or pc.commune_dans_texte(art[art.find('Actualité publiée'):][:1500])
        if not c or not pc.dans_zone(c['lat'], c['lon']):
            continue
        dd = vc.periodes_vers_dates([(a or b, b if a and b > a else None, '', '')])
        if not dd:
            continue
        nom = re.split(r'\s+[–-]\s+(?=[^–-]*\d{4})', titre)[0].strip()
        e = {'id': f"var-routevins-{it['id']}", 'titre': nom, **dd, 'lieu': '', 'ville': c['nom'], 'lat': c['lat'],
             'lon': c['lon'], 'resume': '', 'lien': it['link'], 'producteur': 'La Route des Vins du Sud',
             'source_url': 'https://www.routedesvinsdusud.com/actualites/', 'source_maj': (it.get('modified') or '')[:10] or None,
             'pays': 'FR'}
        vc.finir(e, SOURCE, ['Vin', 'Fête du vin', 'Dégustation'])
        e.pop('_texte_source', None)
        sortie.append(e)
    journal(f'  route-vins-sud : {len(items)} actualités, {vus} datées à venir, {len(sortie)} dans la zone')
    return sortie, {}

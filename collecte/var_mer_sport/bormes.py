"""M03 Ville de Bormes-les-Mimosas, agenda municipal : API WordPress https://www.ville-bormes.fr/wp-json/wp/v2/event, puis
chaque fiche /agenda/<slug>/, qui embarque l'objet Apidae de l'événement (console.log({...}) : périodes, horaires, adresse,
tarif, types de manifestation).

Relu le 14/12/2026 : robots.txt « Disallow: » vide (tout permis). Mentions légales (gabarit Inovagora) : la reproduction
« du contenu du site (logo, photos, images, textes) » est réservée à la copie privée ; on ne reprend donc aucun texte ni
aucune image, seulement les faits (titre, dates, heures, lieu, gratuité, type) et le lien de la fiche. La source est déjà
dans SANS_IA de var_collecte.py (« ville-bormes ») : aucune phrase, rien pour un modèle.

Ces fiches sont saisies par la mairie dans Apidae et diffusées à l'office, mais l'office de Bormes (robots d'IA interdits)
et Apidae (accès demandé) ne sont pas lus : sans ce lecteur, le bain du jour de l'An à La Favière n'était nulle part.
Mesuré le 14/12/2026 : 72 fiches publiées. Une fiche lue par sortie, mise en cache par ETag (Web.get, garder=True).
"""
import html
import json
import re

from . import commun

BASE = 'https://www.ville-bormes.fr'
API = BASE + '/wp-json/wp/v2/event?per_page=100&_fields=id,link,title,modified,class_list&page='
SOURCE = 'ville-bormes'
# Programmes réservés aux inscrits du CCAS (seniors de la commune) : pas des sorties ouvertes
RESERVE = re.compile(r'ccas|bienvieillir')


def apidae_de(page):
    """Objet Apidae embarqué dans la fiche (console.log({...})), ou None."""
    i = (page or '').find('console.log(')
    if i < 0:
        return None
    try:
        o, _ = json.JSONDecoder().raw_decode(page[i + len('console.log('):].lstrip())
        return o if isinstance(o, dict) and o.get('ouverture') is not None else None
    except ValueError:
        return None


def sortie_de(item, o, vc):
    """item : entrée de l'API WordPress ; o : objet Apidae de la fiche (fonction pure)."""
    titre = html.unescape(re.sub(r'<[^>]+>', '', item['title']['rendered'])).strip()
    if RESERVE.search(commun.cle(titre)):
        return None
    per = []
    for p in (o.get('ouverture') or {}).get('periodesOuvertures') or []:
        d1, d2 = vc.date_de(p.get('dateDebut')), vc.date_de(p.get('dateFin'))
        per.append((d1, d2, (p.get('horaireOuverture') or '')[:5], (p.get('horaireFermeture') or '')[:5]))
    dd = vc.periodes_vers_dates(per)
    if not dd or not titre:
        return None
    adr = (o.get('localisation') or {}).get('adresse') or {}
    com = commun.commune(((adr.get('commune') or {}).get('nom')) or 'Bormes-les-Mimosas') or commun.commune('Bormes-les-Mimosas')
    lieu = ', '.join(x for x in [adr.get('adresse2') or adr.get('adresse1') or ''] if x)
    geo = ((o.get('localisation') or {}).get('geolocalisation') or {})
    pt = ((geo.get('geoJson') or {}).get('coordinates')) if isinstance(geo, dict) else None
    fm = o.get('informationsFeteEtManifestation') or {}
    cats = [x.get('libelleFr', '') for x in (fm.get('typesManifestation') or []) + (fm.get('categories') or []) + (fm.get('themes') or [])]
    cats += [c.split('event_theme-', 1)[1].replace('-', ' ') for c in item.get('class_list') or [] if c.startswith('event_theme-')]
    tarif = o.get('descriptionTarif') or {}
    gratuit = True if tarif.get('gratuit') else (False if tarif.get('indicationTarif') == 'PAYANT' else None)
    e = {'id': f'var-{SOURCE}-{item["id"]}', 'titre': titre, **dd, 'lieu': lieu, 'ville': com['ville'],
         'lat': pt[1] if pt else com['lat'], 'lon': pt[0] if pt else com['lon'], 'resume': '', 'lien': item['link'],
         'prix': 'Gratuit' if gratuit else '', 'gratuit': gratuit, 'producteur': 'Ville de Bormes-les-Mimosas',
         'source_maj': str(item.get('modified', ''))[:10] or None, 'source_url': BASE + '/agenda/'}
    ident = re.search(r'(\d+)$', str(o.get('identifier') or ''))
    if ident:
        e['cle_externe'] = 'apidae:' + ident.group(1)
    e = vc.finir(e, SOURCE, cats, '')
    commun.marquer_mer(e)
    e['_ferme'] = True
    return e


def collecter(web, journal, vc):
    items = []
    for n in range(1, 5):
        corps = web.get(API + str(n), {'Accept': 'application/json'})
        if corps is None:
            break
        try:
            lot = json.loads(corps)
        except ValueError:
            break
        if not isinstance(lot, list) or not lot:
            break
        items += lot
        if len(lot) < 100:
            break
    if not items:
        return [], {SOURCE: 'API illisible ou interdite'}
    sortie, sans = [], 0
    for it in items:
        page = web.get(it['link'], garder=True)
        o = apidae_de(page)
        if not o:
            sans += 1
            continue
        e = sortie_de(it, o, vc)
        if e:
            sortie.append(e)
    journal(f'  {SOURCE} : {len(sortie)} à venir sur {len(items)} fiches ({sans} sans objet Apidae lisible)')
    return sortie, {}

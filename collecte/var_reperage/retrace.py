"""DA20 Retrace (Surfrider Foundation Europe, anciennement « Initiatives Océanes ») : collectes de déchets du Var,
branchées le 24/12/2026 après l'accord écrit du 15/12/2026 (« collectes du Var bienvenues », retrace@surfrider.eu).

Périmètre promis dans la demande : « les collectes ouvertes au public dans le Var : le nom, la date, le lieu et le lien vers
la page de l'initiative pour l'inscription. Il ne recopie aucun texte. » Donc faits et lien seulement.

Relu le 24/12/2026 : robots.txt absent (404, tout est permis selon la RFC 9309) ; l'API REST de WordPress est fermée (403),
non contournée. La carte « Trouver une collecte » charge la liste publique des collectes par un seul appel sans jeton
(POST admin-ajax.php, action plmt_get_map_collects) : titre, adresse de la fiche, coordonnées, ville, pays, horodatage,
type de lieu (plage, rivière), rôle de l'organisateur. C'est cet appel que l'on fait, une fois par passage. La fiche de
chaque collecte gardée est lue pour la ligne « Lieu » (adresse, un fait).
Gardées : dans une commune du Var, dans la zone (moins d'une heure d'Hyères ou d'une commune de la matrice, var_pro/commun.py), à venir.
Écartées : les collectes d'une structure éducative (une classe) ou d'une entreprise (ses salariés), qui ne sont pas
ouvertes au public.
"""
import html
import json
import re

from culture import commun as cc
from var_pro import commun as pc

AJAX = 'https://retrace.surfrider.eu/wp-admin/admin-ajax.php'
CARTE = 'https://retrace.surfrider.eu/carte-interactive/'
SOURCE = 'retrace'
PRIVEES = {'structure_educative', 'entreprise'}
CATEGORIES = {'plage': ['Nettoyage de plage', 'Environnement'], 'riviere': ['Nettoyage de la nature', 'Environnement']}


def quand(s):
    """« Samedi 09/01/2027 à 14h » -> (date, « 14:00 »)."""
    m = re.search(r'(\d{1,2})/(\d{1,2})/(\d{4})(?:\s*à\s*(\d{1,2})h(\d{2})?)?', s or '')
    if not m:
        return None, ''
    d = cc.date_iso(f'{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}')
    h = f'{int(m.group(4)):02d}:{m.group(5) or "00"}' if m.group(4) else ''
    return d, h


def lieu_fiche(page):
    """Adresse de la ligne « Lieu » de la fiche (« 17 Littoral Frédéric Mistral, 83000 Toulon, France »)."""
    t = cc.texte(page)
    m = re.search(r'\bLieu\s*\n\s*([^\n]{5,160})', t)
    return re.sub(r',\s*France$', '', m.group(1).strip()) if m else ''


def sortie_de(c, vc):
    if c.get('country') != 'FR' or c.get('role') in PRIVEES:
        return None
    lat, lon = c.get('latitude'), c.get('longitude')
    if lat is None or lon is None or not pc.dans_zone(lat, lon):
        return None
    d, h = quand(c.get('date'))
    dd = vc.periodes_vers_dates([(d, None, h, '')]) if d else None
    if not dd or not c.get('permalink'):
        return None
    titre = re.sub(r'\s+', ' ', html.unescape(c.get('title') or '')).strip()
    ville = re.sub(r'\s*\([^)]*\)\s*$', '', c.get('city') or '').strip()
    com = pc.commune_var(ville)
    if not com:  # accord donné pour les collectes du Var : une commune du Var, rien d'autre (Villefranche-sur-Mer écartée)
        return None
    types = c.get('collectTypes') or []
    cats = CATEGORIES.get(types[0] if types else '', ['Nettoyage de la nature', 'Environnement'])
    e = {'id': f"var-retrace-{c.get('id')}", 'titre': titre, **dd, 'lieu': '', 'ville': com['nom'],
         'lat': lat, 'lon': lon, 'resume': '', 'lien': c['permalink'], 'prix': '', 'gratuit': True,
         'producteur': 'Retrace (Surfrider Foundation Europe)', 'source_url': CARTE, 'pays': 'FR'}
    vc.finir(e, SOURCE, cats)
    e.pop('_texte_source', None)
    e['type'], e['familles'] = 'nature', ['nature']
    e['reservation'] = 'reservation'  # inscription sur la fiche (« Participer »)
    return e


def collecter(web, journal, vc):
    corps = web.post(AJAX, {'action': 'plmt_get_map_collects'})
    try:
        j = json.loads(corps) if corps else {}
    except ValueError:
        j = {}
    collectes = ((j.get('data') or {}).get('collects') or []) if j.get('success') else []
    if not collectes:
        return [], {SOURCE: 'liste des collectes illisible ou refusée'}
    sortie = []
    for c in collectes:
        e = sortie_de(c, vc)
        if not e or e.get('_exclu'):
            continue
        e['lieu'] = lieu_fiche(web.get(e['lien'], garder=True) or '')
        sortie.append(e)
    journal(f'  retrace : {len(collectes)} collectes à venir (toutes zones), {len(sortie)} dans la zone')
    return sortie, {}

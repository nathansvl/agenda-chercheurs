"""DA24 Ville du Pradet : agenda de la commune, branché le 24/12/2026 après l'accord écrit du 15/12/2026.

Accord (réponse au formulaire de contact, secrétariat du maire, 15/12/2026) donné sur notre demande, qui promettait : « que
les faits : le titre et la date, le lieu et le lien vers la page de la commune. Il ne recopie pas vos textes ». Donc faits et
lien seulement : aucun résumé, aucune phrase, aucun texte confié à un modèle. Le texte de la fiche ne sert qu'aux règles
sans IA de var_collecte (type, enfants, gratuité, réservation), puis il est oublié.

Relu le 24/12/2026 : robots.txt absent (404, tout est permis selon la RFC 9309). Format : site WordPress, type de contenu
« event », API publique /wp-json/wp/v2/evenement (champs ACF event_date_from, event_date_to, event_schedule), 100 fiches
par page, de la plus récemment publiée à la plus ancienne : on lit tant qu'une page apporte des fiches à venir (3 pages au
plus). Le lieu vient de la ligne « Lieu : » de la fiche (un fait) ; le genre écrit en tête du titre sert de catégorie.
Écartés : démarches et services (collecte de sapins, concertation sur un programme national), et ce que var_collecte
écarte déjà (conseil municipal, inscriptions…).
"""
import json
import re

from culture import commun as cc
from var_pro import commun as pc

API = 'https://www.le-pradet.fr/wp-json/wp/v2/evenement?per_page=100&page={}&_fields=id,link,title,acf,modified,content'
SOURCE = 'ville-lepradet'
PAGES_MAX = 3
SERVICE = re.compile(r'collecte de sapins|concertation|enquete publique|permanence', re.I)


def date_acf(v):
    m = re.fullmatch(r'(\d{4})(\d{2})(\d{2})', str(v or ''))
    return cc.date_iso(f'{m.group(1)}-{m.group(2)}-{m.group(3)}') if m else None


def lieu_de(texte):
    for l in (texte or '').split('\n'):
        m = re.match(r'\s*Lieu\s*:\s*(.+)', l)
        if m:
            return re.sub(r'\s+', ' ', m.group(1)).strip(' .')[:120]
    return ''


def categories_de(titre):
    """Genre écrit en tête du titre par la commune (« Conférence : … », « Musique / Jazz vocal : … », « Sortie de résidence :
    Ballet : … ») : il sert de catégorie aux règles. Un titre sans genre n'en a pas."""
    morceaux = [m.strip() for m in re.split(r'\s:\s', titre)[:-1]]
    return [x for m in morceaux for x in re.split(r'\s*/\s*', m) if 2 < len(x) < 30 and not re.search(r'\d|«', x)][:4]


def sortie_de(it, vc, commune):
    a = it.get('acf') or {}
    d1, d2 = date_acf(a.get('event_date_from')), date_acf(a.get('event_date_to'))
    if not d1:
        return None
    if d2 and d2 < d1:  # dates inversées à la saisie : la seule date sûre est le début
        d2 = None
    titre = vc.texte(it.get('title', {}).get('rendered', ''))
    if not titre or SERVICE.search(vc.sans_accents(titre)):
        return None
    texte = cc.texte(it.get('content', {}).get('rendered', ''))
    heure = vc.hhmm(a.get('event_schedule') or '')
    dd = vc.periodes_vers_dates([(d1, d2 if d2 and d2 > d1 else None, heure, '')])
    if not dd:
        return None
    e = {'id': f"var-ville-lepradet-{it['id']}", 'titre': titre, **dd, 'lieu': lieu_de(texte), 'ville': 'Le Pradet',
         'lat': commune['lat'], 'lon': commune['lon'], 'resume': '', 'lien': it['link'], 'prix': '',
         'producteur': 'Ville du Pradet', 'source_url': 'https://www.le-pradet.fr/lagenda/',
         'source_maj': (it.get('modified') or '')[:10] or None, 'pays': 'FR'}
    # Le texte sert aux règles (type, public, gratuité, réservation) et n'est pas gardé : ni résumé ni phrase.
    cats = categories_de(titre)
    vc.finir(e, SOURCE, cats, texte)
    if cats and cats[0] == 'Conférence':  # le genre écrit par la commune passe avant un mot du sujet (« harmonie collective »)
        e['type'], e['familles'] = 'conference', ['expos']
    e.pop('_texte_source', None)
    e['_ferme'] = True
    return e


def collecter(web, journal, vc):
    commune = pc.commune_var('Le Pradet')
    sortie, lues, vus = [], 0, set()
    for n in range(1, PAGES_MAX + 1):
        corps = web.get(API.format(n), garder=True)
        try:
            items = json.loads(corps) if corps else []
        except ValueError:
            items = []
        if not isinstance(items, list) or not items:
            break
        lues += 1
        a_venir = 0
        for it in items:
            if it.get('id') in vus:
                continue
            vus.add(it.get('id'))
            e = sortie_de(it, vc, commune)
            if e:
                a_venir += 1
                if not e.get('_exclu'):
                    sortie.append(e)
        if not a_venir:
            break
    journal(f'  ville-lepradet : {lues} pages, {len(vus)} fiches lues, {len(sortie)} à venir')
    return sortie, ({} if lues else {SOURCE: 'API illisible ou refusée'})

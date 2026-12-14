"""C17 Archives nationales (Paris, hôtel de Soubise et CARAN ; Pierrefitte-sur-Seine) : expositions, conférences et
journées d'étude.

Relu le 14/12/2026 :
- robots.txt : seuls /recherche, les dossiers techniques et les formulaires sont interdits ; aucun robot d'IA nommé,
  pas de Crawl-delay (une seconde au moins entre deux pages).
- Mentions légales (https://www.archives-nationales.culture.gouv.fr/mentions-legales) : la clause de propriété
  intellectuelle vise « les différents documents contenant des droits de propriété intellectuelle » ; le pied de chaque
  page dit « Sauf mention contraire, tous les contenus de ce site sont sous licence etalab-2.0 » (Licence Ouverte :
  réutilisation libre, source à mentionner). On ne reprend que des faits, avec le lien vers la page (source).
Format : HTML (Drupal, système de design de l'État). Liste /evenements?page=N (cartes : titre, lieu, dates, type), puis la
fiche des seuls événements retenus (adresse, horaire, séances d'un cycle « - 18 DÉCEMBRE 2026 | 9 h 30 – 12 h 30 »).
Pris : « Exposition » (c.expo), « Conférences et journées d'étude » (c.rencontre, une par séance à venir). Laissés :
visites et ateliers, concerts et manifestations artistiques, hackathon.
Synopsis (texte de la fiche) : pour le tri seulement.
"""
import re

from . import commun as c

CODE = 'C17'
SITE = 'https://www.archives-nationales.culture.gouv.fr'
LISTE = SITE + '/evenements?page={p}'
PLAFOND_FICHES = 150
PAGES_MAX = 20
ADRESSES = {
    'soubise': 'Hôtel de Soubise, 60 rue des Francs-Bourgeois, 75003 Paris',
    'caran': 'CARAN, 11 rue des Quatre-Fils, 75003 Paris',
    'pierrefitte': '59 rue Guynemer, 93380 Pierrefitte-sur-Seine',
}
_RX_SEANCE = re.compile(r'^\s*-\s*(\d{1,2}(?:er)?\s+[A-Za-zÀ-ÿ]+\.?\s+\d{4})\s*(?:\||\()\s*([^)\-|]*\d\s*h[^)\-|]*)', re.M)


def lire_liste(web):
    cartes, vus = [], set()
    for p in range(PAGES_MAX):
        if web.epuise():
            break
        t = web.get(LISTE.format(p=p), garder=False)
        if not t:
            break
        arts = re.split(r'<article class="node node--type-detail-evenement', t)[1:]
        if not arts:
            break
        for a in arts:
            h = re.search(r'<a href="(/evenements/[^"?#]+)"[^>]*>(.*?)</a>', a, re.S)
            if not h or h.group(1) in vus:
                continue
            vus.add(h.group(1))
            lieu = re.search(r'fr-icon-map-pin[^>]*>(.*?)</p>', a, re.S)
            quand = re.search(r'fr-icon-calendar[^>]*>(.*?)</p>', a, re.S)
            typ = re.search(r'fr-tag">(.*?)</p>', a, re.S)
            cartes.append({'lien': SITE + h.group(1), 'titre': c.ligne(h.group(2)),
                           'lieu': c.ligne(lieu.group(1)) if lieu else '', 'quand': c.ligne(quand.group(1)) if quand else '',
                           'type': c.ligne(typ.group(1)) if typ else ''})
        if f'?page={p + 1}"' not in t:
            break
    return cartes


def lieu_ville(*textes):
    """(lieu avec adresse, ville) d'après le texte de la carte et de la fiche."""
    s = ' '.join(t for t in textes if t)
    k = c.sans_accents(s)
    if 'pierrefitte' in k:
        return 'Archives nationales, ' + ADRESSES['pierrefitte'], 'Pierrefitte-sur-Seine'
    m = re.search(r'([^\n]*?)\s*-\s*(\d+,?\s+rue[^\n]*?\b(\d{5})\s+([A-ZÉ][\w\-]+))', s)
    if m:
        nom = m.group(1).strip(' -/')
        return f'{nom}, {m.group(2).strip()}', m.group(4)
    for cle, adr in ADRESSES.items():
        if cle in k:
            return 'Archives nationales, ' + adr, adr.rsplit(' ', 1)[-1]
    if 'paris' in k:
        return s.strip()[:200], 'Paris'
    return '', ''


def intervenants_de(texte):
    m = re.search(r"(?:conf[ée]rence|intervention|rencontre|pr[ée]sentation)\s+(?:de|d'|d’|avec|par)\s*([^.\n]{3,160})|"
                  r"\bpar\s+([A-ZÉ][^.\n]{3,160})", texte or '', re.I)
    if not m:
        return ''
    s = (m.group(1) or m.group(2)).strip(' ,;:')
    if re.match(r"(?:la|le|les|l'|l’|un|une|des|du)\b", s, re.I):  # « par le Service historique... »
        return ''
    return s[:160] if re.search(r'\b[A-ZÉÈ][a-zéèëïç\-]+\s+[A-ZÉÈ][\w\-]+', s) else ''


def collecter(web, journal):
    ia = web.ia_permise(SITE + '/')
    cartes = lire_liste(web)
    sortie, fiches = [], 0
    for k in cartes:
        t = c.sans_accents(k['type'])
        genre = 'expo' if t.startswith('exposition') else 'conference' if 'conference' in t or 'journee' in t else None
        if not genre:
            continue
        debut, fin = c.periode_fr(k['quand'])
        if (fin or debut) and (fin or debut) < c.AUJ:
            continue
        if fiches >= PLAFOND_FICHES or web.epuise():
            journal(f'  {CODE} Archives nationales : plafond de fiches atteint')
            break
        fiches += 1
        page = web.get(k['lien'], garder=False)
        texte = c.texte(page) if page else ''
        i, j = texte.find("Voir le fil d’Ariane"), texte.find('Suivez-nous')
        corps = texte[i:j] if i >= 0 else ''
        bloc_lieu = re.search(r'\n\s*Lieu\s*\n(.*?)\n', corps)
        lieu_fiche = bloc_lieu.group(1).strip() if bloc_lieu else ''
        lieu, ville = lieu_ville(lieu_fiche or k['lieu'])
        if not ville:
            # « Lieu : Foyer » : le site se lit alors dans le texte (« sur le site de Pierrefitte-sur-Seine »).
            for cle_, v in (('pierrefitte', 'Pierrefitte-sur-Seine'), ('soubise', 'Paris'), ('caran', 'Paris')):
                if cle_ in c.sans_accents(corps):
                    lieu, ville = f'Archives nationales, {lieu_fiche}, ' + ADRESSES[cle_] \
                        if lieu_fiche else 'Archives nationales, ' + ADRESSES[cle_], v
                    break
        if not ville:
            journal(f'  {CODE} : lieu non reconnu, laissé : {k["titre"]} ({lieu_fiche or k["lieu"]})')
            continue
        t_ = corps.find('Tarif')
        syn = re.sub(r'\s+', ' ', corps[t_:t_ + 2500] if t_ > 0 else corps[:2500])
        slug = k['lien'].rsplit('/', 1)[-1]
        if genre == 'expo':
            e = c.expo(CODE, k['titre'], debut, fin, k['lien'], lieu=lieu, ville=ville, synopsis=syn, ia=ia, ident=slug)
            if e:
                sortie.append(e)
            continue
        # Séances : un cycle donne ses dates en lignes « - 18 DÉCEMBRE 2026 | 9 h 30 – 12 h 30 - THÈME » ;
        # une conférence seule a sa date et son horaire sous « Date et horaire ».
        seances = []
        for m in _RX_SEANCE.finditer(corps):
            ds = c.dates_fr(m.group(1))
            hs = re.findall(r'\d{1,2}\s*h\s*\d{0,2}', m.group(2))
            if ds:
                ligne_s = corps[m.start():corps.find('\n', m.end()) if corps.find('\n', m.end()) > 0 else m.end()]
                seances.append((ds[0], c.hhmm(hs[0]) if hs else '', c.hhmm(hs[1]) if len(hs) > 1 else '', ligne_s))
        if not seances:
            dh = re.search(r'Date et horaire\s*\n(.*?)\n(.*?)\n', corps)
            ds = c.dates_fr(dh.group(1)) if dh else []
            hs = re.findall(r'\d{1,2}\s*h\s*\d{0,2}', dh.group(2)) if dh else []
            if len(ds) == 1:
                seances.append((ds[0], c.hhmm(hs[0]) if hs else '', c.hhmm(hs[1]) if len(hs) > 1 else '', ''))
        inter = intervenants_de(corps[t_:] if t_ > 0 else corps) if len(seances) == 1 else ''
        for d, h1, h2, ligne_s in seances:
            l2, v2 = (lieu_ville(ligne_s) if ligne_s and re.search(r'caran|soubise|pierrefitte', ligne_s, re.I)
                      else (lieu, ville))
            e = c.rencontre(CODE, k['titre'], d, k['lien'], lieu=l2 or lieu, ville=v2 or ville, typ='conference',
                            heure=h1, fin=h2, synopsis=syn, ia=ia, intervenants=inter, ident=f'{slug}-{d.isoformat()}')
            if e:
                sortie.append(e)
    journal(f'  {CODE} Archives nationales : {len(cartes)} cartes, {fiches} fiches lues, {len(sortie)} à venir')
    return sortie

"""C06 Pariscience, festival international du film scientifique (Association Science & Télévision), Paris.

Relu le 14/12/2026 :
- robots.txt (Yoast) : « Disallow: » vide, tout permis, aucun robot d'IA nommé, pas de Crawl-delay.
- Mentions légales (https://pariscience.fr/mentions-legales/) : « À l'exception de l'iconographie, la reproduction des
  textes de ce site sur un support papier est autorisée [...] Pour toute autre utilisation, merci de contacter l'équipe à
  l'adresse suivante : info@science-television.com ». La clause vise la reproduction des textes, pas les faits : aucun
  texte ni image n'est repris ici (titre, date, lieu, noms des intervenants et lien seulement).
- SITE PIRATÉ : l'accueil contient, dans le paragraphe d'introduction, un bloc caché hors de l'écran
  (« position: fixed; top: -4568px ») qui vante un casino en ligne (madcasino.fr). Lecture par règles seulement et
  ia=False en dur : aucun texte de ce site ne part chez un modèle, le synopsis n'est pas gardé.
- API WordPress fermée (401). Pages HTML.

Format : la page du programme grand public (/programme/public/) donne une carte par séance (« card-seance ») : date
« 22 Octobre 2026 - 19h00 - 21h30 », titre, lien vers /seance/<slug>/ (chaque carte apparaît deux fois, onglets). Puis la
fiche des seules séances à venir (plafond PLAFOND) : salle (« details-text », adresse dans le lien Google Maps), type de
séance, intervenants nommés en gras dans le premier bloc (« Après la projection, retrouvez : »).
Ce qui est pris : chaque séance comme ciné-débat (toutes les projections sont suivies d'un échange avec des
scientifiques), date et heure uniques.

Saison : une édition par an en octobre. 22e édition : du 2 au 16 octobre 2026 (scolaires) et du 22 au 26 octobre 2026
(grand public). Prochaine édition (23e) : octobre 2027, dates pas encore publiées sur le site au 14/12/2026. Hors saison,
le programme 2026 reste en ligne et tout y est passé : 0 événement, sans lire aucune fiche.
"""
import re

from . import commun as c

CODE = 'C06'
SITE = 'https://pariscience.fr/'
PROGRAMME = 'https://pariscience.fr/programme/public/'
PLAFOND = 150
IA = False  # site piraté (bloc publicitaire de casino caché sur l'accueil) : jamais de texte chez un modèle
RX_CARTE = re.compile(r'<article class="card-seance">(.*?)</article>', re.S)
RX_DATE = re.compile(r'(\d{1,2})\s+([A-Za-zéûÉÛ]+)\s+(\d{4})')


def _carte(h):
    m = re.search(r'card-seance-date">(.*?)</span>\s*</figure>', h, re.S)
    lien = re.search(r'<h3 class="card-seance-title"><a href="([^"]+)"[^>]*>(.*?)</a>', h, re.S)
    if not m or not lien:
        return None
    brut = c.ligne(m.group(1))
    d = RX_DATE.search(brut)
    if not d:
        return None
    mois = c.MOIS.get(c.sans_accents(d.group(2)))
    try:
        jour = c.dt.date(int(d.group(3)), mois, int(d.group(1))) if mois else None
    except ValueError:
        jour = None
    heures = re.findall(r'(\d{1,2})h(\d{2})', brut)
    titre = c.ligne(re.sub(r'<!--.*?-->', '', lien.group(2), flags=re.S))
    return {'lien': lien.group(1), 'titre': titre, 'jour': jour,
            'heure': f'{int(heures[0][0]):02d}:{heures[0][1]}' if heures else '',
            'fin': f'{int(heures[1][0]):02d}:{heures[1][1]}' if len(heures) > 1 else ''}


def _intervenants(h):
    """Noms en gras du premier bloc de la fiche (« Après la projection, retrouvez : Prénom Nom, archéologue... »),
    avec leur qualité ; la modération comprise. Rien si aucun nom n'est en gras."""
    i = h.find('class="cms-content"')
    if i < 0:
        return ''
    bloc = h[i:i + 6000]
    bloc = bloc.split('Séance en partenariat')[0].split('Film de la séance')[0]
    out = []
    for li in re.findall(r'<li[^>]*>(.*?)</li>', bloc, re.S):
        if re.search(r'<(?:b|strong)\b', li):
            out.append(c.ligne(li).strip(' ,;'))
    for m in re.finditer(r'mod[ée]r[ée]e? par\s*<(?:b|strong)[^>]*>(.*?)</(?:b|strong)>([^<.]*)', bloc, re.S):
        out.append(f'modération : {c.ligne(m.group(1))}{c.ligne(m.group(2))}'.strip(' ,'))
    return re.sub(r'\s+([,;.])', r'\1', '; '.join(o for o in out if o))[:300]


def collecter(web, journal):
    page = web.get(PROGRAMME, garder=False)
    if not page:
        journal(f'  {CODE} Pariscience : programme illisible')
        return []
    cartes, vus = [], set()
    for bloc in RX_CARTE.findall(page):
        x = _carte(bloc)
        if x and x['lien'] not in vus:
            vus.add(x['lien'])
            cartes.append(x)
    a_venir = [x for x in cartes if x['jour'] and x['jour'] >= c.AUJ]
    sortie = []
    for x in a_venir[:PLAFOND]:
        if web.epuise():
            break
        fiche = web.get(x['lien'], garder=False) or ''
        salle = re.search(r'details-text"><a href="https://maps\.google\.com/\?q=([^"]*)"[^>]*>(.*?)</a>', fiche, re.S)
        nom = c.ligne(salle.group(2)) if salle else ''
        adresse = c.html.unescape(salle.group(1)).strip() if salle else ''
        # « 1 Rue Jussieu75005Paris » : le code postal est collé, on le sépare.
        adresse = re.sub(r'(\D)(\d{5})(\D)', r'\1 \2 \3', adresse)
        cp = re.search(r'\b(\d{5})\s+(.+)$', adresse)
        ville = cp.group(2).strip() if cp else 'Paris'
        if ville.lower() == 'paris':
            ville = 'Paris'
        lieu = ', '.join(s for s in [nom, adresse] if s)
        e = c.debat(CODE, x['titre'], x['jour'], x['lien'], lieu=lieu, ville=ville, heure=x['heure'], ia=IA,
                    intervenants=_intervenants(fiche), ident=x['lien'].rstrip('/').rsplit('/', 1)[-1])
        if e:
            e['fin'] = x['fin']
            sortie.append(e)
    journal(f'  {CODE} Pariscience : {len(cartes)} séances au programme, {len(a_venir)} à venir, {len(sortie)} gardées')
    return sortie

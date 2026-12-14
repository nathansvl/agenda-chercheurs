"""C31 Le Pôle, scène conventionnée (Le Revest-les-Eaux, Chapiteaux de la mer à La Seyne-sur-Mer, hors les murs).

Relu le 15/12/2026 :
- robots.txt : seul /wp-admin/ est interdit, aucun robot d'IA nommé, pas de Crawl-delay ;
- mentions légales (/mentions-legales/) : « La reproduction de tout ou partie de ce site sur un support électronique est
  autorisée sous réserve de l'ajout de façon claire et lisible de la source et de la mention « droits réservés ». Les
  informations utilisées ne doivent l'être qu'à des fins personnelles, associatives ou professionnelles ; toute
  utilisation à des fins commerciales ou publicitaires est exclue. » Seules les images sont réservées (aucune reprise ici).
  Aux aguets est gratuit et sans publicité ; chaque événement renvoie à sa fiche chez Le Pôle (la source). Point à
  signaler : « Notre site autorise la mise en place d'un lien hypertexte pointant vers son contenu, sous réserve d'un
  contact et d'une validation par nos soins au préalable » (info@le-pole.fr) : un mot de courtoisie est à envoyer avant
  la mise en service.
Format : le flux RSS WordPress (/feed/) ne donne que les articles (vidéos, résidences), pas les spectacles. Les spectacles
sont des « projets » (ohio_portfolio) : on lit la page de saison (/saison-26-27/, lien trouvé sur l'accueil), qui marque
chaque projet « À l'affiche » ou « Passé » (filtre Isotope), puis la fiche des seuls projets à l'affiche (150 au plus) :
titre, « Lieu de l'évènement », « Date représentation tout public » (les séances scolaires sont ignorées), le chapeau
(premier paragraphe) pour le tri seulement. Les adresses des salles viennent de la page /adresses-et-acces/.
Ce qui est pris : spectacles (cirque, théâtre, danse, magie, arts de la rue), un par production et par lieu (une tournée
hors les murs donne un événement par commune), concerts marqués « Concert » ; les cafés-lectures en rencontre ; les
ateliers et stages ne sont pas pris.
"""
import re

from . import commun as c

CODE = 'C31'
SITE = 'https://le-pole.fr/'
PLAFOND = 150
# Communes où Le Pôle joue (page des adresses et tournées hors les murs), pour retrouver la ville dans un lieu libre.
COMMUNES = ['La Seyne-sur-Mer', 'Le Revest-les-Eaux', 'La Garde', 'Le Pradet', 'La Valette-du-Var', 'Toulon', 'Ollioules',
            'Le Beausset', 'Hyères', 'Six-Fours-les-Plages', 'Saint-Cyr-sur-Mer', 'La Farlède', 'Sanary-sur-Mer', 'Bandol',
            'Solliès-Pont', 'Solliès-Ville', 'La Crau', 'Carqueiranne', 'Saint-Mandrier-sur-Mer', 'Le Castellet',
            'Signes', 'Évenos', 'Cuers', 'Pierrefeu-du-Var', 'Belgentier', 'Le Lavandou', 'Bormes-les-Mimosas']
ABREGES = {'la seyne': 'La Seyne-sur-Mer', 'le revest': 'Le Revest-les-Eaux', 'st cyr': 'Saint-Cyr-sur-Mer',
           'saint-cyr': 'Saint-Cyr-sur-Mer', 'six-fours': 'Six-Fours-les-Plages', 'la valette': 'La Valette-du-Var',
           'saint-mandrier': 'Saint-Mandrier-sur-Mer', 'sanary': 'Sanary-sur-Mer'}


def _salles(web):
    """{nom sans accents: (nom, adresse complète, ville)} lus sur la page des adresses."""
    t = c.texte(web.get(SITE + 'adresses-et-acces/') or '')
    out = {}
    for nom, rue, cp, ville in re.findall(r'\n\s*([^\n]{3,60})\n([^\n]{3,90}?),?\s*\n\s*(83\d{3})\s+([^\n]+)\n', t):
        ville = re.sub(r'\s+', ' ', ville).strip()
        ville = 'Le Revest-les-Eaux' if 'revest' in c.sans_accents(ville) else ville
        if re.match(r'(adresse|scene)', c.sans_accents(nom.strip())):
            continue
        out[c.sans_accents(nom.strip())] = (nom.strip(), f'{nom.strip()}, {rue.strip().rstrip(",")}, {cp} {ville}', ville)
    return out


def _ville_de(texte, salles):
    """(lieu, ville) d'après le texte « Lieu de l'évènement » ou une commune entre parenthèses."""
    s = c.sans_accents(texte)
    for cle, (nom, adr, ville) in sorted(salles.items(), key=lambda x: -len(x[0])):
        mots = [m for m in re.split(r'\W+', cle) if len(m) > 3 and m not in ('theatre', 'salle', 'espace', 'cinema')]
        if mots and all(m in s for m in mots):
            return adr, ville
    # Sinon la commune nommée dans le texte (« La Garde Théâtre L'Escale », « L'Anglicane - Hyères », « (La Seyne) »).
    for v in sorted(COMMUNES, key=len, reverse=True):
        if re.search(r'\b' + re.escape(c.sans_accents(v)) + r'\b', s):
            return texte.strip(), v
    for a, v in ABREGES.items():
        if re.search(r'\b' + a + r'\b', s):
            return texte.strip(), v
    return texte.strip(), ''


def _champ(page, titre):
    m = re.search(r'<h6 class="title">' + titre + r'[^<]*</h6>\s*<p[^>]*>(.*?)</p>', page, re.S | re.I)
    return m.group(1) if m else ''


def collecter(web, journal):
    ia = web.ia_permise(SITE)
    accueil = web.get(SITE) or ''
    saisons = sorted(set(re.findall(r'https://le-pole\.fr/(saison-\d\d-\d\d)/', accueil)))[-2:]
    projets = []
    for s in saisons:
        page = web.get(f'{SITE}{s}/') or ''
        filtre = re.search(r'href="#a-laffiche"\s+data-isotope-filter="\.([\w-]+)"', page)
        for k in re.split(r'<div class="portfolio-item-wrap', page)[1:]:
            u = re.search(r'href="(https://le-pole\.fr/project/[^"]+/)"', k)
            if not u or (filtre and filtre.group(1) not in k.split('"', 1)[0]):
                continue
            cats = [c.ligne(x) for x in re.findall(r'portfolio-category/[^"]+/">(.*?)</a>', k)]
            if u.group(1) not in [p[0] for p in projets]:
                projets.append((u.group(1), cats))
    salles = _salles(web) if projets else {}
    sortie, lues = [], 0
    for url, cats in projets:
        if lues >= PLAFOND or web.epuise():
            journal(f'  {CODE} : plafond ou budget atteint, {len(projets) - lues} fiches au passage suivant')
            break
        lues += 1
        page = web.get(url) or ''
        titre = c.ligne((re.search(r'<h1 class="headline">(.*?)</h1>', page, re.S) or [None, ''])[1])
        if not titre or re.match(r'(atelier|stage)\b', c.sans_accents(titre)):
            continue
        chapeau = c.ligne((re.search(r'<div class="project-details">(.*?)</div>', page, re.S) or [None, ''])[1])
        lieu_txt = c.ligne(_champ(page, 'Lieu de l'))
        lignes = [c.ligne(x) for x in re.split(r'<br\s*/?>', _champ(page, 'Date repr[ée]sentation tout public'))]
        # Séances par commune : « Jeu. 10 déc. (La Seyne) » ; sinon toutes au lieu de la fiche.
        groupes = {}
        for l in lignes:
            ds = c.dates_fr(l)
            if not ds or re.search(r'annul', c.sans_accents(l)):
                continue
            par = [p for p in re.findall(r'\(([^)]*)\)', l) if not re.search(r'\d', p)]
            groupes.setdefault(par[0].strip() if par else '', []).append((ds, c.hhmm(l)))
        cats_s = c.sans_accents(' '.join(cats))
        ident = url.rstrip('/').rsplit('/', 1)[-1]
        for commune, seances in groupes.items():
            dates = sorted({d for ds, _ in seances for d in ds})
            avenir = [d for d in dates if d >= c.AUJ]
            if not avenir:
                continue
            heure = next((h for ds, h in seances if avenir[0] in ds and h), '')
            if commune:
                lieu, ville = _ville_de(commune, salles)
                if lieu == commune:
                    lieu = f'{lieu_txt} ({commune})' if lieu_txt else commune
            else:
                lieu, ville = _ville_de(lieu_txt, salles)
            commun = dict(lieu=lieu, ville=ville, source_url=url, synopsis=chapeau, ia=ia)
            idc = ident + (f'-{c.slug(commune, 30)}' if commune and len(groupes) > 1 else '')
            if 'cafe-lecture' in cats_s:
                # Café-lecture : le titre est le nom de l'autrice ou de l'auteur lu (nommé par la fiche).
                sortie += [e for e in (c.rencontre(CODE, titre, d, url, typ='rencontre', ident=f'{idc}-{d}',
                                                   intervenants=titre,
                                                   heure=next((h for ds, h in seances if d in ds), ''), **commun)
                                       for d in avenir) if e]
                continue
            e = c.spectacle(CODE, titre, dates, url, heure=heure, ident=idc, **commun)
            if e and 'musique' in cats_s and not re.search(r'theatre|cirque|danse', cats_s):
                e['categories'] = ['Concert']
            if e:
                sortie.append(e)
    journal(f'  {CODE} Le Pôle : {len(projets)} projets à l\'affiche, {lues} fiches lues, {len(sortie)} événements')
    return sortie

"""C08 Festival international Jean Rouch (Comité du film ethnographique), Paris, et ses séances dans l'année.

Relu le 14/12/2026 :
- robots.txt (Yoast) : « Disallow: » vide, tout permis, aucun robot d'IA nommé, pas de Crawl-delay.
- Mentions légales (https://comitedufilmethnographique.com/mentions-legales/) : éditeur (Comité du Film Ethnographique,
  musée du quai Branly), hébergeur, mesure d'audience Matomo, infolettre. Aucune clause sur la reprise ni les robots.
  Contact : https://comitedufilmethnographique.com/contact/
- API WordPress : les séances (type « seance ») et les œuvres n'y sont pas exposées ; le flux RSS des séances l'est.

Format : flux RSS des séances (/feed/?post_type=seance, 15 dernières publiées, pages suivantes « &paged=N ») : chaque
titre porte la date (« 15 janvier 2027 – de 19:30 à 22:00 »). Seules les séances à venir sont ouvertes (plafond
PLAFOND) : date, horaire, lieu (« span.lieu », lien vers /location/<slug>/), œuvres présentées (titres et liens), phrase
d'accompagnement (« Discussion en présence ou en duplex du réalisateur »). Chaque lieu est lu une fois (adresse sur la
première ligne de sa page, ville après le code postal).
Ce qui est pris : chaque séance comme ciné-débat (séance unique du festival ou de ses hors-les-murs, presque toujours
suivie d'une discussion), avec les noms cités après « en présence de » ou « avec » s'ils sont donnés. Synopsis : résumé
des œuvres de la séance, pour le tri seulement.

Saison : la 45e édition (2026) s'est tenue du 7 au 14 mai 2026 au musée du quai Branly et au musée de l'Homme (et non en
novembre comme le notait le repérage) ; ses hors-les-murs continuent (MuCEM, Marseille, les 14 et 15 janvier 2027).
Prochaine édition (46e, 2027) : dates pas encore publiées sur le site au 14/12/2026 (vraisemblablement mai 2027).
"""
import re

from . import commun as c

CODE = 'C08'
SITE = 'https://www.comitedufilmethnographique.com/'
FLUX = SITE + 'feed/?post_type=seance'
PAGES_FLUX = 4
PLAFOND = 150
RX_ITEM = re.compile(r'<item>(.*?)</item>', re.S)


def _lieu(web, url, cache):
    """(nom, adresse, ville) d'une page /location/ : « MUCEM, 7 Promenade Robert Laffont, 13002 Marseille »."""
    if url in cache:
        return cache[url]
    h = web.get(url) or ''
    i = h.find('<main')
    lignes = [l.strip() for l in c.texte(h[i if i >= 0 else 0:]).split('\n') if l.strip()]
    nom = lignes[0] if lignes else ''
    adresse = next((l for l in lignes[1:4] if re.search(r'\b\d{5}\b', l)), '')
    cp = re.search(r'\b(\d{5})\s+([^,\d]+?)(?:\s+cedex.*)?$', adresse, re.I)
    ville = cp.group(2).strip() if cp else ''
    if cp and cp.group(1).startswith('75'):
        ville = 'Paris'
    cache[url] = (nom, adresse, ville)
    return cache[url]


def _intervenants(phrase):
    m = re.search(r'(?:en pr[ée]sence de|avec|anim[ée]e? par|discussion avec)\s+([^.\n]{3,200})', phrase, re.I)
    if not m:
        return ''
    s = m.group(1).strip(' ,;:')
    return s[:200] if re.search(r'\b[A-ZÉÈ][a-zéèëïç\-]+\s+[A-ZÉÈ][\w\-]+', s) else ''


def collecter(web, journal):
    ia = web.ia_permise(SITE)
    seances, vues = [], set()
    for p in range(1, PAGES_FLUX + 1):
        flux = web.get(FLUX + (f'&paged={p}' if p > 1 else ''), garder=False)
        if not flux:
            break
        items = RX_ITEM.findall(flux)
        if not items:
            break
        recentes = 0
        for it in items:
            lien = (re.search(r'<link>(.*?)</link>', it) or [None, ''])[1].strip()
            titre = c.ligne((re.search(r'<title>(.*?)</title>', it, re.S) or [None, ''])[1])
            ds = c.dates_fr(titre)
            if not lien or lien in vues or not ds:
                continue
            vues.add(lien)
            if ds[0] >= c.AUJ:
                recentes += 1
                seances.append((lien, ds[0]))
        # Le flux suit l'ordre de publication : une page sans aucune séance à venir clôt la lecture.
        if not recentes:
            break
    sortie, lieux = [], {}
    for lien, jour in sorted(seances, key=lambda x: x[1])[:PLAFOND]:
        if web.epuise():
            break
        h = web.get(lien, garder=False) or ''
        art = re.search(r'<article id="post-\d+" class="[^"]*\btype-seance\b.*?</article> <!-- #post', h, re.S)
        art = art.group(0) if art else h
        horaire = c.ligne((re.search(r'class="horaire">(.*?)</span>', art, re.S) or [None, ''])[1])
        heures = re.findall(r'(\d{1,2}):(\d{2})', horaire)
        lieu_l = re.search(r'class="lieu">.*?<a href="([^"]+)">(.*?)</a>', art, re.S)
        nom, adresse, ville = _lieu(web, lieu_l.group(1), lieux) if lieu_l else ('', '', '')
        if lieu_l and not nom:
            nom = c.ligne(lieu_l.group(2))
        # « Et les poissons volent… | And the Fish Fly… » : le titre français seul (premier des titres séparés par « | »).
        oeuvres = [(u, c.ligne(t).split(' | ')[0].strip()) for u, t in re.findall(
            r'<h2 class="entry-title[^"]*">\s*<a href="([^"]+)"[^>]*>(.*?)</a>', art, re.S)]
        if not oeuvres:
            continue
        phrase = c.ligne((re.search(r'class="entry-part[^"]*">(.*?)</div>', art, re.S) or [None, ''])[1])
        resumes = ' '.join(c.ligne(x) for x in re.findall(r'<div class="entry-content film-avec-visuel">(.*?)</div>', art, re.S))
        titre = ' / '.join(t for _, t in oeuvres[:4]) + (' / …' if len(oeuvres) > 4 else '')
        # « MuCEM Marseille » + « MUCEM, 7 Promenade Robert Laffont, 13002 Marseille » : l'adresse nomme déjà le lieu.
        if adresse and c.sans_accents(adresse.split(',')[0]) in c.sans_accents(nom):
            lieu = adresse
        else:
            lieu = ', '.join(s for s in [nom, adresse] if s)
        e = c.debat(CODE, titre, jour, lien, lieu=lieu,
                    ville=ville or 'Paris', heure=f'{int(heures[0][0]):02d}:{heures[0][1]}' if heures else '',
                    synopsis=' '.join(s for s in [phrase, resumes] if s), ia=ia, intervenants=_intervenants(phrase),
                    ident=lien.rstrip('/').rsplit('/', 1)[-1], film_titre=oeuvres[0][1] if len(oeuvres) == 1 else '')
        if e:
            if len(heures) > 1:
                e['fin'] = f'{int(heures[1][0]):02d}:{heures[1][1]}'
            sortie.append(e)
    journal(f'  {CODE} Jean Rouch : {len(vues)} séances dans le flux, {len(seances)} à venir, {len(sortie)} gardées')
    return sortie

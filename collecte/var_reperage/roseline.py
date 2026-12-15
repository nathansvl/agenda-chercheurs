"""S36 Château Sainte-Roseline (Les Arcs-sur-Argens) : ateliers, soirées et expositions du domaine.

Relu le 15/12/2026 : robots.txt sans aucune interdiction ; mentions légales sans clause qui réserve la reprise. Faits et
lien seulement (la présentation n'est pas reprise). Château Saint-Maur (même ligne du repérage) NON lu : ses mentions
soumettent la diffusion « des données » à une autorisation écrite préalable (accord à demander).
Page : /fr/agenda, un bloc .agenda-item par rendez-vous (titre, sous-titre daté « Dimanche 20 décembre » ou « Du 15 mai au
15 octobre », sans année : la plus proche).
"""
import html
import re

from culture import commun as cc

PAGE = 'https://www.sainte-roseline.com/fr/agenda'
SOURCE = 'sainte-roseline'
LIEU = {'lieu': 'Château Sainte-Roseline, 1854 route de Sainte-Roseline', 'ville': 'Les Arcs', 'lat': 43.4473, 'lon': 6.4512}


def blocs(page):
    out = []
    for m in re.finditer(r'<div class="agenda-item">\s*<a href="([^"]+)"[^>]*>(.*?)</a>', page or '', re.S):
        t = re.search(r'agenda-item_title">(.*?)</h3>', m.group(2), re.S)
        s = re.search(r'agenda-item_subtitle">(.*?)</h4>', m.group(2), re.S)
        if t:
            out.append((m.group(1), html.unescape(re.sub(r'\s+', ' ', t.group(1))).strip(),
                        html.unescape(re.sub(r'<[^>]+>|\s+', ' ', s.group(1))).strip() if s else ''))
    return out


def collecter(web, journal, vc):
    page = web.get(PAGE, garder=True)
    if page is None:
        return [], {SOURCE: 'agenda illisible ou refusé'}
    sortie = []
    for lien, titre, quand in blocs(page):
        a, b = cc.periode_fr(quand, vc.AUJ)
        if not b:
            continue
        # Sans année écrite, une date à plus de 4 mois est une édition passée restée en ligne (« Du 15 mai au 15 octobre »
        # lu le 15/12) : écartée plutôt que reportée à l'an prochain.
        if not re.search(r'\b20\d\d\b', quand) and ((a or b) - vc.AUJ).days > 120:
            continue
        dd = vc.periodes_vers_dates([(a or b, b if a and b > a else None, '', '')])
        if not dd:
            continue
        titre = re.sub(r"''", '"', titre)
        e = {'id': 'var-roseline-' + re.sub(r'\W+', '-', lien.rstrip('/').rsplit('/', 1)[-1])[:60] + '-' + (a or b).isoformat(),
             'titre': titre, **dd, **LIEU, 'resume': '', 'lien': lien, 'producteur': 'Château Sainte Roseline',
             'source_url': PAGE, 'pays': 'FR'}
        vc.finir(e, SOURCE, ['Vin', 'Domaine viticole'] + (['Exposition'] if re.search(r'expo', titre, re.I) else []))
        e.pop('_texte_source', None)
        sortie.append(e)
    journal(f'  sainte-roseline : {len(sortie)} rendez-vous à venir')
    return sortie, {}

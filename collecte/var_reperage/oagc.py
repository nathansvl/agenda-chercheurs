"""S29 Observatoire astronomique du Gros Cerveau et club Vega (Ollioules) : conférences publiques d'astrophysiciens.

Relu le 15/12/2026 : robots.txt (Wix) « Allow: / » pour tous, aucun robot d'IA nommé ; aucune condition d'utilisation ni
mention qui réserve la reprise. Faits et lien seulement : le résumé de la conférence n'est pas repris (texte pour le tri).
Page : /conférences-<saison> (saison de septembre à juin, l'adresse change chaque année ; la suivante est essayée aussi).
Chaque conférence : « Vendredi 09 octobre 2026 à 18h30 [- mention] " Titre " Conférence prononcée par Nom, fonction. »
Lieu habituel : Espace Brémond, 4 rue Loutin, Ollioules (écrit sur la page). Séances du planétarium (jeune public, dates
sans année par mois) non reprises.
"""
import datetime as dt
import re
import urllib.parse

SOURCE = 'oagc'
LIEU = {'lieu': 'Espace Brémond, 4 rue Loutin', 'ville': 'Ollioules', 'lat': 43.1395, 'lon': 5.8470}
MOIS = {m: i + 1 for i, m in enumerate(['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout',
                                        'septembre', 'octobre', 'novembre', 'decembre'])}
RX = re.compile(r'(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\s+(\d{1,2})(?:er)?\s+(' + '|'.join(MOIS) +
                r')\s+(\d{4})\s+(?:a|à)\s+(\d{1,2})\s*h\s*(\d{2})?(.{0,400}?)conference prononcee par\s+([^,.]{3,80})', re.I | re.S)


def _sa(s):
    t = (s or '').replace('​', '')
    for a, b in (('é', 'e'), ('è', 'e'), ('ê', 'e'), ('à', 'a'), ('û', 'u'), ('ô', 'o'), ('î', 'i'), ('É', 'E')):
        t = t.replace(a, b)
    return t


def url_saison(an):
    return 'https://www.oagc.fr/' + urllib.parse.quote(f'conférences-{an}-{an + 1}')


def conferences(texte):
    """[(date, heure, titre, intervenant)] lues dans le texte de la page (fonction pure, passées comprises)."""
    brut = re.sub(r'\s+', ' ', (texte or '').replace('\u200b', ''))
    s = _sa(brut)  # même longueur que brut : les positions de l'un valent pour l'autre
    out = []
    for m in RX.finditer(s):
        try:
            d = dt.date(int(m.group(3)), MOIS[m.group(2).lower()], int(m.group(1)))
        except ValueError:
            continue
        mid = brut[m.start(6):m.end(6)]
        t = re.search(r'["“«]\s*(.+?)\s*["”»]', mid)
        if not t:
            continue
        h = f'{int(m.group(4)):02d}:{int(m.group(5) or 0):02d}'
        out.append((d, h, t.group(1).strip(), brut[m.start(7):m.end(7)].strip()))
    return out


def collecter(web, journal, vc):
    an = vc.AUJ.year if vc.AUJ.month >= 8 else vc.AUJ.year - 1
    sortie, lues = [], 0
    for a in (an, an + 1):
        page = web.get(url_saison(a), garder=True)
        if not page:
            continue
        lues += 1
        for d, h, titre, qui in conferences(vc.texte(page)):
            if d < vc.AUJ:
                continue
            dd = vc.periodes_vers_dates([(d, None, h, '')])
            e = {'id': f'var-oagc-{d.isoformat()}', 'titre': titre, **dd, **LIEU, 'resume': '', 'lien': url_saison(a),
                 'intervenants': qui, 'producteur': 'Observatoire astronomique du Gros Cerveau, club Vega',
                 'source_url': 'https://www.oagc.fr/', 'pays': 'FR', 'gratuit': True, 'prix': 'Gratuit, entrée libre'}
            vc.finir(e, SOURCE, ['Astronomie', 'Conférence'])
            e.pop('_texte_source', None)
            e['type'], e['familles'] = 'conference', ['expos']
            sortie.append(e)
    journal(f'  oagc : {lues} page(s) de saison, {len(sortie)} conférences à venir')
    return sortie, ({} if lues else {SOURCE: 'aucune page de saison lisible'})

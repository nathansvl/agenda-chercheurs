"""Outils communs aux lecteurs mer et sport : communes du Var, heure de Paris, regroupement des distances d'une épreuve."""
import datetime as dt
import json
import os
import re
import unicodedata

ICI = os.path.dirname(os.path.abspath(__file__))
_COMMUNES = json.load(open(os.path.join(ICI, '..', '..', 'src', 'data', 'communes-var.json'), encoding='utf-8'))['communes']


def sans_accents(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s or '') if unicodedata.category(c) != 'Mn')


def cle(s):
    """« Ste Maxime », « Sainte-Maxime », « STE-MAXIME » -> « saintemaxime »."""
    s = ''.join(c for c in unicodedata.normalize('NFD', s or '') if unicodedata.category(c) != 'Mn').lower()
    s = re.sub(r"[^a-z0-9]+", ' ', s).strip()
    s = re.sub(r'\bste\b', 'sainte', re.sub(r'\bst\b', 'saint', s))
    return s.replace(' ', '')


_PAR_CLE = {cle(c['nom']): c for c in _COMMUNES}
# Lieux-dits et quartiers donnés à la place de la commune par les calendriers de courses
ALIAS = {'ayguade': 'Hyères', 'ayguadeceinturon': 'Hyères', 'layguade': 'Hyères', 'giens': 'Hyères', 'porquerolles': 'Hyères',
         'portcros': 'Hyères', 'almanarre': 'Hyères', 'lalmanarre': 'Hyères', 'lesalinsdhyeres': 'Hyères', 'hyereslespalmiers': 'Hyères',
         'mourillon': 'Toulon', 'lemourillon': 'Toulon', 'cavalairesurmer': 'Cavalaire-sur-Mer', 'lalondelesmaures': 'La Londe-les-Maures',
         'labrusc': 'Six-Fours-les-Plages', 'lebrusc': 'Six-Fours-les-Plages', 'sixfours': 'Six-Fours-les-Plages',
         'lesablettes': 'La Seyne-sur-Mer', 'lessablettes': 'La Seyne-sur-Mer', 'lafaviere': 'Bormes-les-Mimosas',
         'cabasson': 'Bormes-les-Mimosas', 'lelevant': 'Hyères', 'iledulevant': 'Hyères', 'iledeporquerolles': 'Hyères'}


def commune(nom):
    """Nom officiel, latitude et longitude (mairie) d'une commune du Var, ou None si elle n'est pas du Var."""
    k = cle(nom)
    if not k:
        return None
    c = _PAR_CLE.get(k) or _PAR_CLE.get(cle(ALIAS.get(k, '')))
    if not c:  # « Puget Ville » -> « Puget-Ville » est déjà couvert ; « La Londe » seul, « Six-Fours » seul :
        cands = [v for kk, v in _PAR_CLE.items() if kk.startswith(k) and len(k) >= 6]
        c = cands[0] if len(cands) == 1 else None
    return {'ville': c['nom'], 'lat': c['lat'], 'lon': c['lon']} if c else None


def _dernier_dimanche(an, mois):
    d = dt.date(an, mois, 31)
    return d - dt.timedelta((d.weekday() + 1) % 7)


def utc_vers_paris(d):
    """datetime UTC naïf -> datetime de Paris naïf (heure d'été de l'Union européenne, sans dépendre de tzdata)."""
    ete_debut = dt.datetime.combine(_dernier_dimanche(d.year, 3), dt.time(1))
    ete_fin = dt.datetime.combine(_dernier_dimanche(d.year, 10), dt.time(1))
    return d + dt.timedelta(hours=2 if ete_debut <= d < ete_fin else 1)


def demojibake(t):
    """« HyÃ¨res » -> « Hyères » (texte UTF-8 relu en Latin-1 une fois de trop) ; inchangé sinon."""
    if not re.search('[ÃÂ][\x80-\xbf¡-¿]', t or ''):
        return t
    try:
        return t.encode('latin-1').decode('utf-8')
    except (UnicodeEncodeError, UnicodeDecodeError):
        return t


def plus_accentue(titres):
    """Parmi plusieurs graphies d'un même nom (« Trail de Noel », « Trail de Noël »), celle qui porte le plus d'accents."""
    return max(titres, key=lambda t: (sum(1 for c in t if ord(c) > 127), -len(t)))


# LOG20 (revue du 14/12/2026) : les motifs se cherchaient dans le titre collé sans espaces (cle), d'où « développement »
# -> Vélo, « Marchés de Noël » -> Randonnée, « Course aux œufs » -> Course à pied. Ils se cherchent désormais mot à mot,
# sur le titre sans accents ni ponctuation mais avec ses espaces ; et les fausses courses (course aux œufs, caisses à
# savon, garçons de café) ne valent plus une course à pied.
PAS_COURSE = re.compile(r'\bcourses? (aux|au|a la|de la|des? (lits?|garcons|serveurs|caisses?|baignoires?|sacs?|brouettes?|escargots?))\b'
                        r'|\bcaisses? a savon\b|\bgarcons de cafe\b|\bchasses? aux oeufs\b|\bcourses? en sacs?\b')
MARCHE_MARCHE = re.compile(r'\bmarches?\b(?! (de|du|des|d|aux|au|nocturnes?|artisan\w*|paysans?|provencale?s?|fermiers?|gourmands?|'
                           r'noel|creatifs?|potiers?|producteurs?|bio|hebdomadaires?|forain\w*))')


def mots(s):
    """« Course aux œufs de Pâques ! » -> « course aux oeufs de paques » : sans accents, minuscules, mots séparés d'une espace."""
    s = ''.join(c for c in unicodedata.normalize('NFD', (s or '').replace('œ', 'oe').replace('Œ', 'oe')) if unicodedata.category(c) != 'Mn').lower()
    return re.sub(r'[^a-z0-9]+', ' ', s).strip()


def themes_sport(titre, defaut=True):
    """Catégories posées dans « themes » pour que la taxonomie du Var range l'épreuve (sport.course, sport.velo...).
    defaut : une épreuve sans autre indice est une course à pied (vrai pour Kikourou et u-Trail, pas pour un agenda municipal)."""
    t = mots(titre)
    th = []
    if re.search(r'\bswim ?run\b', t):
        th += ['Swimrun', 'Nage en eau libre']
    if re.search(r'\b(triathlon|duathlon|aquathlon|vetathlon|raids?)\b|\bbike (and )?run\b', t):
        th.append('Triathlon et multisports')
    if re.search(r'\b(vtt|velos?|cyclo\w*|gravel)\b', t):
        th.append('Vélo')
    if re.search(r'\b(trails?|ultra ?trails?|ultras?|ultramarathon|montees?|kilometres? verticale?s?)\b', t):
        th.append('Trail')
    if (MARCHE_MARCHE.search(t) or re.search(r'\b(randonnees?|randos?)\b', t)) and 'Trail' not in th:
        th.append('Randonnée')
    fausse = PAS_COURSE.search(t)
    reste = re.sub(r'\bbike (and )?run\b|\bswim ?run\b', ' ', t)   # le « run » d'un bike and run n'est pas une course seule
    vraie = re.search(r'\b(courses?|foulees?|marathon|semi|corrida|10 ?km|cross|running|run|boucles?|classic)\b', reste)
    if not fausse and ((defaut and not th) or vraie):
        th.append('Course à pied')
    return th


BAIN = re.compile(r"\bbains?\b.{0,30}\b(mer|jour de l.an|1er janvier|premier janvier|nouvel an|noel|givres?|an neuf)\b|\b(bain|plouf)\b.{0,15}\b(plage|favieres?)\b")


def marquer_mer(e):
    """Un bain de mer (jour de l'An, Noël) est aussi une sortie sportive : famille sport ajoutée, catégorie « Bain de mer »
    pour la taxonomie (mer.baignade)."""
    t = ''.join(c for c in unicodedata.normalize('NFD', e.get('titre', '')) if unicodedata.category(c) != 'Mn').lower()
    if BAIN.search(t):
        if 'sport' not in e['familles']:
            e['familles'] = [f for f in e['familles'] if f != 'marches'] + ['sport']
        e['themes'] = sorted(set(e.get('themes') or []) | {'Bain de mer'})[:6]
    return e

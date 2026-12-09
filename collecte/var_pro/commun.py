"""Outils communs aux sources d'événements professionnels du Var (09/12/2026, inventaire grand-public/sources-pro).

Ce que fait ce module, sans réseau sauf le géocodage :
- dates écrites en toutes lettres (« Mercredi 9 et jeudi 10 décembre 2026 », « 3 au 10 décembre 2026 », « June 1 - June 4,
  2027 ») ;
- zone : moins de 60 min de route (estimation de src/lib/lieux.ts) d'Hyères ou d'une des 153 communes de la matrice
  (src/data/communes-var.json) ;
- thème le plus fin de la branche Professionnel de src/data/var-thematiques.json, lu par les synonymes de la taxonomie
  elle-même (même règle de mots que src/lib/var-themes.ts), puis par quelques règles propres aux sources pro, puis par le
  thème par défaut du producteur ;
- fabrication d'une sortie au format de collecte/var_collecte.py.
"""
import datetime as dt
import html
import json
import math
import os
import re
import unicodedata
import urllib.parse

ICI = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(ICI, '..', '..', 'src', 'data')
AUJ = dt.date.today()
HYERES = (43.1204, 6.1286)
ZONE_MIN = 60

# ---------------------------------------------------------------- texte
MOIS = {m: i + 1 for i, m in enumerate(['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre',
                                         'octobre', 'novembre', 'decembre'])}
MOIS.update({'janv': 1, 'fev': 2, 'fevr': 2, 'avr': 4, 'juil': 7, 'sept': 9, 'oct': 10, 'nov': 11, 'dec': 12})
MOIS_EN = {m: i + 1 for i, m in enumerate(['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
                                            'september', 'october', 'november', 'december'])}


def sans_accents(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s or '') if unicodedata.category(c) != 'Mn').lower()


def normaliser(t):
    """Même normalisation que normaliser() de src/lib/var-themes.ts."""
    t = sans_accents(t).replace('œ', 'oe').replace('æ', 'ae')
    t = re.sub(r"[’'`]", ' ', t)
    t = re.sub(r'[^a-z0-9&+# ]+', ' ', t)
    return re.sub(r'\s+', ' ', t).strip()


def texte(h):
    if not h:
        return ''
    h = re.sub(r'(?is)<(script|style)[^>]*>.*?</\1>', ' ', h)
    h = re.sub(r'(?i)<br\s*/?>|</p>|</li>|</h\d>|</tr>|</td>', '\n', h)
    h = re.sub(r'<[^>]+>', ' ', h)
    h = html.unescape(h).replace('\xa0', ' ')
    return re.sub(r'[ \t\r\f\v]+', ' ', re.sub(r'\n\s*\n+', '\n', h)).strip()


def ligne(h):
    """Texte sur une seule ligne."""
    return re.sub(r'\s+', ' ', texte(h)).strip()


def couper(t, maxi=300):
    """Description reprise (sources en contenu complet seulement) : coupée vers 300 signes, à la fin d'un mot."""
    t = re.sub(r'\s+', ' ', t or '').strip()
    if len(t) <= maxi:
        return t
    return t[:maxi].rsplit(' ', 1)[0].rstrip(',;:') + '…'


def hhmm(s):
    m = re.search(r'\b(\d{1,2})\s*(?:h|:)\s*(\d{2})?', str(s or ''))
    if not m:
        return ''
    h, mi = int(m.group(1)), int(m.group(2) or 0)
    return f'{h:02d}:{mi:02d}' if 0 <= h < 24 and 0 <= mi < 60 else ''


def heures(s):
    """(début, fin) lues dans « de 9h à 16h », « 9:00 - 17:00 », « De 10h00 à 12h00 », « à 18h30 », « 9h-16h »."""
    t = sans_accents(s or '')
    m = re.search(r'(\d{1,2})\s*(?:h|:)\s*(\d{2})?\s*(?:-|–|a|jusqu a)\s*(\d{1,2})\s*(?:h|:)\s*(\d{2})?', t)
    if m:
        a = f'{int(m.group(1)):02d}:{int(m.group(2) or 0):02d}'
        b = f'{int(m.group(3)):02d}:{int(m.group(4) or 0):02d}'
        if int(m.group(1)) < 24 and int(m.group(3)) < 24:
            return a, b
    return hhmm(t), ''


def date_fr(s):
    m = re.search(r'(\d{1,2})/(\d{1,2})/(\d{4})', s or '')
    if not m:
        return None
    try:
        return dt.date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    except ValueError:
        return None


def date_iso(s):
    try:
        return dt.date.fromisoformat(str(s)[:10])
    except Exception:
        return None


def _annee_implicite(j, mo, ref):
    """Année d'un « 10 décembre » sans année : la plus proche qui ne le place pas plus de 60 jours avant ref."""
    for an in (ref.year - 1, ref.year, ref.year + 1):
        try:
            d = dt.date(an, mo, j)
        except ValueError:
            continue
        if d >= ref - dt.timedelta(60):
            return d
    return None


_RX_JOUR_MOIS = re.compile(r'\b(\d{1,2})(?:er)?\s+(' + '|'.join(sorted(MOIS, key=len, reverse=True)) + r')\.?(?:\s+(\d{4}))?\b')
_RX_EN = re.compile(r'\b(' + '|'.join(MOIS_EN) + r')\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b')


def dates_texte(s, ref=None):
    """Périodes [(début, fin)] lues dans un texte libre. « 9 et 10 décembre 2026 » : deux jours ; « 3 au 10 décembre 2026 »,
    « 23-25 novembre 2026 », « du 11 septembre 2026 au 3 janvier 2027 » : une période. Rien d'inventé : un texte sans jour
    ni mois rend []."""
    ref = ref or AUJ
    t = sans_accents(s or '').replace('1er', '1')
    trouves = []  # (debut, fin, jour, mois, annee ou None)
    for m in _RX_JOUR_MOIS.finditer(t):
        trouves.append([m.start(), m.end(), int(m.group(1)), MOIS[m.group(2)], int(m.group(3)) if m.group(3) else None])
    if not trouves:
        for m in _RX_EN.finditer(t):
            trouves.append([m.start(), m.end(), int(m.group(2)), MOIS_EN[m.group(1)], int(m.group(3)) if m.group(3) else None])
    if not trouves:
        return []
    # Jours nus devant le premier « jour mois » : « 9 et jeudi 10 décembre », « 23-25 novembre », « 3 au 10 décembre »
    premiers = []
    m = re.search(r'\b(\d{1,2})\s*(?:[a-z]+\s+)?(et|au|-|–|a)\s*(?:[a-z]+\s+)?$', t[:trouves[0][0]])
    if m:
        premiers.append((int(m.group(1)), m.group(2)))
    # années manquantes : celle de la date suivante qui en a une, sinon implicite
    for i, x in enumerate(trouves):
        if x[4] is None:
            suiv = next((y[4] for y in trouves[i + 1:] if y[4]), None)
            x[4] = suiv
    jours = []
    for x in trouves:
        if x[4]:
            try:
                jours.append(dt.date(x[4], x[3], x[2]))
            except ValueError:
                jours.append(None)
        else:
            jours.append(_annee_implicite(x[2], x[3], ref))
    periodes = []
    if premiers and jours[0]:
        j0, lien = premiers[0]
        try:
            d0 = jours[0].replace(day=j0)
        except ValueError:
            d0 = None
        if d0 and d0 <= jours[0]:
            if lien in ('au', '-', '–', 'a'):
                periodes.append((d0, jours[0]))
                jours[0] = None  # déjà dans la période
            else:
                periodes.append((d0, d0))
    i = 0
    while i < len(trouves):
        d = jours[i]
        if d is None:
            i += 1
            continue
        if i + 1 < len(trouves) and jours[i + 1]:
            entre = t[trouves[i][1]:trouves[i + 1][0]]
            if re.fullmatch(r'\s*(au|-|–|a|jusqu au)\s*(?:[a-z]+\s*)?', entre):
                periodes.append((d, jours[i + 1]))
                i += 2
                continue
        periodes.append((d, d))
        i += 1
    return [(a, b) for a, b in periodes if a and b and b >= a]


# ---------------------------------------------------------------- zone
def km(a, b):
    r = 6371.0
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp, dl = p2 - p1, math.radians(b[1] - a[1])
    x = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(x))


def voiture_min(k):
    """Même formule que tempsEstime(km, 'voiture') de src/lib/lieux.ts : 10 min + km x 1,25 à 80 km/h."""
    return 10 + k * 1.25 / 80 * 60


COMMUNES = json.load(open(os.path.join(DATA, 'communes-var.json'), encoding='utf-8'))['communes']
_PAR_NOM = {normaliser(c['nom']).replace('saint ', 'st ').replace(' ', ''): c for c in COMMUNES}
_PAR_CP = {}
for _c in COMMUNES:
    _PAR_CP.setdefault(_c['cp'], []).append(_c)


def commune_var(nom='', cp=''):
    """Commune du Var par son nom (« LA VALETTE DU VAR », « Saint-Raphaël ») ou, à défaut, par un code postal qui n'en
    désigne qu'une. Renvoie le dict de communes-var.json ou None."""
    k = normaliser(nom).replace('saint ', 'st ').replace(' ', '')
    if k and k in _PAR_NOM:
        return _PAR_NOM[k]
    if cp and len(_PAR_CP.get(cp, [])) == 1:
        return _PAR_CP[cp][0]
    return None


# Lieux-dits nommés par les sources sans leur commune (relevés le 09/12/2026, rattachement vérifiable sur une carte).
LIEUX_DITS = {'porquerolles': 'Hyères', 'port cros': 'Hyères', 'seatech': 'La Garde', 'grande tourrache': 'La Garde',
              'campus de la garde': 'La Garde', 'campus la garde': 'La Garde', 'palais neptune': 'Toulon', 'chalucet': 'Toulon',
              'campus de toulon': 'Toulon', 'campus de draguignan': 'Draguignan', 'tvt innovation': 'Toulon'}
_NOMS_TRIES = sorted(((normaliser(c['nom']), c) for c in COMMUNES), key=lambda x: -len(x[0]))


def commune_dans_texte(t):
    """Première commune du Var nommée dans un texte libre (« Palais Neptune • Toulon », « Campus La Garde, Toulon »), par la
    position dans le texte ; les lieux-dits connus comptent. Renvoie le dict de communes-var.json ou None."""
    n = ' ' + normaliser(t).replace('saint ', 'st ') + ' '
    vus = []
    for nom, c in _NOMS_TRIES:
        k = ' ' + nom.replace('saint ', 'st ') + ' '
        i = n.find(k)
        if i >= 0 and not any(a <= i < b for a, b, _ in vus):
            vus.append((i, i + len(k), c))
    for ld, nom in LIEUX_DITS.items():
        i = n.find(' ' + ld + ' ')
        if i >= 0:
            vus.append((i, i + len(ld), commune_var(nom)))
    vus.sort(key=lambda x: x[0])
    return vus[0][2] if vus else None


def minutes_zone(lat, lon):
    """Minutes estimées jusqu'au plus proche d'Hyères et des communes de la matrice."""
    if lat is None or lon is None:
        return None
    best = voiture_min(km(HYERES, (lat, lon)))
    for c in COMMUNES:
        best = min(best, voiture_min(km((c['lat'], c['lon']), (lat, lon))))
    return best


def dans_zone(lat, lon):
    m = minutes_zone(lat, lon)
    return m is not None and m <= ZONE_MIN


class Geocodeur:
    """Commune hors du Var -> centre (geo.api.gouv.fr, API Découpage administratif, Etalab, sans clé), avec cache disque.
    Les communes du Var sont lues dans communes-var.json sans aucune requête."""

    def __init__(self, web, cache_fichier=None):
        self.web = web
        self.fichier = cache_fichier
        self.cache = {}
        if cache_fichier and os.path.exists(cache_fichier):
            try:
                self.cache = json.load(open(cache_fichier, encoding='utf-8'))
            except Exception:
                self.cache = {}

    def sauver(self):
        if self.fichier:
            os.makedirs(os.path.dirname(os.path.abspath(self.fichier)), exist_ok=True)
            json.dump(self.cache, open(self.fichier, 'w', encoding='utf-8'), ensure_ascii=False)

    def ville(self, nom, cp=''):
        """(nom officiel, lat, lon) ou None."""
        c = commune_var(nom, cp)
        if c:
            return c['nom'], c['lat'], c['lon']
        nom = re.sub(r'\b(cedex|cdx)\b.*$', '', nom or '', flags=re.I).strip(' ,-')
        if not nom or len(nom) < 2:
            return None
        k = normaliser(nom) + '|' + (cp or '')
        if k in self.cache:
            v = self.cache[k]
            return tuple(v) if v else None
        q = {'nom': nom, 'fields': 'nom,centre,codesPostaux', 'boost': 'population', 'limit': 1}
        if cp:
            q['codePostal'] = cp
        corps = self.web.get('https://geo.api.gouv.fr/communes?' + urllib.parse.urlencode(q), {'Accept': 'application/json'})
        v = None
        try:
            j = json.loads(corps) if corps else []
            if j and j[0].get('centre') and normaliser(j[0]['nom']).replace(' ', '') == normaliser(nom).replace(' ', ''):
                lon, lat = j[0]['centre']['coordinates']
                v = (j[0]['nom'], lat, lon)
        except Exception:
            v = None
        if corps is not None:
            self.cache[k] = list(v) if v else None
        return v

    def lieu(self, texte_lieu):
        """Commune lue dans une adresse libre : « 107 AVENUE ... 83160 LA VALETTE DU VAR », « 2 Rue Henri Barbusse, 13001
        Marseille », « Palais Neptune, Place Besagne, Toulon ». (nom, lat, lon) ou None."""
        t = (texte_lieu or '').strip()
        m = re.search(r'\b(\d{5})\s+([A-Za-zÀ-ÿ\'’ -]+?)(?:\s*\(|,|$)', t)
        if m:
            r = self.ville(m.group(2).strip(), m.group(1))
            if r:
                return r
        m = re.search(r'\b(83\d{3})\b', t)
        if m:
            c = commune_var('', m.group(1))
            if c:
                return c['nom'], c['lat'], c['lon']
        morceaux = [x.strip() for x in re.split(r'[,•·|/\n]| - ', t) if x.strip()]
        for x in reversed(morceaux):
            x = re.sub(r'\b\d{5}\b', '', x).strip()
            if commune_var(x):
                c = commune_var(x)
                return c['nom'], c['lat'], c['lon']
        for x in reversed(morceaux[-2:]):
            x = re.sub(r'\b\d{5}\b', '', x).strip()
            if 2 < len(x) < 40 and not re.search(r'\d', x):
                r = self.ville(x)
                if r:
                    return r
        return None


# ---------------------------------------------------------------- thèmes de la branche Professionnel
_TAXO = json.load(open(os.path.join(DATA, 'var-thematiques.json'), encoding='utf-8'))


def _motif(s):
    """Motif d'un synonyme, comme motifDe() de src/lib/var-themes.ts."""
    prefixe = s.strip().endswith('*')
    t = normaliser(re.sub(r'\*\s*$', '', s))
    if not t:
        return None
    mots = [re.escape(m) for m in t.split(' ')]
    return re.compile(r'\b' + r'\s+'.join(mots) + (r'\w*' if prefixe else r'(?:s|x)?') + r'\b')


NOEUDS_PRO = {}  # code -> (nom, niveau, motifs)
for _d in _TAXO['domaines']:
    if _d['code'] != 'pro':
        continue
    NOEUDS_PRO['pro'] = (_d['nom'], 1, [])
    for _t in _d.get('themes', []):
        ct = 'pro.' + _t['code']
        NOEUDS_PRO[ct] = (_t['nom'], 2, [m for m in map(_motif, [_t['nom']] + _t.get('syn', [])) if m])
        for _s in _t.get('sous', []):
            NOEUDS_PRO[f"{ct}.{_s['code']}"] = (_s['nom'], 3, [m for m in map(_motif, [_s['nom']] + _s.get('syn', [])) if m])

# Règles propres aux sources pro, pour les mots que la taxonomie n'a pas (relevés sur les titres du 09/12/2026).
REGLES_PRO = [
    (r'\bjob ?dating\b|\bforum (de l )?emploi\b|\bsalon de l emploi\b|\bforum des metiers\b', 'pro.emploi.forums'),
    (r'\bsaisonnier', 'pro.emploi.saisonniers'),
    (r'\bvae\b|validation des acquis|bilan de competences|reconversion|transition professionnelle', 'pro.emploi.reconversion'),
    (r'\binterim\b|\brecrut|\bemploi\b|\bembauche', 'pro.emploi'),
    (r'mercredis de la creation|creation d entreprise|creer (votre|son|mon) entreprise|createurs? d entreprise|'
     r'auto ?entrepreneur|micro ?entreprise|reussir votre creation', 'pro.entrepreneuriat.creation'),
    (r'\bstart ?up\b|incubat|accelerat', 'pro.entrepreneuriat.startup'),
    (r'financement|financer|subvention|fonds europeens|innovation fund|levee de fonds', 'pro.entrepreneuriat.financement'),
    (r'salon (de l )?etudiant|studyrama|\borientation\b|portes ouvertes|parcoursup|poursuite d etudes|etudes superieures|masters?\b',
     'pro.formation.orientation'),
    (r'\balternance\b|\bapprenti', 'pro.formation.alternance'),
    (r'\bviticult|\bvigneron|\bviticole', 'pro.agriculture.viticulture'),
    (r'installation agricole|jeunes agriculteurs|transmission d exploitation|\bs installer\b', 'pro.agriculture.installation'),
    (r'agricult|agroecolog|agroforest|\bferme\b|maraich|elevage|\bbio\b|semences|verger|arboricult|\bsols?\b|troupeau|apicult',
     'pro.agriculture'),
    (r'rehabilitation energetique|renovation energetique|\bbatiment\b|\bbtp\b|architect|urbanism', 'pro.btp'),
    (r'\bmaritime\b|\bmer\b|\bnaval|\bdrones?\b|economie bleue|\bport\b|nautis', 'pro.maritime'),
    (r'\bcyber', 'pro.numerique.cyber'),
    (r'intelligence artificielle|\bia\b', 'pro.numerique.ia'),
    (r'marketing|reseaux sociaux|\bseo\b|communication digitale|developpement commercial|booster mes ventes', 'pro.numerique.marketing'),
    (r'numerique|digital', 'pro.numerique'),
    (r'\bess\b|economie sociale|economie circulaire|\brse\b|decarbon', 'pro.rse'),
    (r'comptab|fiscal|juridique|gestion d entreprise|bien gerer|prix de revient|tresorerie|marches publics|retraite', 'pro.finance'),
    (r'reunion publique|enquete publique|plan de mobilite|concertation', 'pro.institutions'),
    (r'matinale|webinaire|table ronde|colloque|conference|seminaire|keynote', 'pro.conferences'),
    (r'networking|afterwork|reseautage|rencontres? d affaires', 'pro.reseautage'),
    (r'\bsalon\b(?! de l etudiant)', 'pro.salons'),
    (r'\bformation\b|\batelier\b|\bstage\b', 'pro.formation'),
]
REGLES_PRO = [(re.compile(r), c) for r, c in REGLES_PRO]


def _existe(code):
    """Le code, ou son plus proche ancêtre encore présent dans la taxonomie (elle évolue sans ce module)."""
    while code and code not in NOEUDS_PRO:
        code = code.rsplit('.', 1)[0] if '.' in code else ''
    return code or 'pro'


def themes_pro(titre, categories=(), description='', defaut='pro'):
    """Au plus deux codes de la branche Professionnel, les plus fins justifiés par le texte : synonymes de la taxonomie
    (titre 3 points, catégories de la source 2, descriptif 1), puis règles REGLES_PRO (titre 3, catégories 2), puis le
    thème du producteur. Un parent trouvé avec un de ses enfants s'efface."""
    t, c, d = normaliser(titre), normaliser(' . '.join(categories or [])), normaliser(description)[:1500]
    score = {}
    for code, (_, niveau, motifs) in NOEUDS_PRO.items():
        s = 3 * any(m.search(t) for m in motifs) + 2 * any(m.search(c) for m in motifs) + (1 if any(m.search(d) for m in motifs) else 0)
        if s >= 2:
            score[code] = max(score.get(code, 0), s)
    for rx, code in REGLES_PRO:
        s = 3 * bool(rx.search(t)) + 2 * bool(rx.search(c))
        code = _existe(code)
        if s >= 2:
            score[code] = max(score.get(code, 0), s)
    # « pro » seul (« professionnel » dans un titre) n'est pas un thème
    score.pop('pro', None)
    codes = list(score)
    fins = [x for x in codes if not any(o != x and o.startswith(x + '.') for o in codes)]
    fins.sort(key=lambda x: (-score[x], -NOEUDS_PRO[x][1], x))
    if not fins:
        return [_existe(defaut)]
    return fins[:2]


# ---------------------------------------------------------------- type de sortie
def type_pro(titre, categories=()):
    """Type lu dans le titre d'abord, puis dans les catégories de la source."""
    return _type_de(normaliser(titre)) or _type_de(normaliser(' '.join(categories or []))) or 'rencontre'


def _type_de(t):
    if re.search(r'portes ouvertes|forum|salon|job ?dating|permanence|rencontre|journee|afterwork|interim', t):
        return 'rencontre'
    if re.search(r'conference|colloque|matinale|webinaire|table ronde|seminaire|reunion|information collective|informations? sur|'
                 r'presentation|tout savoir|besoin d informations|keynote|club europe|journee technique', t):
        return 'conference'
    if re.search(r'\bformation\b|\batelier\b|\bstage\b|masterclass|concevoir|calculer|optimiser|reussir|maitriser|utiliser', t):
        return 'atelier'
    return ''


# ---------------------------------------------------------------- fabrication d'une sortie
def periodes_vers_dates(periodes):
    """[(début, fin, heure, heure_fin)] -> champs date, date_fin, seances, heure, fin (à venir seulement). Même règle que
    periodes_vers_dates() de collecte/var_collecte.py."""
    ps = sorted({(d1, d2 or d1, h1 or '', h2 or '') for d1, d2, h1, h2 in periodes if d1 and (d2 or d1) >= AUJ})
    if not ps:
        return None
    if len(ps) == 1:
        d1, d2, h1, h2 = ps[0]
        return {'date': d1.isoformat(), 'date_fin': d2.isoformat() if d2 > d1 else None, 'seances': [], 'heure': h1, 'fin': h2}
    jours = sorted({d1 for d1, *_ in ps})[:80]
    hs = {h1 for _, _, h1, _ in ps}
    hf = {h2 for _, _, _, h2 in ps}
    return {'date': jours[0].isoformat(), 'date_fin': None, 'seances': [j.isoformat() for j in jours],
            'heure': ps[0][2] if len(hs) == 1 else '', 'fin': ps[0][3] if len(hs) == 1 and len(hf) == 1 else '',
            '_periodes': [(a.isoformat(), b.isoformat()) for a, b, _, _ in ps]}


def gratuit_de(prix):
    t = normaliser(prix)
    if not t:
        return None
    if re.search(r'gratuit|entree libre|acces libre', t) and not re.search(r'\d+ ?(€|euro)', sans_accents(prix)):
        return True
    if re.search(r'finance|pris en charge|prise en charge|nous contacter|sur devis', t):
        return None
    if re.search(r'\d', t) and re.search(r'€|euro', sans_accents(prix)):
        return False
    return None


def week_end(e):
    jours = []
    for a, b in e.get('_periodes') or [(e['date'], e.get('date_fin') or e['date'])]:
        d1, d2 = date_iso(a), date_iso(b)
        if not d1 or not d2:
            continue
        d1 = max(d1, AUJ)
        if (d2 - d1).days >= 6:
            return True
        jours += [d1 + dt.timedelta(n) for n in range((d2 - d1).days + 1)]
    return any(j.weekday() >= 5 for j in jours) if jours else None


def sortie(code_source, ident, titre, periodes, *, lien, producteur, source_url, lieu='', ville='', lat=None, lon=None,
           prix='', gratuit=None, resume='', categories=(), description_themes='', theme_defaut='pro', en_ligne=False,
           source_maj=None, licence='', cle_externe=''):
    """Une sortie pro au format de collecte/var_collecte.py, ou None si rien n'est à venir.
    code_source : « sp01 », « sp03 »... ; l'identifiant devient « var-pro-<code>-<ident> » (préfixe d'espace exigé)."""
    titre = re.sub(r'\s+', ' ', html.unescape(titre or '')).strip()
    lieu = re.sub(r'\s+', ' ', lieu or '').strip()
    dd = periodes_vers_dates(periodes)
    if not dd or not titre or not lien:
        return None
    ident = re.sub(r'[^A-Za-z0-9_-]+', '-', str(ident)).strip('-')[:80]
    codes = themes_pro(titre, categories, description_themes, theme_defaut)
    h = dd.get('heure', '')
    e = {'id': f'var-pro-{code_source}-{ident}', 'titre': titre, **dd, 'lieu': lieu, 'ville': ville, 'lat': lat, 'lon': lon,
         'resume': resume, 'lien': lien, 'prix': prix, 'gratuit': gratuit if gratuit is not None else gratuit_de(prix),
         'producteur': producteur, 'source_url': source_url, 'source_maj': source_maj, 'cle_externe': cle_externe,
         'type': type_pro(titre, categories), 'familles': ['expos'], 'enfants': None,
         'moment': ('soir' if h and int(h[:2]) >= 18 else 'journee') if h else '',
         'source': f'pro-{code_source}', 'pays': 'FR', 'en_ligne': bool(en_ligne),
         # Catégories de la source (sans le domaine, que themes_codes pose) ; themes_codes : codes de la taxonomie posés
         # tels quels à l'import (collecte/var-importer.mjs) et gardés par l'instantané (collecte/var-themes.ts).
         'themes': sorted({c.strip() for c in categories if c and len(c.strip()) < 60})[:6], 'themes_codes': codes}
    if licence:
        e['licence'] = licence
    e['week_end'] = week_end(e)
    return e

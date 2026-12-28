"""Collecte des sorties grand public autour d'Hyères (espace « var », étape V3 de grand-public/PLAN.md, 08/12/2026).

Usage : python collecte/var_collecte.py sortie.json [--sources dt,pm,tec,rss,rep,mpm,pro] [--cache cache.json]
        [--cache-fiches fiches.json] [--fiches 0] [--minutes M] [--minutes-pro M] [--hors-zone hors.json]
  --cache-fiches : cache des fiches lues (var_fiches.py, 09/12/2026) ; --fiches 0 : ne lire aucune fiche.
Source « pro » (09/12/2026) : événements professionnels, collecte/var_pro/ (budget --minutes-pro, 10 par défaut).
Source « cult » (15/12/2026) : cinéma, scènes et centres d'art du repérage culture, collecte/culture/ (--minutes-culture,
  20 par défaut).
Source « rep » (14/12/2026) : sources du repérage par goûts (RandoDate, Antarès, Amis du Vieux Toulon, Vins de Provence,
  TPM), collecte/var_reperage/.
Ensuite : ESPACE=var node collecte/var-importer.mjs sortie.json, puis ESPACE=var npx tsx collecte/var-trajets.ts.

Règles (grand-public/PLAN.md et consignes de l'étape V3) :
- le robot s'annonce « AuxAguetsBot/1.0 (+https://auxaguets.org) », lit le robots.txt de chaque site (RFC 9309,
  collecte/robots_rfc.py), respecte son Crawl-delay (une seconde au moins entre deux pages d'un même site), s'arrête net
  sur un site au premier 429 et ne contourne aucune protection (Cloudflare, captcha, anti-robots) ;
- aucune IA : familles, type, public, gratuité et moment sont posés par des règles (classer()) ;
- DATAtourisme (Licence Ouverte Etalab 2.0) : résumé court gardé, producteur (hasBeenCreatedBy) et date de mise à jour
  (lastUpdate) gardés pour la citation ; clé lue dans DATATOURISME_API_KEY, jamais écrite ni affichée ;
- office Provence Méditerranée : faits et lien seulement (titre, dates, commune, catégorie) ;
- office Méditerranée Porte des Maures (La Londe, Cuers, Pierrefeu, Collobrières) : liste paginée, Crawl-delay 10 s,
  faits, lien et catégorie ;
- villes : faits, lien et deux phrases de présentation ; Le Lavandou et Bormes interdisent les robots d'IA : faits et lien
  seulement, rien qui puisse servir de texte à un modèle ;
- Hyères (hyeres.fr) : robots.txt « User-agent: * Disallow: / », source bloquée (ses événements arrivent par l'office).
Chaque événement porte un identifiant préfixé « var-<source>- » (contrainte evenements_prefixe_espace, migration 051).
"""
import datetime as dt
import html
import json
import math
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import robots_rfc  # noqa: E402
import var_fiches  # noqa: E402
from var_fiches import couper, gratuite_de, reservation_de, tel_de, prix_propre  # noqa: E402

UA = 'AuxAguetsBot/1.0 (+https://auxaguets.org)'
JETON = 'auxaguetsbot'
CENTRE = (43.1204, 6.1286)  # Hyères (src/data/espaces.json, var.centre)
AUJ = dt.date.today()
DEBUT = time.time()


def journal(*a):
    print(*a, file=sys.stderr, flush=True)


# ---------------------------------------------------------------- web poli
class Arret(Exception):
    pass


class Web:
    def __init__(self, cache_fichier=None):
        self.robots, self.dernier, self.arretes = {}, {}, set()
        self.bloques = []  # (url, raison)
        self.requetes = 0
        self.cache_fichier = cache_fichier
        self.cache = {}
        if cache_fichier and os.path.exists(cache_fichier):
            try:
                self.cache = json.load(open(cache_fichier, encoding='utf-8'))
            except Exception:
                self.cache = {}

    def sauver(self):
        if self.cache_fichier:
            os.makedirs(os.path.dirname(os.path.abspath(self.cache_fichier)), exist_ok=True)
            json.dump(self.cache, open(self.cache_fichier, 'w', encoding='utf-8'), ensure_ascii=False)

    def _origine(self, url):
        p = urllib.parse.urlsplit(url)
        return f'{p.scheme}://{p.netloc}'

    def regles(self, url):
        o = self._origine(url)
        if o not in self.robots:
            self.robots[o] = robots_rfc.charger(o, UA, JETON)
            self.requetes += 1
        return self.robots[o]

    def get(self, url, entetes=None, garder=False, delai_min=1.0):
        """Renvoie le texte, ou None si la page est interdite, introuvable ou en panne. garder : cache ETag."""
        o = self._origine(url)
        if o in self.arretes:
            return None
        r = self.regles(url)
        if not r.permis(url):
            self.bloques.append((url, 'robots.txt'))
            journal(f'  interdit par robots.txt : {url}')
            return None
        attente = self.dernier.get(o, 0) + max(delai_min, r.delai or 0) - time.time()
        if attente > 0:
            time.sleep(attente)
        h = {'User-Agent': UA, 'Accept-Language': 'fr'}
        h.update(entetes or {})
        c = self.cache.get(url) if garder else None
        if c:
            if c.get('etag'):
                h['If-None-Match'] = c['etag']
            if c.get('lm'):
                h['If-Modified-Since'] = c['lm']
        req = urllib.request.Request(url, headers=h)
        self.dernier[o] = time.time()
        self.requetes += 1
        try:
            with urllib.request.urlopen(req, timeout=40) as rep:
                corps = rep.read().decode(rep.headers.get_content_charset() or 'utf-8', 'replace')
                if garder:
                    self.cache[url] = {'etag': rep.headers.get('ETag'), 'lm': rep.headers.get('Last-Modified'), 'corps': corps}
                return corps
        except urllib.error.HTTPError as e:
            if e.code == 304 and c:
                return c['corps']
            if e.code == 429:
                self.arretes.add(o)
                self.bloques.append((url, '429 : arrêt sur ce site pour ce passage'))
                journal(f'  429 sur {o} : arrêt pour ce passage')
                return None
            if e.code in (401, 403):
                self.bloques.append((url, f'HTTP {e.code} (protection ou accès refusé, non contourné)'))
            journal(f'  HTTP {e.code} : {url}')
            return None
        except Exception as e:
            journal(f'  panne réseau ({type(e).__name__}) : {url}')
            return None

    def post(self, url, donnees):
        """POST de formulaire (24/12/2026, liste publique des collectes Retrace, celle que leur carte demande elle-même) :
        mêmes règles que get (robots.txt, délai, arrêt au premier 429), aucun cache. Texte, ou None."""
        o = self._origine(url)
        if o in self.arretes:
            return None
        r = self.regles(url)
        if not r.permis(url):
            self.bloques.append((url, 'robots.txt'))
            journal(f'  interdit par robots.txt : {url}')
            return None
        attente = self.dernier.get(o, 0) + max(1.0, r.delai or 0) - time.time()
        if attente > 0:
            time.sleep(attente)
        h = {'User-Agent': UA, 'Accept-Language': 'fr', 'Content-Type': 'application/x-www-form-urlencoded'}
        self.dernier[o] = time.time()
        self.requetes += 1
        try:
            req = urllib.request.Request(url, data=urllib.parse.urlencode(donnees).encode(), headers=h, method='POST')
            with urllib.request.urlopen(req, timeout=40) as rep:
                return rep.read().decode(rep.headers.get_content_charset() or 'utf-8', 'replace')
        except urllib.error.HTTPError as e:
            if e.code == 429:
                self.arretes.add(o)
                self.bloques.append((url, '429 : arrêt sur ce site pour ce passage'))
            elif e.code in (401, 403):
                self.bloques.append((url, f'HTTP {e.code} (protection ou accès refusé, non contourné)'))
            journal(f'  HTTP {e.code} : {url}')
            return None
        except Exception as e:
            journal(f'  panne réseau ({type(e).__name__}) : {url}')
            return None

    def get_detail(self, url, entetes=None):
        """Pour les fiches (collecte/var_fiches.py) : (statut, corps, etag, last-modified) ou None si interdit, refusé ou
        en panne. 304 renvoie (304, '', etag, lm) : les faits déjà extraits sont gardés."""
        o = self._origine(url)
        if o in self.arretes:
            return None
        r = self.regles(url)
        if not r.permis(url):
            self.bloques.append((url, 'robots.txt'))
            return None
        attente = self.dernier.get(o, 0) + max(1.0, r.delai or 0) - time.time()
        if attente > 0:
            time.sleep(attente)
        h = {'User-Agent': UA, 'Accept-Language': 'fr', 'Accept': 'text/html,application/xhtml+xml'}
        h.update(entetes or {})
        self.dernier[o] = time.time()
        self.requetes += 1
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=40) as rep:
                brut = rep.read(3_000_000)
                corps = brut.decode(rep.headers.get_content_charset() or 'utf-8', 'replace')
                return rep.status, corps, rep.headers.get('ETag'), rep.headers.get('Last-Modified')
        except urllib.error.HTTPError as e:
            if e.code == 304:
                return 304, '', e.headers.get('ETag'), e.headers.get('Last-Modified')
            if e.code == 429:
                self.arretes.add(o)
                self.bloques.append((url, '429 : arrêt sur ce site pour ce passage'))
                journal(f'  429 sur {o} : arrêt pour ce passage')
                return None
            if e.code in (401, 403):
                self.bloques.append((url, f'HTTP {e.code} (protection ou accès refusé, non contourné)'))
            journal(f'  HTTP {e.code} : {url}')
            return None
        except Exception as e:
            journal(f'  panne réseau ({type(e).__name__}) : {url}')
            return None


# ---------------------------------------------------------------- outils
MOIS = {m: i + 1 for i, m in enumerate(['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
                                         'septembre', 'octobre', 'novembre', 'décembre'])}
MOIS.update({'fevrier': 2, 'aout': 8, 'decembre': 12})


def sans_accents(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s or '') if unicodedata.category(c) != 'Mn').lower()


def texte(h):
    if not h:
        return ''
    h = re.sub(r'(?is)<(script|style)[^>]*>.*?</\1>', ' ', h)
    h = re.sub(r'(?i)<br\s*/?>|</p>|</li>|</h\d>', '\n', h)
    h = re.sub(r'<[^>]+>', ' ', h)
    h = html.unescape(h).replace('\xa0', ' ')
    return re.sub(r'[ \t\r\f\v]+', ' ', re.sub(r'\n\s*\n+', '\n', h)).strip()


def km(lat, lon):
    if lat is None or lon is None:
        return None
    r = 6371.0
    p1, p2 = math.radians(CENTRE[0]), math.radians(lat)
    dp, dl = p2 - p1, math.radians(lon - CENTRE[1])
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def voiture_min(k):
    """Même formule que tempsEstime(km, 'voiture') de src/lib/lieux.ts : 10 min + km x 1,25 à 80 km/h."""
    return 10 + k * 1.25 / 80 * 60


def iso(d):
    return d.isoformat() if d else None


def date_de(s):
    try:
        return dt.date.fromisoformat(str(s)[:10])
    except Exception:
        return None


def hhmm(s):
    m = re.search(r'(\d{1,2})[:hH](\d{2})?', str(s or ''))
    if not m:
        return ''
    h, mi = int(m.group(1)), int(m.group(2) or 0)
    return f'{h:02d}:{mi:02d}' if 0 <= h < 24 and 0 <= mi < 60 else ''


def periodes_vers_dates(periodes):
    """periodes : [(debut, fin, heure, heure_fin)] -> champs date, date_fin, seances, heure, fin (à venir seulement)."""
    # 10/12/2026 (tests W1) : « 00:00 » n'est pas une heure (DATAtourisme met minuit quand il n'y a pas d'horaire) : le
    # Fort Balaguier s'affichait « 0 h ». Une fin qui ne suit pas le début est aussi oubliée.
    def _h(h):
        return '' if (h or '') in ('', '00:00') else h
    ps = sorted({(d1, d2 or d1, _h(h1), _h(h2) if _h(h1) and (_h(h2) > _h(h1) or (d2 or d1) > d1) else '')
                 for d1, d2, h1, h2 in periodes if d1 and (d2 or d1) >= AUJ})
    if not ps:
        return None
    if len(ps) == 1:
        d1, d2, h1, h2 = ps[0]
        return {'date': iso(d1), 'date_fin': iso(d2) if d2 > d1 else None, 'seances': [], 'heure': h1, 'fin': h2}
    # Plusieurs dates : la première à venir, toutes les dates dans « seances », pas de date de fin.
    jours = []
    for d1, d2, *_ in ps:
        jours.append(d1)
    jours = sorted(set(jours))[:80]
    heures = {h1 for _, _, h1, _ in ps}
    h = ps[0][2] if len(heures) == 1 else ''
    fin_max = max(d2 for _, d2, _, _ in ps)
    r = {'date': iso(jours[0]), 'date_fin': None, 'seances': [iso(j) for j in jours], 'heure': h, 'fin': ''}
    r['_fin_periode'] = iso(fin_max)
    r['_periodes'] = [(iso(a), iso(b)) for a, b, _, _ in ps]
    return r


def week_end(e):
    """Vrai si une des dates (ou une période) tombe un samedi ou un dimanche, à venir."""
    jours = []
    for a, b in e.get('_periodes') or [(e['date'], e.get('date_fin') or e['date'])]:
        d1, d2 = date_de(a), date_de(b)
        if not d1:
            continue
        d1 = max(d1, AUJ)
        if (d2 - d1).days >= 6:
            return True
        jours += [d1 + dt.timedelta(n) for n in range((d2 - d1).days + 1)]
    return any(j.weekday() >= 5 for j in jours) if jours else None


# ---------------------------------------------------------------- classement par règles
R = lambda *mots: re.compile('|'.join(mots))  # noqa: E731
RX = {
    'festival': R(r'\bfestival', r'\bfest\b'),
    'marche': R(r'march[eé]s?\b(?! (de l.emploi|public|nordique|afghane|solidaire|rose|bleue|therapeutique|des? (fiertes|femmes)))', r'brocante', r'vide[- ]?(grenier|dressing|jardin|poussette)', r'puces\b',
                r'foire', r'bourse aux', r'salon des? (antiquaires|vins|gastronom|santons|artisan)', r'braderie', r'\bsantons\b'),
    'concert': R(r'concert', r'r[ée]cital', r'chorale', r'gospel', r'orchestre', r'\bjazz', r'\bblues\b', r'musique', r'\bdj\b',
                 r'chanson', r'chant(s)? de no[eë]l', r'symphoni', r'philharmoni', r'\brock\b', r'\brap\b', r'quatuor',
                 r'harmonie', r'fanfare', r'\borgue\b'),
    'spectacle': R(r'th[ée][aâ]tre', r'spectacle', r'humour', r'humoriste', r'one[- ](wo)?man', r'\bdanse', r'ballet', r'cirque',
                   r'\bcontes?\b', r'conteu', r'magi(e|cien)', r'op[ée]ra', r'op[ée]rette', r'com[ée]die', r'marionnette', r'clown',
                   r'stand[- ]up', r'cabaret', r'impro', r'revue', r'pi[eè]ce'),
    'projection': R(r'cin[ée]', r'projection', r'\bfilm', r'documentaire', r'court[- ]m[ée]trage'),
    'exposition': R(r'exposition', r'\bexpo\b', r'vernissage', r'mus[ée]e', r'galerie', r'peinture', r'photograph', r'sculpture',
                    r'\bart(s|iste)?\b'),
    'conference': R(r'conf[ée]rence', r'd[ée]bat', r'rencontre', r'lecture', r'd[ée]dicace', r'caf[ée][- ]philo', r'causerie',
                    r'salon du livre', r'table ronde'),
    'visite': R(r'visite', r'patrimoine', r'circuit', r'd[ée]couverte de la ville', r'journ[ée]es? europ'),
    'atelier': R(r'atelier', r'stage', r'initiation', r'cours\b', r'masterclass'),
    'sport': R(r'\btrail', r'course', r'marathon', r'\bmatch', r'tournoi', r'r[ée]gate', r'\bv[ée]lo', r'cyclo', r'triathlon',
               r'rugby', r'football', r'\bfoot\b', r'basket', r'handball', r'volley', r'natation', r'nage', r'\bkayak', r'paddle',
               r'p[ée]tanque', r'concours de boules', r'tennis', r'escalade', r'\bski\b', r'sportif', r'comp[ée]tition', r'championnat',
               r'\bgala\b de (boxe|judo|gym)', r'\bbox(e|ing)', r'judo', r'yoga', r'fitness', r'\bzumba', r'marche nordique',
               r'\brun\b', r'\bcross\b', r'\bfoul[ée]es?\b', r'\bsport'),
    'nature': R(r'randonn[ée]e', r'\brando\b', r'balade (nature|botanique|contee|decouverte|en foret|sur le littoral)', r'promenade',
                r'sortie nature', r'\bjardins?\b', r'oiseaux', r'ornitho', r'botani', r'sentier', r'for[eê]t', r'mar[ée]e', r'littoral',
                r'sous-marin', r'snorkeling', r'faune', r'flore', r'parc national', r'salins?\b'),
    # Mots de nature trop larges pour un titre (« Nature morte », pièce de théâtre) : lus seulement dans la description.
    'nature_desc': R(r'randonn[ée]e', r'sortie nature', r'oiseaux', r'botani', r'sentier', r'faune et (la )?flore', r'parc national'),
    'fete': R(r'f[êe]te', r'festivit', r'carnaval', r'd[ée]fil[ée]', r'corso', r'illuminations?', r'patinoire', r'f[ée]erie',
              r'no[eë]l', r'r[ée]veillon', r'nouvel an', r'saint[- ]sylvestre', r'feu d.artifice', r'bal\b', r'loto', r'\bth[ée] dansant',
              r'animation', r't[ée]l[ée]thon', r'soir[ée]e', r'man[èe]ge', r'village de', r'parade', r'kermesse', r'buvette',
              r'repas', r'd[ée]gustation', r'gastronom', r'aïoli', r'apéro', r'p[èe]re no[eë]l'),
}
# Ce qui n'est pas une sortie (démarches, réunions, services) : écarté.
EXCLURE = re.compile('|'.join([r'enquete publique', r'reunion publique', r'conseil municipal', r'permanence', r'agence mobile',
                               r'collecte (animaliere|de sang|alimentaire|de jouets|de vetements)', r'don (du|de) sang', r'inscriptions?\b',
                               r'recrutement', r'job ?dating', r'fermeture', r'travaux',
                               r'vaccination', r'plan de mobilite', r'boutique solid', r'^sortie atl$', r'consultation', r'elections?\b',
                               r'distribution de', r'deratisation', r'ramassage']))
# Fêtes nettes : avant tout le reste (« Loto de Noël du Carqueiranne Var Basket » est un loto, pas un match).
FETE_D_ABORD = re.compile(r'\bloto\b|\brepas\b|\bdiner\b|reveillon|\bbal\b|soiree dansante|telethon|\bgouter\b|the dansant|'
                          r'fete foraine|carnaval|feu d.artifice|illuminations|banquet|\bconcours\b(?! de (boules|petanque))|\bgala\b(?! de (boxe|judo|gym))')
ENFANTS = re.compile('|'.join([r'jeune public', r'enfants?\b', r'en famille', r'familial', r'\bfamille', r'pitchoun', r'\bkids?\b',
                               r'(des|a partir de) ([1-9]|1[0-2]) ans', r'de ([1-9]|1[0-2]) a \d{1,2} ans', r'marionnette',
                               r'p[èe]re no[eë]l', r'\bcontes?\b', r'go[ûu]ter', r'chasse aux (œ|oe)ufs', r'tout[- ]petits?',
                               r'b[ée]b[ée]s?', r'\bado(s|lescents)?\b', r'atelier cr[ée]atif', r'maquillage', r'structures? gonflable',
                               r'man[èe]ge', r'patinoire', r'f[êe]te foraine', r'lutins?']))
ENFANTS_DESC = re.compile('|'.join([r'jeune public', r'en famille', r'pour (les |petits et grands|toute la famille)?enfants',
                                    r'(des|a partir de) ([1-9]|1[0-2]) ans', r'de ([1-9]|1[0-2]) a \d{1,2} ans', r'tout[- ]petits?',
                                    r'marionnette', r'atelier (enfants?|creatif)', r'petits et grands', r'pere no[eë]l', r'pitchoun']))

FAMILLE_DE_TYPE = {'concert': 'concerts', 'spectacle': 'spectacles', 'projection': 'spectacles', 'exposition': 'expos',
                   'conference': 'expos', 'visite': 'expos', 'marche': 'marches', 'fete': 'marches', 'sport': 'sport',
                   'nature': 'nature'}
# Types et catégories donnés par les sources (DATAtourisme, office, villes) : ils passent avant les mots du titre.
TYPE_SOURCE = [
    (R(r'concert', r'musicevent', r'musique'), 'concert'),
    (R(r'theaterevent', r'th[ée][aâ]tre', r'showevent', r'danceevent', r'spectacle', r'humour', r'cirque', r'op[ée]ra'), 'spectacle'),
    (R(r'screeningevent', r'cin[ée]ma', r'projection'), 'projection'),
    (R(r'exhibition', r'exposition'), 'exposition'),
    (R(r'conference', r'conf[ée]rence', r'd[ée]bat', r'rencontre', r'lecture'), 'conference'),
    (R(r'^visit$', r'visittour', r'visite'), 'visite'),
    (R(r'^market$', r'saleevent', r'march[ée]', r'brocante', r'vide[- ]?grenier', r'puces', r'foire'), 'marche'),
    (R(r'sportsevent', r'sportscompetition', r'comp[ée]tition sportive', r'sport'), 'sport'),
    (R(r'traditionalcelebration', r'parade', r'carnival', r'f[êe]te', r'man[èe]ge', r'vogue', r'animation', r'festivit'), 'fete'),
    (R(r'festival'), 'festival'),
    (R(r'workshop', r'atelier', r'stage'), 'atelier'),
    (R(r'walkingtour', r'randonn', r'balade', r'nature'), 'nature'),
]


def epreuve_adulte(t, d, typ):
    """t, d : titre et descriptif sans accents. Course ou randonnée de 10 km et plus, avec du dénivelé, trail, marathon,
    ultra ; jamais si le titre parle d'enfants."""
    if re.search(r'\b(enfants?|kids?|jeunes?|famille|familial|ecoles?|minimes|benjamins|poussins)\b', t):
        return False
    if typ != 'sport' and not re.search(r'\b(trail|course|marathon|ultra|semi marathon|cross|randonnee|rando|triathlon|duathlon|cyclo)\b', t):
        return False
    km = max([int(m.group(1)) for m in re.finditer(r'\b(\d{1,3})(?:[.,]\d+)?\s?km\b', t + ' ' + d)] or [0])
    return km >= 10 or bool(re.search(r'\bdenivel', t + ' ' + d)) or bool(re.search(r'\b(trail|marathon|ultra|triathlon)\b', t))


def classer(titre, categories=(), description='', public=(), lieu=''):
    """Renvoie (type, familles, enfants) par règles. categories : types et catégories de la source."""
    t = sans_accents(titre)
    corr = CORRECTIONS.get(re.sub(r'[^a-z0-9]+', '', t))
    d = sans_accents(description)[:1500]
    cats = [sans_accents(c) for c in categories if c]
    typ = 'fete' if FETE_D_ABORD.search(t) else None
    # 1) le titre, quand il est net, l'emporte (« Concert de Noël » rangé par l'office en « Fête et manifestation »)
    for k in ([] if typ else ['marche', 'concert', 'spectacle', 'projection', 'exposition', 'festival', 'conference', 'visite', 'sport',
                              'nature', 'atelier']):
        if RX[k].search(t):
            typ = k
            break
    # 2) sinon la catégorie de la source
    if not typ:
        for rx, k in TYPE_SOURCE:
            if any(rx.search(c) for c in cats):
                typ = k
                break
    # 3) sinon un genre net dans la description (« Anne Roumanoff » : « humoriste »), puis la fête (Noël, carnaval...)
    if not typ:
        for k in ['concert', 'spectacle', 'projection', 'exposition', 'marche', 'conference', 'visite']:
            if RX[k].search(d[:500]):
                typ = k
                break
    # 4) le lieu : une salle de spectacle, un cinéma, un musée (« Théâtre L'Escale », sans autre indice)
    lu = sans_accents(lieu)
    if not typ and not RX['fete'].search(t):
        typ = ('projection' if re.search(r'cinema', lu) else 'spectacle' if re.search(r'theatre|salle de spectacle|scene|opera|zenith', lu)
               else 'exposition' if re.search(r'musee|galerie|centre d.art', lu) else None)
    if not typ and RX['fete'].search(t):
        typ = 'fete'
    if not typ:
        for k in ['sport', 'nature_desc', 'fete']:
            if RX[k].search(d):
                typ = 'nature' if k == 'nature_desc' else k
                break
    typ = typ or 'fete'
    # 5) fiches ambiguës tranchées à la lecture (collecte/var-corrections.json) : « Louis Winsberg » est un concert
    if corr and corr.get('type'):
        typ = corr['type']
    fam = []
    f = FAMILLE_DE_TYPE.get(typ)
    if typ == 'festival':
        f = ('concerts' if RX['concert'].search(t + ' ' + d[:400]) else 'expos' if RX['exposition'].search(t)
             else 'marches' if RX['marche'].search(t) or RX['fete'].search(t) else 'spectacles')
    if typ == 'atelier':
        f = ('sport' if RX['sport'].search(t) or any(re.search(r'sport', c) for c in cats) else 'nature' if RX['nature'].search(t)
             else 'expos')
    if f:
        fam.append(f)
    # Familles secondaires nettes, lues dans le titre (un marché de Noël avec concert reste un marché)
    if typ in ('fete', 'festival') and RX['concert'].search(t) and 'concerts' not in fam:
        fam.append('concerts')
    if typ != 'sport' and RX['sport'].search(t) and 'sport' not in fam and not RX['concert'].search(t):
        fam.append('sport')
    if typ not in ('nature',) and (re.search(r'randonn|balade nature|sortie nature|botani|ornitho|naturel|parc national', t)
                                   or (typ == 'visite' and RX['nature'].search(t))) and 'nature' not in fam:
        fam.append('nature')
    pub = ' '.join(sans_accents(p) for p in public)
    # Dans la description, « gratuit pour les enfants de moins de 12 ans » parle du tarif, pas du public : retiré avant.
    dd = re.sub(r'(gratuit|tarif|reduit|offert|moins de \d+ ans)[^.]{0,50}enfants?|enfants?[^.]{0,30}(gratuit|tarif|reduit|moins de)', ' ', d[:600])
    enfants = True if (ENFANTS.search(t) or ENFANTS_DESC.search(dd) or re.search(r'child|famil|youth|kid', pub)) else None
    # 10/12/2026 (tests W1) : une épreuve d'adulte (trail, 10 km et plus, dénivelé) n'est jamais « avec les enfants », même
    # si son texte cite « le Défi du Père Noël » ; même règle que epreuveAdulte (src/lib/var-themes.ts).
    if enfants and epreuve_adulte(t, d, typ):
        enfants = None
    if enfants and 'enfants' not in fam:
        fam.append('enfants')
    if not fam:
        fam = ['marches']
    if corr and corr.get('familles'):
        fam = list(corr['familles']) + (['enfants'] if enfants and 'enfants' not in corr['familles'] else [])
    return typ, fam, enfants


def gratuite(prix='', description=''):
    """Gratuité d'après le prix donné par la source, puis d'après le descriptif. Le prix est lu en entier ; le
    descriptif seulement par ses phrases qui parlent de l'entrée (« Entrée libre. », « Le concert est gratuit. ») : un
    « parking gratuit » ou un « goûter gratuit pour les enfants » ne rend pas la sortie gratuite (09/12/2026)."""
    g = gratuite_de(prix) if prix else None
    if g is not None:
        return g
    return gratuite_description(description)


def gratuite_description(description):
    for ph in re.split(r'(?<=[.!?\n])\s+', description or ''):
        s = sans_accents(ph).strip()
        if not s or len(s) > 160 or re.search(r'parking|stationnement|navette|parc relais|gouter|boisson|apero|degustation offerte', s):
            continue
        if re.search(r"^(entree|acces) (libre|gratuite?)|\b(entree|acces|spectacle|concert|evenement|manifestation|visite|animation|"
                     r"atelier|projection|conference|exposition|soiree|balade|sortie|participation)s? (est |sont )?(libre et )?(gratuite?s?|libre)\b|"
                     r"^gratuite?\.?$|^gratuit (et|pour tous|tout public)|\b(est|sont) gratuite?s?( et ouverte?s? a tous)?\.?$", s):
            g = gratuite_de(s)
            if g is not None:
                return g
    return None


RX_PRIX_DESC = re.compile(r"(?i)\b(?:tarifs?|prix|plein tarif|tarif r[ée]duit|entr[ée]e|billets?|participation)\s*(?:unique|plein)?\s*:?\s*"
                          r"(?:(?:de\s*)?\d+(?:[,.]\d{1,2})?\s?(?:€|euros?)?\s*(?:à|-)\s*)?\d+(?:[,.]\d{1,2})?\s?(?:€|euros?)"
                          r"(?:[^.\n]{0,50}?\d+(?:[,.]\d{1,2})?\s?(?:€|euros?))?")


def prix_description(description):
    """Prix écrit dans le descriptif de la liste (« Tarif : 10 € », « Entrée 5 €, gratuit pour les enfants »), 09/12/2026 :
    seulement une étiquette de prix suivie d'un montant, jamais un montant seul (un parking, une buvette)."""
    for ph in re.split(r'(?<=[.!?\n])\s+', description or ''):
        if re.search(r'(?i)parking|stationnement|navette|buvette|repas|boisson', ph):
            continue
        m = RX_PRIX_DESC.search(ph)
        if m:
            return prix_propre(m.group(0))
    return ''


def moment(h):
    m = re.match(r'(\d{2}):(\d{2})', h or '')
    if not m:
        return ''
    return 'soir' if int(m.group(1)) >= 18 else 'journee'


# Forums des métiers, de l'emploi et de l'orientation (choix de Nathan du 14/12/2026) : gardés, rangés dans le domaine
# Professionnel (pro.emploi.forums, pro.formation.orientation) au lieu d'être écartés comme démarches. Les job datings et
# les séances de recrutement d'un employeur restent écartés (EXCLURE).
FORUM = re.compile(r'\bforum (de l.?emploi|des metiers|emploi|metiers|de l.?orientation|de l.?apprentissage|des formations|'
                   r'des jobs?|jobs?|de l.?alternance|alternance|des saisonniers|saisonniers?)|\bsalon (de l.?etudiant|des formations|'
                   r'de l.?orientation|de l.?apprentissage|de l.?alternance|de l.?emploi|des metiers)|\bjob in hyeres\b|'
                   r'\btrouve un job\b|\bsummer jobs? forum\b')


def forum_metiers(titre):
    t = sans_accents(titre)
    return bool(FORUM.search(t)) and not re.search(r'job ?dating', t)


def a_exclure(titre, categories=()):
    if forum_metiers(titre):
        return False
    return bool(EXCLURE.search(sans_accents(titre)) or any(EXCLURE.search(sans_accents(c)) for c in categories if c))


def finir(e, source, categories=(), description='', public=()):
    if a_exclure(e['titre'], categories):
        e['_exclu'] = True
    typ, fam, enf = classer(e['titre'], categories, description, public, e.get('lieu', ''))
    e['type'] = typ
    e['familles'] = fam
    e['enfants'] = enf
    e['moment'] = moment(e.get('heure'))
    e['week_end'] = week_end(e)
    e['source'] = source
    e['pays'] = 'FR'
    if description:  # texte entier de la source (resume n'en garde que 300 signes) : phrase de présentation (poser_phrase)
        e['_texte_source'] = description
    if not e.get('prix'):
        e['prix'] = prix_description(description)
    if e.get('gratuit') is None:
        e['gratuit'] = gratuite(e.get('prix', ''), description)
    if not e.get('reservation'):
        e['reservation'] = reservation_de(' '.join(x for x in [e.get('prix', ''), description] if x))
    if not e.get('reservation_tel') and e.get('reservation') == 'reservation':
        e['reservation_tel'] = tel_de(' '.join(l for l in (description or '').split('\n') if re.search(r'r[ée]serv|inscri|billet', l, re.I)))
    e['themes'] = sorted({c.strip() for c in categories if c and len(c) < 60})[:6]
    if forum_metiers(e['titre']):
        e['type'], e['familles'], e['enfants'] = 'rencontre', ['expos'], False
        codes = ['pro.emploi.forums']
        if re.search(r'orientation|etudiant|formations?|apprentissage|alternance', sans_accents(e['titre'])):
            codes.append('pro.formation.orientation')
        e['themes_codes'] = codes
    return e


CORRECTIONS = {re.sub(r'[^a-z0-9]+', '', sans_accents(k)): v for k, v in json.load(
    open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'var-corrections.json'), encoding='utf-8'))['titres'].items()}
SANS_IA = {'ville-lelavandou', 'ville-bormes', 'ot-bormes', 'ot-lelavandou'}


# ---------------------------------------------------------------- D01 : DATAtourisme
def fr(v):
    if isinstance(v, dict):
        return v.get('@fr') or next(iter(v.values()), '')
    if isinstance(v, list):
        return fr(v[0]) if v else ''
    return v or ''


LIENS_PRODUCTEURS = {
    'office de tourisme provence mediterranee': 'https://www.provencemed.com/preparer-ma-venue/agenda/',
    'office de tourisme intercommunal la londe les maures, cuers, collobrieres, pierrefeu du var': 'https://www.mpmtourisme.com/agenda',
    'office de tourisme de sanary sur mer': 'https://www.sanary-tourisme.com/je-suis-sur-place/agenda/tous-les-evenements/',
    'saint-tropez tourisme': 'https://www.sainttropeztourisme.com/fr/agenda/',
}


def _periode_couvre(ap, dd):
    """Vrai si une période de tarif (appliesOnPeriod) recouvre les dates à venir de la sortie, ou s'il n'y en a pas."""
    if not ap:
        return True
    d1 = date_de(dd['date'])
    d2 = date_de(dd.get('_fin_periode') or dd.get('date_fin') or dd['date'])
    for p in ap:
        a, b = date_de(p.get('startDate')), date_de(p.get('endDate'))
        if (a is None or a <= d2) and (b is None or b >= d1):
            return True
    return False


def prix_datatourisme(offres, dd):
    """(prix, gratuit) d'après les offres DATAtourisme. Le texte de tarif (textPriceSpecification) passe d'abord ; sinon
    les tarifs chiffrés (priceSpecification, minPrice et maxPrice sont des listes) dont la période d'application recouvre
    la sortie : un tarif de 2025 resté dans la fiche ne vaut pas pour décembre 2026. Gratuit seulement si la source le dit."""
    txt = prix_propre(' '.join(fr(of.get('textPriceSpecification')) for of in offres))
    if txt:
        return txt, gratuite_de(txt)
    vals = []
    for of in offres:
        for ps in of.get('priceSpecification') or []:
            if not _periode_couvre(ps.get('appliesOnPeriod') or [], dd):
                continue
            for k in ('minPrice', 'maxPrice'):
                for v in (ps.get(k) if isinstance(ps.get(k), list) else [ps.get(k)]):
                    try:
                        if v not in (None, ''):
                            vals.append(float(v))
                    except (TypeError, ValueError):
                        pass
    vals = [v for v in vals if v > 0]
    if not vals:
        return '', None
    mini, maxi = min(vals), max(vals)
    f = lambda v: f'{v:g}'.replace('.', ',')  # noqa: E731
    return (f'{f(mini)} €' if mini == maxi else f'De {f(mini)} à {f(maxi)} €'), False


def reservation_datatourisme(contacts, texte_libre):
    """(état, lien, téléphone) : un contact de réservation (hasBookingContact) dit que la sortie se réserve ; sinon le
    texte du tarif ou du descriptif (« Sur inscription », « Entrée libre »)."""
    lien = tel = ''
    for c in contacts:
        for hp in c.get('homepage') or []:
            if str(hp).startswith('http') and not lien:
                lien = str(hp)
        for t in c.get('telephone') or []:
            if not tel:
                tel = tel_de(str(t))
    etat = reservation_de(texte_libre)
    if (lien or tel) and etat != 'reservation':
        etat = 'reservation'
    return etat, lien, tel


JOURS_DT = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
JOURS_FR = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche']


def jours_semaine_dt(cles):
    """Jours de la semaine en français, dans l'ordre, d'après les clés appliesOnDay de DATAtourisme ; [] si rien."""
    return [JOURS_FR[i] for i, k in enumerate(JOURS_DT) if k in cles]


def datatourisme(web, cle, rayon_km=60):
    if not cle:
        journal('DATAtourisme : DATATOURISME_API_KEY absente, source sautée.')
        return [], {'D01': 'clé absente'}
    champs = ('uuid,identifier,label,type,takesPlaceAt,offers,hasAudience,hasTheme,isLocatedAt.geo,isLocatedAt.address,'
              'hasContact.homepage,hasBeenCreatedBy.legalName,lastUpdate,hasDescription.shortDescription,hasDescription.description,'
              'hasBookingContact')
    q = urllib.parse.urlencode({'geo_distance': f'{CENTRE[0]},{CENTRE[1]},{rayon_km}km', 'page_size': 100, 'lang': 'fr',
                                'filters': f'takesPlaceAt.endDate[gte]={AUJ.isoformat()}', 'fields': champs})
    url = 'https://api.datatourisme.fr/v1/entertainmentAndEvent?' + q
    objets, pages = [], 0
    while url and pages < 30:
        corps = web.get(url, {'X-API-Key': cle, 'Accept': 'application/json'}, delai_min=0.25)  # 10 req/s au plus
        pages += 1
        if corps is None:
            break
        j = json.loads(corps)
        objets += j.get('objects', [])
        url = (j.get('meta') or {}).get('next')
    journal(f'DATAtourisme : {len(objets)} fiches en {pages} pages')
    sortie, sans_lien = [], 0
    for o in objets:
        titre = html.unescape(fr(o.get('label'))).strip()
        if not titre:
            continue
        periodes, jours_dt = [], set()
        for p in o.get('takesPlaceAt') or []:
            jours_dt |= {str(j.get('key', '')) for j in p.get('appliesOnDay') or [] if isinstance(j, dict)}
            periodes.append((date_de(p.get('startDate')), date_de(p.get('endDate')), hhmm(p.get('startTime')), hhmm(p.get('endTime'))))
        dd = periodes_vers_dates(periodes)
        if not dd:
            continue
        loc = (o.get('isLocatedAt') or [{}])[0]
        geo = loc.get('geo') or {}
        adr = (loc.get('address') or [{}])[0]
        lat, lon = geo.get('latitude'), geo.get('longitude')
        k = km(lat, lon)
        if k is not None and voiture_min(k) > 75:  # tri fin par var-trajets.ts ; ici on écarte le net hors zone
            continue
        ville = adr.get('addressLocality') or fr((adr.get('hasAddressCity') or {}).get('label'))
        rue = ' '.join(adr.get('streetAddress') or [])
        lieu = ', '.join(x for x in [rue, ' '.join(x for x in [adr.get('postalCode', ''), ville] if x)] if x)
        prix, gr = prix_datatourisme(o.get('offers') or [], dd)
        homepage = ''
        for c in o.get('hasContact') or []:
            for hp in c.get('homepage') or []:
                if str(hp).startswith('http'):
                    homepage = hp
                    break
        prod = (o.get('hasBeenCreatedBy') or {}).get('legalName', '')
        lien = homepage or LIENS_PRODUCTEURS.get(sans_accents(prod).replace('’', "'"), '')
        descs = (o.get('hasDescription') or [{}])[0] if o.get('hasDescription') else {}
        court_, long_ = fr(descs.get('shortDescription')), fr(descs.get('description'))
        desc = long_ if len(long_) > len(court_) else court_
        resa, resa_lien, resa_tel = reservation_datatourisme(o.get('hasBookingContact') or [], prix + ' ' + desc)
        ident = str(o.get('identifier') or '')
        e = {'id': 'var-dt-' + o['uuid'], 'titre': titre, **dd, 'lieu': lieu, 'ville': ville, 'lat': lat, 'lon': lon,
             'resume': couper(texte(desc)), 'lien': lien, 'prix': prix, 'gratuit': gr, 'producteur': prod,
             'reservation': resa, 'reservation_lien': resa_lien, 'reservation_tel': resa_tel,
             'source_maj': (o.get('lastUpdate') or '')[:10] or None,
             'cle_externe': ('apidae:' + ident) if ident.isdigit() else '',
             'source_url': 'https://api.datatourisme.fr/v1/entertainmentAndEvent', 'licence': 'Licence Ouverte Etalab 2.0'}
        if not lien:
            e['_sans_lien'] = True
            sans_lien += 1
        public = [fr(a.get('label')) + ' ' + str(a.get('key', '')) for a in o.get('hasAudience') or []]
        cats = [t for t in o.get('type') or [] if t not in ('PointOfInterest', 'EntertainmentAndEvent', 'Event')]
        cats += [fr(t.get('label')) for t in o.get('hasTheme') or []]
        # V3 (28/12/2026) : jours de la semaine d'un rendez-vous qui revient (appliesOnDay : « Tuesday », « Saturday »).
        js = jours_semaine_dt(jours_dt)
        if js:
            e['faits_var'] = {'jours_semaine': js}
        sortie.append(finir(e, 'datatourisme', cats, desc, public))
    journal(f'DATAtourisme : {len(sortie)} gardées (dont {sans_lien} sans lien public, complétées par la fiche de l\'office ou écartées)')
    return sortie, {}


# ---------------------------------------------------------------- O02 : office Provence Méditerranée
def provencemed(web):
    url = 'https://www.provencemed.com/preparer-ma-venue/agenda/'
    h = web.get(url, garder=True)
    if h is None:
        return [], {'O02': 'liste illisible'}
    par_lien = {}
    for m in re.finditer(r'<article class="card card--calendar[^"]*"[^>]*>(.*?)</article>', h, re.S):
        a = m.group(1)
        lien = re.search(r'<a href="(https://www\.provencemed\.com/agenda/[^"]+)"', a)
        if not lien:
            continue
        lien = lien.group(1)
        titre = texte(re.search(r'<h3[^>]*>(.*?)</h3>', a, re.S).group(1))
        ville = texte((re.search(r'<div class="location">(.*?)</div>', a, re.S) or [None, ''])[1])
        cat = texte((re.search(r'<div class="categories">(.*?)</div>', a, re.S) or [None, ''])[1])

        def jour(bloc):
            b = re.search(rf'<div class="{bloc}">(.*?)</div>', a, re.S)
            if not b:
                return None
            j = re.search(r'class="day">(\d+)<', b.group(1))
            mo = re.search(r'class="month">([^<]+)<', b.group(1))
            an = re.search(r'class="year">(\d{4})<', b.group(1))
            try:
                mois = mo.group(1).strip().lower()
                return dt.date(int(an.group(1)), MOIS.get(mois) or MOIS[sans_accents(mois)], int(j.group(1)))
            except Exception:
                return None
        d1, d2 = jour('start'), jour('end')
        x = par_lien.setdefault(lien, {'titre': titre, 'ville': ville, 'cats': set(), 'periodes': []})
        if cat:
            x['cats'].update(c.strip() for c in cat.split('/') if c.strip())
            x['cats'].add(cat)
        x['periodes'].append((d1, d2, '', ''))
    journal(f'Provence Méditerranée : {len(par_lien)} fiches dans la liste')
    sortie = []
    for lien, x in par_lien.items():
        num = re.search(r'-(\d{5,})/?$', lien)
        cle = ('apidae:' + num.group(1)) if num else ''
        dd = periodes_vers_dates(x['periodes'])
        if not dd:
            continue
        e = {'id': 'var-pm-' + (num.group(1) if num else re.sub(r'\W+', '-', lien.rstrip('/').rsplit('/', 1)[-1])[:60]),
             'titre': html.unescape(x['titre']), **dd, 'lieu': '', 'ville': x['ville'], 'resume': '', 'lien': lien,
             'producteur': 'Office de Tourisme Provence Méditerranée', 'cle_externe': cle, 'source_url': url}
        # Fiche lue ensuite (collecte/var_fiches.py, Crawl-delay de 20 s, cache de 7 jours) : faits seulement, aucun
        # descriptif (contenu de l'office, licence fermée).
        sortie.append(finir(e, 'provencemed', sorted(x['cats'])))
        lire_fiche(sortie[-1], lien, sans_texte=True)
    journal(f'Provence Méditerranée : {len(sortie)} à venir')
    return sortie, {}


# ---------------------------------------------------------------- V04, V05, V06 : villes en The Events Calendar
# La Seyne interdit /wp-json/tribe/ (« agenda limité à la première page ») : on lit l'export iCal de la première page
# de /evenements/ (permis par son robots.txt), voir ical_seyne().
TEC = [('ville-lavalette', 'https://www.lavalette83.fr', 'La Valette-du-Var'),
       ('ville-lelavandou', 'https://www.le-lavandou.fr', 'Le Lavandou')]


def events_calendar(web):
    sortie, notes = [], {}
    for code, base, ville_def in TEC:
        url = f'{base}/wp-json/tribe/events/v1/events?per_page=50&start_date={AUJ.isoformat()}'
        n, pages = 0, 0
        while url and pages < 10:
            corps = web.get(url, {'Accept': 'application/json'})
            pages += 1
            if corps is None:
                notes[code] = 'API illisible ou interdite'
                break
            try:
                j = json.loads(corps)
            except Exception:
                notes[code] = 'réponse non JSON'
                break
            for ev in j.get('events', []):
                titre = texte(ev.get('title', ''))
                d1, d2 = date_de(ev.get('start_date')), date_de(ev.get('end_date'))
                h1 = '' if ev.get('all_day') else hhmm(str(ev.get('start_date', ''))[11:16])
                h2 = '' if ev.get('all_day') else hhmm(str(ev.get('end_date', ''))[11:16])
                dd = periodes_vers_dates([(d1, d2, h1, h2)])
                if not dd or not titre:
                    continue
                v = ev.get('venue') or {}
                if isinstance(v, list):
                    v = v[0] if v else {}
                lieu = ', '.join(x for x in [texte(v.get('venue', '')), v.get('address', ''), ' '.join(x for x in [v.get('zip', ''), v.get('city', '')] if x)] if x)
                lat = v.get('geo_lat')
                lon = v.get('geo_lng')
                desc = texte(ev.get('description', ''))
                cats = [texte(c.get('name', '')) for c in ev.get('categories') or []]
                cats = [c for c in cats if c.upper() not in ('AGENDA', 'HOMEPAGE', 'A LA UNE', 'À LA UNE', 'ACCUEIL')]
                sans_ia = code in SANS_IA
                prix = texte(ev.get('cost', ''))
                e = {'id': f'var-{code}-{ev.get("id")}', 'titre': titre, **dd, 'lieu': lieu, 'ville': v.get('city') or ville_def,
                     'lat': float(lat) if lat else None, 'lon': float(lon) if lon else None,
                     'resume': '' if sans_ia else couper(desc), 'lien': ev.get('url', ''), 'prix': prix,
                     'gratuit': gratuite(prix, desc), 'producteur': f'Ville de {ville_def}',
                     'source_maj': str(ev.get('modified', ''))[:10] or None, 'source_url': base + '/agenda/'}
                sortie.append(finir(e, code, cats, '' if sans_ia else desc))
                lire_fiche(sortie[-1], e['lien'], sans_texte=sans_ia, maj=e.get('source_maj'))
                n += 1
            url = j.get('next_rest_url')
        journal(f'{code} : {n} à venir')
    return sortie, notes


def ics_evenements(corps):
    """VEVENT d'un fichier iCal, lignes dépliées : liste de dict {CLE: (params, valeur)}."""
    lignes = re.sub(r'\r?\n[ \t]', '', corps).splitlines()
    evs, cur = [], None
    for l in lignes:
        if l == 'BEGIN:VEVENT':
            cur = {}
        elif l == 'END:VEVENT':
            if cur is not None:
                evs.append(cur)
            cur = None
        elif cur is not None and ':' in l:
            tete, val = l.split(':', 1)
            nom, *params = tete.split(';')
            cur[nom.upper()] = (';'.join(params), val)
    return evs


def ics_texte(v):
    return v.replace('\\n', ' ').replace('\\,', ',').replace('\\;', ';').replace('\\\\', '\\').strip()


def ics_date(pv):
    params, v = pv
    d = date_de(f'{v[0:4]}-{v[4:6]}-{v[6:8]}') if len(v) >= 8 else None
    h = f'{v[9:11]}:{v[11:13]}' if 'T' in v and 'VALUE=DATE' not in params else ''
    return d, h


def ical_seyne(web):
    code, base = 'ville-laseyne', 'https://www.la-seyne.fr'
    corps = web.get(base + '/evenements/?ical=1', garder=True)
    if corps is None:
        return [], {code: 'export iCal illisible'}
    sortie = []
    for ev in ics_evenements(corps):
        if 'DTSTART' not in ev:
            continue
        d1, h1 = ics_date(ev['DTSTART'])
        d2, h2 = ics_date(ev['DTEND']) if 'DTEND' in ev else (d1, '')
        if d2 and d1 and 'VALUE=DATE' in ev.get('DTEND', ('', ''))[0] and d2 > d1:
            d2 = d2 - dt.timedelta(1)  # fin exclusive d'une journée entière
        dd = periodes_vers_dates([(d1, d2, h1, h2)])
        titre = ics_texte(ev.get('SUMMARY', ('', ''))[1])
        if not dd or not titre:
            continue
        desc = texte(ics_texte(ev.get('DESCRIPTION', ('', ''))[1]))
        lieu = ics_texte(ev.get('LOCATION', ('', ''))[1])
        cats = [c.strip() for c in ics_texte(ev.get('CATEGORIES', ('', ''))[1]).split(',') if c.strip()]
        uid = re.sub(r'\W+', '', ev.get('UID', ('', titre))[1])[:40]
        e = {'id': f'var-{code}-{uid}', 'titre': texte(titre), **dd, 'lieu': lieu, 'ville': 'La Seyne-sur-Mer',
             'resume': couper(desc), 'lien': ev.get('URL', ('', base + '/agenda'))[1], 'prix': '',
             'gratuit': gratuite('', desc), 'producteur': 'Ville de La Seyne-sur-Mer',
             'source_maj': (lambda v: f'{v[0:4]}-{v[4:6]}-{v[6:8]}' if len(v) >= 8 else None)(ev.get('LAST-MODIFIED', ('', ''))[1]),
             'source_url': base + '/agenda'}
        g = ev.get('GEO', ('', ''))[1].split(';')
        if len(g) == 2:
            try:
                e['lat'], e['lon'] = float(g[0]), float(g[1])
            except ValueError:
                pass
        sortie.append(finir(e, code, cats, desc))
        lire_fiche(sortie[-1], e['lien'], maj=e.get('source_maj'))
    journal(f'{code} : {len(sortie)} à venir (iCal de la première page)')
    return sortie, {}


# ---------------------------------------------------------------- O03 : office Méditerranée Porte des Maures
def date_longue(s):
    m = re.search(r'(\d{1,2})\s+([a-zéû]+)\s+(\d{4})', sans_accents(s))
    if not m or m.group(2) not in MOIS:
        return None
    try:
        return dt.date(int(m.group(3)), MOIS[m.group(2)], int(m.group(1)))
    except ValueError:
        return None


def mpm(web, pages_max=12):
    """La Londe, Cuers, Pierrefeu, Collobrières. Liste paginée (?page=N, 20 fiches), Crawl-delay 10 s ; faits et lien."""
    base = 'https://www.mpmtourisme.com'
    sortie, page = [], 0
    while page < pages_max and not trop_long():
        h = web.get(f'{base}/agenda' + (f'?page={page}' if page else ''), garder=True)
        if h is None:
            break
        arts = re.findall(r'<article id="node-(\d+)" class="node node-fete-et-manifestation[^"]*"[^>]*about="([^"]+)"[^>]*>(.*?)</article>', h, re.S)
        for nid, chemin, a in arts:
            titre = html.unescape((re.search(r'property="dc:title" content="([^"]*)"', a) or [None, ''])[1]).strip()
            premiere = re.search(r'field-name-field-dates-d-ouverture.*?field-item even">\s*([^<]+?)\s*<', a, re.S)
            jours = [date_longue(premiere.group(1))] if premiere else []
            info = re.search(r"title='<div class=\"all-next-dates\">(.*?)</div>'", a, re.S)
            if info:
                jours += [date_longue(x) for x in re.findall(r'<div>([^<]+)</div>', info.group(1))]
            jours = [j for j in jours if j]
            dd = periodes_vers_dates([(j, j, '', '') for j in jours])
            if not dd or not titre:
                continue
            # Une suite de jours consécutifs (exposition, illuminations) est une période, pas des séances.
            js = sorted(set(jours))
            if len(js) > 1 and all((b - a).days == 1 for a, b in zip(js, js[1:])):
                dd = periodes_vers_dates([(js[0], js[-1], '', '')])
            ville = texte((re.search(r'field-name-field-commune.*?<span[^>]*>([^<]+)</span>', a, re.S) or [None, ''])[1])
            cat = texte((re.search(r'field-name-field-fete-et-manif-categories.*?field-item even">(.*?)</div>', a, re.S) or [None, ''])[1])
            court = texte((re.search(r'field-name-field-descriptif-court.*?field-item even">(.*?)</div>', a, re.S) or [None, ''])[1])
            e = {'id': f'var-mpm-{nid}', 'titre': titre, **dd, 'lieu': '', 'ville': ville, 'resume': '', 'lien': base + chemin,
                 'prix': '', 'gratuit': None, 'producteur': 'Office de tourisme Méditerranée Porte des Maures',
                 'source_url': base + '/agenda'}
            sortie.append(finir(e, 'ot-mpm', [cat] if cat else [], court))
            lire_fiche(sortie[-1], e['lien'], sans_texte=True)
        if f'page={page + 1}' not in h:
            break
        page += 1
    journal(f'ot-mpm : {len(sortie)} à venir ({page + 1} pages)')
    return sortie, {}


# ---------------------------------------------------------------- V08, V09 : flux RSS de villes
def rss_items(x):
    return re.findall(r'<item\b.*?</item>', x, re.S)


def balise(item, nom):
    m = re.search(rf'<{nom}[^>]*>(.*?)</{nom}>', item, re.S)
    if not m:
        return ''
    v = m.group(1).strip()
    v = re.sub(r'^<!\[CDATA\[(.*)\]\]>$', r'\1', v, flags=re.S)
    return v


def date_fr(s):
    m = re.search(r'(\d{1,2})[/-](\d{1,2})[/-](\d{4})', s)
    if not m:
        return None
    try:
        return dt.date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    except ValueError:
        return None


def rss_villes(web):
    sortie, notes = [], {}
    # La Garde : « Du 16/10/2026 au 16/12/2026 · lieu · La Garde – Var » ou « Le 12/12/2026 à 20h00 · ... »
    x = web.get('https://www.ville-lagarde.fr/agenda/rss', garder=True)
    n = 0
    for it in rss_items(x or ''):
        titre = texte(balise(it, 'title'))
        desc_brut = texte(balise(it, 'description'))
        tete = desc_brut.split(' — ')[0]
        dates = re.findall(r'\d{1,2}/\d{1,2}/\d{4}', tete)
        d1 = date_fr(dates[0]) if dates else None
        d2 = date_fr(dates[1]) if len(dates) > 1 else None
        h = hhmm((re.search(r'à (\d{1,2}h\d{0,2})', tete) or [None, ''])[1])
        dd = periodes_vers_dates([(d1, d2, h, '')])
        if not dd or not titre:
            continue
        morceaux = [m.strip() for m in tete.split('·')]
        lieu = morceaux[1] if len(morceaux) > 2 else ''
        corps = texte(balise(it, 'content:encoded'))
        corps = corps.split('\n', 1)[1] if '\n' in corps else ''
        lien = texte(balise(it, 'link'))
        num = re.search(r'/(\d+)$', lien)
        e = {'id': 'var-ville-lagarde-' + (num.group(1) if num else re.sub(r'\W+', '', lien)[-20:]), 'titre': titre, **dd,
             'lieu': lieu, 'ville': 'La Garde', 'resume': couper(corps), 'lien': lien, 'prix': '',
             'gratuit': gratuite('', corps), 'producteur': 'Ville de La Garde', 'source_url': 'https://www.ville-lagarde.fr/agenda'}
        geo = re.search(r'<georss:point>\s*([\d.-]+)\s+([\d.-]+)', it)
        if geo:
            e['lat'], e['lon'] = float(geo.group(1)), float(geo.group(2))
        sortie.append(finir(e, 'ville-lagarde', [], corps))
        lire_fiche(sortie[-1], lien)
        n += 1
    journal(f'ville-lagarde : {n} à venir' + ('' if x else ' (flux illisible)'))
    # Carqueiranne : ev:startdate et ev:enddate (heure locale écrite avec un « Z » à tort), catégorie
    x = web.get('https://www.carqueiranne.fr/agenda-133/flux-rss.xml', garder=True)
    n = 0
    for it in rss_items(x or ''):
        titre = texte(balise(it, 'title'))
        s, f = balise(it, 'ev:startdate'), balise(it, 'ev:enddate')
        d1, d2 = date_de(s), date_de(f)
        h = hhmm(s[11:16]) if len(s) > 15 and s[11:16] != '00:00' else ''
        if d2 and d1 and d2 > d1 and f[11:16] == '00:00' and (d2 - d1).days == 1:
            d2 = d1  # fin à minuit le lendemain : un seul jour
        dd = periodes_vers_dates([(d1, d2, h, '')])
        if not dd or not titre:
            continue
        cat = texte(balise(it, 'category'))
        corps = texte(balise(it, 'description'))
        corps = re.sub(r'^\s*Date\s*:.*?\n|Cat[ée]gorie\s*:.*?\n', '', corps)
        lien = html.unescape(texte(balise(it, 'link')))
        num = re.search(r'news%5D=(\d+)|news\]=(\d+)', lien)
        e = {'id': 'var-ville-carqueiranne-' + ((num.group(1) or num.group(2)) if num else re.sub(r'\W+', '', titre)[:30]),
             'titre': titre, **dd, 'lieu': '', 'ville': 'Carqueiranne', 'resume': couper(corps), 'lien': lien,
             'prix': '', 'gratuit': gratuite('', corps), 'producteur': 'Ville de Carqueiranne',
             'source_url': 'https://www.carqueiranne.fr/agenda-133.html'}
        sortie.append(finir(e, 'ville-carqueiranne', [cat] if cat else [], corps))
        lire_fiche(sortie[-1], lien)
        n += 1
    journal(f'ville-carqueiranne : {n} à venir' + ('' if x else ' (flux illisible)'))
    return sortie, notes


# ---------------------------------------------------------------- regroupement des dates d'un même événement
def regrouper(evs):
    """Un même titre dans la même ville et la même source, à plusieurs dates (séances publiées une par une) : une fiche."""
    groupes, ordre = {}, []
    for e in evs:
        k = (e['source'], re.sub(r'[^a-z0-9]+', '', sans_accents(e['titre'])), re.sub(r'[^a-z]+', '', sans_accents(e.get('ville', ''))))
        if k not in groupes:
            groupes[k] = []
            ordre.append(k)
        groupes[k].append(e)
    sortie = []
    for k in ordre:
        g = groupes[k]
        if len(g) == 1:
            sortie.append(g[0])
            continue
        g.sort(key=lambda e: e['date'])
        e = dict(g[0])
        per = []
        for x in g:
            per += x.get('_periodes') or [(x['date'], x.get('date_fin') or x['date'])]
        dd = periodes_vers_dates([(date_de(a), date_de(b), e.get('heure', ''), '') for a, b in per])
        e.update(dd)
        hs = {x.get('heure', '') for x in g}
        e['heure'] = g[0].get('heure', '') if len(hs) == 1 else ''
        e['moment'] = moment(e['heure']) if len(hs) == 1 else ('soir' if all(moment(h) == 'soir' for h in hs) else 'journee' if all(moment(h) == 'journee' for h in hs) else '')
        e['week_end'] = week_end(e)
        sortie.append(e)
    return sortie


FICHES = None  # var_fiches.Fiches, posé par main() ; None : aucune fiche lue (--fiches 0)


def lire_fiche(e, url, sans_texte=False, maj=None):
    """Inscrit la fiche de la sortie e à lire (ou à reprendre du cache) ; ses faits complètent les champs vides."""
    if sans_texte:
        e['_ferme'] = True
    if FICHES is None or not url:
        return

    def rappel(faits, e=e):
        if not faits:
            return
        avant = e.get('heure')
        var_fiches.appliquer(e, faits, sans_texte=sans_texte)
        if e.get('heure') != avant:
            e['moment'] = moment(e.get('heure'))
        e['_fiche'] = True
        if faits.get('description'):
            e['_texte_fiche'] = faits['description']
    FICHES.demander(url, rappel, maj)


TEXTE_PAGE_MAX = 3000


def poser_phrase(e):
    """Phrase de présentation d'une sortie (10/12/2026, choix de Nathan : une phrase par sortie) :
    - source dont le texte peut être montré (DATAtourisme, villes, salles, RSS, OpenAgenda) : la première phrase vraiment
      informative du texte de l'organisateur (var_fiches.phrase_source), origine « source » ;
    - sinon (pas de phrase informative, ou office sous licence fermée : faits et lien) : `texte_page` garde le titre et le
      texte de la page pour qu'un modèle rédige une phrase factuelle contrôlée (collecte/var-phrases.ts), origine « modele » ;
    - Le Lavandou et Bormes (robots d'IA refusés) : rien, ni phrase ni texte pour un modèle."""
    e['phrase'], e['phrase_origine'] = '', ''
    if e.get('source') in SANS_IA:
        return e
    textes = [t for t in (e.get('_texte_source'), e.get('_texte_fiche'), e.get('resume')) if t]
    if not e.get('_ferme'):
        for t in textes:
            p = var_fiches.phrase_source(texte(t) if '<' in t else t, e.get('titre', ''))
            if p:
                e['phrase'], e['phrase_origine'] = p, 'source'
                return e
    # Pour le modèle : le texte le plus long (la fiche, en général), sans balises.
    t = max(textes, key=len) if textes else ''
    corps = re.sub(r'[ \t]+', ' ', texte(t) if '<' in t else t).strip()
    if len(corps) >= 80 and len(var_fiches.residu(corps)) >= 8:
        # Le genre (posé par les règles, classer()) et les catégories de la source font partie de ce que le modèle peut dire.
        genre = '; '.join(x for x in [TYPE_NOMS.get(e.get('type', ''), ''), ', '.join(e.get('themes') or [])] if x)
        e['texte_page'] = '\n'.join(x for x in [e.get('titre', ''), f'Genre : {genre}' if genre else '', corps] if x)[:TEXTE_PAGE_MAX]
    return e


TYPE_NOMS = {'concert': 'concert', 'spectacle': 'spectacle', 'exposition': 'exposition', 'conference': 'conférence', 'visite': 'visite',
             'marche': 'marché', 'fete': 'fête', 'festival': 'festival', 'sport': 'sport', 'nature': 'sortie nature', 'atelier': 'atelier',
             'projection': 'projection', 'rencontre': 'rencontre'}


def trop_long():
    return MINUTES and (time.time() - DEBUT) > MINUTES * 60


MINUTES = 0


def main():
    global MINUTES
    a = sys.argv[1:]
    if not a:
        print(__doc__)
        sys.exit(1)
    sortie_f = a[0]

    def opt(nom, defaut=None):
        return a[a.index(nom) + 1] if nom in a else defaut
    global FICHES
    sources = (opt('--sources', 'dt,pm,tec,rss,rep,mpm,pro,cult') or '').split(',')
    MINUTES = float(opt('--minutes', '0'))
    web = Web(opt('--cache'))
    if opt('--fiches', '') != '0':
        FICHES = var_fiches.Fiches(web, opt('--cache-fiches'), AUJ)
    tout, notes = [], {}
    dt_evs = []
    if 'dt' in sources:
        dt_evs, n = datatourisme(web, os.environ.get('DATATOURISME_API_KEY', '').strip())
        notes.update(n)
    # Ordre d'import : villes et salles, puis office, puis DATAtourisme (la fiche la plus précise passe la première ;
    # les suivantes complètent ses champs vides, var-importer.mjs).
    if 'tec' in sources:
        x, n = ical_seyne(web)
        tout += x
        notes.update(n)
        x, n = events_calendar(web)
        tout += x
        notes.update(n)
    if 'rss' in sources:
        x, n = rss_villes(web)
        tout += x
        notes.update(n)
    if 'mpm' in sources:
        x, n = mpm(web)
        tout += x
        notes.update(n)
    # Mer et sport (14/12/2026, collecte/var_mer_sport/) : lancée aussi sans --sources (ordre par défaut inchangé)
    if 'mer' in sources or '--sources' not in a:
        import var_mer_sport
        x, n = var_mer_sport.collecter(web, journal, sys.modules[__name__])
        tout += x
        notes.update(n)
    if 'pm' in sources:
        x, n = provencemed(web)
        tout += x
        notes.update(n)
    if 'rep' in sources:  # sources du repérage par goûts du 14/12/2026 (collecte/var_reperage/__init__.py) ;
        # après les offices : une sortie de Vins de Provence que l'office publie aussi garde la fiche de l'office (même
        # identifiant Apidae), qui complète ses champs vides
        import var_reperage
        x, n = var_reperage.collecter(web, journal, sys.modules[__name__])
        tout += x
        notes.update(n)
    if 'cult' in sources:  # cinéma, scènes, centres d'art (15/12/2026, collecte/culture/__init__.py, collecter_var) ; après
        # les offices et les villes : un spectacle déjà publié par l'office garde la fiche de l'office, qui reçoit l'œuvre
        import culture
        cache_c = os.path.join(os.path.dirname(os.path.abspath(opt('--cache'))), 'culture.json') if opt('--cache') else None
        x, n = culture.collecter_var(journal, sys.modules[__name__], cache_c, float(opt('--minutes-culture', '20')))
        tout += x
        notes.update(n)
    if 'pro' in sources:  # événements professionnels, un seul point d'entrée (collecte/var_pro/__init__.py)
        import var_pro
        x, n = var_pro.collecter(web, journal, float(opt('--minutes-pro', '10')), var_pro.chemin_cache_geo(opt('--cache')))
        tout += x
        notes.update(n)
    # Fiches des sorties (var_fiches.py) : jusqu'à une minute avant l'échéance de --minutes (aucune échéance sans).
    if FICHES is not None:
        echeance = DEBUT + MINUTES * 60 - 60 if MINUTES else float('inf')
        t0 = time.time()
        st = FICHES.lire_tout(echeance)
        FICHES.sauver()
        journal(f"fiches : {st['cache']} reprises du cache (lues il y a moins de 7 jours), {st['lues']} lues, {st['inchangees']} inchangées "
                f"(304), {st['echecs']} illisibles, {st['restantes']} remises au passage suivant ; {round(time.time() - t0)} s")
        notes['fiches'] = st
    # Une fiche DATAtourisme sans page publique prend celle de l'office qui la publie aussi (même identifiant Apidae) ;
    # sans l'une ni l'autre, elle n'a aucun lien à donner : écartée et comptée.
    liens_pm = {e['cle_externe']: e['lien'] for e in tout if e['source'] == 'provencemed' and e.get('cle_externe')}
    sans_lien = 0
    for e in dt_evs:
        if e.get('_sans_lien') and liens_pm.get(e.get('cle_externe')):
            e['lien'] = liens_pm[e['cle_externe']]
            e.pop('_sans_lien')
    tout += dt_evs
    exclus = [e for e in tout if e.get('_exclu')]
    sans_lien = sum(1 for e in tout if e.get('_sans_lien') and not e.get('_exclu'))
    tout = [e for e in tout if not e.get('_exclu') and not e.get('_sans_lien')]
    for e in tout:
        poser_phrase(e)
    journal(f"phrases : {sum(1 for e in tout if e['phrase'])} tirées du texte de la source, "
            f"{sum(1 for e in tout if e.get('texte_page'))} à rédiger par un modèle (collecte/var-phrases.ts), "
            f"{sum(1 for e in tout if not e['phrase'] and not e.get('texte_page'))} sans texte utilisable")
    journal(f'écartés : {len(exclus)} démarches ou services (pas des sorties), {sans_lien} sans aucun lien public')
    notes['ecartes'] = {'pas_une_sortie': [e['titre'] for e in exclus], 'sans_lien': sans_lien}
    tout = regrouper(tout)
    for e in tout:
        for k in [k for k in e if k.startswith('_')]:
            del e[k]
    json.dump({'evenements': tout, 'notes': notes, 'bloques': web.bloques, 'requetes': web.requetes},
              open(sortie_f, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    web.sauver()
    journal(f'{len(tout)} sorties écrites dans {sortie_f} ({web.requetes} requêtes, {len(web.bloques)} pages refusées)')


if __name__ == '__main__':
    main()

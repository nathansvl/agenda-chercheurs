"""Lecture polie des sources structurées, sans IA (Sciencesconf, theses.fr, Echosciences).
- User-Agent générique, aucune adresse personnelle ;
- au plus une requête par seconde et par site (ou le Crawl-delay du robots.txt s'il est plus long) ;
- robots.txt lu et respecté avant chaque adresse ;
- requêtes conditionnelles (ETag, Last-Modified) : une page qui n'a pas changé n'est pas re-téléchargée.
  Le cache est un petit fichier JSON (gardé d'un passage à l'autre par la tâche GitHub).
"""
import http.cookiejar, json, os, re, time, urllib.parse, urllib.request, urllib.robotparser, urllib.error

UA = 'aux-aguets-collecte/1.0 (https://auxaguets.org)'
# robots.txt lu selon la RFC 9309 (jokers « * » et « $ ») depuis le 21/12/2026 : voir robots_rfc.Analyseur.
from robots_rfc import Analyseur as LecteurRobots   # noqa: E402


class TropDeRequetes(Exception):
    """Le site répond 429 : on s'arrête pour ce passage, sans insister."""


class Poli:
    def __init__(self, cache=None, delai=1.0, ua=None):
        self.delai = delai
        # 22/12/2026 (lot couverture) : nom annoncé au choix du collecteur (« AuxAguetsBot/1.0 (+https://auxaguets.org) »).
        self.ua = ua or UA
        self.dernier = {}      # site -> instant de la dernière requête
        self.robots = {}       # site -> RobotFileParser
        self.fichier = cache
        self.cache = {}
        if cache and os.path.exists(cache):
            try: self.cache = json.load(open(cache, encoding='utf-8'))
            except Exception: self.cache = {}
        self.requetes = 0
        self.inchangees = 0
        # Témoin de session accepté (certains sites redirigent vers eux-mêmes pour en poser un), jamais conservé.
        self.ouvreur = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def _attendre(self, site):
        pause = max(self.delai, self.robots[site].crawl_delay(self.ua) or 0) if site in self.robots and self.robots[site] else self.delai
        reste = self.dernier.get(site, 0) + pause - time.time()
        if reste > 0: time.sleep(reste)
        self.dernier[site] = time.time()

    def _robots(self, site):
        if site not in self.robots:
            rp = LecteurRobots()
            try:
                self._attendre(site)
                req = urllib.request.Request(site + '/robots.txt', headers={'User-Agent': self.ua})
                with self.ouvreur.open(req, timeout=30) as r:
                    rp.parse(r.read().decode('utf-8', 'replace').splitlines())
            except urllib.error.HTTPError as e:
                rp.parse([] if e.code in (404, 410) else ['User-agent: *', 'Disallow: /'])
            except Exception:
                rp.parse(['User-agent: *', 'Disallow: /'])   # robots illisible : on s'abstient
            self.robots[site] = rp
        return self.robots[site]

    def autorise(self, url):
        p = urllib.parse.urlsplit(url)
        return self._robots(f'{p.scheme}://{p.netloc}').can_fetch(self.ua, url)

    def lire(self, url, conditionnel=True):
        """Renvoie (texte, change). texte vaut None si la page est interdite ou n'a pas changé (304)."""
        p = urllib.parse.urlsplit(url)
        site = f'{p.scheme}://{p.netloc}'
        if not self.autorise(url):
            print('interdit par robots.txt :', url)
            return None, False
        entetes = {'User-Agent': self.ua, 'Accept-Language': 'fr'}
        connu = self.cache.get(url, {}) if conditionnel else {}
        if connu.get('etag'): entetes['If-None-Match'] = connu['etag']
        if connu.get('last_modified'): entetes['If-Modified-Since'] = connu['last_modified']
        self._attendre(site)
        self.requetes += 1
        try:
            with self.ouvreur.open(urllib.request.Request(url, headers=entetes), timeout=60) as r:
                corps = r.read()
                jeu = r.headers.get_content_charset() or 'utf-8'
                if conditionnel and (r.headers.get('ETag') or r.headers.get('Last-Modified')):
                    self.cache[url] = {'etag': r.headers.get('ETag', ''), 'last_modified': r.headers.get('Last-Modified', '')}
                return corps.decode(jeu, 'replace'), True
        except urllib.error.HTTPError as e:
            if e.code == 304:
                self.inchangees += 1
                return None, False
            if e.code in (429, 503):
                raise TropDeRequetes(f'{e.code} sur {url}')
            raise

    def lire_json(self, url, conditionnel=True):
        texte, change = self.lire(url, conditionnel)
        return (json.loads(texte) if texte else None), change

    def garder(self):
        if self.fichier:
            os.makedirs(os.path.dirname(self.fichier) or '.', exist_ok=True)
            json.dump(self.cache, open(self.fichier, 'w', encoding='utf-8'), ensure_ascii=False)


MOIS = {'janv': 1, 'jan': 1, 'févr': 2, 'fév': 2, 'fevr': 2, 'mars': 3, 'mar': 3, 'avr': 4, 'mai': 5, 'juin': 6, 'juil': 7,
        'août': 8, 'aout': 8, 'sept': 9, 'sep': 9, 'oct': 10, 'nov': 11, 'déc': 12, 'dec': 12}

PAYS = {'France': 'FR', 'Belgique': 'BE', 'Suisse': 'CH', 'Allemagne': 'DE', 'Italie': 'IT', 'Espagne': 'ES', 'Royaume-Uni': 'GB',
        'Luxembourg': 'LU', 'Pays-Bas': 'NL', 'Portugal': 'PT', 'Canada': 'CA', 'États-Unis': 'US', 'Etats-Unis': 'US', 'Autriche': 'AT',
        'Irlande': 'IE', 'Pologne': 'PL', 'Grèce': 'GR', 'Maroc': 'MA', 'Tunisie': 'TN', 'Algérie': 'DZ', 'Sénégal': 'SN', 'Brésil': 'BR',
        'Mexique': 'MX', 'Argentine': 'AR', 'Inde': 'IN', 'Vietnam': 'VN', 'Viêt Nam': 'VN', 'Burkina Faso': 'BF', 'Japon': 'JP',
        'Cameroun': 'CM', 'Hongrie': 'HU', 'Turquie': 'TR', 'Chili': 'CL', 'Chine': 'CN', 'Côte d’Ivoire': 'CI', "Côte d'Ivoire": 'CI',
        'Liban': 'LB', 'Roumanie': 'RO', 'Norvège': 'NO', 'Suède': 'SE', 'Danemark': 'DK', 'Finlande': 'FI', 'République tchèque': 'CZ',
        'Tchéquie': 'CZ', 'Croatie': 'HR', 'Slovénie': 'SI', 'Bénin': 'BJ', 'Togo': 'TG', 'Mali': 'ML', 'Niger': 'NE', 'Gabon': 'GA',
        'Madagascar': 'MG', 'Égypte': 'EG', 'Colombie': 'CO', 'Pérou': 'PE', 'Québec': 'CA', 'Australie': 'AU', 'Israël': 'IL',
        'Corée du Sud': 'KR', 'Taïwan': 'TW', 'Indonésie': 'ID', 'Thaïlande': 'TH', 'Nouvelle-Calédonie': 'NC', 'Réunion': 'FR',
        'Martinique': 'FR', 'Guadeloupe': 'FR', 'Guyane': 'FR', 'Polynésie française': 'PF', 'Monaco': 'MC', 'Islande': 'IS'}


def nettoyer(texte):
    import html
    t = re.sub(r'<script.*?</script>|<style.*?</style>', ' ', texte, flags=re.S)
    t = re.sub(r'<br\s*/?>|</p>|</li>|</h\d>', '\n', t)
    t = html.unescape(re.sub(r'<[^>]+>', ' ', t))
    return re.sub(r'[ \t\xa0]+', ' ', re.sub(r'\n\s*\n+', '\n', t)).strip()


def dans_un_an(iso, aujourdhui):
    """Vrai si la date est entre aujourd'hui et un an plus tard."""
    a = time.strptime(aujourdhui, '%Y-%m-%d')
    limite = f'{a.tm_year + 1}-{aujourdhui[5:]}'
    return aujourdhui <= iso <= limite


def deux_phrases(texte, maxi=400):
    """Les deux premières phrases du texte de la source, recopiées telles quelles (comme le résumé Calenda)."""
    t = re.sub(r'\s+', ' ', texte or '').strip()
    phrases = re.split(r'(?<=[.!?])\s', t)
    r = ' '.join(phrases[:2])
    return r if len(r) <= maxi else r[:maxi].rsplit(' ', 1)[0] + '…'

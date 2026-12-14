"""Collecte culture (cinéma, théâtre, expositions), outils communs (15/12/2026, repérage C01 à C56 de
cadrage/culture-reperage, décision « tout ajouter »).

Règles, pour toutes les sources de ce dossier :
- le robot s'annonce « AuxAguetsBot/1.0 (+https://auxaguets.org) », lit le robots.txt de chaque site (RFC 9309,
  collecte/robots_rfc.py) avant chaque adresse, respecte son Crawl-delay (une seconde au moins entre deux pages d'un même
  site), s'arrête net sur un site au premier 429 et ne contourne aucune protection ;
- faits seulement : titre, dates, lieu, lien (et les intervenants d'une rencontre quand la page les nomme) ;
- le synopsis ne sert qu'au tri : rangé dans texte_source (jamais affiché, jamais dans l'instantané public), et seulement si
  le site n'interdit pas les robots d'IA (robots.txt qui bannit ClaudeBot, anthropic-ai, GPTBot ou CCBot, ou signal
  « ai-input=no ») : sinon rien n'est gardé, le juge ne voit que le titre et les faits ;
- un film = un événement par film et par salle, ses jours de séance dans « seances » ; un ciné-débat = un événement à part,
  à date unique ; une exposition = un événement avec début et fin ; un spectacle = un événement par production et par lieu ;
- « oeuvre » relie les événements d'une même œuvre (même film dans plusieurs salles) : un seul jugement par œuvre
  (collecte/juger.ts, collecte/var-juger.ts).
"""
import datetime as dt
import html
import json
import os
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(ICI))
import robots_rfc  # noqa: E402

UA = 'AuxAguetsBot/1.0 (+https://auxaguets.org)'
JETON = 'auxaguetsbot'
AUJ = dt.date.today()
ROBOTS_IA = ('claudebot', 'anthropic-ai', 'claude-web', 'gptbot', 'ccbot')


def journal(*a):
    print(*a, file=sys.stderr, flush=True)


class Web:
    """Lecture polie : robots.txt (RFC 9309) avant chaque adresse, délai par site, arrêt au premier 429, cache ETag."""

    def __init__(self, cache_fichier=None, budget_s=0):
        self.robots, self.dernier, self.arretes = {}, {}, set()
        self.bloques, self.requetes = [], 0
        self.cache_fichier, self.cache = cache_fichier, {}
        self.debut, self.budget_s = time.time(), budget_s
        if cache_fichier and os.path.exists(cache_fichier):
            try:
                self.cache = json.load(open(cache_fichier, encoding='utf-8'))
            except Exception:
                self.cache = {}

    def sauver(self):
        if self.cache_fichier:
            os.makedirs(os.path.dirname(os.path.abspath(self.cache_fichier)), exist_ok=True)
            # Seules les pages de moins de 30 jours restent en cache.
            limite = time.time() - 30 * 86400
            self.cache = {k: v for k, v in self.cache.items() if v.get('t', 0) > limite}
            json.dump(self.cache, open(self.cache_fichier, 'w', encoding='utf-8'), ensure_ascii=False)

    def epuise(self):
        return self.budget_s and time.time() - self.debut > self.budget_s

    @staticmethod
    def origine(url):
        p = urllib.parse.urlsplit(url)
        return f'{p.scheme}://{p.netloc}'

    def regles(self, url):
        o = self.origine(url)
        if o not in self.robots:
            self.robots[o] = robots_rfc.charger(o, UA, JETON)
            self.requetes += 1
        return self.robots[o]

    def ia_permise(self, url):
        """Faux si le robots.txt du site bannit un robot d'IA (ClaudeBot, anthropic-ai, GPTBot, CCBot) ou pose
        « ai-input=no » : le texte de ce site ne part alors jamais chez un modèle."""
        t = (self.regles(url).texte or '').lower()
        if re.search(r'ai-input\s*=\s*no', t):
            return False
        agent = None
        for l in t.splitlines():
            l = l.split('#', 1)[0].strip()
            m = re.match(r'user-agent\s*:\s*(\S+)', l)
            if m:
                agent = m.group(1)
                continue
            if agent and any(r in agent for r in ROBOTS_IA) and re.match(r'disallow\s*:\s*/\s*$', l):
                return False
        return True

    def get(self, url, entetes=None, garder=True, delai_min=1.0, binaire=False):
        """Texte (ou octets) de la page, ou None si elle est interdite, introuvable ou en panne."""
        o = self.origine(url)
        if o in self.arretes:
            return None
        r = self.regles(url)
        if r.tout_interdit or not r.permis(url):
            self.bloques.append((url, 'robots.txt'))
            journal(f'  interdit par robots.txt : {url}')
            return None
        attente = self.dernier.get(o, 0) + max(delai_min, r.delai or 0) - time.time()
        if attente > 0:
            time.sleep(attente)
        h = {'User-Agent': UA, 'Accept-Language': 'fr'}
        h.update(entetes or {})
        c = self.cache.get(url) if garder and not binaire else None
        if c:
            if c.get('etag'):
                h['If-None-Match'] = c['etag']
            if c.get('lm'):
                h['If-Modified-Since'] = c['lm']
        self.dernier[o] = time.time()
        self.requetes += 1
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=40) as rep:
                brut = rep.read()
                if binaire:
                    return brut
                corps = brut.decode(rep.headers.get_content_charset() or 'utf-8', 'replace')
                if garder:
                    self.cache[url] = {'etag': rep.headers.get('ETag'), 'lm': rep.headers.get('Last-Modified'),
                                       'corps': corps, 't': time.time()}
                return corps
        except urllib.error.HTTPError as e:
            if e.code == 304 and c:
                c['t'] = time.time()
                return c['corps']
            if e.code == 429:
                self.arretes.add(o)
                journal(f'  429 : arrêt sur {o} pour ce passage')
            elif e.code not in (404, 410):
                journal(f'  HTTP {e.code} : {url}')
            return None
        except Exception as e:
            journal(f'  illisible ({type(e).__name__}) : {url}')
            return None

    def json(self, url, **k):
        t = self.get(url, entetes={'Accept': 'application/json'}, **k)
        try:
            return json.loads(t) if t else None
        except ValueError:
            return None


# ---------------------------------------------------------------- texte et dates
MOIS = {m: i + 1 for i, m in enumerate(['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre',
                                        'octobre', 'novembre', 'decembre'])}
MOIS.update({'janv': 1, 'fev': 2, 'fevr': 2, 'avr': 4, 'juil': 7, 'sept': 9, 'oct': 10, 'nov': 11, 'dec': 12})


def sans_accents(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s or '') if unicodedata.category(c) != 'Mn').lower()


def texte(h):
    if not h:
        return ''
    h = re.sub(r'(?is)<(script|style|noscript)[^>]*>.*?</\1>', ' ', h)
    h = re.sub(r'(?i)<br\s*/?>|</p>|</li>|</h\d>|</tr>|</div>', '\n', h)
    h = re.sub(r'<[^>]+>', ' ', h)
    h = html.unescape(h).replace('\xa0', ' ').replace(' ', ' ')
    return re.sub(r'[ \t\r\f\v]+', ' ', re.sub(r'\n\s*\n+', '\n', h)).strip()


def ligne(h):
    return re.sub(r'\s+', ' ', texte(h)).strip()


def slug(t, n=70):
    t = re.sub(r'[^a-z0-9]+', '-', sans_accents(t).replace('œ', 'oe')).strip('-')
    return t[:n].strip('-') or 'x'


def hhmm(s):
    m = re.search(r'\b(\d{1,2})\s*(?:h|:)\s*(\d{2})?', str(s or ''))
    if not m:
        return ''
    h, mi = int(m.group(1)), int(m.group(2) or 0)
    return f'{h:02d}:{mi:02d}' if 0 <= h < 24 and 0 <= mi < 60 else ''


def iso(d):
    return d.isoformat() if d else None


def date_iso(s):
    try:
        return dt.date.fromisoformat(str(s)[:10])
    except Exception:
        return None


def annee_proche(j, mo, ref=None):
    """Année d'un « 10 décembre » sans année : la plus proche qui ne le place pas plus de 60 jours avant ref."""
    ref = ref or AUJ
    for an in (ref.year - 1, ref.year, ref.year + 1):
        try:
            d = dt.date(an, mo, j)
        except ValueError:
            continue
        if d >= ref - dt.timedelta(60):
            return d
    return None


_RX_DATE = re.compile(r'\b(\d{1,2})(?:er)?\s+(' + '|'.join(sorted(MOIS, key=len, reverse=True)) + r')\.?(?:\s+(\d{4}))?\b')


def dates_fr(s, ref=None):
    """Toutes les dates « 12 décembre 2026 » ou « 12 déc. » d'un texte, dans l'ordre (sans année : la plus proche)."""
    out = []
    for m in _RX_DATE.finditer(sans_accents(s or '').replace('1er', '1')):
        j, mo = int(m.group(1)), MOIS[m.group(2)]
        try:
            d = dt.date(int(m.group(3)), mo, j) if m.group(3) else annee_proche(j, mo, ref)
        except ValueError:
            d = None
        if d:
            out.append(d)
    return out


def periode_fr(s, ref=None):
    """(début, fin) d'une exposition : « du 12 septembre 2026 au 3 janvier 2027 », « jusqu'au 3 janvier », « 12/09/2026 - 03/01/2027 »."""
    t = sans_accents(s or '')
    num = re.findall(r'(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})', t)
    if len(num) >= 2:
        try:
            ds = [dt.date(int(a) + (2000 if len(a) == 2 else 0), int(b), int(j)) for j, b, a in num[:2]]
            return ds[0], ds[1]
        except ValueError:
            pass
    ds = dates_fr(t, ref)
    if not ds:
        return None, None
    if re.search(r"jusqu", t) and len(ds) == 1:
        return None, ds[0]
    if len(ds) >= 2:
        a, b = ds[0], ds[1]
        # « du 12 septembre au 3 janvier 2027 » : année du début déduite de la fin
        m = _RX_DATE.search(sans_accents(s).replace('1er', '1'))
        if m and not m.group(3) and a > b:
            try:
                a = a.replace(year=b.year - 1) if a.replace(year=b.year) > b else a.replace(year=b.year)
            except ValueError:
                pass
        return a, b
    return ds[0], ds[0]


# ---------------------------------------------------------------- fabrication des événements
def cle_oeuvre(genre, titre, precision=''):
    """film:<titre> pour un film (partagé entre les salles et les sources) ; expo et scène : propres au lieu."""
    t = re.sub(r'\s*[\(\[][^)\]]*(vf|vost|vo|3d|version|avant-premi|ciné|cine)[^)\]]*[\)\]]', '', titre or '', flags=re.I)
    return f'{genre}:{slug(t, 90)}' + (f':{precision}' if precision else '')


def _base(code, ident, titre, typ, lien, *, lieu, ville, lat, lon, pays, source_url, synopsis, ia, oeuvre, intervenants='',
          heure='', fin=''):
    titre = re.sub(r'\s+', ' ', html.unescape(titre or '')).strip()
    if not titre or not lien:
        return None
    e = {'id': f'cult-{code.lower()}-{slug(ident, 80)}', 'titre': titre, 'type': typ, 'lien': lien, 'lieu': lieu or '',
         'ville': ville or '', 'pays': pays or 'FR', 'source': f'culture-{code.lower()}', 'source_url': source_url or lien,
         'verifie_le': AUJ.isoformat(), 'resume': '', 'intervenants': intervenants or '', 'oeuvre': oeuvre,
         'heure': heure or '', 'fin': fin or ''}
    if lat is not None and lon is not None:
        e['lat'], e['lon'] = lat, lon
    syn = re.sub(r'\s+', ' ', synopsis or '').strip()
    if ia and syn:
        e['texte_source'] = syn[:2000]
    return e


def film(code, titre, seances, lien, *, lieu, ville, lat=None, lon=None, pays='FR', source_url='', synopsis='', ia=True,
         ident=None):
    """Un film dans une salle : la prochaine séance en date, la dernière connue en fin, tous les jours dans « seances »."""
    jours = sorted({d for d in seances if d and d >= AUJ})
    if not jours:
        return None
    e = _base(code, ident or titre, titre, 'projection', lien, lieu=lieu, ville=ville, lat=lat, lon=lon, pays=pays,
              source_url=source_url, synopsis=synopsis, ia=ia, oeuvre=cle_oeuvre('film', titre))
    if not e:
        return None
    e['date'] = jours[0].isoformat()
    if len(jours) > 1:
        e['seances'] = [d.isoformat() for d in jours[:120]]
    return e


def debat(code, titre, jour, lien, *, lieu, ville, heure='', lat=None, lon=None, pays='FR', source_url='', synopsis='',
          ia=True, intervenants='', ident=None, film_titre=''):
    """Ciné-débat, ciné-rencontre, avant-première avec équipe : un événement à part, à date unique, jugé seul."""
    if not jour or jour < AUJ:
        return None
    e = _base(code, ident or f'{titre}-{jour}', titre, 'projection', lien, lieu=lieu, ville=ville, lat=lat, lon=lon,
              pays=pays, source_url=source_url, synopsis=synopsis, ia=ia, intervenants=intervenants, heure=heure,
              oeuvre=f'debat:{code.lower()}:{slug(ident or titre, 60)}:{jour.isoformat()}')
    if e:
        e['date'] = jour.isoformat()
        if film_titre:
            e['film'] = film_titre
    return e


def expo(code, titre, debut, fin, lien, *, lieu, ville, lat=None, lon=None, pays='FR', source_url='', synopsis='', ia=True,
         ident=None):
    """Exposition : un événement de début à fin (début inconnu : aujourd'hui)."""
    if not fin or fin < AUJ:
        return None
    debut = debut or AUJ
    e = _base(code, ident or titre, titre, 'exposition', lien, lieu=lieu, ville=ville, lat=lat, lon=lon, pays=pays,
              source_url=source_url, synopsis=synopsis, ia=ia, oeuvre=cle_oeuvre('expo', titre, code.lower()))
    if e:
        e['date'] = debut.isoformat()
        if fin > debut:
            e['date_fin'] = fin.isoformat()
    return e


def spectacle(code, titre, dates, lien, *, lieu, ville, heure='', lat=None, lon=None, pays='FR', source_url='',
              synopsis='', ia=True, ident=None, intervenants=''):
    """Spectacle : un événement par production et par lieu, ses dates dans « seances »."""
    jours = sorted({d for d in dates if d and d >= AUJ})
    if not jours:
        return None
    e = _base(code, ident or titre, titre, 'spectacle', lien, lieu=lieu, ville=ville, lat=lat, lon=lon, pays=pays,
              source_url=source_url, synopsis=synopsis, ia=ia, oeuvre=cle_oeuvre('scene', titre), heure=heure,
              intervenants=intervenants)
    if not e:
        return None
    e['date'] = jours[0].isoformat()
    if len(jours) > 1:
        e['seances'] = [d.isoformat() for d in jours[:120]]
    return e


def rencontre(code, titre, jour, lien, *, lieu, ville, typ='conference', heure='', fin='', lat=None, lon=None, pays='FR',
              source_url='', synopsis='', ia=True, intervenants='', ident=None):
    """Conférence, rencontre, cours d'un musée ou d'une salle : un événement ordinaire (sans œuvre), comme les autres
    sources des chercheurs ; le synopsis sert au tri par les mêmes règles (texte_source)."""
    if not jour or jour < AUJ:
        return None
    e = _base(code, ident or f'{titre}-{jour}', titre, typ, lien, lieu=lieu, ville=ville, lat=lat, lon=lon, pays=pays,
              source_url=source_url, synopsis=synopsis, ia=ia, oeuvre=None, intervenants=intervenants, heure=heure,
              fin=fin)
    if e:
        e['date'] = jour.isoformat()
    return e


def jsonld_evenements(page):
    """Objets schema.org Event (ou ScreeningEvent, ExhibitionEvent, TheaterEvent) d'une page, tels quels."""
    out = []

    def objets(j):
        if isinstance(j, list):
            for x in j:
                yield from objets(x)
        elif isinstance(j, dict):
            if '@graph' in j:
                yield from objets(j['@graph'])
            else:
                yield j
    for bloc in re.findall(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', page or '', re.S | re.I):
        try:
            j = json.loads(bloc.strip())
        except Exception:
            continue
        for o in objets(j):
            if isinstance(o, dict) and re.search(r'Event\b', str(o.get('@type', ''))):
                out.append(o)
    return out

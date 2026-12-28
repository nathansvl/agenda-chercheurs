"""Robot des laboratoires (01/12/2026, décision de Nathan : « robot des 3 000 laboratoires »), sans IA.
Les testeurs à l'aveugle notaient la pertinence à 3/10 surtout parce que les séminaires réguliers des laboratoires manquaient
(IHPST, SPHERE, CRESPPA, CHS, IHTP, CERCRID...). Ce robot part du Répertoire national des structures de recherche (RNSR,
données ouvertes du ministère), cherche sur le site de chaque unité sa page d'agenda ou de séminaires, et la range :
  - « fiches » : une liste (page, flux RSS ou Atom) qui renvoie vers des fiches datées, lues chaque jour par le lecteur
    générique collecte/agendas_france.py (JSON-LD, hCalendar, date écrite en français) ;
  - « ics » : un flux iCal ; « tribe » : l'API WordPress The Events Calendar ;
  - « ia » : une page qui annonce des dates sans format lisible, ajoutée aux sources surveillées (relecture hebdomadaire
    plafonnée, collecte/relire-sources.mjs) ;
  - sinon rien (pas de page trouvée, site injoignable, ou robots.txt qui l'interdit).
Règles de politesse (poli.py) : robots.txt lu et respecté pour chaque site, une requête par seconde et par site au plus
(plusieurs sites en parallèle), au plus 14 pages par laboratoire, User-Agent générique.

Commandes :
  python collecte/labos.py rnsr <labos-rnsr.json>
      télécharge le RNSR (structures actives), garde les unités qui ont un site, situe leur commune (geo.api.gouv.fr),
      leur pose des disciplines lisibles et les classe : SHS et droit d'abord, puis villes prioritaires (Paris, Lyon,
      Saint-Étienne, Grenoble, Clermont, Rennes, Bordeaux, Toulouse, Lille, Marseille, Strasbourg, Montpellier, Nantes).
  python collecte/labos.py decouvrir <labos-rnsr.json> --etat <etat.json> [--jours 30] [--minutes N] [--fils 24]
      [--seul motif] [--max N]
      cherche l'agenda des laboratoires jamais vus ou vus il y a plus de --jours jours (découverte mensuelle) ;
      l'état est écrit au fil de l'eau, un passage interrompu reprend où il en était.
  python collecte/labos.py flux <etat.json> <flux.json> [--base collecte/labos-flux.json] [--ia sources-ia.json]
      écrit la liste des agendas à lire (format de collecte/ical_europe.py, avec la discipline RNSR de l'unité dans
      « disciplines ») et la liste des pages à confier à la relecture par l'IA.
"""
import concurrent.futures, datetime as dt, hashlib, html, http.cookiejar, json, os, re, sys, threading, time
import urllib.error, urllib.parse, urllib.request, urllib.robotparser
from zoneinfo import ZoneInfo

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
from poli import Poli, UA, LecteurRobots   # noqa: E402
import agendas_france as AF   # noqa: E402

# Adresses à jour des unités dans le référentiel des structures de HAL (AuréHAL), par numéro RNSR : repli quand le site
# du RNSR est un ancien domaine mort (IHPST : www-ihpst.univ-paris1.fr -> ihpst.pantheonsorbonne.fr).
HAL = 'https://api.archives-ouvertes.fr/ref/structure/?q=rnsr_s:*&fl=rnsr_s,url_s,valid_s&rows=20000&wt=json'
# Sites corrigés à la main quand ni le RNSR ni AuréHAL n'ont l'adresse en service (vérifié le 01/12/2026).
CORRECTIONS = {'200919224L': 'https://sphere.cnrs.fr/'}   # SPHERE (ancien domaine univ-paris-diderot.fr mort)
RNSR = 'https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets/fr-esr-structures-recherche-publiques-actives/exports/json'
FUSEAU = ZoneInfo('Europe/Paris')


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


# ---------------------------------------------------------------- RNSR

# Villes prioritaires (consigne du 01/12/2026), repérées par le département du code postal.
PRIORITE = [('Paris', {'75', '92', '93', '94', '91', '78', '95', '77'}), ('Lyon', {'69'}), ('Saint-Étienne', {'42'}),
            ('Grenoble', {'38'}), ('Clermont-Ferrand', {'63'}), ('Rennes', {'35'}), ('Bordeaux', {'33'}), ('Toulouse', {'31'}),
            ('Lille', {'59'}), ('Marseille', {'13'}), ('Strasbourg', {'67'}), ('Montpellier', {'34'}), ('Nantes', {'44'})]
DOMAINES_SHS = {'Sciences humaines et humanités', 'Sciences de la société'}
PANELS_SHS = ('Institutions, Governance', 'Texts and Concepts', 'The Human Mind', 'The Social World', 'The Study of the Human Past',
              'Individuals, Markets', 'Human Mobility', 'Studies of Cultures')
# Disciplines lues dans le nom de l'unité (le plus précis), dans l'ordre où elles s'affichent.
NOM_DISC = [(r'\bdroit|juridi|justice|p[ée]nal|criminol', 'Droit'), (r'politi|gouvernance|relations internationales', 'Science politique'),
            (r'histoir|historique|m[ée]di[ée]v|antiquit|moderne et contemporain', 'Histoire'), (r'arch[ée]olog|pr[ée]histoir', 'Archéologie'),
            (r'philosoph|[ée]pist[ée]mol|[ée]thique', 'Philosophie'), (r'sociolog|soci[ée]t[ée]s?\b|social', 'Sociologie'),
            (r'anthropolog|ethnolog', 'Anthropologie'), (r'g[ée]ograph|territoire|urbain|urbanisme|am[ée]nagement', 'Géographie'),
            (r'[ée]conom', 'Économie'), (r'gestion|management|\bentreprise|organisations', 'Gestion'),
            (r'[ée]ducation|didacti|enseignement|formation|apprentissage', "Sciences de l'éducation"),
            (r'linguisti|langage|langues?\b|lexi', 'Linguistique'), (r'litt[ée]ra|lettres|po[ée]ti|textes?\b|[ée]crit', 'Lettres'),
            (r'\barts?\b|esth[ée]ti|musi|cin[ée]ma|th[ée][aâ]tre|sc[eè]ne|image', 'Arts'), (r'psycholog|cogniti', 'Psychologie'),
            (r'communication|information|m[ée]dias?', 'Information-communication'), (r'd[ée]mograph|population', 'Démographie'),
            (r'religi', 'Religions')]
PANEL_DISC = {'Institutions, Governance': ['Droit', 'Science politique'], 'Texts and Concepts': ['Lettres', 'Philosophie'],
              'The Human Mind': ['Psychologie', 'Linguistique'], 'The Social World': ['Sociologie'],
              'The Study of the Human Past': ['Histoire'], 'Individuals, Markets': ['Économie'],
              'Human Mobility': ['Géographie'], 'Studies of Cultures': ['Anthropologie']}
DOMAINE_DISC = {'Sciences humaines et humanités': 'Sciences humaines', 'Sciences de la société': 'Sciences sociales',
                'Biologie, médecine et santé': 'Biologie et santé', 'Chimie': 'Chimie', 'Physique': 'Physique',
                'Mathématiques et leurs interactions': 'Mathématiques',
                "Sciences et technologies de l'information et de la communication": 'Informatique',
                "Sciences pour l'ingénieur": "Sciences de l'ingénieur", 'Sciences agronomiques et écologiques': 'Écologie et agronomie',
                "Sciences de la terre et de l'univers, espace": "Sciences de la Terre et de l'Univers"}


def disciplines(x, shs):
    nom = x.get('libelle') or ''
    res = [d for motif, d in NOM_DISC if re.search(motif, nom, re.I)] if shs else []
    if not res:
        for p in x.get('panel_erc') or []:
            for debut, ds in PANEL_DISC.items():
                if p.startswith(debut): res += [d for d in ds if d not in res]
    if not res:
        res = [DOMAINE_DISC.get(d, d) for d in x.get('domaine_scientifique') or []]
    return res[:4]


_communes, _verrou_communes = {}, threading.Lock()


def commune(cp, nom):
    """Nom officiel de la commune (« PARIS CEDEX 13 » -> Paris, « ST ETIENNE CEDEX 2 » -> Saint-Étienne), par geo.api.gouv.fr."""
    nom = re.sub(r'(?i)\s+cedex.*$|\s+\d+$', '', (nom or '').strip())
    nom = re.sub(r'(?i)^st\s+|^st-', 'Saint-', nom)
    nom = re.sub(r'(?i)^ste\s+|^ste-', 'Sainte-', nom)
    cle = f'{cp}|{nom}'
    if cle in _communes: return _communes[cle]
    dep = (cp or '')[:3] if (cp or '').startswith('97') else (cp or '')[:2]
    trouve = ''
    for u in ([f'https://geo.api.gouv.fr/communes?codePostal={cp}&fields=nom,population&format=json'] if cp else []) + \
             ([f'https://geo.api.gouv.fr/communes?nom={urllib.parse.quote(nom)}&fields=nom,population&boost=population&limit=1'
               + (f'&codeDepartement={dep}' if dep and dep != '20' else '')] if nom else []):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': UA}), timeout=20) as r:
                j = json.loads(r.read().decode('utf-8'))
        except Exception:
            j = []
        if j:
            # Plusieurs communes pour un code postal : celle qui porte le nom écrit, sinon la plus peuplée.
            plat = lambda s: re.sub(r'[^a-z]', '', AF.html.unescape(s).lower().translate(str.maketrans('éèêëàâîïôöûüç', 'eeeeaaiioouuc')))
            memes = [c for c in j if plat(c['nom']) == plat(nom)]
            trouve = (memes or sorted(j, key=lambda c: -(c.get('population') or 0)))[0]['nom']
            break
        time.sleep(0.1)
    if not trouve and nom:
        trouve = '-'.join(w.capitalize() for w in re.split(r'[\s-]+', nom.lower()))
    with _verrou_communes: _communes[cle] = trouve
    return trouve


def cmd_rnsr(sortie):
    with urllib.request.urlopen(urllib.request.Request(RNSR, headers={'User-Agent': UA}), timeout=300) as r:
        brut = json.loads(r.read().decode('utf-8'))
    print(len(brut), 'structures actives dans le RNSR')
    try:
        with urllib.request.urlopen(urllib.request.Request(HAL, headers={'User-Agent': UA}), timeout=120) as r:
            hal_docs = json.loads(r.read().decode('utf-8'))['response']['docs']
    except Exception as e:
        print('AuréHAL injoignable :', e); hal_docs = []
    hal = {}
    for d in hal_docs:
        if d.get('valid_s') == 'VALID' and str(d.get('url_s') or '').startswith('http'):
            for n in d.get('rnsr_s') or []: hal.setdefault(n, d['url_s'].strip())
    labos, vus = [], set()
    avec_site = [x for x in brut if (x.get('site_web') or '').strip()]
    with concurrent.futures.ThreadPoolExecutor(8) as ex:
        villes = list(ex.map(lambda x: commune(x.get('code_postal') or '', x.get('commune') or ''), avec_site))
    for x, ville in zip(avec_site, villes):
        site = x['site_web'].strip().split()[0]
        if not re.match(r'(?i)https?://', site): site = 'http://' + site
        cle = re.sub(r'(?i)^https?://(www\.)?|/+$', '', site).lower()
        if cle in vus: continue   # équipes internes qui renvoient au site de leur unité
        vus.add(cle)
        cp = x.get('code_postal') or ''
        dep = cp[:3] if cp.startswith('97') else cp[:2]
        doms = x.get('domaine_scientifique') or []
        nom = x.get('libelle') or ''
        # SHS : la moitié au moins des domaines de l'unité (IFPEN en a 7 dont un seul SHS), un panel ERC SHS, ou le nom.
        shs = 2 * len(set(doms) & DOMAINES_SHS) >= max(len(doms), 1) or any(str(p).startswith(PANELS_SHS) for p in x.get('panel_erc') or []) \
            or bool(re.search(r'(?i)\bdroit|histoir|philosoph|sociolog|anthropolog|g[ée]ograph|sciences? politique|litt[ée]ra|linguisti', nom))
        rang = next((i for i, (_, deps) in enumerate(PRIORITE) if dep in deps), len(PRIORITE))
        site_hal = CORRECTIONS.get(x['numero_national_de_structure']) or hal.get(x['numero_national_de_structure'], '')
        if re.sub(r'(?i)^https?://(www\.)?|/+$', '', site_hal).lower() == cle: site_hal = ''
        labos.append({'rnsr': x['numero_national_de_structure'], 'sigle': x.get('sigle') or '', 'nom': nom, 'site': site, 'site_hal': site_hal,
                      'ville': ville, 'dep': dep, 'shs': shs, 'rang': rang, 'type': x.get('type_de_structure') or '',
                      'domaines': doms, 'disciplines': disciplines(x, shs),
                      'tutelles': (x.get('sigles_des_tutelles') or [])[:4]})
    labos.sort(key=lambda l: (not l['shs'], l['rang'], l['rnsr']))
    with open(sortie, 'w', encoding='utf-8') as f:
        f.write('[\n' + ',\n'.join(json.dumps(l, ensure_ascii=False) for l in labos) + '\n]\n')
    print(f"{len(labos)} unités avec un site ({sum(l['shs'] for l in labos)} en SHS et droit) -> {sortie}")


# ---------------------------------------------------------------- lecture polie, plusieurs sites en parallèle

class Robot(Poli):
    """Poli, sûr entre fils : un verrou par site, tenu pendant l'attente et la requête (une requête par seconde et par
    site, comme poli.py), robots.txt lu une fois par site. Un robots.txt en 401, 404 ou 410, ou une page HTML servie à sa
    place, vaut « pas de règle » (RFC 9309, comme PoliRfc de ical_europe.py) ; tout autre échec vaut une interdiction."""
    def __init__(self, delai=1.0, delai_max=20):
        super().__init__(None, delai)
        self.delai_max = delai_max
        self.verrous, self.vg = {}, threading.Lock()
        self.injoignables = set()
        self.ouvreur = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def _verrou(self, site):
        with self.vg:
            return self.verrous.setdefault(site, threading.Lock())

    def _robots(self, site):
        if site not in self.robots:
            rp = LecteurRobots()   # RFC 9309 (21/12/2026), jokers compris
            for essai in (1, 2):   # une seconde tentative : un délai passager ne doit pas fermer un site pour un mois
                try:
                    self._attendre(site)
                    with self.ouvreur.open(urllib.request.Request(site + '/robots.txt', headers={'User-Agent': UA}), timeout=self.delai_max) as r:
                        corps = r.read(500_000).decode('utf-8', 'replace')
                        rp.parse([] if '<html' in corps[:2000].lower() else corps.splitlines())
                    break
                except urllib.error.HTTPError as e:
                    rp.parse([] if e.code in (401, 404, 410) else ['User-agent: *', 'Disallow: /'])
                    break
                except Exception:
                    if essai == 1: time.sleep(3); continue
                    rp.parse(['User-agent: *', 'Disallow: /'])   # robots.txt injoignable : on s'abstient (RFC 9309)
                    self.injoignables.add(site)
            self.robots[site] = rp
        return self.robots[site]

    def obtenir(self, url):
        """(texte, adresse finale, type) ; texte None si interdit, injoignable ou trop lent. Les redirections sont suivies,
        et l'adresse finale doit aussi être permise par le robots.txt de son site."""
        p = urllib.parse.urlsplit(url)
        site = f'{p.scheme}://{p.netloc}'
        with self._verrou(site):
            if not self.autorise(url): return None, url, 'injoignable' if site in self.injoignables else 'interdit'
            self._attendre(site)
            self.requetes += 1
            try:
                with self.ouvreur.open(urllib.request.Request(url, headers={'User-Agent': UA, 'Accept-Language': 'fr'}), timeout=self.delai_max) as r:
                    final = r.geturl()
                    ctype = r.headers.get('Content-Type', '')
                    if re.search(r'(?i)pdf|image/|video/|audio/|zip|octet-stream', ctype): return None, final, ctype
                    corps = r.read(3_000_000)
                    jeu = r.headers.get_content_charset() or 'utf-8'
            except Exception as e:
                return None, url, f'erreur {str(e)[:60]}'
        pf = urllib.parse.urlsplit(final)
        if f'{pf.scheme}://{pf.netloc}' != site:
            with self._verrou(f'{pf.scheme}://{pf.netloc}'):
                if not self.autorise(final): return None, final, 'interdit'
        return corps.decode(jeu, 'replace'), final, ctype

    def lire(self, url, conditionnel=False):   # même signature que Poli.lire, pour agendas_france
        t, _, _ = self.obtenir(url)
        return t, bool(t)


# ---------------------------------------------------------------- découverte d'un agenda

FORT = re.compile(r"(?i)agenda|s[ée]minaires?|[ée]v[èée]nements?|\bevents?\b|evenements?|evenement|colloques?|calendrier|manifestations?|"
                  r"journ[ée]es?[ _-]+d[’'_ -]*[ée]tudes?|conf[ée]rences?|rencontres|workshops?|webinaires?|ateliers? de recherche|"
                  r"seminars?|study[ -]days?|talks|lectures")
FAIBLE = re.compile(r"(?i)actualit[ée]s?|\bactus?\b|\bnews\b|[àa][ -]la[ -]une|nouvelles|annonces")
EXCLU_LIEN = re.compile(r"(?i)mentions|contact|plan[-_ ]du[-_ ]site|sitemap|login|connexion|intranet|recrutement|offres?[-_ ]d|emploi|"
                        r"annuaire|membres|publications?|hal\.|\bth[eè]ses?\b|facebook|twitter|linkedin|youtube|instagram|bsky|mastodon|"
                        r"mailto:|tel:|javascript:|\.(pdf|jpe?g|png|gif|docx?|xlsx?|pptx?|zip|mp[34])(\?|$)|/(tag|tags|category|categorie|auteur|author)/|"
                        r"[?&](page|pagination|lang|print|share|replytocom|s|q)=|/page/\d+|/(en|de|es|it)/?$|wp-login|#")
ICAL = re.compile(r'(?i)\.ics(\?|$)|^webcal:|[?&](ical|ics)=1|/ical/?$|/ics/?$|outlook-ical|export-ical|vcalendar')
NAV_TITRE = re.compile(r"(?i)^\s*(les |nos )?(accueil|home|contact|pr[ée]sentation|le laboratoire|l[’']?unit[ée]|[ée]quipes?|membres|publications|"
                       r"recherche|formation|ressources|plan du site|mentions l[ée]gales|actualit[ée]s?|agenda|[ée]v[ée]nements?|news|events?|"
                       r"colloques|tables? rondes|s[ée]minaires|conf[ée]rences|journ[ée]es d[’'][ée]tudes?|manifestations( scientifiques)?|ouvrages|revues?|archives)\s*$")
# Titre qui n'est qu'une date (« Vendredi 18 décembre 2026 ») : vue « jour » d'un calendrier K-Sup prise pour une fiche
# (493 événements de ce genre au premier import du 01/12/2026, retirés).
TITRE_DATE = (r"^\s*(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)?\s*\d{1,2}(er)?\s+(janvier|f[ée]vrier|mars|avril|mai|juin|"
              r"juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)\s+20\d\d\s*$")
# Agendas qui ne sont pas des annonces publiques (réservation de salles du LPG de Nantes : 365 « événements » internes).
EXCLUS_AGENDAS = re.compile(r"lpg-umr6112\.fr")
# Sites coupés le 28/12/2026 (décision de Nathan) jusqu'à leur accord : leurs mentions légales interdisent l'usage automatisé
# (université de Rouen et ses sous-sites, agenda de l'université de Rennes). Ni visités par la découverte, ni lus, ni confiés
# à la relecture. Retour arrière : sauvegarde-fiches/rouen-rennes-restaurer.mjs (base) et revert de ce commit.
COUPEES = re.compile(r"^https?://(([a-z0-9-]+\.)*univ-rouen\.fr|agenda\.univ-rennes\.fr)(/|:|\?|$)", re.I)
# Titres de vie interne d'un laboratoire, écartés à la lecture (option « ecarter » des agendas).
ECARTER = (r"conseil (de laboratoire|d[’']unit[ée]|scientifique|d[’'][ée]cole)|assembl[ée]e g[ée]n[ée]rale|\bAG\b|r[ée]union (d[’'][ée]quipe|interne|de service)|"
           r"pot de|galette|f[eê]te de|fermeture|recrutement|offre (de|d[’'])|fiche de poste|appel [àa] candidatures? (pour|de) (post|stage|contrat|bourse)|"
           r"prix de th[èe]se|newsletter|lettre d[’']information|^\s*bienvenue|nouvel(le)? (arriv|membre)|f[ée]licitations|nomination|"
           r"portes ouvertes|r[ée]servation (de )?salle|salle de r[ée]union|" + TITRE_DATE + "|"
           r"inscriptions? (administratives|p[ée]dagogiques)|formation (zotero|hal|latex|endnote)|visite (guid[ée]e|du campus)|"
           # titre de rubrique pris pour une fiche (« Colloques », « Tables rondes », ICP d'Assas)
           r"^\s*(les |nos )?(colloques|tables? rondes|s[ée]minaires|conf[ée]rences|journ[ée]es d[’'][ée]tudes?|manifestations( scientifiques)?|"
           r"[ée]v[ée]nements|ouvrages|publications|revues?|archives)\s*$")


def _texte_lien(a):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', a))).strip()


def liens_page(h, base):
    """[(adresse absolue, texte du lien)] dans l'ordre de la page, sans doublon."""
    out, vus = [], set()
    for m in re.finditer(r'(?is)<a\b[^>]*?href\s*=\s*["\']([^"\']+)["\'][^>]*>(.*?)</a>', h):
        brut = html.unescape(m.group(1).strip())
        if brut.lower().startswith('webcal:'): brut = 'https:' + brut[7:]
        u = urllib.parse.urljoin(base, brut).split('#')[0]
        if not u.startswith('http') or u in vus: continue
        vus.add(u)
        titre = _texte_lien(m.group(2))
        if not titre:
            t = re.search(r'(?i)(?:title|aria-label)\s*=\s*["\']([^"\']+)', m.group(0))
            titre = t.group(1) if t else ''
        out.append((u, titre[:150]))
    return out


def flux_annonces(h, base):
    """Flux RSS, Atom ou iCal annoncés dans l'en-tête (<link rel="alternate">)."""
    out = []
    for m in re.finditer(r'(?is)<link\b[^>]*>', h):
        t = m.group(0)
        if not re.search(r'(?i)rel\s*=\s*["\']?alternate', t): continue
        ty = re.search(r'(?i)type\s*=\s*["\']([^"\']+)', t)
        hr = re.search(r'(?i)href\s*=\s*["\']([^"\']+)', t)
        ti = re.search(r'(?i)title\s*=\s*["\']([^"\']+)', t)
        if ty and hr and re.search(r'(?i)rss|atom|calendar', ty.group(1)):
            out.append((urllib.parse.urljoin(base, html.unescape(hr.group(1))), html.unescape(ti.group(1)) if ti else '', ty.group(1)))
    return out


def score_lien(u, titre, hote, base_chemin):
    p = urllib.parse.urlsplit(u)
    if p.netloc.lower() != hote or EXCLU_LIEN.search(u) or EXCLU_LIEN.search(titre or '') and not FORT.search(titre or ''): return 0
    chemin = urllib.parse.unquote(p.path + ('?' + p.query if p.query else ''))
    s = 0
    if ICAL.search(u): return 8
    if FORT.search(titre): s = 5
    elif FORT.search(chemin): s = 4
    elif FAIBLE.search(titre): s = 2
    elif FAIBLE.search(chemin): s = 1
    if not s: return 0
    if base_chemin not in ('', '/'):
        s += 1 if p.path.startswith(base_chemin) else -2
    return max(s, 0)


def cle_groupe(u):
    """Forme commune des adresses de fiches : dossier parent avec les nombres généralisés (/agenda/2026/12/x -> /agenda/\\d+/\\d+/),
    ou chemin plus requête avec les nombres généralisés (spip.php?article123 -> spip.php\\?article\\d+)."""
    p = urllib.parse.urlsplit(u)
    gen = lambda s: re.sub(r'\\d\+(?:\\d\+)*', r'\\d+', re.sub(r'\d+', r'\\d+', re.escape(s)))
    if p.query and not re.search(r'(?i)(^|&)(page|lang)=', p.query):
        return gen(p.netloc.lower()) + gen(p.path) + r'\?' + gen(p.query) + '$'
    segs = p.path.rstrip('/').split('/')
    if len(segs) < 2 or not segs[-1]: return None
    dossier = '/'.join(segs[:-1]) + '/'
    return re.escape(p.netloc.lower()) + gen(dossier) + r"[^/?#]+/?$"


def structuree(h):
    return bool(AF._jsonld(h)) or 'class="dtstart"' in h or "class='dtstart'" in h


def dates_futures(texte):
    aujourd = dt.date.today()
    n = 0
    for m in AF.D_SEULE.finditer(texte):
        d = AF._date(m.group(3), AF._mois(m.group(2)), m.group(1))
        if d and aujourd <= d <= aujourd + dt.timedelta(days=400): n += 1
    for m in AF.D_NUM.finditer(texte):
        a = m.group(3) if len(m.group(3)) == 4 else '20' + m.group(3)
        d = AF._date(a, m.group(2), m.group(1))
        if d and aujourd <= d <= aujourd + dt.timedelta(days=400): n += 1
    return n


class Lab:
    """Découverte d'un laboratoire, bornée à MAX_PAGES requêtes."""
    MAX_PAGES = 14

    def __init__(self, robot, l):
        self.robot, self.l, self.pages = robot, l, 0
        self.res = {'date': dt.date.today().isoformat(), 'statut': 'rien', 'entrees': [], 'ia': [], 'pages': 0, 'note': ''}

    def lire(self, u):
        if self.pages >= self.MAX_PAGES: return None, u, 'plafond'
        self.pages += 1
        return self.robot.obtenir(u)

    def valider_groupe(self, liens, cle, fort, page_chemin):
        """Ouvre jusqu'à 3 fiches du groupe ; renvoie (accepté, structurée, titres lus)."""
        ok, struct, titres, dates = 0, 0, [], set()
        for u in liens[:3]:
            h, final, _ = self.lire(u)
            if not h: continue
            try: e = AF.lire_fiche(h, final, FUSEAU)
            except Exception: e = None
            if not e or not e.get('titre') or len(e['titre']) < 6 or NAV_TITRE.search(e['titre']) or AF.NON_EVENEMENT.search(e['titre'])                     or re.search(TITRE_DATE, e['titre'], re.I): continue
            ok += 1; struct += structuree(h); titres.append(e['titre'][:80]); dates.add(e['debut'].date())
        # Le même titre partout (nom du laboratoire pris dans un <h1> de gabarit, IHTP) : ce ne sont pas des fiches lisibles.
        if len(set(titres)) < len(titres) or any(t.lower() in (self.l['nom'].lower(), self.l['sigle'].lower()) for t in titres):
            return False, False, titres
        enfant = bool(re.search(re.escape(page_chemin.rstrip('/')) + '/', cle.replace('\\', ''))) if page_chemin not in ('', '/') else False
        if ok >= 2 and len(dates) >= 2 and (struct or (fort and (enfant or FORT.search(urllib.parse.unquote(cle))))): return True, bool(struct), titres
        if ok >= 1 and struct >= 1 and len(liens) <= 2: return True, True, titres
        return False, bool(struct), titres

    def analyser(self, u, h, final, ctype, fort, file):
        """Range une page candidate ; ajoute à `file` les sous-pages d'agenda qu'elle désigne (un niveau de plus)."""
        tete = h[:3000]
        if 'BEGIN:VCALENDAR' in tete.upper():
            # Un .ics d'un seul événement (export d'une fiche, Drupal de Paris 1) n'est pas un agenda : il passe.
            if h.upper().count('BEGIN:VEVENT') >= 2 or (h.upper().count('BEGIN:VEVENT') == 1 and not re.search(r'(?i)icsfiles|_event\.ics|/event/\d|\.ics$', final)):
                return {'format': 'ics', 'url': final}
            return None
        if re.search(r'(?is)<rss\b|<feed\b|<rdf:RDF', tete):
            items = [x for x in re.findall(r'<link>\s*([^<\s]+)\s*</link>', h) + re.findall(r'(?i)<link[^>]+href="([^"]+)"', h)
                     if urllib.parse.urlsplit(x).netloc.lower() == urllib.parse.urlsplit(final).netloc.lower()]
            items = [x for x in dict.fromkeys(items) if x.rstrip('/') != urllib.parse.urljoin(final, '/').rstrip('/')]
            groupes = {}
            for x in items:
                k = cle_groupe(x)
                if k: groupes.setdefault(k, []).append(x)
            for k, ls in sorted(groupes.items(), key=lambda kv: -len(kv[1]))[:1]:
                acc, struct, titres = self.valider_groupe(ls, k, fort or FORT.search(final), urllib.parse.urlsplit(final).path)
                if acc: return {'format': 'fiches', 'url': final, 'motif': k, 'structuree': struct, 'exemples': titres}
            return None
        hote = urllib.parse.urlsplit(final).netloc.lower()
        if 'tribe-events' in h or '/wp-json/tribe/events/v1' in h:
            api = urllib.parse.urljoin(final, '/wp-json/tribe/events/v1/events')
            t, _, _ = self.lire(api)
            if t and '"events"' in t[:5000]:
                return {'format': 'tribe', 'url': api}
        liens = liens_page(h, final)
        chemin_page = urllib.parse.urlsplit(final).path
        groupes = {}
        for x, titre in liens:
            px = urllib.parse.urlsplit(x)
            if px.netloc.lower() != hote or x.rstrip('/') == final.rstrip('/') or EXCLU_LIEN.search(x): continue
            if len(px.path.rstrip('/')) <= len(re.sub(r'/[^/]*$', '', chemin_page.rstrip('/'))) and not px.query: continue   # remonte
            k = cle_groupe(x)
            if k: groupes.setdefault(k, []).append(x)
            # sous-page d'agenda (« Séminaires », « Colloques ») d'un hub : un niveau de plus
            if fort and FORT.search(titre or '') and not NAV_TITRE.search(titre or 'x') and px.path.startswith(chemin_page.rstrip('/')):
                file.append((x, 4))
        # Les groupes les plus fournis d'abord, en préférant les enfants de la page ; au plus deux groupes essayés.
        cand = sorted(((k, ls) for k, ls in groupes.items() if len(ls) >= 2),
                      key=lambda kv: (-(re.escape(chemin_page.rstrip('/')) in kv[0] if chemin_page.strip('/') else 0)
                                      - bool(FORT.search(urllib.parse.unquote(kv[0].replace('\\', '')))), -len(kv[1])))
        for k, ls in cand[:2]:
            acc, struct, titres = self.valider_groupe(ls, k, fort, chemin_page)
            if acc: return {'format': 'fiches', 'url': final, 'motif': k, 'structuree': struct, 'exemples': titres}
        n = dates_futures(AF._texte(h))
        if (fort and n >= 2) or n >= 4:
            return {'format': 'ia', 'url': final, 'dates': n}
        return None

    def decouvrir(self):
        l = self.l
        h, final, ctype = self.lire(l['site'])
        if not h and l['site'].startswith('http://') and ctype != 'interdit':
            h, final, ctype = self.lire('https://' + l['site'][7:])
        if not h and l.get('site_hal'):
            h, final, ctype2 = self.lire(l['site_hal'])
            if not h: ctype = ctype if ctype == 'interdit' else ctype2
        if not h:
            self.res['statut'] = 'interdit' if ctype == 'interdit' else 'injoignable'   # interdit : robots.txt
            self.res['note'] = ctype[:80]
            return self.res
        self.res['site_final'] = final
        hote = urllib.parse.urlsplit(final).netloc.lower()
        base_chemin = re.sub(r'/[^/]*$', '/', urllib.parse.urlsplit(final).path)
        file = []
        for u, titre in liens_page(h, final):
            s = score_lien(u, titre, hote, base_chemin)
            # .ics d'une seule fiche (« icsfiles/…_event.ics ») : pas un agenda, la page de la fiche suffit.
            if s and not re.search(r'(?i)icsfiles/|_event\.ics', u): file.append((u, s))
        for u, titre, ty in flux_annonces(h, final):
            if urllib.parse.urlsplit(u).netloc.lower() != hote: continue
            file.append((u, 6 if 'calendar' in ty else (3 if FORT.search(u + ' ' + titre) else 1)))
        vus, entrees, ia = {final.rstrip('/')}, [], []
        essais = 0
        while file and self.pages < self.MAX_PAGES and essais < 6 and len(entrees) < 3:
            file.sort(key=lambda x: -x[1])
            u, s = file.pop(0)
            if u.rstrip('/') in vus or s < 1: continue
            vus.add(u.rstrip('/'))
            essais += 1
            h2, final2, ct2 = self.lire(u)
            if not h2: continue
            vus.add(final2.rstrip('/'))
            fort = s >= 3
            r = self.analyser(u, h2, final2, ct2, fort, file)
            if not r: continue
            r['page'] = u
            if r['format'] == 'ia':
                if not any(x['url'] == r['url'] for x in ia): ia.append(r)
            elif not any(x['url'] == r['url'] for x in entrees):
                meme = next((x for x in entrees if r.get('motif') and x.get('motif') == r['motif']), None)
                if meme: meme.setdefault('listes', []).append(r['url'])   # autre liste des mêmes fiches (LARHRA, CRESPPA)
                else: entrees.append(r)
        # Un agenda WordPress The Events Calendar lu en iCal n'est pas relu par son API (mêmes événements).
        if any(x['format'] == 'ics' for x in entrees): entrees = [x for x in entrees if x['format'] != 'tribe']
        self.res['entrees'] = entrees
        self.res['ia'] = [] if entrees else ia[:2]
        self.res['statut'] = 'lisible' if entrees else ('ia' if ia else 'rien')
        self.res['pages'] = self.pages
        return self.res


def cmd_decouvrir(fichier_labos):
    debut = time.time()
    labos = json.load(open(fichier_labos, encoding='utf-8'))
    etat_f = arg('--etat')
    etat = json.load(open(etat_f, encoding='utf-8')) if etat_f and os.path.exists(etat_f) else {}
    jours = int(arg('--jours', '30'))
    limite = (dt.date.today() - dt.timedelta(days=jours)).isoformat()
    if arg('--seul'): labos = [l for l in labos if re.search(arg('--seul'), f"{l['sigle']} {l['nom']} {l['site']} {l['ville']}", re.I)]
    # Un site injoignable (panne passagère, délai) est retenté au bout de 3 jours, les autres au bout de --jours.
    limite_courte = (dt.date.today() - dt.timedelta(days=3)).isoformat()
    a_faire = [l for l in labos if (etat.get(l['rnsr']) or {}).get('date', '0000')
               < (limite_courte if (etat.get(l['rnsr']) or {}).get('statut') in ('injoignable', 'erreur') else limite)]
    a_faire = [l for l in a_faire if not COUPEES.search(l['site'] or '')]
    if arg('--max'): a_faire = a_faire[:int(arg('--max'))]
    print(f'{len(a_faire)} laboratoires à explorer sur {len(labos)}')
    robot = Robot(delai=1.0, delai_max=20)
    minutes = float(arg('--minutes', '0') or 0)
    verrou, faits = threading.Lock(), [0]

    def garder():
        tmp = etat_f + '.tmp'
        json.dump(etat, open(tmp, 'w', encoding='utf-8'), ensure_ascii=False)
        os.replace(tmp, etat_f)

    def un(l):
        if minutes and time.time() - debut > 60 * minutes: return
        try: r = Lab(robot, l).decouvrir()
        except Exception as e: r = {'date': dt.date.today().isoformat(), 'statut': 'erreur', 'note': str(e)[:120], 'entrees': [], 'ia': []}
        with verrou:
            etat[l['rnsr']] = r
            faits[0] += 1
            if faits[0] % 25 == 0:
                garder()
                print(f"  {faits[0]}/{len(a_faire)} ({time.time() - debut:.0f} s, {robot.requetes} requêtes)", flush=True)

    with concurrent.futures.ThreadPoolExecutor(int(arg('--fils', '24'))) as ex:
        list(ex.map(un, a_faire))
    garder()
    from collections import Counter
    c = Counter((etat.get(l['rnsr']) or {}).get('statut', 'à faire') for l in labos)
    print(f"découverte : {faits[0]} laboratoires explorés en {time.time() - debut:.0f} s ({robot.requetes} requêtes) ; "
          f"état de la liste : {dict(c)}")


def cmd_flux(etat_f, sortie):
    etat = json.load(open(etat_f, encoding='utf-8')) if os.path.exists(etat_f) else {}
    labos = {l['rnsr']: l for l in json.load(open(arg('--labos', os.path.join(ICI, 'labos-rnsr.json')), encoding='utf-8'))}
    base = json.load(open(arg('--base'), encoding='utf-8')) if arg('--base') and os.path.exists(arg('--base')) else []
    deja_af = set()
    for f in json.load(open(os.path.join(ICI, 'agendas_france.json'), encoding='utf-8')):
        deja_af.add(f['url'].rstrip('/')); deja_af.update(x.rstrip('/') for x in f.get('listes') or [])
    flux, vus, ia = [], set(), []
    # L'état de la découverte récente l'emporte sur la liste de base (découverte du 01/12/2026, versionnée).
    par_rnsr = {f.get('rnsr'): [] for f in base}
    for f in base: par_rnsr[f.get('rnsr')].append(f)
    for rnsr, r in etat.items():
        if r.get('statut') in ('lisible', 'ia', 'rien'): par_rnsr[rnsr] = []
    for rnsr, r in etat.items():
        l = labos.get(rnsr)
        if not l: continue
        for e in r.get('entrees') or []:
            if EXCLUS_AGENDAS.search(e['url']) or COUPEES.search(e['url']): continue
            # Liste validée sur des titres qui n'étaient que des dates (découverte du 01/12/2026, avant le filtre) : écartée.
            if e.get('exemples') and all(re.search(TITRE_DATE, t, re.I) for t in e['exemples']): continue
            par_rnsr.setdefault(rnsr, []).append(entree(l, e))
        for e in r.get('ia') or []:
            if COUPEES.search(e['url']): continue
            ia.append({'url': e['url'], 'nom': f"{l['sigle'] or l['nom'][:60]} (RNSR {rnsr}), agenda", 'zone': l['ville'], 'decouverte_par': 'rnsr'})
    ordre = {k: i for i, k in enumerate(labos)}
    for rnsr in sorted(par_rnsr, key=lambda k: ordre.get(k, 10 ** 6)):
        for f in par_rnsr[rnsr]:
            k = f['url'].rstrip('/')
            if k in vus or k in deja_af or COUPEES.search(f['url']): continue
            vus.add(k); flux.append(f)
    with open(sortie, 'w', encoding='utf-8') as fo:
        fo.write('[\n' + ',\n'.join(json.dumps(f, ensure_ascii=False) for f in flux) + '\n]\n')
    if arg('--ia'):
        vus_ia, ia2 = set(), []
        for x in ia:
            if x['url'] in vus_ia or x['url'].rstrip('/') in deja_af: continue
            vus_ia.add(x['url']); ia2.append(x)
        json.dump(ia2, open(arg('--ia'), 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
        print(f'{len(ia2)} pages pour la relecture par l\'IA -> {arg("--ia")}')
    print(f'{len(flux)} agendas lisibles sans IA -> {sortie}')


def entree(l, e):
    nom = f"{l['sigle'] or l['nom'][:60]} (RNSR {l['rnsr']})"
    hote_lab = urllib.parse.urlsplit(l['site']).netloc.lower().removeprefix('www.')
    propre = hote_lab and hote_lab in urllib.parse.urlsplit(e['url']).netloc.lower()
    f = {'nom': nom, 'rnsr': l['rnsr'], 'url': e['url'], 'format': e['format'], 'ville': l['ville'], 'pays': 'FR',
         # Agenda propre au laboratoire : tout est de la recherche ; agenda d'établissement atteint depuis son site : tri par genre.
         'nature': 'recherche' if propre or l['shs'] else 'mixte', 'droits': 'reserves', 'langue': 'fr',
         'disciplines': l['disciplines'], 'ecarter': ECARTER, 'max': 30, 'seances': True}
    if e.get('motif'): f['motif'] = e['motif']
    if e.get('listes'): f['listes'] = e['listes'][:4]
    return f


if __name__ == '__main__':
    c = sys.argv[1] if len(sys.argv) > 1 else ''
    if c == 'rnsr': cmd_rnsr(sys.argv[2])
    elif c == 'decouvrir': cmd_decouvrir(sys.argv[2])
    elif c == 'flux': cmd_flux(sys.argv[2], sys.argv[3])
    else: print(__doc__)

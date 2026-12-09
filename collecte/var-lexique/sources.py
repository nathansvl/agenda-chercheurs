# Lexique d'autocomplétion des centres d'intérêt du Var, étape 1 : termes bruts depuis des sources ouvertes et gratuites
# (09/12/2026, demande de Nathan : « rentre en un maximum en autocomplétion »). Chaque terme garde la source et un
# rattachement de départ dans la taxonomie (src/data/var-thematiques.json), donné par la classe de la source.
#   - Wikidata (CC0) : libellés français des sports, genres musicaux, danses, instruments, loisirs, artisanats, jeux,
#     professions, genres artistiques, littéraires et cinématographiques, cuisines et plats, fromages, cépages, races de
#     chiens, langues, religions, disciplines (requêtes SPARQL ci-dessous).
#   - ROME de France Travail (Licence ouverte Etalab 2.0) : 14 000 appellations de métiers, rattachées par grand domaine.
#   - NAF rév. 2 de l'Insee (Licence ouverte Etalab 2.0) : 732 sous-classes d'activité, rattachées par division.
#   - Lexique des chercheurs (src/data/lexique.json : HAL, OpenAlex, Wikidata), termes français seulement.
# Écrit collecte/var-lexique/.cache/termes-bruts.json ; l'étape 2 (rattacher.mjs) affine le rattachement par le sens.
# Usage : python collecte/var-lexique/sources.py   (fichiers téléchargés gardés en cache ; supprimer .cache pour tout relire)
import json, os, re, sys, time, urllib.parse, urllib.request
ICI = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(ICI, '.cache'); os.makedirs(CACHE, exist_ok=True)
UA = {'User-Agent': 'aux-aguets-lexique/1.0 (https://auxaguets.org)', 'Accept': 'application/sparql-results+json'}

def telecharger(url, nom):
    p = os.path.join(CACHE, nom)
    if not os.path.exists(p):
        for i in range(4):
            try:
                with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as r: open(p, 'wb').write(r.read()); break
            except Exception as e:
                print('  nouvel essai', nom, e); time.sleep(5 * (i + 1))
        else: raise SystemExit('échec ' + url)
    return p

# Classe Wikidata -> (motif SPARQL, rattachement de départ). « sitelink » : seulement les éléments qui ont un article sur
# Wikipédia en français (sinon des dizaines de milliers d'entrées obscures : jeux de société, plats, langues).
W = [
  ('sports', '?x wdt:P31 wd:Q31629', 'sport', False),
  ('sports2', '?x wdt:P279 wd:Q349', 'sport', True),
  ('arts-martiaux', '?x wdt:P31/wdt:P279* wd:Q11417', 'sport.combat', False),
  ('genres-musicaux', '?x wdt:P31 wd:Q188451', 'musique', False),
  ('instruments', '?x wdt:P279+ wd:Q34379', 'musique', True),
  ('danses', '?x wdt:P279+ wd:Q11639', 'scene.danse', False),
  ('danses2', '?x wdt:P31/wdt:P279* wd:Q11639', 'scene.danse', True),
  ('loisirs', '?x wdt:P31 wd:Q47728', 'ateliers', True),
  ('loisirs2', '?x wdt:P279 wd:Q47728', 'ateliers', True),
  ('artisanats', '?x wdt:P279* wd:Q2207288', 'arts.metiers-art', False),
  ('arts-scene', '?x wdt:P279+ wd:Q184485', 'scene', False),
  ('arts-visuels', '?x wdt:P279+ wd:Q36649', 'arts', False),
  ('mouvements-art', '?x wdt:P31 wd:Q968159', 'arts', True),
  ('genres-art', '?x wdt:P31 wd:Q1792379', 'arts', False),
  ('genres-litteraires', '?x wdt:P31/wdt:P279* wd:Q223393', 'idees.livres', False),
  ('genres-films', '?x wdt:P31 wd:Q201658', 'cinema', False),
  ('jeux', '?x wdt:P279/wdt:P279? wd:Q11410', 'jeux', True),
  ('jeux-societe', '?x wdt:P31 wd:Q131436', 'jeux.societe', True),
  ('cuisines', '?x wdt:P31/wdt:P279* wd:Q1778821', 'terroir.gastronomie', True),
  ('plats', '?x wdt:P31/wdt:P279* wd:Q746549', 'terroir.gastronomie', True),
  ('fromages', '?x wdt:P31/wdt:P279* wd:Q10943', 'terroir.gastronomie', True),
  ('cepages', '?x wdt:P31/wdt:P279* wd:Q10978', 'terroir.vin', False),
  ('chiens', '?x wdt:P31 wd:Q39367', 'animaux.chiens-chats', True),
  ('langues', '?x wdt:P31 wd:Q34770', 'langues', True),
  ('religions', '?x wdt:P31 wd:Q9174', 'spiritualite', True),
  ('professions', '?x wdt:P31 wd:Q28640', 'pro', True),
  ('metiers', '?x wdt:P31 wd:Q12737077', 'pro', True),
  ('disciplines', '?x wdt:P31 wd:Q11862829', 'sciences', True),
]
def sparql(motif, sitelink):
    filtre = '?article schema:about ?x ; schema:isPartOf <https://fr.wikipedia.org/> .' if sitelink else ''
    return f'SELECT DISTINCT ?x ?l WHERE {{ {motif} . {filtre} ?x rdfs:label ?l . FILTER(LANG(?l) = "fr") }} LIMIT 30000'

def propre(t):
    t = re.sub(r'\s+', ' ', str(t or '')).strip()
    if not t or len(t) > 60 or len(t) < 2: return None
    if re.search(r'\d{3,}|[<>{}|_=@]|https?:|^Q\d+$', t): return None  # années, identifiants, bruit
    return t

termes = []  # [terme, source, rattachement]
for nom, motif, code, lien in W:
    p = telecharger('https://query.wikidata.org/sparql?format=json&query=' + urllib.parse.quote(sparql(motif, lien)), f'wd-{nom}.json')
    try: lignes = json.load(open(p, encoding='utf8'))['results']['bindings']
    except Exception as e: print('  illisible', nom, e); os.remove(p); continue
    n = 0
    for b in lignes:
        t = propre(b['l']['value'])
        if t: termes.append([t, 'wikidata', code]); n += 1
    print(f'Wikidata {nom:20} {n:6}'); time.sleep(1)

# ROME : grand domaine (lettre) ou domaine professionnel (lettre + 2 chiffres) -> thème Professionnel.
ROME = {'A': 'pro.agriculture', 'B': 'pro.artisanat', 'C': 'pro.finance', 'D': 'pro.commerce', 'E': 'pro.numerique',
        'F': 'pro.btp', 'G': 'pro.tourisme', 'H': 'pro.industrie', 'I': 'pro.industrie', 'J': 'pro.sante-social',
        'K': 'pro.sante-social', 'L': 'scene', 'M': 'pro', 'N': 'pro.industrie'}
ROME_FIN = {'M18': 'pro.numerique', 'M12': 'pro.finance', 'M13': 'pro.finance', 'M17': 'pro.numerique', 'K21': 'pro.formation',
            'K18': 'pro.emploi', 'A14': 'pro.agriculture', 'G12': 'pro.tourisme', 'K12': 'pro.sante-social', 'B11': 'arts.metiers-art',
            'B13': 'arts.metiers-art', 'B14': 'arts.metiers-art', 'B15': 'arts.metiers-art', 'B16': 'arts.metiers-art', 'B18': 'arts.metiers-art',
            'L11': 'scene', 'L12': 'scene', 'L13': 'scene', 'L14': 'sport', 'E11': 'pro.numerique', 'E12': 'pro.numerique', 'A15': 'nature',
            'A12': 'nature.botanique.jardinage', 'G14': 'pro.tourisme', 'G15': 'pro.tourisme', 'G16': 'terroir.gastronomie',
            'G18': 'terroir.gastronomie', 'D11': 'terroir', 'K25': 'citoyen', 'K14': 'pro.institutions', 'K22': 'pro.associations',
            'N31': 'mer', 'K17': 'pro.institutions', 'A13': 'pro.agriculture', 'A15': 'animaux'}
try:
    import openpyxl
    p = telecharger('https://www.francetravail.org/files/live/sites/peorg/files/documents/Statistiques-et-analyses/Open-data/ROME/261014-rome_arboprincipale-octobre-2026.xlsx', 'rome.xlsx')
    ws = openpyxl.load_workbook(p, read_only=True).worksheets[1]
    n = 0
    for r in ws.iter_rows(values_only=True):
        if not r or not r[0] or len(str(r[0]).strip()) != 1: continue
        lettre, dom, fiche, lib = str(r[0]).strip(), str(r[1] or '').strip(), str(r[2] or '').strip(), r[3]
        code = ROME_FIN.get(lettre + dom) or ROME.get(lettre, 'pro')
        formes = [f.strip() for f in str(lib or '').split(' / ')] if fiche else [lib]
        # « Conducteur / Conductrice d'engins agricoles » : le complément n'est écrit qu'une fois, sur la seconde forme.
        if len(formes) == 2 and ' ' not in formes[0] and ' ' in formes[1]:
            formes[0] = formes[0] + ' ' + formes[1].split(' ', 1)[1]
        for forme in formes:
            t = propre(forme)
            if t: termes.append([t, 'rome', code]); n += 1
    print(f'ROME {n:6}')
except Exception as e: print('ROME illisible', e)

NAF = [(1, 3, 'pro.agriculture'), (5, 39, 'pro.industrie'), (41, 43, 'pro.btp'), (45, 47, 'pro.commerce'), (49, 53, 'pro.industrie'),
       (55, 56, 'pro.tourisme'), (58, 63, 'pro.numerique'), (64, 66, 'pro.finance'), (68, 68, 'pro.btp'), (69, 82, 'pro'),
       (84, 84, 'pro.institutions'), (85, 85, 'pro.formation'), (86, 88, 'pro.sante-social'), (90, 90, 'scene'), (91, 91, 'patrimoine'),
       (92, 92, 'jeux'), (93, 93, 'sport'), (94, 94, 'pro.associations'), (95, 96, 'pro.artisanat'), (97, 99, 'pro')]
try:
    import xlrd
    p = telecharger('https://www.insee.fr/fr/statistiques/fichier/2120875/naf2008_liste_n5.xls', 'naf.xls')
    s = xlrd.open_workbook(p).sheet_by_index(0); n = 0
    for i in range(s.nrows):
        c, lib = s.row_values(i)[:2]
        m = re.match(r'^(\d\d)\.\d\d[A-Z]$', str(c))
        if not m: continue
        div = int(m.group(1)); code = next((x for a, b, x in NAF if a <= div <= b), 'pro')
        t = propre(lib)
        if t: termes.append([t, 'naf', code]); n += 1
    print(f'NAF {n:6}')
except Exception as e: print('NAF illisible', e)

# Lexique des chercheurs : termes français, courts (les intitulés savants de plus de 5 mots ne se tapent pas).
lex = json.load(open(os.path.join(ICI, '..', '..', 'src', 'data', 'lexique.json'), encoding='utf8'))
n = 0
for genre in ('domaines', 'sujets'):
    for e in lex[genre]:
        # Sujets : les ~10 000 plus courants (poids du lexique des chercheurs >= 4,3) ; domaines : tous.
        if e[1] != 'fr' or len(e[0].split()) > 5 or (genre == 'sujets' and e[2] < 4.3): continue
        t = propre(e[0])
        if t: termes.append([t, 'chercheurs', '']); n += 1
print(f'Lexique des chercheurs (fr) {n:6}')

# Dédoublonnage par forme normalisée : la première source gagne (Wikidata et ROME avant les chercheurs), sauf qu'un
# rattachement vide prend celui d'un doublon.
import unicodedata
def cle(t): return re.sub(r'[^a-z0-9]+', ' ', unicodedata.normalize('NFD', t.lower()).encode('ascii', 'ignore').decode()).strip()
vu = {}
for t, s, c in termes:
    k = cle(t)
    if not k or k.isdigit(): continue
    if k in vu:
        if not vu[k][2] and c: vu[k][2] = c
        continue
    vu[k] = [t[0].upper() + t[1:] if s == 'rome' else t, s, c]
sortie = list(vu.values())
par = {}
for t, s, c in sortie: par[s] = par.get(s, 0) + 1
json.dump(sortie, open(os.path.join(CACHE, 'termes-bruts.json'), 'w', encoding='utf8'), ensure_ascii=False)
print('termes distincts', len(sortie), par)

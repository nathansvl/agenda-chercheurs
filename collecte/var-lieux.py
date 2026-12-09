"""Liste des lieux de départ du Var (09/12/2026) : src/data/lieux-var.json, lue par l'autocomplétion de la commune.

Sources, gratuites (choix dans ETAT-DE-L-ART.md, « Trajets depuis la commune de chacun ») :
  - communes du Var : src/data/communes-var.json (API Découpage administratif, coordonnées de la mairie), et leurs
    contours (geo.api.gouv.fr) pour rattacher chaque lieu OpenStreetMap à sa commune ; Licence Ouverte Etalab 2.0 ;
  - quartiers, hameaux, villages, lieux-dits et îles habitées du Var : OpenStreetMap (Overpass API, une seule requête),
    © contributeurs OpenStreetMap, ODbL (mention en pied des pages du Var, src/components/var/CoqueVar.astro) ;
  - lieux-dits du Var : Base Adresse Nationale, fichier lieux-dits-83-beta.csv.gz (adresse.data.gouv.fr), Licence
    Ouverte ; liste bruitée (noms de rues, résidences, parkings, bâtiments) : tout ce qui ressemble à une voie ou à un
    équipement est écarté (VOIE ci-dessous), puis les doublons d'OpenStreetMap ;
  - communes voisines (13, 04, 06, 84) : geo.api.gouv.fr, centre de la commune.
Pourquoi OpenStreetMap en plus de la BAN (09/12/2026) : la BAN oubliait des quartiers connus (L'Ayguade à Hyères,
introuvable au premier passage) ; OSM les porte en place=suburb, quarter, neighbourhood, hamlet, village...
Liste précalculée plutôt qu'appel en direct de l'API Adresse (50 requêtes par seconde et par adresse IP, et une requête
par lettre tapée) : moins de 400 Ko côté serveur, la recherche ne quitte pas le site, rien ne part chez un tiers.

Format : {"_source": ..., "lieux": [[nom, commune, code INSEE, code postal, lat, lon, "c" commune ou "l" lieu-dit], ...]}.
Un lieu-dit prend le trajet de sa commune dans la matrice (src/lib/var-trajets.ts) ; une commune voisine, hors matrice,
prend une estimation affichée « environ ».

Usage : python collecte/var-lieux.py   (relit les sources sur le réseau ; à relancer une fois par an suffit)
        VAR_LIEUX_CACHE=<dossier> garde les réponses sur disque, pour relancer sans réinterroger les serveurs.
"""
import csv, gzip, hashlib, io, json, math, os, pathlib, re, unicodedata, urllib.parse, urllib.request

RACINE = pathlib.Path(__file__).resolve().parent.parent
# User-Agent générique du projet, sans aucune donnée personnelle (usage d'Overpass : s'identifier, une requête par zone).
UA = {'User-Agent': 'AuxAguets/1.0 (+https://auxaguets.org ; agenda associatif, non commercial)'}
CACHE = os.environ.get('VAR_LIEUX_CACHE')

def lire(url, donnees=None):
    if CACHE:
        f = pathlib.Path(CACHE) / hashlib.sha1((url + (donnees or '')).encode()).hexdigest()
        if f.exists():
            return f.read_bytes()
    corps = urllib.parse.urlencode({'data': donnees}).encode() if donnees else None
    with urllib.request.urlopen(urllib.request.Request(url, data=corps, headers=UA), timeout=300) as r:
        b = r.read()
    if CACHE:
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b)
    return b

def cle(t):
    return ''.join(c for c in unicodedata.normalize('NFD', t.lower()) if unicodedata.category(c) != 'Mn')

def simple(t):
    """Même clé que simple() de src/lib/var-lieux.ts : sans accents, sans article en tête, tirets et apostrophes en espaces."""
    t = re.sub(r"[-'’\s]+", ' ', cle(t)).strip()
    return re.sub(r'^(?:le|la|les|l) ', '', t).strip()

def distance_m(a, b):
    """Distance en mètres entre deux points (lat, lon), assez juste à l'échelle d'un département."""
    x = math.radians(b[1] - a[1]) * math.cos(math.radians((a[0] + b[0]) / 2))
    y = math.radians(b[0] - a[0])
    return 6371000 * math.hypot(x, y)

# Voies et équipements de la BAN : premier mot (ou deux), après minuscules et sans accents.
VOIE = re.compile(r"^(?:rue|ruelle|r|avenue|av|ave|bd|bld|boulevard|bvd|impasse|imp|chemin|che|chem|ch|allee|allees|route|rte|"
                  r"place|placette|pl|square|sq|traverse|trav|montee|residence|residences|res|resid|lotissement|lotissements|lot|"
                  r"lotiss|parking|parkings|aire|za|zi|zac|zae|zone|rond point|rond-point|rd point|giratoire|carrefour|quai|cours|"
                  r"passage|esplanade|promenade|parvis|venelle|calade|escalier|escaliers|degres|corniche|sentier|piste|voie|"
                  r"draille|draye|drailhe|hlm|bat|batiment|bt|immeuble|villa|villas|groupe|gpe|copropriete|centre commercial|"
                  r"cimetiere|hall|gymnase|stade|ecole|college|lycee|parc d'activites?|parc d activites?|zone d'activites?|"
                  r"autoroute|bretelle|echangeur|rocade|accès|acces|ancienne route|ancien chemin|nouvelle route|cite hlm|"
                  r"grp|local|locaux|entrepot|station|camping|ehpad|hopital|clinique|mairie|poste|gendarmerie|caserne|"
                  r"tunnel|viaduc|pont autoroutier|rp|rpt|cd|rd|rn|n|d)\b")
# Marques d'adresse ou de bâtiment n'importe où dans le nom : numéro de route, « bât. B », guillemets d'un nom de villa.
BRUIT = re.compile(r'(?:\b(?:rd|rn|cd|d|n)\s?\d+\b|\bbat\.?\s|\bbatiment\b|\bbt\s|"|\bp\d\b|\bn°|\bhlm\b|\bimmeuble\b)')

def est_voie(nom):
    t = cle(nom).strip().lstrip('(').strip()
    return bool(VOIE.match(t) or BRUIT.search(t) or re.fullmatch(r'[\d\s\w]{0,3}', t))

# Polygones des communes (geo.api.gouv.fr) : rattachement des lieux OSM par point dans polygone.
def dans_anneau(lon, lat, anneau):
    dedans = False
    j = len(anneau) - 1
    for i in range(len(anneau)):
        xi, yi = anneau[i]; xj, yj = anneau[j]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            dedans = not dedans
        j = i
    return dedans

def polygones(geom):
    return geom['coordinates'] if geom['type'] == 'MultiPolygon' else [geom['coordinates']]

communes = json.loads((RACINE / 'src/data/communes-var.json').read_text(encoding='utf-8'))['communes']
par_code = {c['code']: c for c in communes}
contours = []
for c in json.loads(lire('https://geo.api.gouv.fr/departements/83/communes?fields=code,contour&format=json')):
    if c['code'] not in par_code or not c.get('contour'):
        continue
    for poly in polygones(c['contour']):
        xs = [p[0] for p in poly[0]]; ys = [p[1] for p in poly[0]]
        contours.append((c['code'], (min(xs), min(ys), max(xs), max(ys)), poly))

def commune_du_point(lat, lon):
    for code, (x0, y0, x1, y1), poly in contours:
        if x0 <= lon <= x1 and y0 <= lat <= y1 and sum(dans_anneau(lon, lat, a) for a in poly) % 2 == 1:
            return code, True
    # À défaut (îlot, trait de côte), la commune dont la mairie est la plus proche.
    return min(par_code, key=lambda k: distance_m((lat, lon), (par_code[k]['lat'], par_code[k]['lon']))), False

lieux = [[c['nom'], c['nom'], c['code'], c['cp'], c['lat'], c['lon'], 'c'] for c in communes]
compte = {}

# Lieux habités d'OpenStreetMap dans le Var : une seule requête Overpass pour tout le département.
REQUETE = """[out:json][timeout:240];
area["ISO3166-2"="FR-83"]["admin_level"="6"]->.var;
(
  nwr["place"~"^(suburb|quarter|neighbourhood|hamlet|village|isolated_dwelling|locality)$"]["name"](area.var);
  nwr["place"="island"]["name"](42.95,5.65,43.16,6.55);
);
out center bb tags;"""
def overpass(requete):
    """Une seule requête ; si le serveur est saturé (429, 502, 504), on attend et on réessaie, au plus trois fois."""
    import time, urllib.error
    for essai in range(3):
        try:
            return json.loads(lire('https://overpass-api.de/api/interpreter', requete))['elements']
        except urllib.error.HTTPError as e:
            if e.code not in (429, 502, 503, 504) or essai == 2:
                raise
            time.sleep(60 * (essai + 1))
osm = overpass(REQUETE)
# Îles : leur contour suit le trait de côte, si bien que le filtre par zone du département les manque ; elles sont
# cherchées dans la même requête sur le rectangle des îles varoises (Embiez, Bendor, îles d'Hyères). Seules celles où
# l'on habite sont gardées, reconnues à un lieu habité OSM (village, hameau, quartier, maison isolée) dans leur
# rectangle (Porquerolles, Port-Cros, Le Levant, Bendor, les Embiez) ; les îlots déserts (Bagaud...) sont écartés.
def coord(e):
    if 'lat' in e:
        return e['lat'], e['lon']
    if 'center' in e:
        return e['center']['lat'], e['center']['lon']
    b = e.get('bounds')  # « out center bb » ne donne que le rectangle pour une île : son milieu
    return ((b['minlat'] + b['maxlat']) / 2, (b['minlon'] + b['maxlon']) / 2) if b else None
HABITE = {'suburb', 'quarter', 'neighbourhood', 'hamlet', 'village', 'isolated_dwelling'}
habites = [coord(e) for e in osm if e['tags'].get('place') in HABITE and coord(e)]
osm_lieux, vus = [], set()
hors_polygone = 0
for e in osm:
    t, p = e['tags'], coord(e)
    nom = (t.get('name:fr') or t.get('name') or '').strip()
    if not p or not nom or est_voie(nom):
        continue
    if t['place'] == 'island':
        b = e.get('bounds')
        if not b or not any(b['minlat'] <= h[0] <= b['maxlat'] and b['minlon'] <= h[1] <= b['maxlon'] for h in habites):
            continue
    code, sur = commune_du_point(*p)
    hors_polygone += not sur
    c = par_code[code]
    k = (simple(nom), code)
    if k in vus or simple(nom) == simple(c['nom']):
        continue
    vus.add(k)
    osm_lieux.append([nom, c['nom'], code, c['cp'], round(p[0], 4), round(p[1], 4), 'l'])
compte['osm'] = len(osm_lieux)
compte['osm_hors_polygone'] = hors_polygone

# Lieux-dits du Var (BAN). Un lieu-dit qui porte le nom exact de sa commune est un doublon de la commune : écarté.
# Doublon d'OSM : même nom simplifié et même commune, ou même nom à moins de 500 m ; le nom OSM (mieux écrit) est gardé,
# avec le code postal de la BAN.
par_nom = {}
for x in osm_lieux:
    par_nom.setdefault(simple(x[0]), []).append(x)
brut = gzip.decompress(lire('https://adresse.data.gouv.fr/data/ban/adresses/latest/csv/lieux-dits-83-beta.csv.gz')).decode('utf-8')
vus, ban, retires, doublons = set(), [], [], 0
for l in csv.DictReader(io.StringIO(brut), delimiter=';'):
    nom, insee = l['nom_lieu_dit'].strip(), l['code_insee']
    if not nom or insee not in par_code or not l['lat']:
        continue
    k = (simple(nom), insee)
    if k in vus or simple(nom) == simple(par_code[insee]['nom']):
        continue
    vus.add(k)
    if est_voie(nom):
        retires.append(nom)
        continue
    lat, lon = round(float(l['lat']), 4), round(float(l['lon']), 4)
    cp = l['code_postal'] or par_code[insee]['cp']
    meme = [x for x in par_nom.get(simple(nom), []) if x[2] == insee or distance_m((lat, lon), (x[4], x[5])) < 500]
    if meme:
        doublons += 1
        for x in meme:
            if x[2] == insee:
                x[3] = cp
        continue
    ban.append([nom, par_code[insee]['nom'], insee, cp, lat, lon, 'l'])
compte.update(ban_gardes=len(ban), ban_retires=len(retires), ban_doublons_osm=doublons)
lieux += osm_lieux + ban

# Communes voisines
for d in ('13', '04', '06', '84'):
    for c in json.loads(lire(f'https://geo.api.gouv.fr/departements/{d}/communes?fields=nom,code,codesPostaux,centre&format=json')):
        if not c.get('centre'):
            continue
        lon, lat = c['centre']['coordinates']
        lieux.append([c['nom'], c['nom'], c['code'], (c.get('codesPostaux') or [''])[0], round(lat, 4), round(lon, 4), 'c'])

sortie = {'_source': 'Communes : API Découpage administratif (geo.api.gouv.fr) ; lieux-dits du Var : Base Adresse Nationale '
          '(adresse.data.gouv.fr, lieux-dits beta), Licence Ouverte Etalab 2.0 ; quartiers, hameaux et îles : '
          '© contributeurs OpenStreetMap, ODbL. Relevé le 09/12/2026.', 'lieux': lieux}
chemin = RACINE / 'src/data/lieux-var.json'
chemin.write_text(json.dumps(sortie, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
if os.environ.get('VAR_LIEUX_RETIRES'):
    pathlib.Path(os.environ['VAR_LIEUX_RETIRES']).write_text('\n'.join(sorted(retires)), encoding='utf-8')
print(f"{len(lieux)} lieux ({chemin.stat().st_size // 1024} Ko) : {sum(1 for x in lieux if x[6] == 'c')} communes, "
      f"{compte['osm']} lieux OSM ({compte['osm_hors_polygone']} rattachés à la mairie la plus proche), "
      f"{compte['ban_gardes']} lieux-dits BAN gardés, {compte['ban_retires']} retirés (voies, équipements), "
      f"{compte['ban_doublons_osm']} doublons d'OSM")

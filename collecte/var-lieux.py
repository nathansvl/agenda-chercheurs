"""Liste des lieux de départ du Var (09/12/2026) : src/data/lieux-var.json, lue par l'autocomplétion de la commune.

Sources, gratuites et sous Licence Ouverte Etalab 2.0 (choix dans ETAT-DE-L-ART.md, « Trajets depuis la commune de chacun ») :
  - communes du Var : src/data/communes-var.json (API Découpage administratif, coordonnées de la mairie) ;
  - lieux-dits du Var : Base Adresse Nationale, fichier lieux-dits-83-beta.csv.gz (adresse.data.gouv.fr) ;
  - communes voisines (13, 04, 06, 84) : geo.api.gouv.fr, centre de la commune.
Liste précalculée plutôt qu'appel en direct de l'API Adresse (50 requêtes par seconde et par adresse IP, et une requête
par lettre tapée) : 4 400 lieux tiennent en 200 Ko côté serveur, la recherche ne quitte pas le site, rien ne part chez un tiers.

Format : {"_source": ..., "lieux": [[nom, commune, code INSEE, code postal, lat, lon, "c" commune ou "l" lieu-dit], ...]}.
Un lieu-dit prend le trajet de sa commune dans la matrice (src/lib/var-trajets.ts) ; une commune voisine, hors matrice,
prend une estimation affichée « environ ».

Usage : python collecte/var-lieux.py   (relit les deux sources sur le réseau ; à relancer une fois par an suffit)
"""
import csv, gzip, io, json, pathlib, unicodedata, urllib.request

RACINE = pathlib.Path(__file__).resolve().parent.parent
UA = {'User-Agent': 'AuxAguets/1.0 (+https://auxaguets.org ; agenda associatif, non commercial)'}

def lire(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read()

def cle(t):
    return ''.join(c for c in unicodedata.normalize('NFD', t.lower()) if unicodedata.category(c) != 'Mn')

communes = json.loads((RACINE / 'src/data/communes-var.json').read_text(encoding='utf-8'))['communes']
par_code = {c['code']: c for c in communes}
lieux = [[c['nom'], c['nom'], c['code'], c['cp'], c['lat'], c['lon'], 'c'] for c in communes]

# Lieux-dits du Var (BAN). Un lieu-dit qui porte le nom exact de sa commune est un doublon de la commune : écarté.
brut = gzip.decompress(lire('https://adresse.data.gouv.fr/data/ban/adresses/latest/csv/lieux-dits-83-beta.csv.gz')).decode('utf-8')
vus = set()
for l in csv.DictReader(io.StringIO(brut), delimiter=';'):
    nom, insee = l['nom_lieu_dit'].strip(), l['code_insee']
    if not nom or insee not in par_code or not l['lat']:
        continue
    k = (cle(nom), insee)
    if k in vus or cle(nom) == cle(par_code[insee]['nom']):
        continue
    vus.add(k)
    lieux.append([nom, par_code[insee]['nom'], insee, l['code_postal'] or par_code[insee]['cp'], round(float(l['lat']), 4), round(float(l['lon']), 4), 'l'])

# Communes voisines
for d in ('13', '04', '06', '84'):
    for c in json.loads(lire(f'https://geo.api.gouv.fr/departements/{d}/communes?fields=nom,code,codesPostaux,centre&format=json')):
        if not c.get('centre'):
            continue
        lon, lat = c['centre']['coordinates']
        lieux.append([c['nom'], c['nom'], c['code'], (c.get('codesPostaux') or [''])[0], round(lat, 4), round(lon, 4), 'c'])

sortie = {'_source': 'Communes : API Découpage administratif (geo.api.gouv.fr) ; lieux-dits du Var : Base Adresse Nationale '
          '(adresse.data.gouv.fr, lieux-dits beta). Licence Ouverte Etalab 2.0. Relevé le 09/12/2026.', 'lieux': lieux}
(RACINE / 'src/data/lieux-var.json').write_text(json.dumps(sortie, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
print(f"{len(lieux)} lieux : {sum(1 for x in lieux if x[6] == 'c')} communes, {sum(1 for x in lieux if x[6] == 'l')} lieux-dits")

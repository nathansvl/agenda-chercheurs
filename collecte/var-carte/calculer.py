"""Carte des temps de trajet de l'accueil du Var (15/12/2026, choix dans ETAT-DE-L-ART.md, « Carte des temps de trajet de
l'accueil du Var »). Un seul calcul donne la carte ET les temps qui rangent les sorties : la zone dessinée pour 30 min
contient exactement les sorties que le tri garde à 30 min.

Entrées : extrait OpenStreetMap PACA (Geofabrik, ODbL) et GTFS SNCF (horaires TER, Licence ODbL, transport.data.gouv.fr).
Sorties :
  public/var-carte/<code INSEE>.png  une image par commune de départ : une cellule de 400 m Mercator (291 m au sol à la
                                     latitude du Var) ; rouge = minutes en voiture, vert = minutes avec le train
                                     (voiture jusqu'à la gare, 10 min de battement, meilleur train du samedi entre 8 h et
                                     20 h, puis à pied depuis la gare d'arrivée) ; 255 = au-delà de 90 min ou injoignable.
  public/var-carte/grille.json       emprise, taille, communes nommables (pour la phrase « jusqu'à … »).
  src/data/var-trajets.json          matrice commune x lieu de sortie lue par le tri (src/lib/var-trajets.ts), arrondie
                                     aux 5 minutes du dessus : v <= T  <=>  arrondi(v) <= T pour T multiple de 5.

Méthode : graphe routier voiture (vitesses du profil voiture d'OSRM : maxspeed x 0,8, sinon vitesse par type de route,
sens uniques), plus court chemin depuis la mairie (scipy, Dijkstra), temps posé sur la cellule de chaque nœud, puis
étendu de deux cellules au plus hors de la route (accès à 10 km/h). Train : balayage des connexions (Connection Scan)
depuis chaque gare, à chaque départ entre 8 h et 20 h, correspondance de 4 min. Marche : 4,5 km/h sur les voies
piétonnes et routières, 20 min au plus depuis la gare d'arrivée.

Usage : python -I collecte/var-carte/calculer.py paca.osm.pbf gtfs.zip [--depart 83069,...]
"""
import argparse, collections, csv, io, json, math, os, sys, time, zipfile
import numpy as np
from scipy import sparse
from scipy.sparse import csgraph
from scipy.spatial import cKDTree
from scipy.ndimage import minimum_filter
from PIL import Image

RACINE = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
R = 6378137.0
LON0, LON1, LAT0, LAT1 = 5.25, 7.10, 42.95, 43.92        # du Vieux-Port de Marseille à Cannes, de Porquerolles au Verdon
PAS = 400.0                                              # mètres Mercator par cellule
LIMITE = 90.0                                            # minutes calculées au plus
LIMITE_MATRICE = 150   # minutes gardées dans src/data/var-trajets.json
MARGE_GARE = 10.0                                        # garer la voiture, billet, quai
MARCHE_KMH, MARCHE_MAX = 4.5, 20.0
CORRESP = 4                                              # minutes de correspondance
JOUR = '20270109'                                        # un samedi ordinaire du service 2027 (sorties surtout le week-end)
FENETRE = (8 * 60, 20 * 60)

def mx(lon): return R * np.radians(lon)
def my(lat): return R * np.log(np.tan(np.pi / 4 + np.radians(lat) / 2))
X0, X1, Y0, Y1 = mx(LON0), mx(LON1), my(LAT0), my(LAT1)
W, H = int(math.ceil((X1 - X0) / PAS)), int(math.ceil((Y1 - Y0) / PAS))
X1, Y0 = X0 + W * PAS, Y1 - H * PAS                      # emprise calée sur un nombre entier de cellules
def lon_de(x): return np.degrees(x / R)
def lat_de(y): return np.degrees(2 * np.arctan(np.exp(y / R)) - np.pi / 2)
def cellule(lon, lat):
    c = np.floor((mx(np.asarray(lon)) - X0) / PAS).astype(np.int64)
    r = np.floor((Y1 - my(np.asarray(lat))) / PAS).astype(np.int64)
    dedans = (c >= 0) & (c < W) & (r >= 0) & (r < H)
    return np.where(dedans, r * W + c, -1)

VITESSE = {'motorway': 90, 'motorway_link': 45, 'trunk': 85, 'trunk_link': 40, 'primary': 65, 'primary_link': 30,
           'secondary': 55, 'secondary_link': 25, 'tertiary': 40, 'tertiary_link': 20, 'unclassified': 25,
           'residential': 25, 'living_street': 10, 'service': 15}
PIETON = {'footway', 'pedestrian', 'path', 'steps', 'track', 'cycleway', 'living_street', 'residential', 'service',
          'unclassified', 'tertiary', 'tertiary_link', 'secondary', 'secondary_link', 'primary', 'primary_link', 'road'}
MAXSPEED = {'fr:urban': 50, 'fr:rural': 80, 'fr:motorway': 130, 'fr:zone30': 30, 'walk': 6, 'none': 130}

def vitesse_max(t):
    v = (t or '').strip().lower()
    if v in MAXSPEED: return MAXSPEED[v]
    try: return float(v.split()[0].split(';')[0]) or None
    except (ValueError, IndexError): return None

def lire_osm(pbf):
    import osmium
    marge = 0.08
    ids, lons, lats = [], [], []
    aretes_v, aretes_p = [], []                          # (début, fin, minutes, sens) voiture ; (début, fin, minutes) piéton
    t0 = time.time()
    fp = osmium.FileProcessor(pbf, osmium.osm.NODE | osmium.osm.WAY).with_locations().with_filter(osmium.filter.KeyFilter('highway'))
    for w in fp:
        if not w.is_way(): continue
        tags = w.tags
        hw = tags.get('highway')
        voiture = hw in VITESSE and tags.get('area') != 'yes'
        pieton = hw in PIETON and tags.get('foot') not in ('no', 'private') and tags.get('access') not in ('no', 'private')
        if not voiture and not pieton: continue
        try: pts = [(n.ref, n.lon, n.lat) for n in w.nodes]
        except osmium.InvalidLocationError: continue
        if len(pts) < 2: continue
        if not any(LON0 - marge <= p[1] <= LON1 + marge and LAT0 - marge <= p[2] <= LAT1 + marge for p in pts): continue
        if voiture and (tags.get('access') in ('no', 'private') or tags.get('motor_vehicle') in ('no', 'private')
                        or tags.get('motorcar') in ('no', 'private') or tags.get('service') == 'emergency_access'):
            voiture = False
        v = None
        if voiture:
            ms = vitesse_max(tags.get('maxspeed'))
            v = ms * 0.8 if ms else VITESSE[hw]
            ow = tags.get('oneway', '')
            sens = -1 if ow == '-1' else 1 if (ow in ('yes', '1', 'true') or hw in ('motorway',)
                                               or tags.get('junction') in ('roundabout', 'circular')) else 0
        base = len(ids)
        for k, (i, lo, la) in enumerate(pts):
            ids.append(i); lons.append(lo); lats.append(la)
        for k in range(len(pts) - 1):
            a, b = base + k, base + k + 1
            d = distance_m(pts[k][2], pts[k][1], pts[k + 1][2], pts[k + 1][1])
            if voiture: aretes_v.append((a, b, d / (v / 3.6) / 60, sens))
            if pieton: aretes_p.append((a, b, d / (MARCHE_KMH / 3.6) / 60))
    ids = np.array(ids, dtype=np.int64)
    uniq, inv = np.unique(ids, return_inverse=True)
    lon = np.zeros(len(uniq)); lat = np.zeros(len(uniq))
    lon[inv] = lons; lat[inv] = lats
    print(f'OSM lu : {len(uniq)} nœuds, {len(aretes_v)} tronçons voiture, {len(aretes_p)} piétons, {time.time() - t0:.0f} s', flush=True)
    return lon, lat, inv, aretes_v, aretes_p

def distance_m(la1, lo1, la2, lo2):
    p = math.pi / 180
    h = math.sin((la2 - la1) * p / 2) ** 2 + math.cos(la1 * p) * math.cos(la2 * p) * math.sin((lo2 - lo1) * p / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))

def graphes(n, inv, av, ap):
    a = np.array(av); de, vers, m, s = inv[a[:, 0].astype(int)], inv[a[:, 1].astype(int)], a[:, 2], a[:, 3]
    avant = s >= 0; arriere = s <= 0
    rows = np.concatenate([de[avant], vers[arriere]]); cols = np.concatenate([vers[avant], de[arriere]])
    gv = sparse.csr_matrix((np.concatenate([m[avant], m[arriere]]), (rows, cols)), shape=(n, n))
    p = np.array(ap); gp = sparse.csr_matrix((p[:, 2], (inv[p[:, 0].astype(int)], inv[p[:, 1].astype(int)])), shape=(n, n))
    # Composante principale du réseau voiture : une mairie ou un lieu accroché à une impasse privée isolée n'irait nulle part.
    nc, lab = csgraph.connected_components(gv, directed=True, connection='strong')
    grande = np.bincount(lab).argmax()
    voiture_ok = lab == grande
    return gv, gp, voiture_ok

def etendre(v, pas_min, fois):
    """Prolonge chaque temps de `fois` cellules hors de la route, à `pas_min` minutes par cellule."""
    g = v.reshape(H, W)
    for _ in range(fois): g = np.minimum(g, minimum_filter(g, size=3, mode='constant', cval=np.inf) + pas_min)
    return g.ravel()

def raster_de(temps, cell_noeud):
    v = np.full(H * W, np.inf)
    ok = (cell_noeud >= 0) & np.isfinite(temps)
    np.minimum.at(v, cell_noeud[ok], temps[ok])
    return v

def lire_trains(gtfs, lon_n, lat_n):
    z = zipfile.ZipFile(gtfs)
    L = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), encoding='utf-8-sig'))
    services = {r['service_id'] for r in L('calendar_dates.txt') if r['date'] == JOUR and r['exception_type'] == '1'}
    rail = {r['route_id'] for r in L('routes.txt') if r['route_type'] == '2'}
    trips = {r['trip_id'] for r in L('trips.txt') if r['service_id'] in services and r['route_id'] in rail}
    parent, pos, nom = {}, {}, {}
    for r in L('stops.txt'):
        if r.get('location_type') == '1': pos[r['stop_id']] = (float(r['stop_lon']), float(r['stop_lat'])); nom[r['stop_id']] = r['stop_name']
    for r in L('stops.txt'):
        if r.get('location_type') != '1': parent[r['stop_id']] = r.get('parent_station') or r['stop_id']
    hm = lambda t: (lambda a, b, c: a * 60 + b + c / 60)(*map(int, t.split(':')))
    arrets = collections.defaultdict(list)
    for r in L('stop_times.txt'):
        if r['trip_id'] in trips:
            arrets[r['trip_id']].append((int(r['stop_sequence']), parent[r['stop_id']], hm(r['arrival_time']), hm(r['departure_time'])))
    dans = {g for g, (lo, la) in pos.items() if LON0 <= lo <= LON1 and LAT0 <= la <= LAT1}
    conn = []
    for t, st in arrets.items():
        st.sort()
        for (s1, g1, a1, d1), (s2, g2, a2, d2) in zip(st, st[1:]):
            if g1 in dans and g2 in dans: conn.append((d1, a2, g1, g2, t))
    conn.sort()
    gares = sorted({c[2] for c in conn} | {c[3] for c in conn})
    print(f'Train : {len(gares)} gares desservies dans l’emprise le {JOUR}, {len(conn)} connexions', flush=True)
    # Meilleur trajet (arrivée - départ) entre deux gares, sur tous les départs de la fenêtre.
    meilleur = {g: {} for g in gares}
    dep_t = np.array([c[0] for c in conn])
    for o in gares:
        departs = sorted({c[0] for c in conn if c[2] == o and FENETRE[0] <= c[0] <= FENETRE[1]})
        for t0 in departs:
            atteint = {o: t0}; arrive = {}; dans_trip = set()
            for c in conn[int(np.searchsorted(dep_t, t0)):]:
                d, a, g1, g2, t = c
                if d > t0 + LIMITE: break
                if t in dans_trip or (g1 in atteint and atteint[g1] <= d):
                    dans_trip.add(t)
                    if a < arrive.get(g2, 1e9):
                        arrive[g2] = a
                        if a + CORRESP < atteint.get(g2, 1e9): atteint[g2] = a + CORRESP
            for g, a in arrive.items():
                if g != o and a - t0 < meilleur[o].get(g, 1e9): meilleur[o][g] = a - t0
    return gares, {g: pos[g] for g in gares}, {g: nom[g] for g in gares}, meilleur

def communes_departs():
    """Communes de départ : celles de lieux-var.json dont la mairie tombe dans l'emprise."""
    d = json.load(open(os.path.join(RACINE, 'src/data/lieux-var.json'), encoding='utf-8'))
    pops = {c['code']: c['pop'] for c in json.load(open(os.path.join(RACINE, 'src/data/communes-var.json'), encoding='utf-8'))['communes']}
    extra = os.path.join(os.path.dirname(__file__), 'populations-voisines.json')
    if os.path.exists(extra): pops.update(json.load(open(extra, encoding='utf-8')))
    out = []
    for nom, commune, code, cp, lat, lon, genre in d['lieux']:
        if genre == 'c' and LON0 <= lon <= LON1 and LAT0 <= lat <= LAT1:
            out.append({'code': code, 'nom': nom, 'lat': lat, 'lon': lon, 'pop': pops.get(code, 0)})
    return out

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('pbf'); ap.add_argument('gtfs'); ap.add_argument('--depart', default='')
    ap.add_argument('--sans-matrice', action='store_true')
    o = ap.parse_args()
    lon_n, lat_n, inv, av, ap_ = lire_osm(o.pbf)
    n = len(lon_n)
    gv, gp, voiture_ok = graphes(n, inv, av, ap_)
    cell_n = cellule(lon_n, lat_n)
    xy = np.c_[mx(lon_n), my(lat_n) * np.cos(np.radians(43.4))]   # mètres locaux approchés pour le plus proche voisin
    arbre_v = cKDTree(np.c_[mx(lon_n[voiture_ok]), my(lat_n[voiture_ok])])
    idx_v = np.flatnonzero(voiture_ok)
    arbre_p = cKDTree(np.c_[mx(lon_n), my(lat_n)])
    noeud_v = lambda lo, la: idx_v[arbre_v.query(np.c_[mx(np.asarray(lo, float)), my(np.asarray(la, float))])[1]]

    # Trains, puis marche depuis chaque gare d'arrivée (fenêtre de cellules et minutes).
    gares, gpos, gnom, meilleur = lire_trains(o.gtfs, lon_n, lat_n)
    g_noeud_v = {g: int(noeud_v([gpos[g][0]], [gpos[g][1]])[0]) for g in gares}
    marche = {}
    pas_marche = PAS * math.cos(math.radians(43.4)) / (MARCHE_KMH / 3.6) / 60
    for g in gares:
        s = int(arbre_p.query([[mx(gpos[g][0]), my(gpos[g][1])]])[1][0])
        t = csgraph.dijkstra(gp, directed=False, indices=s, limit=MARCHE_MAX)
        r = etendre(raster_de(t, cell_n), pas_marche, 1)
        k = np.flatnonzero(r <= MARCHE_MAX)
        marche[g] = (k, r[k])

    deps = communes_departs()
    if o.depart: deps = [d for d in deps if d['code'] in o.depart.split(',')]
    sortie = os.path.join(RACINE, 'public/var-carte'); os.makedirs(sortie, exist_ok=True)
    src = noeud_v([d['lon'] for d in deps], [d['lat'] for d in deps])
    pas_acces = PAS * math.cos(math.radians(43.4)) / (10 / 3.6) / 60
    # Lieux des sorties (clés de la matrice actuelle) : temps lu dans la même grille que la carte.
    ancienne = json.load(open(os.path.join(RACINE, 'src/data/var-trajets.json'), encoding='utf-8'))
    cles = list(ancienne['lieux'].keys())
    lieux_ll = np.array([[float(x) for x in k.split(',')] for k in cles])
    cell_lieu = cellule(lieux_ll[:, 1], lieux_ll[:, 0])
    noeud_lieu = noeud_v(lieux_ll[:, 1], lieux_ll[:, 0])
    mat_v = {k: [] for k in cles}; mat_t = {k: [] for k in cles}
    t0 = time.time(); poids = []
    LOT = 8
    for i0 in range(0, len(deps), LOT):
        lot = src[i0:i0 + LOT]
        # La matrice du tri garde les temps jusqu'à 150 min, comme l'ancienne (OSRM) ; l'image s'arrête à 90.
        T = csgraph.dijkstra(gv, directed=True, indices=lot, limit=LIMITE_MATRICE)
        for j, d in enumerate(deps[i0:i0 + LOT]):
            t = T[j]
            voit = etendre(raster_de(t, cell_n), pas_acces, 2)
            # Un lieu de sortie loin de toute route garde le temps de son nœud le plus proche, posé sur sa cellule.
            for k, (c, nd) in enumerate(zip(cell_lieu, noeud_lieu)):
                if c >= 0 and not np.isfinite(voit[c]) and np.isfinite(t[nd]): voit[c] = t[nd]
            train = np.full(H * W, np.inf)
            arrivees = {}
            for go in gares:
                acces = t[g_noeud_v[go]]
                if not np.isfinite(acces): continue
                for ga, m in meilleur[go].items():
                    v = acces + MARGE_GARE + m
                    if v < arrivees.get(ga, np.inf): arrivees[ga] = v
            for ga, v in arrivees.items():
                if v >= LIMITE: continue
                k, m = marche[ga]
                np.minimum.at(train, k, v + m)
            octets = lambda r: np.where(np.isfinite(r) & (r <= LIMITE), np.ceil(r), 255).astype(np.uint8)
            rv, rt = octets(voit), octets(np.minimum(train, np.inf))
            img = np.dstack([rv.reshape(H, W), rt.reshape(H, W), np.zeros((H, W), np.uint8)])
            f = os.path.join(sortie, d['code'] + '.png')
            Image.fromarray(img, 'RGB').save(f, optimize=True)
            poids.append(os.path.getsize(f))
            for k, c in zip(cles, cell_lieu):
                if c < 0: mat_v[k].append(None); mat_t[k].append(None); continue
                a, b = float(voit[c]), float(min(voit[c], train[c]))
                cinq = lambda x: None if not math.isfinite(x) or x > LIMITE_MATRICE else int(math.ceil(math.ceil(x) / 5) * 5)
                mat_v[k].append(cinq(a)); mat_t[k].append(cinq(b))
        print(f'{min(i0 + LOT, len(deps))}/{len(deps)} départs, {time.time() - t0:.0f} s', flush=True)
    print(f'Images : {len(poids)}, médiane {np.median(poids) / 1024:.0f} Ko, max {max(poids) / 1024:.0f} Ko, total {sum(poids) / 1048576:.1f} Mo')
    nommables = [{'nom': d['nom'], 'pop': d['pop'], 'cell': int(cellule([d['lon']], [d['lat']])[0]), 'code': d['code']}
                 for d in communes_departs() if d['pop'] >= 1500]
    json.dump({'_source': 'Temps calculés par collecte/var-carte/calculer.py : réseau routier © contributeurs OpenStreetMap (ODbL), horaires TER © SNCF (GTFS, ODbL).',
               'genere_le': time.strftime('%Y-%m-%d'), 'jour_train': JOUR, 'largeur': W, 'hauteur': H, 'x0': X0, 'y1': Y1, 'pas': PAS,
               'coins': [[lon_de(X0), lat_de(Y1)], [lon_de(X1), lat_de(Y1)], [lon_de(X1), lat_de(Y0)], [lon_de(X0), lat_de(Y0)]],
               'departs': [d['code'] for d in deps] if not o.depart else None, 'communes': nommables},
              open(os.path.join(sortie, 'grille.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    if not o.sans_matrice and not o.depart:
        json.dump({'_source': 'Temps de route calculés par collecte/var-carte/calculer.py (réseau © contributeurs OpenStreetMap, ODbL ; horaires TER © SNCF, ODbL), arrondis aux 5 minutes du dessus. lieux : voiture ; lieuxTrain : voiture ou train, le plus court.',
                   'genere_le': time.strftime('%Y-%m-%dT%H:%M:%S'), 'communes': [d['code'] for d in deps], 'lieux': mat_v, **({'lieuxTrain': mat_t} if mat_t != mat_v else {})},
                  open(os.path.join(RACINE, 'src/data/var-trajets.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
        print('Matrice écrite :', len(deps), 'communes x', len(cles), 'lieux', '' if mat_t != mat_v else '(le train ne raccourcit aucun trajet : lieuxTrain omis)')

if __name__ == '__main__':
    main()

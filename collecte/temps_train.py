"""Table des temps de train réels entre les gares principales, calculée sur les horaires ouverts de la SNCF
(GTFS TGV, Intercités et TER, transport.data.gouv.fr), correspondances comprises. Sans clé, sans API.

Méthode : algorithme de balayage des connexions (Connection Scan) sur un mardi type ; départs testés à 6 h, 8 h, 10 h et 14 h ;
on garde le trajet le plus court (du premier départ à l'arrivée). Correspondance : 8 minutes dans la même gare,
40 minutes entre deux gares d'une même ville à moins de 4 km (Paris Gare de Lyon -> Montparnasse).
Pôles : les gares desservies par au moins 20 départs ce jour-là (environ les villes moyennes et grandes).

Usage : python collecte/temps_train.py dossier_gtfs sortie.json [AAAA-MM-JJ]
À recalculer à chaque changement de service (décembre et juillet).
"""
import csv, io, json, math, sys, zipfile, collections, datetime

dossier, sortie = sys.argv[1], sys.argv[2]
jour = sys.argv[3] if len(sys.argv) > 3 else None
z = zipfile.ZipFile(f'{dossier}/gtfs.zip')
lire = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), encoding='utf-8-sig'))

# Jour de service : un mardi dans trois semaines, sauf date imposée
if not jour:
    d = datetime.date.today() + datetime.timedelta(days=21)
    d += datetime.timedelta(days=(1 - d.weekday()) % 7)
    if (d.month == 12 and d.day >= 18) or (d.month == 1 and d.day <= 4): d += datetime.timedelta(days=21)   # fêtes : service réduit
    jour = d.isoformat()
jour_g = jour.replace('-', '')
services = {r['service_id'] for r in lire('calendar_dates.txt') if r['date'] == jour_g and r['exception_type'] == '1'}
trips = {r['trip_id'] for r in lire('trips.txt') if r['service_id'] in services}

# Gares : on regroupe les points d'arrêt par zone d'arrêt (StopArea)
parent, info = {}, {}
for r in lire('stops.txt'):
    if r.get('location_type') == '1':
        info[r['stop_id']] = (r['stop_name'], float(r['stop_lat']), float(r['stop_lon']))
for r in lire('stops.txt'):
    if r.get('location_type') != '1':
        parent[r['stop_id']] = r.get('parent_station') or r['stop_id']
        if parent[r['stop_id']] not in info:
            info[parent[r['stop_id']]] = (r['stop_name'], float(r['stop_lat']), float(r['stop_lon']))

h = lambda t: (lambda a, b, c: a * 60 + b + c / 60)(*map(int, t.split(':')))
par_trip = collections.defaultdict(list)
for r in lire('stop_times.txt'):
    if r['trip_id'] in trips:
        par_trip[r['trip_id']].append((int(r['stop_sequence']), h(r['arrival_time']), h(r['departure_time']), parent[r['stop_id']]))
connexions, departs = [], collections.Counter()
for t, arrets in par_trip.items():
    arrets.sort()
    for (_, _, dep, a), (_, arr, _, b) in zip(arrets, arrets[1:]):
        connexions.append((dep, arr, a, b, t)); departs[a] += 1
connexions.sort()
print(f'{jour} : {len(trips)} trains, {len(connexions)} connexions, {len(info)} gares')

def km(p, q):
    r = math.pi / 180
    x = (q[2] - p[2]) * r * math.cos((p[1] + q[1]) / 2 * r); y = (q[1] - p[1]) * r
    return 6371 * math.hypot(x, y)
gares = [g for g in info if departs[g] > 0]
voisines = collections.defaultdict(list)
for i, a in enumerate(gares):
    for b in gares[i + 1:]:
        if km(info[a], info[b]) < 4:
            voisines[a].append(b); voisines[b].append(a)
poles = [g for g in gares if departs[g] >= 20]
print(f'{len(poles)} pôles')

INF = 10 ** 9
def balayage(origine, depart):
    arrivee = collections.defaultdict(lambda: INF); premier = {}
    arrivee[origine] = depart; premier[origine] = None
    for v in voisines[origine]:
        arrivee[v] = depart + 40; premier[v] = None
    dans_trip = {}
    for dep, arr, a, b, t in connexions:
        if dep < depart: continue
        if t in dans_trip or arrivee[a] + (0 if premier.get(a) is None else 8) <= dep:
            if t not in dans_trip: dans_trip[t] = premier[a] if premier.get(a) is not None else dep
            if arr < arrivee[b]:
                arrivee[b] = arr; premier[b] = dans_trip[t]
                for v in voisines[b]:
                    if arr + 40 < arrivee[v]: arrivee[v] = arr + 40; premier[v] = dans_trip[t]
    return arrivee, premier

table = {}
for n, o in enumerate(poles):
    meilleur = {}
    for depart in (6 * 60, 8 * 60, 10 * 60, 14 * 60):
        arrivee, premier = balayage(o, depart)
        for d in poles:
            if d == o or arrivee[d] >= INF or premier.get(d) is None: continue
            duree = round(arrivee[d] - premier[d])
            if duree > 0 and duree < meilleur.get(d, INF): meilleur[d] = duree
    table[o] = meilleur
    if n % 50 == 0: print(f'{n}/{len(poles)}', flush=True)

json.dump({'jour': jour, 'poles': {g: {'nom': info[g][0], 'lat': info[g][1], 'lon': info[g][2]} for g in poles},
           'minutes': table}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False)
nom = {info[g][0]: g for g in poles}
for a, b in [('Lyon Part Dieu', 'Paris Gare de Lyon'), ('Saint-Étienne Châteaucreux', 'Lyon Part Dieu'), ('Grenoble', 'Tours'), ('Lyon Part Dieu', 'Limoges Bénédictins'), ('Grenoble', 'Lyon Part Dieu')]:
    if a in nom and b in nom: print(a, '->', b, table[nom[a]].get(nom[b]), 'min')

"""Table des temps de train réels entre les gares principales, calculée sur les horaires ouverts de la SNCF
(GTFS TGV, Intercités et TER, transport.data.gouv.fr), correspondances comprises. Sans clé, sans API.

Méthode : algorithme de balayage des connexions (Connection Scan) sur un mardi type ; départs testés à 6 h, 8 h, 10 h et 14 h ;
on garde le trajet le plus court (du premier départ à l'arrivée). Correspondance : 8 minutes dans la même gare,
40 minutes entre deux gares d'une même ville à moins de 4 km (Paris Gare de Lyon -> Montparnasse).
Pôles : les gares desservies par au moins 20 départs ce jour-là (environ les villes moyennes et grandes).

22/12/2026 (décisions D2 et D4 de Nathan) : quatre valeurs par paire de gares au lieu d'une.
- minutes : tous trains, comme avant ;
- minutes_sans_tgv : sans les trains à grande vitesse (TGV INOUI, OUIGO, ICE, Lyria), c'est-à-dire TER (cars TER compris,
  comme la table tous trains), Intercités et trains régionaux ; même méthode, sur les seules connexions de ces trains ;
- retour, retour_sans_tgv : heure (en minutes depuis minuit) du dernier départ de la gare « de » qui permet d'arriver à
  la gare « a » avant minuit le même jour (balayage à rebours, mêmes correspondances). Sert à savoir si l'on peut rentrer
  le soir même d'un événement lointain (tri.ts, retourPossible).
Le mode d'un train se lit dans l'identifiant de ses arrêts (StopPoint:OCETGV INOUI-87..., StopPoint:OCETrain TER-87...).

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

# Trains à grande vitesse, écartés de la table « sans TGV » (D2).
RAPIDES = {'TGV INOUI', 'OUIGO', 'ICE', 'Lyria'}
mode = lambda stop_id: stop_id.split(':', 1)[-1].removeprefix('OCE').split('-')[0]

h = lambda t: (lambda a, b, c: a * 60 + b + c / 60)(*map(int, t.split(':')))
par_trip = collections.defaultdict(list)
rapides = set()
for r in lire('stop_times.txt'):
    if r['trip_id'] in trips:
        par_trip[r['trip_id']].append((int(r['stop_sequence']), h(r['arrival_time']), h(r['departure_time']), parent[r['stop_id']]))
        if mode(r['stop_id']) in RAPIDES: rapides.add(r['trip_id'])
connexions, departs = [], collections.Counter()
for t, arrets in par_trip.items():
    arrets.sort()
    for (_, _, dep, a), (_, arr, _, b) in zip(arrets, arrets[1:]):
        connexions.append((dep, arr, a, b, t)); departs[a] += 1
connexions.sort()
lentes = [c for c in connexions if c[4] not in rapides]
print(f'{jour} : {len(trips)} trains ({len(rapides & set(par_trip))} à grande vitesse), {len(connexions)} connexions ({len(lentes)} sans TGV), {len(info)} gares')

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
def balayage(origine, depart, conns):
    arrivee = collections.defaultdict(lambda: INF); premier = {}
    arrivee[origine] = depart; premier[origine] = None
    for v in voisines[origine]:
        arrivee[v] = depart + 40; premier[v] = None
    dans_trip = {}
    for dep, arr, a, b, t in conns:
        if dep < depart: continue
        if t in dans_trip or arrivee[a] + (0 if premier.get(a) is None else 8) <= dep:
            if t not in dans_trip: dans_trip[t] = premier[a] if premier.get(a) is not None else dep
            if arr < arrivee[b]:
                arrivee[b] = arr; premier[b] = dans_trip[t]
                for v in voisines[b]:
                    if arr + 40 < arrivee[v]: arrivee[v] = arr + 40; premier[v] = dans_trip[t]
    return arrivee, premier

# D4 : dernier départ de chaque gare pour arriver à « dest » avant minuit (balayage à rebours des connexions).
# limite[x] : heure d'arrivée en x la plus tardive qui permet encore d'arriver à temps ; depart_max[x] : dernier départ de x.
MINUIT = 24 * 60
def rebours(dest, conns_desc):
    limite = collections.defaultdict(lambda: -INF); depart_max = collections.defaultdict(lambda: -INF)
    limite[dest] = MINUIT
    for v in voisines[dest]: limite[v] = MINUIT - 40
    bon_trip = set()
    for dep, arr, a, b, t in conns_desc:
        if dep > MINUIT: continue
        if t in bon_trip or arr <= limite[b]:
            bon_trip.add(t)
            if dep > depart_max[a]:
                depart_max[a] = dep
                if dep - 8 > limite[a]: limite[a] = dep - 8
                for v in voisines[a]:
                    if dep - 40 > limite[v]: limite[v] = dep - 40
    # Depuis une gare voisine à pied (40 min), comme à l'aller.
    r = {}
    for x, m in depart_max.items():
        if x != dest and m > -INF: r[x] = max(r.get(x, -INF), m)
        for v in voisines[x]:
            if v != dest and m - 40 > r.get(v, -INF): r[v] = m - 40
    return r

def table_de(conns):
    table = {}
    for n, o in enumerate(poles):
        meilleur = {}
        for depart in (6 * 60, 8 * 60, 10 * 60, 14 * 60):
            arrivee, premier = balayage(o, depart, conns)
            for d in poles:
                if d == o or arrivee[d] >= INF or premier.get(d) is None: continue
                duree = round(arrivee[d] - premier[d])
                if duree > 0 and duree < meilleur.get(d, INF): meilleur[d] = duree
        table[o] = meilleur
        if n % 100 == 0: print(f'{n}/{len(poles)}', flush=True)
    return table

def retours_de(conns):
    desc = sorted(conns, key=lambda c: (c[0], c[1]), reverse=True)
    poles_set = set(poles)
    r = collections.defaultdict(dict)   # r[de][a] = dernier départ de « de » vers « a »
    for n, dest in enumerate(poles):
        for x, m in rebours(dest, desc).items():
            if x in poles_set: r[x][dest] = round(m)
        if n % 100 == 0: print(f'retours {n}/{len(poles)}', flush=True)
    return r

table = table_de(connexions)
table_lente = table_de(lentes)
retours = retours_de(connexions)
retours_lents = retours_de(lentes)

json.dump({'jour': jour, 'poles': {g: {'nom': info[g][0], 'lat': info[g][1], 'lon': info[g][2]} for g in poles},
           'minutes': table, 'minutes_sans_tgv': table_lente, 'retour': retours, 'retour_sans_tgv': retours_lents},
          open(sortie, 'w', encoding='utf-8'), ensure_ascii=False)
nom = {info[g][0]: g for g in poles}
hm = lambda m: f'{m // 60} h {m % 60:02d}' if m is not None else '-'
for a, b in [('Lyon Part Dieu', 'Paris Gare de Lyon'), ('Saint-Étienne Châteaucreux', 'Lyon Part Dieu'), ('Lyon Part Dieu', 'Grenoble'),
             ('Toulouse Matabiau', 'Bordeaux Saint-Jean'), ('Caen', 'Paris Saint-Lazare'), ('Lille Flandres', 'Lyon Part Dieu'), ('Lille Europe', 'Lyon Part Dieu')]:
    if a in nom and b in nom:
        print(a, '->', b, 'tous trains', hm(table[nom[a]].get(nom[b])), '; sans TGV', hm(table_lente[nom[a]].get(nom[b])),
              '; dernier départ', hm(retours[nom[a]].get(nom[b])), '/ sans TGV', hm(retours_lents[nom[a]].get(nom[b])))

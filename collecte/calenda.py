"""Collecte Calenda (sciences humaines et sociales), sans IA.
Les annonces Calenda sont sous licence CC0 (domaine public). On lit les flux RSS par type, puis chaque page
d'événement avec un vrai navigateur (le site est protégé par une épreuve anti-robots en JavaScript),
au rythme d'une page toutes les deux secondes.
Usage : python collecte/calenda.py sortie.json [--deja ids.txt] [--max 120]
        python collecte/calenda.py sortie.json --plan [--jours 365] [--max 4000] [--deja ids.txt] [--minutes 300]
01/12/2026 (diagnostic de couverture) : les flux RSS ne donnent que les 30 dernières annonces de chaque type, et la
pagination y est ignorée. Le mode --plan lit le plan du site déclaré dans le robots.txt (http://calenda.org/?page=sitemap :
un plan par discipline, chaque annonce avec sa date de modification), garde les annonces modifiées depuis --jours jours,
les plus récentes d'abord, et ouvre chacune au même rythme (une page toutes les deux secondes). Le type est lu dans la page.
Rattrapage du stock : --plan --jours 365 ; suivi quotidien : --plan --jours 4 (ce qui a été publié ou modifié depuis).
Les pages de recherche, interdites par le robots.txt, ne sont jamais utilisées.
"""
import json, re, sys, time, html, urllib.request, urllib.parse
from playwright.sync_api import sync_playwright

from datetime import date, timedelta
FLUX = {40: 'appel', 41: 'colloque', 42: 'seminaire', 45: 'colloque', 46: 'financement', 47: 'financement'}
MOIS = {'janv': 1, 'jan': 1, 'févr': 2, 'fév': 2, 'feb': 2, 'mars': 3, 'mar': 3, 'avr': 4, 'apr': 4, 'mai': 5, 'may': 5, 'juin': 6, 'jun': 6,
        'juil': 7, 'jul': 7, 'août': 8, 'aout': 8, 'aug': 8, 'sept': 9, 'sep': 9, 'oct': 10, 'nov': 11, 'déc': 12, 'dec': 12}
UA = 'AuxAguetsBot/1.0 (+https://auxaguets.org)'   # 08/12/2026 : sans « Mozilla », qu'Anubis met au défi

def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut

OUTRE_MER = re.compile(r'(r[ée]union|moufia|guadeloupe|martinique|guyane|mayotte|polyn[ée]sie|tahiti|nouvelle[- ]cal[ée]donie|noum[ée]a|pointe[- ][àa][- ]pitre|cayenne|fort[- ]de[- ]france|saint[- ]pierre[- ]et[- ]miquelon|wallis|outre[- ]mer|antilles)', re.I)

def geocoder(ville, cp, pays, lieu=''):
    """Renvoie (lat, lon, code pays). Base adresse nationale pour la France, OpenStreetMap ailleurs.
    Passe 3 (01/12/2026, P3-17) : « Saint-Denis » seul donnait Saint-Denis de La Réunion (MSH Paris Nord « à 15 h en avion »).
    Code postal complet d'abord ; un numéro de département (« 93 ») filtre les communes ; sinon la métropole passe devant
    l'outre-mer, sauf si le lieu nomme l'outre-mer (même règle que collecte/geocoder-fr.mjs)."""
    try:
        if pays == 'FR':
            if cp and cp.isdigit() and len(cp) == 5:
                j = json.load(urllib.request.urlopen('https://api-adresse.data.gouv.fr/search/?' + urllib.parse.urlencode({'q': ville, 'type': 'municipality', 'limit': 1, 'postcode': cp}), timeout=8))
                if j['features']:
                    lon, lat = j['features'][0]['geometry']['coordinates']; return lat, lon, 'FR'
                time.sleep(0.3)
            j = json.load(urllib.request.urlopen('https://api-adresse.data.gouv.fr/search/?' + urllib.parse.urlencode({'q': ville, 'type': 'municipality', 'limit': 10}), timeout=8))
            fs = j['features']
            norm = lambda x: re.sub(r'[^a-z]+', '', __import__('unicodedata').normalize('NFD', x or '').encode('ascii', 'ignore').decode().lower())
            # E7 (15/12/2026) : sans nom exact, toute commune ressemblante était prise (« Sorbonne » donnait Sorbon, dans les
            # Ardennes). Seulement une commune dont tous les mots du nom sont écrits (« Lyon 7e »), comme collecte/geocoder-fr.mjs.
            mots = lambda x: re.sub(r'\blez\b', 'les', re.sub(r'\bste\b', 'sainte', re.sub(r'\bst\b', 'saint', re.sub(r'[^a-z0-9]+', ' ', __import__('unicodedata').normalize('NFD', x or '').encode('ascii', 'ignore').decode().lower())))).split()
            ouvre = lambda c, v: 0 < len(mots(c)) <= len(mots(v)) and mots(v)[:len(mots(c))] == mots(c)
            exacts = [f for f in fs if norm(f['properties'].get('city') or f['properties'].get('name')) == norm(ville)] \
                or [f for f in fs if ouvre(re.sub(r'(?i)\s+\d+(er|e)\s+arrondissement$', '', f['properties'].get('city') or f['properties'].get('name') or ''), ville) and (f['properties'].get('score') or 0) >= 0.8]
            if cp and cp.isdigit() and len(cp) in (2, 3):
                exacts = [f for f in exacts if str(f['properties'].get('citycode', '')).startswith(cp)] or exacts
            dom = bool(OUTRE_MER.search(f'{ville} {lieu}'))
            outre = lambda f: 1 if str(f['properties'].get('postcode') or f['properties'].get('citycode') or '').startswith(('97', '98')) else 0
            exacts.sort(key=lambda f: ((0 if dom else outre(f)), -(f['properties'].get('population') or 0)))
            if exacts:
                lon, lat = exacts[0]['geometry']['coordinates']; return lat, lon, 'FR'
        q = urllib.parse.urlencode({'q': ville if pays in ('', '??') else f'{ville}, {pays}', 'format': 'jsonv2', 'limit': 1, 'addressdetails': 1})
        req = urllib.request.Request('https://nominatim.openstreetmap.org/search?' + q, headers={'User-Agent': UA})
        j = json.load(urllib.request.urlopen(req, timeout=8)); time.sleep(1.1)
        if j: return float(j[0]['lat']), float(j[0]['lon']), j[0].get('address', {}).get('country_code', '').upper() or pays
    except Exception:
        pass
    return None, None, pays

PAYS = {'France': 'FR', 'Belgique': 'BE', 'Suisse': 'CH', 'Allemagne': 'DE', 'Italie': 'IT', 'Espagne': 'ES', 'Royaume-Uni': 'GB', 'Luxembourg': 'LU',
        'Pays-Bas': 'NL', 'Portugal': 'PT', 'Canada': 'CA', 'États-Unis': 'US', 'Autriche': 'AT', 'Irlande': 'IE', 'Pologne': 'PL', 'Grèce': 'GR',
        'Grande-Bretagne': 'GB', 'Côte d’Ivoire': 'CI', "Côte d'Ivoire": 'CI', 'Etats-Unis': 'US', 'Algérie (30 022)': 'DZ', 'Maroc': 'MA', 'Tunisie': 'TN', 'Algérie': 'DZ', 'Sénégal': 'SN', 'Brésil': 'BR', 'Mexique': 'MX', 'Argentine': 'AR', 'Québec': 'CA'}

def lire_page(pg, url, type_flux):
    pg.goto(url, wait_until='domcontentloaded', timeout=60000)
    pg.wait_for_selector('#tabledates, #lieux, h1', timeout=30000)
    h = pg.content()
    # og:title est tronqué au-delà de 70 signes : on prend le titre de la page.
    titre = re.sub(r'^Calenda\s*-\s*', '', pg.title()).strip() or html.unescape(re.search(r'<meta property="og:title" content="([^"]*)"', h).group(1)).strip()
    jours = re.findall(r'fyear=(\d{4})&amp;fmonth=(\d{1,2})&amp;fday=(\d{1,2})', h)
    dates = sorted({f'{a}-{int(m):02d}-{int(j):02d}' for a, m, j in jours})
    if not dates: return None
    lieu_html = re.search(r'<div id="lieux">.*?<li class="location">(.*?)</li>', h, re.S)
    lieu = ville = cp = ''; pays = 'FR'
    if lieu_html:
        brut = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<br\s*/?>', '|', lieu_html.group(1)))).strip()
        parties = [x.strip() for x in brut.split('|') if x.strip()]
        lieu = re.sub(r'\s*-\s*$', '', parties[0]) if parties else ''
        if len(parties) > 1:
            m = re.match(r'(.+?),\s*([^,(]+?)\s*(?:\(([\w ]+)\))?$', parties[-1])
            if m: ville, nom_pays, cp = m.group(1).strip(), m.group(2).strip(), (m.group(3) or '').replace(' ', '')
            else: ville, nom_pays = parties[-1], 'France'
            pays = PAYS.get(nom_pays, nom_pays or 'FR')
    format_txt = re.search(r'<div id="eventformats">.*?<p>(.*?)</p>', h, re.S)
    format_txt = html.unescape(format_txt.group(1)) if format_txt else ''
    en_ligne = 'uniquement en ligne' in format_txt.lower()
    hybride = 'hybride' in format_txt.lower() or ('sur site et en ligne' in format_txt.lower())
    # Texte de l'annonce, gardé pour relever prix et jauge (jamais affiché tel quel).
    texte = re.sub(r'\s+', ' ', pg.inner_text('#content') if pg.query_selector('#content') else pg.inner_text('body'))[:8000]
    mots = re.search(r'<div id="motscles">.*?<li>(.*?)</li>', h, re.S)
    themes = [x.strip() for x in html.unescape(mots.group(1)).split(',') if x.strip()][:8] if mots else []
    sujets = [html.unescape(x) for x in re.findall(r'fsubject=\d+">([^<]+)</a>', h)][:4]
    desc = re.search(r'<meta property="og:description" content="([^"]*)"', h)
    resume = html.unescape(desc.group(1)).replace('...', '…').strip() if desc else ''
    resume = re.split(r'(?<=[.!?])\s', resume)
    resume = ' '.join(resume[:2])[:400]
    num = re.search(r'calenda\.org/(\d+)', url).group(1)
    e = {
        'id': f'calenda-{num}', 'titre': titre, 'type': type_flux, 'lien': url, 'source': 'calenda', 'resume': resume,
        'themes': themes, 'disciplines': sujets, 'lieu': lieu, 'ville': '' if en_ligne else ville, 'pays': pays, 'en_ligne': en_ligne,
        'verifie_le': time.strftime('%Y-%m-%d'),
        'texte_source': texte,
    }
    if hybride: e['visio'] = True; e['visio_citation'] = format_txt.strip()
    elif 'uniquement sur site' in format_txt.lower(): e['visio'] = False
    if type_flux in ('appel', 'financement'):
        e['date'] = dates[0]; e['date_limite'] = dates[-1]
    else:
        e['date'] = dates[0]
        if len(dates) > 1: e['date_fin'] = dates[-1]
        # Séances réelles d'un cycle (séminaire sur plusieurs mois) : le calendrier ne montre que ces jours-là.
        if len(dates) > 2: e['seances'] = dates
    if ville and not en_ligne:
        e['lat'], e['lon'], e['pays'] = geocoder(ville, cp, pays, lieu)
    if len(e['pays']) != 2: e['pays'] = '??'
    return e

def main():
    sortie = sys.argv[1]
    deja = set(open(arg('--deja'), encoding='utf-8').read().split()) if arg('--deja') else set()
    # --relire ids.txt : relit ces pages Calenda précises (correction de données déjà importées)
    relire = [l.strip() for l in open(arg('--relire'), encoding='utf-8').read().split() if l.strip().startswith('calenda-')] if arg('--relire') else []
    maxi = int(arg('--max', '120'))
    plan = '--plan' in sys.argv
    jours = int(arg('--jours', '365'))
    fin_au_plus_tard = time.time() + 60 * float(arg('--minutes', '100000'))
    aujourdhui = time.strftime('%Y-%m-%d')
    resultats, vus = [], set()
    with sync_playwright() as p:
        nav = p.chromium.launch()
        pg = nav.new_page(user_agent=UA)
        for ident in relire:
            url = 'https://calenda.org/' + ident.split('-', 1)[1]
            try:
                pg.goto(url, wait_until='domcontentloaded', timeout=60000)
                m = re.search(r'ftype=(\d+)', pg.content())
                e = lire_page(pg, url, FLUX.get(int(m.group(1)), 'colloque') if m else 'colloque')
                if e: resultats.append(e)
            except Exception as err:
                print('échec', url, err, file=sys.stderr)
            time.sleep(2)
        if plan:
            # Plan du site : index, puis un plan par discipline (une annonce peut figurer dans plusieurs).
            pg.goto('https://calenda.org/?page=sitemap', timeout=120000); time.sleep(2)
            index = [html.unescape(x) for x in re.findall(r'<loc>([^<]+)</loc>', pg.request.get('https://calenda.org/?page=sitemap', timeout=120000).text())]
            limite = (date.today() - timedelta(days=jours)).isoformat()
            annonces = {}
            for u in index:
                if 'subject=' not in u: continue
                try:
                    x = pg.request.get(u, timeout=120000).text()
                except Exception as err:
                    print('plan illisible', u, err, file=sys.stderr); continue
                for m in re.finditer(r'<loc>https?://calenda\.org/(\d+)</loc>\s*<lastmod>([^<]+)</lastmod>', x):
                    if m.group(2) >= limite: annonces[m.group(1)] = max(annonces.get(m.group(1), ''), m.group(2))
                time.sleep(2)
            file_ = sorted(annonces, key=lambda k: (annonces[k], int(k)), reverse=True)
            nouvelles = [k for k in file_ if 'calenda-' + k not in deja]
            print(f'Plan du site : {len(annonces)} annonces modifiées depuis {limite}, {len(nouvelles)} pas encore en base.', flush=True)
            for k in nouvelles:
                if len(vus) >= maxi or time.time() > fin_au_plus_tard: break
                url = 'https://calenda.org/' + k
                vus.add('calenda-' + k)
                try:
                    pg.goto(url, wait_until='domcontentloaded', timeout=60000)
                    m = re.search(r'ftype=(\d+)', pg.content())
                    e = lire_page(pg, url, FLUX.get(int(m.group(1))) if m else None)
                except Exception as err:
                    print('échec', url, err, file=sys.stderr); time.sleep(2); continue
                if e and (e.get('date_limite') or e.get('date_fin') or e['date']) >= aujourdhui:
                    if not e.get('type'): e.pop('type', None)
                    resultats.append(e)
                if len(vus) % 100 == 0:
                    print(f'{len(vus)} pages ouvertes, {len(resultats)} événements à venir', flush=True)
                    # Sauvegarde au fil de l'eau : un passage interrompu garde ce qu'il a lu.
                    json.dump({'evenements': resultats}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
                time.sleep(2)
        for type_num, type_flux in ({} if (relire or plan) else FLUX).items():
            pg.goto(f'https://calenda.org/feed.php?type={type_num}', timeout=60000)
            liens = list(dict.fromkeys(re.findall(r'https://calenda\.org/\d+', pg.content())))
            for url in liens:
                ident = 'calenda-' + url.rsplit('/', 1)[1]
                if ident in deja or ident in vus or len(resultats) >= maxi: continue
                vus.add(ident)
                try:
                    e = lire_page(pg, url, type_flux)
                except Exception as err:
                    print('échec', url, err, file=sys.stderr); continue
                if e and (e.get('date_limite') or e.get('date_fin') or e['date']) >= aujourdhui:
                    resultats.append(e)
                time.sleep(2)
        nav.close()
    json.dump({'evenements': resultats}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'{len(resultats)} événements à venir lus sur Calenda ({len(vus)} pages ouvertes).')

if __name__ == '__main__':
    main()

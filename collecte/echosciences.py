"""Collecte des agendas Echosciences (culture scientifique en région), sans IA.
Contenus sous licence Creative Commons BY-NC-SA 2.0 France (mentions légales des sites) : Aux aguets est gratuit,
chaque fiche renvoie à sa page d'origine et la source est nommée sur /sources. Le robots.txt interdit /api et
/open_api : on ne lit que les pages publiques de l'agenda (/evenements), filtrées par type et par mois.
On garde les conférences et les rencontres (débats, cafés des sciences, séminaires, tables rondes) ; on écarte
expositions, ateliers, spectacles, films, visites et jeux, qui ne sont pas des événements de recherche.
Usage : python collecte/echosciences.py sortie.json [--deja ids.txt] [--cache fichier.json] [--ecartes ids.txt] [--sites grenoble,normandie] [--max 600]
--ecartes : y ajoute les fiches écartées (expositions, ateliers...), pour ne plus les rouvrir aux passages suivants.
"""
import json, re, sys, time, html
from poli import Poli, TropDeRequetes, MOIS, nettoyer, dans_un_an, deux_phrases

SITES = {
    'grenoble': 'https://www.echosciences-grenoble.fr', 'auvergne': 'https://www.echosciences-auvergne.fr',
    'savoie-mont-blanc': 'https://www.echosciences-savoie-mont-blanc.fr', 'loire': 'https://www.echosciences-loire.fr',
    'bfc': 'https://www.echosciences-bfc.fr', 'centre-valdeloire': 'https://www.echosciences-centre-valdeloire.fr',
    'grandest': 'https://www.echosciences-grandest.fr', 'nantesmetropole': 'https://www.echosciences-nantesmetropole.fr',
    'normandie': 'https://www.echosciences-normandie.fr', 'paca': 'https://www.echosciences-paca.fr',
    'bretagne': 'https://www.echosciences-bretagne.bzh', 'hauts-de-france': 'https://www.echosciences-hauts-de-france.fr',
    'nouvelle-aquitaine': 'https://echosciences.nouvelle-aquitaine.science', 'occitanie': 'https://www.sciences-en-occitanie.fr',
}
# Types d'événements de chaque site (les identifiants diffèrent d'un site à l'autre, on lit leurs noms).
GARDER = re.compile(r'(?i)conf[ée]rence|rencontre|d[ée]bat|caf[ée]|s[ée]minaire|colloque|table|en ligne|[ée]v[ée]nement|forum|journ[ée]e')
# Dans un type fourre-tout (« Événements »), le titre doit dire ce qu'est l'événement.
OUI = re.compile(r"(?i)conf[ée]rence|rencontre|d[ée]bat|caf[ée][ -]?(des )?sciences?|bar des sciences|s[ée]minaire|colloque|journ[ée]e d['’][ée]tude|"
                 r"table[ -]ronde|symposium|congr[èe]s|controverse|discussion|causerie|midi[s]? (de|des)|conf[ée]rence[- ]d[ée]bat|lecture publique|soutenance")
NON = re.compile(r"(?i)exposition|familial|\bexpo\b|atelier|spectacle|th[ée][âa]tre|concert|projection|film|cin[ée]|plan[ée]tarium|visite|balade|sortie|"
                 r"escape|jeu\b|jeux|festival|stage|f[êe]te\b|march[ée]|salon|hackathon|animation|enfant|famille|serious game|fresque")


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


def mois_suivants(aujourdhui, n=12):
    a, m = int(aujourdhui[:4]), int(aujourdhui[5:7])
    for i in range(n + 1):
        aa, mm = a + (m - 1 + i) // 12, (m - 1 + i) % 12 + 1
        dernier = [31, 29 if aa % 4 == 0 else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mm - 1]
        debut = int(aujourdhui[8:]) if i == 0 else 1
        if i == n: dernier = int(aujourdhui[8:])
        yield f'{debut:02d}/{mm:02d}/{aa}', f'{dernier:02d}/{mm:02d}/{aa}'


def date_bloc(b):
    """<div class="date"><span class="date__month">déc.</span><span class="date__day-number">8</span><span class="date__year">2026</span>"""
    r = []
    for mo, j, a in re.findall(r'date__month">([^<]+)</span>\s*<span class="date__day-number">(\d+)</span>\s*<span class="date__year">(\d{4})', b):
        m = MOIS.get(mo.strip().strip('.').lower()[:4]) or MOIS.get(mo.strip().strip('.').lower()[:3])
        if m: r.append(f'{a}-{m:02d}-{int(j):02d}')
    return r


def type_de(titre, categorie):
    t = (titre + ' ' + categorie).lower()
    if re.search(r'colloque|journ[ée]e d.[ée]tude|symposium|congr[èe]s', t): return 'colloque'
    if re.search(r's[ée]minaire', t): return 'seminaire'
    if re.search(r'soutenance', t): return 'soutenance'
    if re.search(r'rencontre|d[ée]bat|caf[ée]|bar des sciences|table[ -]ronde|discussion|causerie', t): return 'rencontre'
    return 'conference'


def lire_evenement(poli, cle, base, chemin):
    h, _ = poli.lire(base + chemin, conditionnel=False)
    if not h: return None
    categorie = re.search(r'<small class="upper primary-color font-sbold">([^<]*)</small>', h)
    categorie = html.unescape(categorie.group(1)).strip() if categorie else ''
    titre = re.search(r'<main>.*?<h1[^>]*>(.*?)</h1>', h, re.S)
    titre = html.unescape(re.sub(r'<[^>]+>', '', titre.group(1))).strip() if titre else ''
    infos = re.search(r'<div class="infos[^"]*">(.*?)<div class="publication__tags', h, re.S)
    jours = date_bloc(infos.group(1)) if infos else []
    if not titre or not jours: return None
    heures = re.search(r'date__hours">\s*De (\d{1,2}):(\d{2}) à (\d{1,2}):(\d{2})', h)
    if not heures: heures = re.search(r'date__hours">\s*(?:À|A) (\d{1,2}):(\d{2})()()', h)
    corps = re.search(r'<div class="publication__body">(.*?)</main>', h, re.S)
    corps = nettoyer(corps.group(1)) if corps else ''
    aside = re.search(r'<aside>(.*?)</aside>', h, re.S)
    aside = aside.group(1) if aside else ''
    def champ(titre_champ):
        m = re.search(r'<h5[^>]*>\s*' + titre_champ + r'\s*:\s*</h5>(.*?)</div>', aside, re.S)
        return nettoyer(m.group(1)) if m else ''
    tarifs, modalites, public = champ('Tarifs'), champ('Modalités'), champ('Public')
    lieu = ville = adresse = ''; cp = ''
    place = re.search(r'<div class="event__place[^"]*">.*?<address[^>]*>(.*?)</address>', aside, re.S)
    if place:
        nom_lieu = re.search(r'<b>(.*?)</b>', place.group(1), re.S)
        lieu = nettoyer(nom_lieu.group(1)) if nom_lieu else ''
        adresse = nettoyer(re.sub(r'<b>.*?</b>', '', place.group(1), flags=re.S)).replace('\n', ' ').strip()
        # coordonnées parfois écrites dans l'adresse (« 45.192186, 5.768462 ») : retirées
        adresse = re.sub(r',?\s*-?\d{1,3}\.\d{3,}\s*,\s*-?\d{1,3}\.\d{3,}', '', adresse).strip(' ,')
        parties = [x.strip() for x in adresse.split(',') if x.strip() and not re.fullmatch(r'[-\d.\s]+', x.strip())]
        if parties and parties[-1] in ('France',): parties = parties[:-1]
        for p in parties:   # « 21 avenue des Martyrs, 38000 Grenoble »
            m = re.match(r'(\d{5})\s+(.+)', p)
            if m: cp, ville = m.group(1), m.group(2).strip()
        if not ville and parties: ville = re.sub(r'^\d{5}\s*', '', parties[-1]).strip()
        m = re.search(r'\b\d{5}\s+([^\d,]+)$', ville)   # « 2 ter Faubourg de la Bade 63200 Riom »
        if m: ville = m.group(1).strip()
        if adresse and adresse not in lieu: lieu = f'{lieu}, {adresse}' if lieu else adresse
        lieu = re.sub(r',\s*France$', '', lieu)
    en_ligne = bool(re.search(r'(?i)en ligne', categorie)) or bool(re.fullmatch(r'(?i)(100 ?%|uniquement|exclusivement)? ?en ligne.*', modalites))
    slug = chemin.rsplit('/', 1)[1]
    e = {
        'id': f'echosciences-{cle}-{slug}', 'titre': titre, 'type': type_de(titre, categorie), 'date': jours[0],
        'lien': base + chemin, 'source_url': base + chemin, 'source': 'echosciences', 'verifie_par': 'echosciences',
        'lieu': '' if en_ligne else lieu, 'ville': '' if en_ligne else ville, 'pays': 'FR', 'en_ligne': en_ligne, 'resume': deux_phrases(corps),
        'themes': [html.unescape(x) for x in re.findall(r'class="button button--tag" title="([^"]+)"', h)][:8],
        'verifie_le': time.strftime('%Y-%m-%d'),
        'texte_source': '\n'.join(filter(None, [categorie, titre, corps, f'Lieu : {lieu}' if lieu else '', f'Tarifs : {tarifs}' if tarifs else '',
                                                f'Public : {public}' if public else '', f'Modalités : {modalites}' if modalites else '']))[:8000],
        '_categorie': categorie,
    }
    if len(jours) > 1 and jours[-1] != jours[0]: e['date_fin'] = jours[-1]
    if heures:
        e['heure'] = f'{int(heures.group(1)):02d}:{heures.group(2)}'
        if heures.group(3): e['fin'] = f'{int(heures.group(3)):02d}:{heures.group(4)}'
    if tarifs and not re.fullmatch(r'\S*https?://\S+', tarifs.strip()):
        e['prix'] = tarifs.replace('\n', ' ')[:200]
        if re.match(r'(?i)\s*(entrée )?(libre et )?gratuit', tarifs) or re.fullmatch(r'(?i)\s*(entrée )?libre( et gratuite)?\.?\s*|\s*0 ?(€|euros?)\s*', tarifs): e['gratuit'] = True
    return e


def main():
    sortie = sys.argv[1]
    deja = set(open(arg('--deja')).read().split()) if arg('--deja') else set()
    maxi = int(arg('--max', '600'))
    choisis = arg('--sites', ','.join(SITES)).split(',')
    poli = Poli(cache=arg('--cache'))
    aujourdhui = time.strftime('%Y-%m-%d')
    resultats, ouvertes, ecartes = [], 0, 0
    fichier_ecartes = arg('--ecartes')
    def noter(ident):
        if fichier_ecartes:
            with open(fichier_ecartes, 'a', encoding='utf-8') as f: f.write(ident + chr(10))
    # 30/11/2026 (C8) : sur 429 ou 503, arrêt poli de tout le passage (les sites Echosciences partagent la même plateforme) ;
    # les événements déjà lus sont gardés et écrits.
    arret = ''
    try:
        for cle in choisis:
            base = SITES[cle]
            accueil, _ = poli.lire(base + '/evenements', conditionnel=False)
            if not accueil: continue
            types = {i: html.unescape(n).strip() for i, n in re.findall(r'data-category-id="(\d+)">([^<]+)</button>', accueil)}
            gardes = [i for i, n in types.items() if GARDER.search(n) and not NON.search(n)]
            if not gardes: print(cle, ': aucun type de conférence ou de rencontre', types); continue
            chemins = []
            for de, a in mois_suivants(aujourdhui):
                params = '&'.join([f'start_date={de}', f'end_date={a}'] + [f'category_ids%5B%5D={i}' for i in gardes]).replace('/', '%2F')
                page, _ = poli.lire(f'{base}/evenements?{params}', conditionnel=False)
                if not page: continue
                liste = page.split('id="filters_bar"', 1)[-1]
                for c in re.findall(r'href="(?:' + re.escape(base) + r')?(/(?:communautes/[\w-]+/)?evenements/[\w-]+)"', liste):
                    if c not in chemins: chemins.append(c)
            lus = 0
            for chemin in chemins:
                ident = f'echosciences-{cle}-' + chemin.rsplit('/', 1)[1]
                if ident in deja or ouvertes >= maxi: continue
                deja.add(ident); ouvertes += 1
                try:
                    e = lire_evenement(poli, cle, base, chemin)
                except TropDeRequetes: raise
                except Exception as err:
                    print('échec', base + chemin, err, file=sys.stderr); continue
                if not e: continue
                fourre_tout = not re.search(r'(?i)conf[ée]rence|rencontre|d[ée]bat|caf[ée]|s[ée]minaire|colloque', e['_categorie'])
                if NON.search(e['titre']) and not OUI.search(e['titre']) or (fourre_tout and not OUI.search(e['titre'] + ' ' + e['texte_source'][:400])):
                    ecartes += 1; noter(e['id']); continue
                if e.get('date_fin') and e['date_fin'] > e['date'] and not OUI.search(e['titre']) and \
                   (time.mktime(time.strptime(e['date_fin'], '%Y-%m-%d')) - time.mktime(time.strptime(e['date'], '%Y-%m-%d'))) > 14 * 86400:
                    ecartes += 1; noter(e['id']); continue   # plusieurs semaines : exposition ou cycle mal classé
                if not (dans_un_an(e['date'], aujourdhui) or (e.get('date_fin') or '') >= aujourdhui >= e['date']): continue
                del e['_categorie']
                resultats.append(e); lus += 1
            print(f'{cle} : {len(chemins)} annonces listées ({", ".join(types[i] for i in gardes)}), {lus} gardées')
    except TropDeRequetes as err:
        arret = f' Arrêt poli : {err}.'
    poli.garder()
    json.dump({'evenements': resultats}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'Echosciences : {ouvertes} fiches ouvertes, {ecartes} écartées (exposition, atelier, spectacle...), {len(resultats)} événements gardés ({poli.requetes} requêtes).{arret}')


if __name__ == '__main__':
    main()

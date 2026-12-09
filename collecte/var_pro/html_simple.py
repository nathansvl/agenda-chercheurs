"""Sources pro du Var lues dans des pages HTML sans format structuré (09/12/2026), en faits et lien seulement :
titre, dates, heure, lieu, ville, prix ou gratuité quand la page les donne, lien, producteur. Aucune description recopiée.

Chaque source a une fonction de lecture pure (testée sur des pages témoins dans tests/var_pro/) et une fonction de collecte
qui fait les requêtes par la classe Web de collecte/var_collecte.py (robots.txt RFC 9309, une requête par seconde et par site
au plus, cache ETag).

SP03 CMA PACA        liste chargée en JavaScript par /api (interdit par robots.txt) : fiches énumérées par le plan du site,
                     sessions « CMA PACA / Var (83) » lues dans les <option data-…> de chaque fiche.
SP04 INPACT PACA     liste formations.php, puis fiche de chaque formation à venir (tableau date, horaires, lieu).
SP05 Univ. Toulon    cartes Elementor de /agenda/ (date en texte libre, lieu) ; seulement forums, conférences de recherche,
                     portes ouvertes, salons et colloques.
SP06 CAUE Var        cartes de /agenda « Adapté aux publics : … Professionnel », puis la fiche (Lieu, Quand, Tarif).
SP08 Orientation     cartes de /evenements (jour/mois, ville), puis la fiche des villes en zone (Date, Horaires, Lieu).
SP10 CRESS PACA      liste /evenements, puis fiche /details (e-date, e-time, e-place, e-city, e-price-price) ; périodes
                     de plus de 31 jours écartées (appels à manifestation, recensements).
SP11 Pôle Mer        cartes de /evenements/ (pastilles de date, lieu, catégorie) ; le flux RSS ne donne que la date de
                     publication, la fiche seulement l'heure dans le texte.
"""
import html
import re
import time

from . import commun, jsonld

# ---------------------------------------------------------------- SP03 CMA PACA
CMA = 'https://www.cmar-paca.fr'


def cma_urls(sitemap):
    return sorted(set(re.findall(r'<loc>\s*(https://www\.cmar-paca\.fr/detail-offre/[^<\s]+)\s*</loc>', sitemap or '')))


def cma_fiche(url, page, geo):
    """Sorties d'une fiche d'offre : une par session dans le Var (ou en zone)."""
    m = re.search(r'<h1[^>]*offre-titre[^>]*>(.*?)</h1>', page, re.S)
    if not m:
        return []
    titre = commun.ligne(m.group(1))
    them = re.search(r'Thématique\s*:\s*([^<]+)', page)
    cats = [commun.ligne(them.group(1))] if them else []
    tarif = ''
    m = re.search(r'>Tarif</span></span><br>\s*(.*?)</p>', page, re.S)
    if m:
        tarif = commun.ligne(m.group(1))[:120]
    sortie = []
    for o in re.finditer(r'<option value="(\d+)"([^>]*)>([^<]*)', page):
        attrs = dict(re.findall(r'data-([a-z]+)="([^"]*)"', o.group(2)))
        libelle = html.unescape(o.group(3)).strip()
        if not re.search(r'\((83|13|84|04|06)\)', libelle):
            continue
        adresse = html.unescape(attrs.get('lieuexecution') or attrs.get('adresse') or '').strip()
        lieu = geo.lieu(adresse) if adresse else None
        en_ligne = bool(re.search(r'distanciel|en ligne|visio|webinaire', normaliser_l(adresse + ' ' + libelle)))
        if not lieu and not (en_ligne and '(83)' in libelle):
            continue
        if lieu and not commun.dans_zone(lieu[1], lieu[2]):
            continue
        d1 = commun.date_fr(attrs.get('debutsession', ''))
        d2 = commun.date_fr(attrs.get('finsession', '')) or d1
        h1, h2 = commun.hhmm(attrs.get('heuredebut')), commun.hhmm(attrs.get('heurefin'))
        e = commun.sortie('sp03', o.group(1), titre, [(d1, d2, h1, h2 if d2 == d1 else '')], lien=url,
                          producteur="Chambre de métiers et de l'artisanat Provence-Alpes-Côte d'Azur",
                          source_url=CMA + '/offres', lieu=adresse.title() if adresse.isupper() else adresse,
                          ville=lieu[0] if lieu else '', lat=lieu[1] if lieu else None, lon=lieu[2] if lieu else None,
                          prix=tarif, categories=cats, theme_defaut='pro.artisanat', en_ligne=en_ligne and not lieu,
                          cle_externe=f'cma-{o.group(1)}')
        if e:
            sortie.append(e)
    return sortie


def normaliser_l(t):
    return commun.normaliser(t)


def cma(web, geo, journal, limite=None):
    plan = web.get(CMA + '/sitemap.xml', garder=True)
    if plan is None:
        return [], {'sp03': 'plan du site illisible'}
    urls = cma_urls(plan)
    sortie, lues, pannes = [], 0, 0
    for u in urls[:limite]:
        if limite is None and _trop_long():
            break
        # Trois fiches de suite sans réponse : le site est en panne, on n'attend pas 40 s par fiche (mesuré le 09/12 :
        # douze pannes de suite avaient porté le passage à 18 min).
        if pannes >= 3:
            journal('  sp03 CMA PACA : trois pannes de suite, arrêt pour ce passage')
            break
        p = web.get(u)  # sans cache disque : 216 fiches de 150 Ko feraient 34 Mo dans le cache de la tâche
        lues += 1
        pannes = 0 if p else pannes + 1
        if p:
            sortie += cma_fiche(u, p, geo)
    journal(f'  sp03 CMA PACA : {len(sortie)} sessions en zone sur {lues} fiches lues ({len(urls)} au plan du site)')
    return sortie, {}


# ---------------------------------------------------------------- SP04 INPACT
INPACT = 'https://www.inpact-paca.org'


def inpact_liste(page):
    """[(id, titre, date, organisateur)] des formations à venir (avant « Archives »)."""
    page = page.split('<h2>Archives</h2>')[0]
    sortie = []
    for m in re.finditer(r'<h3 class="cf_formation_titre">(.*?)</h3>(.*?)formation_detail\.php\?id=(\d+)', page, re.S):
        bloc = m.group(2)
        d = commun.date_fr(re.search(r'<strong>([\d/]+)</strong>', bloc).group(1)) if re.search(r'<strong>([\d/]+)</strong>', bloc) else None
        org = re.search(r'Organisée par\s*:\s*([^<]+)', bloc)
        sortie.append((m.group(3), commun.ligne(m.group(1)), d, commun.ligne(org.group(1)) if org else ''))
    return sortie


def inpact_fiche(ident, titre, organisateur, page, geo):
    url = f'{INPACT}/formation_detail.php?id={ident}'
    tarifs = ''
    m = re.search(r'<strong>Tarifs</strong><br\s*/?>(.*?)</p>', page, re.S)
    if m:
        morceaux, tarifs = [x for x in (commun.ligne(t) for t in re.split(r'<br\s*/?>', m.group(1))) if x], ''
        for x in morceaux:  # tarifs entiers seulement, jamais une phrase coupée
            if len(tarifs) + len(x) + 2 > 160:
                break
            tarifs = f'{tarifs}; {x}' if tarifs else x
    periodes, lieux = [], []
    # Une formation dont la première journée est passée est déjà commencée : on ne l'annonce plus.
    jours = [commun.date_fr(r.group(1)) for r in re.finditer(r'class="cf_dli_td_d">(.*?)</td>', page, re.S)]
    if any(j and j < commun.AUJ for j in jours):
        return None
    for r in re.finditer(r'class="cf_dli_td_d">(.*?)</td>\s*<td[^>]*class="cf_dli_td_l">(.*?)</td>', page, re.S):
        d = commun.date_fr(r.group(1))
        h1, h2 = commun.heures(commun.ligne(r.group(1)))
        lieu_txt = commun.ligne(r.group(2).replace('<br />', ', ').replace('<br/>', ', '))
        g = geo.lieu(lieu_txt)
        if not d or not g or not commun.dans_zone(g[1], g[2]):
            continue
        periodes.append((d, d, h1, h2))
        lieux.append((lieu_txt, g))
    if not periodes:
        return None
    lieu_txt, g = lieux[0]
    # Les journées d'une même formation sont des séances de la même fiche, au premier lieu donné.
    return commun.sortie('sp04', ident, titre, periodes, lien=url, producteur=organisateur or 'INPACT PACA',
                         source_url=INPACT + '/formations.php', lieu=re.sub(r'^Var,\s*à définir,?\s*', '', lieu_txt).strip(' ,'),
                         ville=g[0], lat=g[1], lon=g[2], prix=tarifs, categories=['formation', 'agriculture'], theme_defaut='pro.agriculture',
                         cle_externe=f'inpact-{ident}')


def inpact(web, geo, journal):
    page = web.get(INPACT + '/formations.php', garder=True)
    if page is None:
        return [], {'sp04': 'liste illisible'}
    liste = [x for x in inpact_liste(page) if x[2] and x[2] >= commun.AUJ - commun.dt.timedelta(400)]
    sortie, pannes = [], 0
    for ident, titre, _, org in liste:
        if _trop_long() or pannes >= 3:  # trois pannes de suite : site en panne, arrêt pour ce passage
            break
        p = web.get(f'{INPACT}/formation_detail.php?id={ident}', garder=True)
        pannes = 0 if p else pannes + 1
        e = inpact_fiche(ident, titre, org, p, geo) if p else None
        if e:
            sortie.append(e)
    journal(f'  sp04 INPACT : {len(sortie)} formations en zone sur {len(liste)} à venir')
    return sortie, {}


# ---------------------------------------------------------------- SP05 Université de Toulon
UTLN = 'https://www.univ-tln.fr'
UTLN_GARDER = re.compile(r'forum|colloque|conference|congres|seminaire|journee (d etude|scientifique|portes ouvertes|mer)|'
                         r'portes ouvertes|job ?dating|salon|orientation|rencontres? (pro|entreprises|recherche)|workshop|'
                         r'symposium|hackathon|soutenance|ecole d ete|summer school|table ronde')
UTLN_ECARTER = re.compile(r'noel|fete|ceremonie|remise des diplomes|laureats|election|cine|concert|spectacle|exposition|'
                          r'sport|gala|soiree (des|d integration)|repas')


def utln_cartes(page):
    """[(titre, lien, date_texte, lieu_texte, catégories)]."""
    sortie = []
    for m in re.finditer(r'<div data-elementor-type="loop-item"[^>]*class="([^"]*)"(.*?)(?=<div data-elementor-type="loop-item"|'
                         r'<div class="e-load-more-anchor"|$)', page, re.S):
        b = m.group(2)
        tit = re.findall(r'elementor-heading-title[^>]*>(?:<a[^>]*>)?(.*?)<', b, re.S)
        liens = re.findall(r'href="(https://www\.univ-tln\.fr/[^"#?]+)"', b)
        champs = [commun.ligne(x) for x in re.findall(r'class="acf-field">(.*?)</span>', b, re.S)]
        cats = re.findall(r'\b(?:category|tag)-([\w-]+)', m.group(1))
        if tit and liens and champs:
            sortie.append((commun.ligne(tit[0]), liens[0], champs[0], champs[1] if len(champs) > 1 else '', cats))
    return sortie


def utln_sortie(carte):
    titre, lien, quand, ou, cats = carte
    t = commun.normaliser(titre)
    if UTLN_ECARTER.search(t) or not UTLN_GARDER.search(t + ' ' + ' '.join(cats).replace('-', ' ')):
        return None
    if not ({'recherche', 'formation'} & set(cats)) and not re.search(r'forum|job ?dating|orientation|portes ouvertes|salon', t):
        return None
    periodes = commun.dates_texte(quand)
    if not periodes:
        return None
    h1, h2 = commun.heures(re.sub(r'\b\d{4}\b', '', quand))
    c = commun.commune_dans_texte(ou)
    en_ligne = not c and bool(re.search(r'visio|en ligne|teams|zoom|webinaire', commun.normaliser(ou)))
    if not c and not en_ligne:
        return None
    slug = lien.rstrip('/').rsplit('/', 1)[-1]
    return commun.sortie('sp05', slug, titre, [(a, b, h1, h2 if a == b else '') for a, b in periodes], lien=lien,
                         producteur='Université de Toulon', source_url=UTLN + '/agenda/', lieu=ou,
                         ville=c['nom'] if c else '', lat=c['lat'] if c else None, lon=c['lon'] if c else None,
                         categories=[x.replace('-', ' ') for x in cats if x != 'agenda'], theme_defaut='pro.formation',
                         en_ligne=en_ligne)


def utln(web, geo, journal):
    page = web.get(UTLN + '/agenda/', garder=True)
    if page is None:
        return [], {'sp05': 'agenda illisible'}
    cartes = utln_cartes(page)
    sortie = [e for e in map(utln_sortie, cartes) if e]
    journal(f'  sp05 Université de Toulon : {len(sortie)} gardées sur {len(cartes)} cartes')
    return sortie, {}


# ---------------------------------------------------------------- SP06 CAUE Var
CAUE = 'https://www.cauevar.fr'


def caue_cartes(page):
    """[(chemin, titre, date_texte)] des cartes « … Professionnel »."""
    sortie = []
    for m in re.finditer(r'<a href="(/agenda/[^"]+)"><h2[^>]*>(.*?)</h2></a><span[^>]*>(.*?)</span><p[^>]*>(.*?)</p>', page, re.S):
        publics = commun.ligne(m.group(4))
        if 'professionnel' in commun.normaliser(publics):
            sortie.append((m.group(1), commun.ligne(m.group(2)), commun.ligne(m.group(3))))
    return sortie


def caue_infos(page):
    """{étiquette: valeur} du bloc « Informations pratiques » (<li><span class="w-1/3 …">Lieu</span><span …>…</span></li>)."""
    infos = {}
    for m in re.finditer(r'<li[^>]*>\s*<span class="w-1/3[^"]*">(.*?)</span>\s*<span[^>]*>(.*?)</span>\s*</li>', page, re.S):
        infos.setdefault(commun.normaliser(commun.ligne(m.group(1))), commun.ligne(m.group(2)))
    return infos


def caue_fiche(chemin, titre, date_carte, page):
    infos = caue_infos(page)
    lieu = infos.get('lieu', '').strip(' )')
    quand = infos.get('quand') or infos.get('date') or date_carte
    periodes = commun.dates_texte(quand) or commun.dates_texte(date_carte)
    c = commun.commune_dans_texte(lieu)
    h1, h2 = commun.heures(re.sub(r'\b\d{4}\b', '', quand))
    if not periodes and periodes_jsonld(page):
        (a, b, h1, h2) = periodes_jsonld(page)[0]
        periodes = [(a, b)]
    if not periodes or not c:
        return None
    tarif = infos.get('tarif') or infos.get('tarifs') or ''
    titre = re.sub(r'^(FORMATION|TABLE RONDE|CONFÉRENCE|CONFERENCE|VISITE|ATELIER)\s*-\s*', lambda m: m.group(1).capitalize() + ' : ', titre)
    return commun.sortie('sp06', chemin.rsplit('/', 1)[-1], titre, [(a, b, h1, h2 if a == b else '') for a, b in periodes],
                         lien=CAUE + chemin, producteur="CAUE du Var (conseil d'architecture, d'urbanisme et de l'environnement)",
                         source_url=CAUE + '/agenda', lieu=lieu, ville=c['nom'], lat=c['lat'], lon=c['lon'], prix=tarif[:120],
                         categories=['architecture', 'urbanisme'], theme_defaut='pro.btp')


def caue(web, geo, journal):
    page = web.get(CAUE + '/agenda', garder=True)
    if page is None:
        return [], {'sp06': 'agenda illisible'}
    cartes = caue_cartes(page)
    sortie = []
    for chemin, titre, quand in cartes:
        if not any(b >= commun.AUJ for _, b in commun.dates_texte(quand)):
            continue
        p = web.get(CAUE + chemin, garder=True)
        e = caue_fiche(chemin, titre, quand, p) if p else None
        if e:
            sortie.append(e)
    journal(f'  sp06 CAUE Var : {len(sortie)} pour les professionnels ({len(cartes)} cartes « Professionnel »)')
    return sortie, {}


# ---------------------------------------------------------------- SP08 Orientation Région Sud
ORIENT = 'https://www.orientation-regionsud.fr'


def orient_cartes(page):
    """[(chemin, titre, jj/mm, ville)]."""
    sortie = []
    for m in re.finditer(r'card-header_date">\s*([\d/]+)\s*</p>\s*<p class="card-header_ville"><span>([^<]*)</span>.*?'
                         r'<h5 class="card-title">(.*?)</h5>.*?class="stretched-link" href="(/evenements/[^"]+)"', page, re.S):
        sortie.append((m.group(4), commun.ligne(m.group(3)), m.group(1), commun.ligne(m.group(2))))
    return sortie


def orient_fiche(chemin, titre, page):
    txt = commun.ligne(page)
    m = re.search(r'Date\s*:\s*(.*?)(?=Horaires|Lieu|$)', txt)
    periodes = commun.dates_texte(m.group(1)) if m else []
    m = re.search(r'Horaires\s*:\s*(.*?)(?=Lieu|Date|$)', txt)
    h1, h2 = commun.heures(m.group(1)) if m else ('', '')
    m = re.search(r'Lieu\s*:\s*(.*?)(?=\s+(?:Participez|Inscri|Consultez|Retour|Plus d|Tarif|Gratuit|Entrée)|$)', txt)
    lieu = m.group(1).strip(' .') if m else ''
    c = commun.commune_dans_texte(lieu)
    if not periodes or not c:
        return None
    gratuit = True if re.search(r'gratuit', commun.normaliser(txt.split('Retour Nous suivre')[0])) else None
    cat = re.search(r'\b(Forums, salons|Journées portes ouvertes|Conférences?|Ateliers?)\b', txt)
    return commun.sortie('sp08', chemin.rsplit('/', 1)[-1], titre, [(a, b, h1, h2 if a == b else '') for a, b in periodes],
                         lien=ORIENT + chemin, producteur='Orientation Région Sud', source_url=ORIENT + '/evenements',
                         lieu=lieu, ville=c['nom'], lat=c['lat'], lon=c['lon'], gratuit=gratuit,
                         prix='Gratuit sur inscription' if gratuit else '',
                         categories=[cat.group(1)] if cat else ['orientation'], theme_defaut='pro.formation.orientation')


def orientation(web, geo, journal):
    page = web.get(ORIENT + '/evenements', garder=True)
    if page is None:
        return [], {'sp08': 'liste illisible'}
    cartes = orient_cartes(page)
    sortie = []
    for chemin, titre, _, ville in cartes:
        g = geo.ville(ville.title())
        if not g or not commun.dans_zone(g[1], g[2]):
            continue
        p = web.get(ORIENT + chemin, garder=True)
        e = orient_fiche(chemin, titre, p) if p else None
        if e:
            sortie.append(e)
    journal(f'  sp08 Orientation Région Sud : {len(sortie)} en zone sur {len(cartes)} événements')
    return sortie, {}


# ---------------------------------------------------------------- SP10 CRESS PACA
CRESS = 'https://www.cresspaca.org'


def cress_chemins(page):
    return sorted(set(re.findall(r'href="(/evenement/[^"/]+)/details"', page or '')))


def _cls(page, nom):
    """Premier texte non vide d'un élément de cette classe (« <p class="e-date"><span class="e-date">Le 10 … »)."""
    for m in re.finditer(r'class="' + nom + r'"[^>]*>([^<]*)', page):
        v = html.unescape(m.group(1)).strip()
        if v:
            return v
    return ''


def cress_fiche(chemin, page, geo):
    m = re.search(r'<h1[^>]*e-title[^>]*>(.*?)</h1>', page, re.S) or re.search(r'<h1[^>]*>(.*?)</h1>', page, re.S)
    if not m:
        return None
    titre = commun.ligne(m.group(1))
    bloc = page[page.find('class="e-datetime"'):] if 'class="e-datetime"' in page else page
    quand, heure = _cls(bloc, 'e-date'), _cls(bloc, 'e-time')
    periodes = commun.dates_texte(quand)
    if not periodes or any((b - a).days > 31 for a, b in periodes):
        return None
    h1, h2 = commun.heures(heure)
    place, rue, ville = _cls(bloc, 'e-place'), _cls(bloc, 'e-street'), _cls(bloc, 'e-city')
    g = geo.ville(ville) if ville else None
    en_ligne = not g and bool(re.search(r'visio|en ligne|distanciel|webinaire', commun.normaliser(place + ' ' + titre)))
    if g and not commun.dans_zone(g[1], g[2]):
        return None
    if not g and not en_ligne:
        return None
    prix = ' / '.join(x.strip(' !') for x in re.findall(r'class="e-price-price"[^>]*>([^<]*)', bloc) if x.strip())
    return commun.sortie('sp10', chemin.rsplit('/', 1)[-1][:60], titre, [(a, b, h1, h2 if a == b else '') for a, b in periodes],
                         lien=CRESS + chemin + '/details', producteur="CRESS Provence-Alpes-Côte d'Azur",
                         source_url=CRESS + '/evenements', lieu=', '.join(x for x in [place, rue] if x),
                         ville=g[0] if g else '', lat=g[1] if g else None, lon=g[2] if g else None, prix=prix,
                         categories=['économie sociale et solidaire'], theme_defaut='pro.rse', en_ligne=en_ligne)


def cress(web, geo, journal):
    page = web.get(CRESS + '/evenements', garder=True)
    if page is None:
        return [], {'sp10': 'liste illisible'}
    chemins = cress_chemins(page)
    sortie = []
    for c in chemins:
        p = web.get(CRESS + c + '/details', garder=True)
        e = cress_fiche(c, p, geo) if p else None
        if e:
            sortie.append(e)
    journal(f'  sp10 CRESS PACA : {len(sortie)} en zone sur {len(chemins)} événements')
    return sortie, {}


# ---------------------------------------------------------------- SP11 Pôle Mer Méditerranée
POLEMER = 'https://polemermediterranee.com'
_MOIS_ABR = {'jan': 1, 'fev': 2, 'fév': 2, 'mar': 3, 'avr': 4, 'mai': 5, 'jun': 6, 'juin': 6, 'jui': 7, 'juil': 7, 'aou': 8,
             'aoû': 8, 'sep': 9, 'oct': 10, 'nov': 11, 'dec': 12, 'déc': 12}


def polemer_cartes(page):
    """[(lien, titre, [dates], catégorie, lieu)]."""
    sortie = []
    for m in re.finditer(r'<article class="event[^"]*">\s*<a href="([^"]+)">(.*?)</article>', page, re.S):
        b = m.group(2)
        dates = []
        for j, mo, an in re.findall(r'class="day">(\d+)</span>\s*<span class="month">([^<]+)</span>\s*<span class="year">(\d{4})', b):
            k = commun.sans_accents(mo.strip().lower())[:4].rstrip('.')
            n = _MOIS_ABR.get(k) or _MOIS_ABR.get(k[:3])
            try:
                dates.append(commun.dt.date(int(an), n, int(j)))
            except (TypeError, ValueError):
                pass
        tag = re.search(r'class="tag">([^<]*)', b)
        lieu = re.search(r'class="date">([^<]*)', b)
        titre = re.search(r'<h5>(.*?)</h5>', b, re.S)
        if titre and dates:
            sortie.append((m.group(1), commun.ligne(titre.group(1)), dates, commun.ligne(tag.group(1)) if tag else '',
                           commun.ligne(lieu.group(1)) if lieu else ''))
    return sortie


def polemer_sortie(carte, geo, page=None):
    lien, titre, dates, tag, lieu = carte
    g = geo.lieu(lieu) if lieu else None
    if not g:
        m = re.search(r'\b(?:de|à|a)\s+([A-ZÀ-Ý][\w\'’ -]+)$', lieu or '')
        g = geo.ville(m.group(1)) if m else None
    en_ligne = bool(re.search(r'webinaire|en ligne|visio', commun.normaliser(titre + ' ' + lieu)))
    if g and not commun.dans_zone(g[1], g[2]):
        return None
    if not g and not en_ligne:
        return None
    h1 = h2 = ''
    if page:
        # « Rendez-vous le 14 décembre 2026 de 9h30 à 13h » : l'heure n'est reprise que si la phrase porte la date de la carte.
        for p in re.split(r'(?<=[.!?])\s+', commun.ligne(page)):
            if any((a == dates[0]) for a, _ in commun.dates_texte(p)) and re.search(r'\d{1,2}\s*h', p):
                h1, h2 = commun.heures(re.sub(r'\b\d{4}\b', '', p))
                break
    d1, d2 = dates[0], dates[-1]
    return commun.sortie('sp11', lien.rstrip('/').rsplit('/', 1)[-1][:60], titre, [(d1, d2, h1, h2 if d1 == d2 else '')],
                         lien=lien, producteur='Pôle Mer Méditerranée' if 'pôle' in tag.lower() else
                         f'Pôle Mer Méditerranée ({tag.lower() or "partenaire"})',
                         source_url=POLEMER + '/evenements/', lieu=lieu, ville=g[0] if g else '', lat=g[1] if g else None,
                         lon=g[2] if g else None, categories=['économie maritime'], description_themes=titre,
                         theme_defaut='pro.maritime', en_ligne=en_ligne and not g)


def polemer(web, geo, journal):
    page = web.get(POLEMER + '/evenements/', garder=True)
    if page is None:
        return [], {'sp11': 'liste illisible'}
    cartes = polemer_cartes(page)
    sortie = []
    for c in cartes:
        if c[2][-1] < commun.AUJ:
            continue
        e = polemer_sortie(c, geo)
        if e:  # en zone : la fiche pour l'heure
            p = web.get(c[0], garder=True)
            e = polemer_sortie(c, geo, p) or e
            sortie.append(e)
    journal(f'  sp11 Pôle Mer Méditerranée : {len(sortie)} en zone sur {len(cartes)} événements')
    return sortie, {}


# ---------------------------------------------------------------- budget de temps (--minutes de var_collecte.py)
DEBUT_BUDGET = [None, 0]  # (heure de début, minutes)


def _trop_long():
    debut, minutes = DEBUT_BUDGET
    return bool(debut and minutes and (time.time() - debut) > minutes * 60)


def periodes_jsonld(page):
    """Repli : dates d'un Event schema.org de la fiche, si elle en publie un (aucune des 11 sources au 09/12/2026)."""
    return [(x['debut'], x['fin'] or x['debut'], x['heure'], x['heure_fin']) for x in jsonld.evenements(page) if x['debut']]

"""C14 Bibliothèque nationale de France (François-Mitterrand, Richelieu, Arsenal, Opéra à Paris ; Maison Jean-Vilar à
Avignon ; expositions hors les murs) : expositions, conférences, rencontres, colloques, journées d'étude.

Relu le 14/12/2026 :
- robots.txt (www.bnf.fr) : seuls les fichiers techniques et /search/, /admin/, /user/... sont interdits ; aucun robot
  d'IA nommé, pas de Crawl-delay (le lecteur garde une seconde entre deux pages).
- Conditions générales d'utilisation (https://www.bnf.fr/fr/conditions-generales-utilisation-site-bnf-fr) : la BnF se dit
  « titulaire des droits du producteur de la base de données que constitue le Site » (art. 6.1) et réserve marques et
  documents numérisés (6.2, 6.3) ; aucune clause n'interdit la reprise des faits ni la lecture automatique, et l'agenda est
  publié en flux RSS (https://www.bnf.fr/fr/agenda/rss). On ne reprend que des faits (titre, dates, lieu, lien), jamais de
  texte affiché : extraction non substantielle de la base. Point à surveiller si la BnF publie un jour une clause contraire.
Format : le flux RSS ne donne que les 30 entrées les plus proches (sa pagination est ignorée) ; la liste HTML de l'agenda
(/fr/agenda?page=N, 8 cartes par page, 13 pages le 14/12/2026) donne tout : catégorie, site, titre, lien. Puis la fiche de
chaque événement retenu (bloc « Informations pratiques ») pour les dates exactes (« Du mardi 13 octobre 2026 au dimanche
14 février 2027 », « Mercredi 16 décembre 2026 / 18 h 30 – 20 h »), la salle et l'adresse.
Pris : Expositions (c.expo), Conférences, Rencontres, Colloques, Journées d'étude, Journées professionnelles, Séminaires
(c.rencontre), Spectacle vivant (c.spectacle). Laissés : visites guidées, ateliers, projections jeune public.
Synopsis (chapô de la fiche, ou description du flux) : pour le tri seulement.
"""
import html as _html
import re

from . import commun as c

CODE = 'C14'
SITE = 'https://www.bnf.fr'
LISTE = SITE + '/fr/agenda?gratuit&payant&recherche=&quand=&page={p}'
RSS = SITE + '/fr/agenda/rss'
PLAFOND_FICHES = 150
PAGES_MAX = 30
GARDE = {
    'expositions': 'expo',
    'conferences': 'conference', 'colloques': 'conference', 'journees d\'etude': 'conference', 'seminaires': 'conference',
    'cours': 'conference',
    'rencontres': 'rencontre', 'journees professionnelles': 'rencontre', 'debats': 'rencontre', 'lectures': 'rencontre',
    'spectacle vivant': 'spectacle',
}
# Sites de la BnF et lieux partenaires fréquents : ville et adresse de repli quand la fiche n'en donne pas.
SITES = {
    'francois-mitterrand': ('Paris', 'Quai François-Mauriac, 75013 Paris'),
    'richelieu': ('Paris', '5 rue Vivienne, 75002 Paris'),
    'arsenal': ('Paris', '1 rue de Sully, 75004 Paris'),
    'opera': ('Paris', 'Palais Garnier, 75009 Paris'),
    'jean-vilar': ('Avignon', 'Maison Jean-Vilar, 8 rue de Mons, 84000 Avignon'),
    'inha': ('Paris', 'INHA, 2 rue Vivienne, 75002 Paris'),
    'college de france': ('Paris', 'Collège de France, 11 place Marcelin-Berthelot, 75005 Paris'),
}


def cle(s):
    return c.sans_accents(s).replace('’', "'").strip()


def lire_rss(web):
    """{lien: description texte} des 30 entrées du flux (pour le synopsis quand la fiche est maigre)."""
    t = web.get(RSS, garder=False) or ''
    out = {}
    for it in re.findall(r'<item>(.*?)</item>', t, re.S):
        lien = re.search(r'<link>(.*?)</link>', it, re.S)
        d = re.search(r'<description>(.*?)</description>', it, re.S)
        if lien and d:
            ps = [c.ligne(p) for p in re.findall(r'<p>(.*?)</p>', _html.unescape(d.group(1)), re.S)]
            longs = [p for p in ps if len(p) > 60]
            out[lien.group(1).strip()] = ' '.join(longs)
    return out


def lire_liste(web, journal):
    cartes, vus = [], set()
    for p in range(PAGES_MAX):
        if web.epuise():
            break
        t = web.get(LISTE.format(p=p), garder=False)
        if not t:
            break
        blocs = re.split(r'class="vignette views-row blockEvent', t)[1:]
        if not blocs:
            break
        for b in blocs:
            b = b[:6000]
            tags = [c.ligne(x) for x in re.findall(r'<a class="etiquette_rectangular[^>]*>(.*?)</a>', b, re.S)]
            h = re.search(r'<h3[^>]*>\s*<a href="(/fr/agenda/[^"?#]+)"[^>]*>(.*?)</a>', b, re.S)
            d = re.search(r'field-daterange1">(.*?)</div>', b, re.S)
            if not h or h.group(1) in vus:
                continue
            vus.add(h.group(1))
            cartes.append({'cat': tags[0] if tags else '', 'site': tags[1] if len(tags) > 1 else '',
                           'lien': SITE + h.group(1), 'titre': c.ligne(h.group(2)),
                           'quand': c.ligne(d.group(1)) if d else ''})
        if 'Page suivante' not in t:
            break
    return cartes


def infos_fiche(page):
    """(bloc des dates, salle, adresse, chapô) d'une fiche."""
    t = c.texte(page)
    i = t.find('Informations pratiques')
    bloc = t[i:i + 1500] if i >= 0 else ''
    # La colonne « En ce moment » et la liste des séances du cycle portent d'autres dates : on coupe avant.
    for borne in ('En ce moment', 'Voir toutes les s', 'Toutes les s', 'Trucs et astuces'):
        k = bloc.find(borne)
        if k > 0:
            bloc = bloc[:k]
    bloc = re.sub(r'(\d)\s+er\b', r'\1', bloc)  # « 1 er juin »
    j = bloc.find('Adresse')
    dates = bloc[:j] if j > 0 else bloc
    # Les étiquettes d'onglets (« Dates et horaires », « Tarifs », « Accès », « Réservation ») précèdent le contenu.
    dates = re.sub(r'Dates et horaires|DATES|R[ée]servation|Tarifs|Acc[èe]s|Informations pratiques', ' ', dates)
    salle, adresse = '', ''
    lignes = [l.strip() for l in bloc.split('\n') if l.strip()]
    if j > 0:
        avant = [l.strip() for l in bloc[:j].split('\n') if l.strip()]
        salle = avant[-1] if avant and not re.search(r'\d{4}|\bh\b|gratuit|r[ée]serv|recommand|tarif', avant[-1], re.I) else ''
        apres = [l.strip() for l in bloc[j + len('Adresse'):].split('\n') if l.strip()]
        adresse = apres[0] if apres else ''
    else:
        # Hors les murs : « Musée départemental de la Céramique / 39, rue de la République – 63190 Lezoux ».
        for n, l in enumerate(lignes):
            if re.search(r'\b\d{5}\s+[A-ZÉÈ]|\([0-9]{2}\)\s*$', l):
                salle = lignes[n - 1] if n and not re.search(r'\d{4}', lignes[n - 1]) else ''
                if n >= 2 and re.match(r'(place|rue|quai|avenue|boulevard|\d)', l, re.I) is None and \
                        re.match(r'(place|rue|quai|avenue|boulevard|\d)', lignes[n - 1], re.I):
                    salle, l = lignes[n - 2], lignes[n - 1] + ', ' + l
                adresse = l
                break
    k = t.find('Partager')
    chapo = ''
    if k > 0:
        # Le chapô : les lignes juste avant « Partager », en remontant jusqu'au bouton « Réserver », à une date ou à
        # un crédit d'image (©), qui le précèdent sur la page.
        pris = []
        for l in reversed([l.strip() for l in t[:k].split('\n') if l.strip()]):
            if re.search(r'R[ée]server|©|\b\d{1,2}\s*h\b|\b(19|20)\d{2}\b\s*$', l) or c.dates_fr(l) and len(l) < 40:
                break
            pris.insert(0, l)
        chapo = ' '.join(pris)[:3000]
    return dates, salle, adresse, chapo


def ville_de(site, adresse):
    s = cle(site)
    for k, (v, adr) in SITES.items():
        if k in s:
            return v, adr
    m = re.search(r'\b\d{5}\s+([A-ZÉÈ][\w\-’\' ]+)', adresse or '') or \
        re.search(r'([A-ZÉÈ][\w\-’\']+)\s*\(\d{2}\)', adresse or '')
    if m:
        return m.group(1).strip(), adresse
    if re.search(r'\bParis\b', adresse or ''):
        return 'Paris', adresse
    return '', adresse


def intervenants_de(texte):
    m = re.search(r'(?:\bpar|\bavec|en pr[ée]sence de|conf[ée]rence de)\s+([^.\n]{3,160})', texte or '', re.I)
    if not m:
        return ''
    s = m.group(1).strip(' ,;:')
    if re.match(r"(?:la|le|les|l'|l’|un|une|des|du)\b", s):  # « par la BnF, le CNL... » ne nomme personne
        return ''
    return s[:160] if re.search(r'\b[A-ZÉÈ][a-zéèëïç\-]+\s+[A-ZÉÈ][\w\-]+', s) else ''


def collecter(web, journal):
    ia = web.ia_permise(SITE + '/')
    rss = lire_rss(web)
    cartes = lire_liste(web, journal)
    sortie, fiches, sans_ville = [], 0, []
    for k in cartes:
        genre = GARDE.get(cle(k['cat']))
        if not genre:
            continue
        if fiches >= PLAFOND_FICHES or web.epuise():
            journal(f'  {CODE} BnF : plafond de fiches atteint')
            break
        fiches += 1
        page = web.get(k['lien'], garder=False)
        if not page:
            continue
        bloc, salle, adresse, chapo = infos_fiche(page)
        syn = ' '.join(x for x in (chapo, rss.get(k['lien'], '')) if x)[:3000]
        ville, adr = ville_de(k['site'], adresse)
        if not ville:
            sans_ville.append(k['titre'])
            continue
        # « François-Mitterrand - Grand auditorium » (salle donnée par la fiche) ou le site de la carte.
        nom = salle if salle and cle(k['site']).split()[0:1] and cle(k['site'])[:6] in cle(salle) else \
            ' - '.join(x for x in [k['site'], salle] if x)
        bnf = any(s in cle(k['site']) for s in ('francois-mitterrand', 'richelieu', 'arsenal', 'opera', 'jean-vilar'))
        if nom and adr and cle(adr).startswith(cle(nom)):
            nom = ''
        lieu = ', '.join(x for x in [('BnF ' + nom) if bnf and nom else nom, adr] if x)
        if genre == 'expo':
            debut, fin = c.periode_fr(bloc)
            if not fin:
                debut, fin = c.periode_fr(k['quand'])
            e = c.expo(CODE, k['titre'], debut, fin, k['lien'], lieu=lieu, ville=ville, synopsis=syn, ia=ia,
                       ident=k['lien'].rsplit('/', 1)[-1])
            if e:
                sortie.append(e)
            continue
        # La date de la carte (champ structuré) fait foi pour une séance unique : la fiche a déjà porté un jour faux
        # (« Mardi 17 janvier 2027 » pour le mardi 19). Sinon, les dates de la fiche.
        carte = c.dates_fr(k['quand'])
        if len(carte) == 1 and not re.search(r'prochaine|until|au\b', k['quand'], re.I):
            jours = [d for d in carte if d >= c.AUJ]
        else:
            jours = sorted({d for d in c.dates_fr(bloc) if d >= c.AUJ}) or [d for d in carte if d >= c.AUJ]
        heures = re.findall(r'\b\d{1,2}\s*h\s*\d{0,2}', bloc)
        h1 = c.hhmm(heures[0]) if heures else ''
        h2 = c.hhmm(heures[1]) if len(heures) > 1 else ''
        slug = k['lien'].rsplit('/', 1)[-1]
        if genre == 'spectacle':
            e = c.spectacle(CODE, k['titre'], jours, k['lien'], lieu=lieu, ville=ville, heure=h1, synopsis=syn, ia=ia,
                            ident=slug, intervenants=intervenants_de(syn))
            if e:
                sortie.append(e)
            continue
        for j in jours[:20]:
            e = c.rencontre(CODE, k['titre'], j, k['lien'], lieu=lieu, ville=ville, typ=genre, heure=h1, fin=h2,
                            synopsis=syn, ia=ia, intervenants=intervenants_de(syn), ident=f'{slug}-{j.isoformat()}')
            if e:
                sortie.append(e)
    if sans_ville:
        journal(f'  {CODE} BnF : {len(sans_ville)} sans ville reconnue, laissés : {"; ".join(sans_ville)[:300]}')
    journal(f'  {CODE} BnF : {len(cartes)} cartes, {fiches} fiches lues, {len(sortie)} événements à venir')
    return sortie

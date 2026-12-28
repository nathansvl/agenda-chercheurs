"""C29 Châteauvallon-Liberté, scène nationale (Châteauvallon à Ollioules, Le Liberté à Toulon).

Relu le 15/12/2026 :
- robots.txt : seuls /wp-admin/ et la recherche (/?s=) sont interdits, aucun robot d'IA nommé, pas de Crawl-delay ;
- mentions légales (/articleeditorial/mentions-legales/) : éditeur et hébergeur seulement, aucune clause sur la reprise ;
  crédits (/articleeditorial/credits/) : seules les photographies sont réservées (« ne peuvent être utilisées sans
  autorisation du pôle communication ») ; aucune image n'est reprise ici.
Format : les spectacles ne sont pas exposés par l'API WordPress. On lit la page de saison (/saison/saison-26-27/, liens
trouvés sur l'accueil, les deux saisons les plus récentes) : chaque carte donne le lien, le titre, la discipline, les jours
(classes « jour-AAAA-MM-JJ ») et la salle (icône Châteauvallon ou Liberté). Puis la fiche de chaque production à venir
(150 au plus) : salle exacte (« Lieu »), dates et heures (« Dates »), et la description courte (meta description) pour le
tri seulement.
Ce qui est pris : spectacles (théâtre, danse, cirque, musique, opéra), un par production et par lieu avec toutes ses dates ;
concerts marqués « Concert » ; séances de cinéma en film, ciné-rencontres et avant-premières en ciné-débat, expositions,
rencontres et tables rondes en rencontre.
"""
import re

from . import commun as c

CODE = 'C29'
SITE = 'https://www.chateauvallon-liberte.fr/'
PLAFOND = 150
# Adresses publiées par le site (mentions légales) ; la page ne donne pas de coordonnées.
SALLES = {
    'chateauvallon': ('Châteauvallon, 795 chemin de Châteauvallon, 83190 Ollioules', 'Ollioules'),
    'liberte': ('Le Liberté, Grand Hôtel, place de la Liberté, 83000 Toulon', 'Toulon'),
}
VILLES = ['Ollioules', 'Toulon', 'La Seyne-sur-Mer', 'Hyères', 'Porquerolles', 'Six-Fours-les-Plages', 'Sanary-sur-Mer',
          'La Garde', 'La Valette-du-Var', 'Le Pradet', 'Le Revest-les-Eaux', 'Bandol', 'Saint-Mandrier-sur-Mer']


def _cartes(page):
    """Cartes de la page de saison : lien, titre, sous-titre, discipline, jours, salle (icône)."""
    out = []
    for k in re.split(r'<div class="col-md-6 col-lg-4 event-card', page)[1:]:
        u = re.search(r'href="(https://www\.chateauvallon-liberte\.fr/evenement/[^"#]+/)"', k)
        if not u:
            continue
        tag = re.search(r'btn-outline-dark">(.*?)</span>', k, re.S)
        ic = re.search(r'icon-(liberte|chateauvallon) float', k)
        out.append({'url': u.group(1), 'titre': c.ligne((re.search(r'<h2>(.*?)</h2>', k, re.S) or [None, ''])[1]),
                    'sous': c.ligne((re.search(r'<h3>(.*?)</h3>', k, re.S) or [None, ''])[1]),
                    'tag': c.ligne(tag.group(1)) if tag else '',
                    'jours': sorted({c.date_iso(j) for j in re.findall(r'jour-(\d{4}-\d\d-\d\d)', k)} - {None}),
                    'salle': ic.group(1) if ic else ''})
    return out


def _fiche(page):
    """Salle, dates et heures, description courte d'une fiche."""
    # Bloc « Lieu » : premier élément = théâtre (avec ou sans logo), second = salle.
    bloc_l = re.search(r'<div class="h3">Lieu</div>\s*<ul class="g-event-specs">(.*?)</ul>', page or '', re.S)
    items = [c.ligne(re.sub(r'<span class="[^"]*icon[^"]*"></span>', '', x))
             for x in re.findall(r'<li>(.*?)</li>', bloc_l.group(1) if bloc_l else '', re.S)]
    items = [x for x in items if x]
    dates = []
    bloc = re.search(r'g-event-dates">(.*?)</ul>', page or '', re.S)
    for j, h in re.findall(r'<span>([^<]*\d{4})</span>\s*<span>([^<]*)</span>', bloc.group(1) if bloc else ''):
        d = c.dates_fr(j)
        if d:
            dates.append((d[0], c.hhmm(h)))
    desc = re.search(r'<meta name="description" content="([^"]*)"', page or '')
    return {'lieu': items[0] if items else '', 'salle': items[1] if len(items) > 1 else '',
            'dates': dates, 'desc': c.ligne(desc.group(1)) if desc else ''}


def tarifs(page):
    """(prix, gratuit) d'après la liste « Tarifs » de la fiche (V3, 28/12/2026) : « De 15 à 30 € », « 12 € », (« », True) si
    la fiche dit gratuit, ('', None) si elle ne dit rien. Le tarif du parking écrit plus bas n'est pas lu."""
    bloc = re.search(r'id="priceList">(.*?)</ul>', page or '', re.S)
    if not bloc:
        return '', None
    lignes = [c.ligne(x) for x in re.findall(r'<li>(.*?)</li>', bloc.group(1), re.S)]
    if any(re.search(r'gratuit|entr[ée]e libre', c.sans_accents(l)) for l in lignes) and not any('€' in l for l in lignes):
        return 'Gratuit', True
    vals = [float(v.replace(',', '.')) for l in lignes for v in re.findall(r'(\d+(?:[.,]\d+)?)\s*€', l)]
    vals = [v for v in vals if v > 0]
    if not vals:
        return '', None
    f = lambda v: f'{v:g}'.replace('.', ',')  # noqa: E731
    mini, maxi = min(vals), max(vals)
    # « Plein tarif 30 € » puis les réductions : « 30 €, réduit dès 5 € » dit mieux ce que paie un adulte que « De 5 à 30 € ».
    plein = [float(v.replace(',', '.')) for l in lignes if re.match(r'plein tarif', c.sans_accents(l))
             for v in re.findall(r'(\d+(?:[.,]\d+)?)\s*€', l)]
    if mini == maxi:
        return f'{f(mini)} €', False
    if plein and plein[0] == maxi:
        return f'{f(maxi)} €, réduit dès {f(mini)} €', False
    return f'De {f(mini)} à {f(maxi)} €', False


def _lieu(carte, f):
    """(lieu, ville) : Châteauvallon ou Liberté d'après la fiche (ou l'icône), sinon la salle nommée."""
    nom = c.sans_accents(f['lieu'])
    cle = 'chateauvallon' if 'chateauvallon' in nom else 'liberte' if 'liberte' in nom else ''
    if not cle and not f['lieu']:
        cle = carte['salle']
    if cle:
        adr, ville = SALLES[cle]
        if f['salle']:
            adr = adr.replace(',', f' ({f["salle"]}),', 1)
        return adr, ville
    texte = f'{f["lieu"]} {f["salle"]}'
    ville = next((v for v in VILLES if c.sans_accents(v) in c.sans_accents(texte)), '')
    return ', '.join(s for s in [f['lieu'], f['salle']] if s), ville


def _nature(tag):
    t = c.sans_accents(tag)
    if 'exposition' in t:
        return 'expo'
    if 'cine-rencontre' in t or 'avant-premi' in t:
        return 'debat'
    if t.startswith('cinema') or 'cine-famille' in t:
        return 'film'
    if 'table ronde' in t or t.startswith('conference') and 'danse' not in t:
        return 'conference'
    if t.startswith('rencontre'):
        return 'rencontre'
    return 'spectacle'


def intervenants_de(texte):
    m = re.search(r'en pr[ée]sence (?:de|du|des)\s+([^.\n]{3,140})|rencontre avec\s+([^.\n]{3,140})', texte or '', re.I)
    if not m:
        return ''
    s = (m.group(1) or m.group(2)).strip(' ,;:')
    return s[:160] if re.search(r'\b[A-ZÉÈ][a-zéèëïç\-]+\s+[A-ZÉÈ][\w\-]+', s) else ''


def collecter(web, journal):
    ia = web.ia_permise(SITE)
    accueil = web.get(SITE) or ''
    saisons = sorted(set(re.findall(r'https://www\.chateauvallon-liberte\.fr/saison/saison-(\d\d)-(\d\d)/', accueil)))[-2:]
    cartes, vus = [], set()
    for a, b in saisons:
        if web.epuise():
            break
        for k in _cartes(web.get(f'{SITE}saison/saison-{a}-{b}/') or ''):
            if k['url'] not in vus and k['jours'] and k['jours'][-1] >= c.AUJ:
                vus.add(k['url'])
                cartes.append(k)
    sortie, lues = [], 0
    for k in cartes:
        if lues >= PLAFOND or web.epuise():
            journal(f'  {CODE} : plafond ou budget atteint, {len(cartes) - lues} fiches au passage suivant')
            break
        lues += 1
        page = web.get(k['url'])
        f = _fiche(page)
        prix, gratuit = tarifs(page)
        dates = [d for d, _ in f['dates']] or k['jours']
        heures = {d: h for d, h in f['dates']}
        avenir = sorted(d for d in dates if d >= c.AUJ)
        if not avenir:
            continue
        heure = heures.get(avenir[0], '')
        lieu, ville = _lieu(k, f)
        titre = k['titre']
        # Rendez-vous de série (« Mardi Liberté », « Nuit Liberté ») : le titre seul est générique, on y joint le
        # sous-titre de la carte (« Opéra de Toulon : Trio à cordes », « Mardi Liberté : Avril 2027 »).
        if re.search(r'(mardi|nuit) libert', c.sans_accents(k['tag'])) and k['sous'] \
                and c.sans_accents(k['sous']) not in c.sans_accents(titre):
            titre = f"{titre} : {k['sous']}"
        nature = _nature(k['tag'])
        commun = dict(lieu=lieu, ville=ville, source_url=k['url'], synopsis=f['desc'], ia=ia)
        ident = k['url'].rstrip('/').rsplit('/', 1)[-1]
        if nature == 'expo':
            evs = [c.expo(CODE, titre, min(dates), max(dates), k['url'], ident=ident, **commun)]
        elif nature == 'film':
            evs = [c.film(CODE, titre, dates, k['url'], ident=ident, **commun)]
        elif nature == 'debat':
            evs = [c.debat(CODE, titre, d, k['url'], heure=heures.get(d, ''), ident=f'{ident}-{d}',
                           intervenants=intervenants_de(f['desc']), **commun) for d in avenir]
        elif nature in ('conference', 'rencontre'):
            evs = [c.rencontre(CODE, titre, d, k['url'], typ=nature, heure=heures.get(d, ''), ident=f'{ident}-{d}',
                               **commun) for d in avenir]
        else:
            e = c.spectacle(CODE, titre, dates, k['url'], heure=heure, ident=ident, **commun)
            t = c.sans_accents(k['tag'])
            if e and (t == 'musique' or 'concert' in t):
                e['categories'] = ['Concert']
            evs = [e]
        for e in evs:
            if not e:
                continue
            # V3 (28/12/2026) : tarifs de la fiche, et l'heure de chaque date (« 20 h » le samedi, « 15 h » le dimanche).
            if prix:
                e['prix'], e['gratuit'] = prix, gratuit
            if len(heures) > 1 and any(heures.values()):
                e['faits_var'] = {'horaires': {d.isoformat(): [h] for d, h in heures.items() if h and d >= c.AUJ}}
            sortie.append(e)
    journal(f'  {CODE} Châteauvallon-Liberté : {len(cartes)} productions à venir, {lues} fiches lues, {len(sortie)} événements')
    return sortie

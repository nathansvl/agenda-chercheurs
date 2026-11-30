"""Collecte des soutenances de thèse annoncées à l'avance par quatre établissements, sans IA (30/11/2026).
theses.fr ne date une soutenance qu'à partir du jour même (mesure du 27/11/2026, voir theses.py) ; ces quatre sites
les annoncent une à trois semaines avant, ce qui laisse le temps de s'organiser pour y aller.
Sources lues (robots.txt relus le 30/11/2026 : aucune de ces pages n'est interdite, aucun Crawl-delay) :
- Université de Bordeaux : doctorat.u-bordeaux.fr/soutenances (liste des jours, du plus proche au plus lointain, page
  suivante par ?page=N), puis la page de chaque jour (/soutenances/soutenances-du-JJ-MM-AAAA) : ED, titre, doctorant, labo,
  heure, lieu et jury (« Cette soutenance a lieu à ... devant le jury composé de »). Le lien est la page du jour ;
- Université de Lorraine : doctorat.univ-lorraine.fr/fr/soutenances, du plus ancien au plus récent, dix par page sur
  environ 70 pages : on lit la dernière page puis on remonte jusqu'à la première page qui commence avant aujourd'hui.
  Chaque soutenance nouvelle a sa fiche /fr/soutenances/<nom> (jury, laboratoire, adresse avec la commune) ;
- ENS de Lyon : www.ens-lyon.fr/indexation/type-devenement/soutenance-de-these, du plus lointain au plus ancien : la
  première page suffit d'ordinaire, on continue tant que la dernière carte est encore à venir. Puis la fiche de chacune ;
- Paris 1 Panthéon-Sorbonne : www.pantheonsorbonne.fr/soutenances (« Afficher plus » par ?page=N), tout est sur les
  cartes de la liste (titre, doctorant, direction, jury, date, heure, lieu, ED). Le lien est /node/<numéro> de la carte,
  qui ouvre la fiche de la soutenance.
L'avis de soutenance et la composition du jury sont publics (arrêté du 25 mai 2016, article 19) : on reprend le
doctorant, la direction et le jury. Droits : aucune licence ouverte n'est affichée sur ces pages, le résumé est écrit
par le doctorant. On ne garde donc que des faits (titre, date, heure, lieu, ville, noms, école doctorale, laboratoire,
mots-clés), jamais le résumé, avec le lien vers la page d'origine et la source nommée.
Dédoublonnage avec theses.fr : le titre est celui de la thèse (comme theses.py), donc l'import écarte la fiche theses.fr
du jour même (même titre, même date). Si les titres diffèrent d'une virgule, la clé « même doctorant et même date » reste
calculable : cle_doctorant() (noms sans accents, mots triés) appliquée au doctorant de theses.py (« Thèse de X ») et à la
date donne la fin de l'identifiant d'ici, quel que soit l'ordre prénom et nom.
Politesse : 5 s entre deux requêtes par site, une lecture par jour, User-Agent générique ; sur 429 ou 503, arrêt poli
pour ce site seulement. Un site en panne ne fait pas tomber les autres.
Usage : python collecte/soutenances.py sortie.json [--deja ids.txt] [--cache fichier.json]
"""
import html, json, re, sys, time, unicodedata
from poli import Poli, TropDeRequetes, nettoyer, dans_un_an

MOIS_LONG = {'janvier': 1, 'février': 2, 'fevrier': 2, 'mars': 3, 'avril': 4, 'mai': 5, 'juin': 6, 'juillet': 7, 'août': 8,
             'aout': 8, 'septembre': 9, 'octobre': 10, 'novembre': 11, 'décembre': 12, 'decembre': 12}
MAX_PAGES = 30   # garde-fou par site, bien au-dessus de ce qu'on lit d'ordinaire


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


def sans_accents(t):
    return ''.join(c for c in unicodedata.normalize('NFKD', t or '') if not unicodedata.combining(c)).replace('œ', 'oe').replace('Œ', 'OE')


def cle_doctorant(nom, date):
    """« Alexandre MOUNÉRAT », « MOUNERAT Alexandre » -> « 2026-12-01-alexandre-mounerat » : mots triés, l'ordre ne compte pas."""
    mots = sorted(re.findall(r'[a-z0-9]+', sans_accents(nom).lower()))
    return f"{date}-{'-'.join(mots)}"


def bloc(h, motif, flags=re.S):
    m = re.search(motif, h, flags)
    return m.group(1) if m else ''


def propre(t):
    return re.sub(r'\s+', ' ', nettoyer(t or '')).strip()


def heure(t):
    m = re.search(r'(\d{1,2})\s*[hH:]\s*(\d{2})?', t or '')
    return f'{int(m.group(1)):02d}:{m.group(2) or "00"}' if m and int(m.group(1)) < 24 else ''


def date_longue(t):
    """« Jeudi 17 décembre 2026 », « 1 décembre 2026 à 09h00 » -> 2026-12-17"""
    m = re.search(r'(\d{1,2})(?:er)?\s+([A-Za-zéûÉ]+)\s+(\d{4})', t or '')
    mm = MOIS_LONG.get(m.group(2).lower()) if m else None
    return f'{m.group(3)}-{mm:02d}-{int(m.group(1)):02d}' if mm else None


def commune(adresse):
    """La commune qui suit le dernier code postal (« 33600 PESSAC », « 33608 Pessac CEDEX, France », « 68 000 Colmar »,
    « 88000, Epinal ») en casse normale ; un trait d'union collé fait partie du nom (Vandœuvre-lès-Nancy)."""
    m = re.findall(r"\b\d{2}\s?\d{3},?\s+([A-Za-zÀ-ÿœ][A-Za-zÀ-ÿœ'’ -]*?)(?=\s+cedex\b|\s*[,.(|]|\s+[-–]\s|\s*$)", adresse or '', re.I)
    if not m: return ''
    v = re.sub(r'(?i)\s+(?:cedex|france)\b.*$', '', m[-1]).strip(' -')
    v = {'Vandoeuvre-lès-Nancy': 'Vandœuvre-lès-Nancy', 'Epinal': 'Épinal'}.get(v, v)   # même commune, une seule graphie
    mots = v.split(' ')
    if mots[0].isupper() and not all(x.isupper() for x in mots):   # « PESSAC Batiment C » : seule la commune en capitales
        v = ' '.join(mots[:next(i for i, x in enumerate(mots) if not x.isupper())])
    if v.isupper(): v = '-'.join(' '.join(y.capitalize() for y in x.split(' ')) for x in v.lower().split('-')).replace("D'", "d'")
    return v


ROLES = (('presid', 'pres'), ('codirect', 'dir'), ('co-direct', 'dir'), ('direct', 'dir'), ('encadr', 'dir'), ('rapport', 'rapp'))


def role_de(texte):
    t = sans_accents(texte).lower()
    for motif, r in ROLES:
        if motif in t: return r
    return 'jury'


def intervenants_de(doct, membres, direction=''):
    """Même mise en forme que theses.py : doctorant, direction, présidence, rapporteurs, puis le reste du jury.
    membres : liste de (nom, rôle) où rôle vaut dir, pres, rapp ou jury."""
    dirs = [n for n, r in membres if r == 'dir'] or ([direction] if direction else [])
    pres = [n for n, r in membres if r == 'pres']
    rapp = [n for n, r in membres if r == 'rapp']
    jury = [n for n, r in membres if r == 'jury']
    return '; '.join(filter(None, [
        f'Thèse de {doct}' if doct else '', ('Direction : ' + ', '.join(dirs)) if dirs else '',
        ('Présidence du jury : ' + ', '.join(pres)) if pres else '', ('Rapporteurs : ' + ', '.join(rapp)) if rapp else '',
        ('Jury : ' + ', '.join(jury)) if jury else '']))


def evenement(etab, source, doct, date, titre, lien, lieu, ville, intervenants, texte, h='', disciplines=None, themes=None, langue=''):
    e = {'id': f'these-{etab}-{cle_doctorant(doct, date)}', 'titre': titre, 'type': 'soutenance', 'date': date,
         'lien': lien, 'source_url': lien, 'source': source, 'verifie_par': source, 'lieu': lieu, 'ville': ville, 'pays': 'FR',
         'en_ligne': False, 'intervenants': intervenants, 'disciplines': disciplines or [], 'themes': (themes or [])[:8],
         'resume': '', 'verifie_le': time.strftime('%Y-%m-%d'), 'texte_source': '\n'.join(filter(None, texte))[:8000]}
    if re.search(r'(?i)visio|vid[ée]oconf|en ligne', lieu or '') and not commune(lieu):
        e['en_ligne'], e['ville'] = True, ''   # soutenance en visioconférence, sans adresse écrite
    if re.search(r'Québec|Canada', lieu or ''):   # soutenance en cotutelle tenue au Québec (vu le 30/11/2026)
        e['pays'], e['ville'] = 'CA', bloc(lieu, r"(?:à|,)\s*([A-ZÉ][\w'’-]+)\s*\(Québec\)") or e['ville']
    if h: e['heure'] = h
    if langue: e['langue'] = langue
    return e


# ---------- Université de Bordeaux ----------
BX = 'https://doctorat.u-bordeaux.fr'


def bordeaux(poli, aujourdhui, deja):
    jours, page = [], 1
    while page <= MAX_PAGES:
        h, _ = poli.lire(BX + '/soutenances' + (f'?page={page}' if page > 1 else ''), conditionnel=False)
        if not h: break
        for j in re.findall(r'href="(/soutenances/soutenances-du-\d{2}-\d{2}-\d{4})"', h):
            if j not in jours: jours.append(j)
        if f'?page={page + 1}"' not in h: break
        page += 1
    sortie = []
    for chemin in jours:
        jj, mm, aa = re.search(r'(\d{2})-(\d{2})-(\d{4})$', chemin).groups()
        date = f'{aa}-{mm}-{jj}'
        if not dans_un_an(date, aujourdhui): continue
        h, _ = poli.lire(BX + chemin, conditionnel=False)
        if not h: continue
        corps = bloc(h, r'<div class="block-html">(.*)<footer') or h
        for section in re.split(r'<h4>', corps)[1:]:
            ed = propre(section.split('</h4>')[0])
            for item in re.split(r'<li>\s*<h5>', section)[1:]:
                titre = propre(item.split('</h5>')[0])
                par = propre(bloc(item, r'<p>\s*par\s+(.*?)</p>'))
                m = re.match(r'(.*?)\s*\((.*)\)\s*$', par)
                doct, labo = (m.group(1), m.group(2)) if m else (par, '')
                if not titre or not doct: continue
                e_id = f'these-bordeaux-{cle_doctorant(doct, date)}'
                if e_id in deja: continue
                lieu_brut = bloc(item, r'a lieu à\s*((?:\d{1,2}\s*h\s*\d{0,2}|h\d{0,2})?.*?)</p>')
                hr = heure(lieu_brut.split('-')[0]) if re.match(r'\s*\d', lieu_brut) else ''
                lieu = re.sub(r'^\s*(?:\d{1,2}\s*h\s*\d{0,2}|h\d{0,2})?\s*-?\s*', '', lieu_brut)
                lieu = re.sub(r'\s*[\r\n]+\s*', ', ', nettoyer(lieu)).strip(' ,')
                ville = commune(lieu)
                if not ville:
                    for v in ('Talence', 'Pessac', 'Gradignan', 'Bordeaux'):
                        if re.search(v, lieu, re.I): ville = v; break
                ville = ville or 'Bordeaux'
                jury_html = bloc(item, r'jury compos[ée] de(.*?)</ul>')
                membres = []
                for li in re.findall(r'<li>(.*?)</li>', jury_html, re.S):
                    parts = [x.strip() for x in propre(li).split(' - ')]
                    if parts and parts[0]: membres.append((parts[0], role_de(parts[-1]) if len(parts) > 1 else 'jury'))
                inter = intervenants_de(doct, membres)
                sortie.append(evenement('bordeaux', 'u-bordeaux', doct, date, titre, BX + chemin, lieu or 'Université de Bordeaux', ville,
                                        inter, [titre, f'Soutenance le {jj}/{mm}/{aa}' + (f' à {hr}' if hr else ''), lieu, ed, labo, inter], hr))
    return sortie


# ---------- Université de Lorraine ----------
LO = 'https://doctorat.univ-lorraine.fr'


def lorraine_liste(h):
    items = []
    for li in re.split(r'<li>\s*<div class="soutenance-gauche">', h)[1:]:
        date = bloc(li, r'datetime="(\d{4}-\d{2}-\d{2})')
        lien = bloc(li, r'href="(/fr/soutenances/[^"]+)"')
        if not date or not lien: continue
        items.append({'date': date, 'lien': lien, 'heure': heure(propre(bloc(li, r'class="heure">(.*?)</span>'))),
                      'nom': propre(bloc(li, r'class="nom-prenom">(.*?)</span>')), 'titre': propre(bloc(li, r'class="these-fr">(.*?)</span>')),
                      'titre_en': propre(bloc(li, r'class="these-en">(.*?)</span>')),
                      'direction': propre(bloc(li, r'class="dir-these">(?:Directeur de th[eè]se\s*:)?(.*?)</span>')),
                      'ed': propre(bloc(li, r'class="ed">(.*?)</span>')), 'salle': propre(bloc(li, r'class="salle">(.*?)</span>'))})
    return items


def lorraine(poli, aujourdhui, deja):
    h, _ = poli.lire(LO + '/fr/soutenances', conditionnel=False)
    if not h: return []
    derniere = int(bloc(h, r'href="\?page=(\d+)"[^>]*rel="last"') or bloc(h, r'href="\?page=(\d+)"[^>]*title="Aller à la dernière page"') or 0)
    vus = []
    for page in range(derniere, max(-1, derniere - MAX_PAGES), -1):
        hp = h if page == 0 else poli.lire(LO + f'/fr/soutenances?page={page}', conditionnel=False)[0]
        if not hp: break
        items = lorraine_liste(hp)
        vus = items + vus
        if not items or min(i['date'] for i in items) < aujourdhui: break
    sortie = []
    for it in vus:
        if not dans_un_an(it['date'], aujourdhui) or not it['titre']: continue
        lien = LO + it['lien']
        f, _ = poli.lire(lien, conditionnel=False)
        f = f or ''
        doct = propre(bloc(f, r'Soutenance de th[eè]se de\s*<span>(.*?)</span>')) or it['nom']
        e_id = f'these-lorraine-{cle_doctorant(doct, it["date"])}'
        if e_id in deja: continue
        membres = []
        for ligne in re.split(r'<br\s*/?>', bloc(f, r'<h3>Jury</h3>(.*?)</div>')):
            p = [x.strip() for x in propre(ligne).split('_')]
            if len(p) >= 3 and p[1]: membres.append((f'{p[2]} {p[1]}'.strip(), role_de(p[0])))
        adresse = propre(bloc(f, r'<div class="adresse">(.*?)</div>')).rstrip('.')
        labo = propre(bloc(f, r'<h3>Laboratoire</h3>(.*?)</div>'))
        mention = propre(bloc(f, r'<h3>Mention de dipl[ôo]me</h3>(.*?)</div>'))
        mots = [x.strip() for x in propre(bloc(f, r'<h3 class="mots-cles">Mots cl[ée]s</h3>(.*?)<h3')).split(',') if x.strip()]
        ville = commune(adresse)
        if not ville:
            if re.search(r'(?i)artem', adresse + ' ' + it['salle']): ville = 'Nancy'   # campus Artem, à Nancy
        if not ville:
            for v in ('Metz', 'Nancy', 'Épinal', 'Thionville', 'Saint-Dié-des-Vosges', 'Longwy', 'Sarreguemines'):
                if re.search(v, adresse + ' ' + it['salle'], re.I): ville = v; break
        lieu = ', '.join(x for x in (it['salle'], adresse) if x and x not in adresse) if it['salle'] and it['salle'] not in adresse else (adresse or it['salle'])
        inter = intervenants_de(doct, membres, it['direction'])
        sortie.append(evenement('lorraine', 'univ-lorraine', doct, it['date'], it['titre'], lien, lieu or 'Université de Lorraine', ville, inter,
                                [it['titre'], it['titre_en'], f'Soutenance le {it["date"]}' + (f' à {it["heure"]}' if it['heure'] else ''), lieu,
                                 it['ed'], labo, mention, inter, ', '.join(mots)],
                                it['heure'], [mention] if mention else [], mots))
    return sortie


# ---------- ENS de Lyon ----------
ENS = 'https://www.ens-lyon.fr'


def ens_lyon(poli, aujourdhui, deja):
    fiches = []
    for page in range(MAX_PAGES):
        h, _ = poli.lire(ENS + '/indexation/type-devenement/soutenance-de-these' + (f'?page={page}' if page else ''), conditionnel=False)
        if not h: break
        cartes = re.findall(r'<a href="(/evenement/[^"]+)" class="img-container">.*?class="date-complete">\s*(\d{2})/(\d{2})/(\d{4})', h, re.S)
        for lien, jj, mm, aa in cartes:
            d = f'{aa}-{mm}-{jj}'
            if dans_un_an(d, aujourdhui) and lien not in [x[0] for x in fiches]: fiches.append((lien, d))
        if not cartes or min(f'{c[3]}-{c[2]}-{c[1]}' for c in cartes) < aujourdhui or 'rel="next"' not in h: break
    sortie = []
    for chemin, d_liste in fiches:
        f, _ = poli.lire(ENS + chemin, conditionnel=False)
        if not f: continue
        titre = propre(bloc(f, r'<h1[^>]*>(.*?)</h1>')) or propre(bloc(f, r'<title>(.*?)\|'))
        date = date_longue(propre(bloc(f, r'field__label">\s*Date\s*</div>\s*<div class="field__item">(.*?)</div>'))) or d_liste
        if not dans_un_an(date, aujourdhui): continue
        hr = heure(propre(bloc(f, r'field__label">Horaires</div>\s*<div class="field__item">(.*?)</div>')))
        lieux = [propre(x) for x in re.findall(r'href="/indexation/lieusalle/[^"]*"[^>]*>(.*?)</a>', bloc(f, r'id="ehiw-lieux">(.*?)</ul>'))]
        inter_txt = propre(bloc(f, r'field__label">Intervenant\(s\)</div>\s*<div class="field__item">(.*?)</div>'))
        m = re.search(r"(?:th[eè]se (?:de|d')|soutenue par|par)\s*(.+?)(?=\s+sous la (?:co-?)?direction|\s+dirig[ée]e|\s*[,(;]|$)", inter_txt, re.I)
        doct = m.group(1).strip() if m else ''
        if not doct: continue
        e_id = f'these-enslyon-{cle_doctorant(doct, date)}'
        if e_id in deja: continue
        direction = bloc(inter_txt, r'sous la (?:co-?)?direction (?:de|d\')\s*(.+)$', re.I).strip(' .')
        direction = re.sub(r"(?i),?\s*(?:sous la|et la|avec la)\s+co-?direction\s+(?:de|d')\s*", ', ', direction)
        orgs = [propre(x) for x in re.findall(r'<li class="field__item">\s*<a href="/indexation/structures-affiliees[^"]*">(.*?)</a>', f, re.S)]
        langues = [propre(x) for x in re.findall(r'href="/indexation/langues-des-intervenants/[^"]*">(.*?)</a>', f, re.S)]
        # Jury publié dans le corps de la fiche, s'il y est (« Composition du jury », une ligne par membre).
        corps = bloc(f, r'field--name-body.*?<div class="field__item">(.*?)</div>\s*</div>')
        membres = []
        jury_html = bloc(corps, r'(?:Composition du jury|Membres du jury|Jury)\s*:?\s*</(?:h\d|strong|p|b)>(.*?)(?:<h\d|<hr|$)')
        for li in re.findall(r'<li>(.*?)</li>', jury_html, re.S) or re.split(r'<br\s*/?>|</p>', jury_html):
            t = propre(li)
            if not t or len(t) > 200: continue
            nom = re.split(r'\s*[,(–-]\s', t)[0].strip()
            if 2 <= len(nom.split()) <= 6: membres.append((nom, role_de(t)))
        lieu = ', '.join(lieux) or 'École normale supérieure de Lyon'
        ville = commune(lieu) or 'Lyon'
        inter = intervenants_de(doct, membres, direction)
        langue = 'en' if langues and all(re.match(r'(?i)anglais', x) for x in langues) else ''
        sortie.append(evenement('enslyon', 'ens-lyon', doct, date, titre, ENS + chemin, lieu, ville, inter,
                                [titre, f'Soutenance le {date}' + (f' à {hr}' if hr else ''), lieu, inter_txt, ', '.join(orgs), inter], hr, langue=langue))
    return sortie


# ---------- Paris 1 Panthéon-Sorbonne ----------
P1 = 'https://www.pantheonsorbonne.fr'


def paris1(poli, aujourdhui, deja):
    sortie = []
    for page in range(MAX_PAGES):
        h, _ = poli.lire(P1 + '/soutenances' + (f'?page={page}' if page else ''), conditionnel=False)
        if not h: break
        cartes = re.split(r'<article data-history-node-id="', h)[1:]
        dates = []
        for c in cartes:
            noeud = c.split('"')[0]
            titre = propre(bloc(c, r'<h2 class="h5-style">(.*?)</h2>').replace('<br />', ' ')).strip('"“” ')
            doct = propre(bloc(c, r'<h3 class="h4-style">(.*?)</h3>'))
            quand = propre(bloc(c, r'class="date-wrapper">(.*?)</span>'))
            date = date_longue(quand)
            if date: dates.append(date)
            if not (titre and doct and date) or not dans_un_an(date, aujourdhui): continue
            e_id = f'these-paris1-{cle_doctorant(doct, date)}'
            if e_id in deja or any(x['id'] == e_id for x in sortie): continue   # la même soutenance a parfois deux cartes
            direction = propre(bloc(c, r'Sous la direction de\s*</span>(.*?)</div>')).replace(' & ', ', ')
            jury = [propre(x).rstrip(', ') for x in re.findall(r'<li>(.*?)</li>', bloc(c, r'Composition du jury.*?<ul>(.*?)</ul>'), re.S)]
            dirs = [x.strip() for x in direction.split(',') if x.strip()]
            membres = [(n, 'dir') for n in dirs] + [(n, 'jury') for n in jury if n and sans_accents(n).lower() not in {sans_accents(d).lower() for d in dirs}]
            lieu = re.sub(r'^Lieu\s*:\s*', '', propre(bloc(c, r'class="lieu-wrapper">(.*?)</span>')))
            ed = propre(bloc(c, r'class="categ-style[^"]*">(.*?)</div>'))
            hr = heure(quand.split(' à ')[-1]) if ' à ' in quand else ''
            ville = commune(lieu) or 'Paris'
            inter = intervenants_de(doct, membres)
            sortie.append(evenement('paris1', 'pantheon-sorbonne', doct, date, titre, f'{P1}/node/{noeud}', lieu or 'Université Paris 1 Panthéon-Sorbonne',
                                    ville, inter, [titre, f'Soutenance le {quand}', lieu, ed, inter], hr))
        # Liste rangée du plus proche au plus lointain : on s'arrête quand toute la page est au-delà d'un an.
        if not cartes or (dates and min(dates) > aujourdhui and not dans_un_an(min(dates), aujourdhui)) or 'rel="next"' not in h: break
    return sortie


SITES = [('Université de Bordeaux', bordeaux), ('Université de Lorraine', lorraine), ('ENS de Lyon', ens_lyon), ('Paris 1 Panthéon-Sorbonne', paris1)]


def main():
    sortie = sys.argv[1]
    deja = set(open(arg('--deja')).read().split()) if arg('--deja') else set()
    poli = Poli(cache=arg('--cache'), delai=5)
    aujourdhui = time.strftime('%Y-%m-%d')
    resultats, bilan = {}, []
    for nom, lire in SITES:
        avant = poli.requetes
        try:
            trouves = lire(poli, aujourdhui, deja)
            etat = ''
        except TropDeRequetes as err:
            trouves, etat = [], f' arrêt poli : {err}'
        except Exception as err:   # un site en panne ou dont la page a changé ne fait pas tomber les autres
            trouves, etat = [], f' échec : {type(err).__name__} {err}'
            print(f'{nom} : échec', err, file=sys.stderr)
        n = 0
        for e in trouves:
            if e['id'] not in resultats and dans_un_an(e['date'], aujourdhui):
                resultats[e['id']] = e; n += 1
        bilan.append(f'{nom} {n} ({poli.requetes - avant} requêtes{etat})')
    poli.garder()
    json.dump({'evenements': list(resultats.values())}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'Soutenances annoncées : {len(resultats)} nouvelles à venir. ' + ' ; '.join(bilan) + '.')


if __name__ == '__main__':
    main()

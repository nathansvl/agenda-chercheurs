"""Collecte du Portail universitaire du droit (univ-droit.fr), sans IA : colloques, journées d'étude, conférences,
séminaires et appels à contributions des facultés de droit et de science politique, surtout en France.
Source : rubriques « Manifestations » (/recherche/actualites-de-la-recherche) et « Appels »
(/recherche/actualites-de-la-recherche/appels). Les deux listes se chargent par la requête POST que fait la page
elle-même (com_ajax, méthode ActuRecherche, filtre « à venir », 30 fiches par lot) ; on suit les lots tant que le
site annonce qu'il en reste, puis on ouvre la fiche de chaque événement nouveau.
Droits : les mentions légales réservent tous les droits sur les textes et interdisent la reproduction du site. On ne
reprend donc que des faits (titre, type, dates et heures, lieu, ville, noms des intervenants reconnus par le portail,
spécialités) et les deux premières phrases du résumé, avec un lien vers la fiche d'origine et la source nommée.
Les liens ouvrent la page du portail (pas d'affichage imbriqué), comme le demandent les mentions légales.
Politesse : robots.txt lu et respecté (rien n'interdit /recherche), User-Agent générique, une requête par seconde au plus.
Usage : python collecte/univdroit.py sortie.json [--deja ids.txt] [--cache fichier.json] [--max 400]
                                    [--formation-vues etat.txt] [--formation-max 60]
--formation-vues (14/12/2026) : les fiches déjà en base (--deja) ne sont jamais rouvertes ; la pastille « Formation continue »,
relevée depuis la migration 061, ne leur arrivait donc jamais. Chaque fiche connue et à venir est rouverte UNE fois (état
gardé dans ce fichier, d'un passage à l'autre), --formation-max au plus par passage ; les identifiants qui portent la
pastille partent dans la clé « formation_continue » de la sortie, que importer-json.mjs écrit sans toucher au reste.
"""
import html, json, os, re, sys, time, urllib.parse, urllib.request
from poli import Poli, UA, PAYS, MOIS, TropDeRequetes, nettoyer, dans_un_an, deux_phrases

BASE = 'https://univ-droit.fr'
# rubrique : (adresse de la page, catégorie, Itemid), relevés dans les champs cachés de chaque page
LISTES = {'manifestations': ('/recherche/actualites-de-la-recherche', 43, 1042),
          'appels': ('/recherche/actualites-de-la-recherche/appels', 48, 1126)}
LOT = 30


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


def lire_post(poli, url, donnees):
    """POST poli : même robots.txt, même délai et même User-Agent que Poli.lire."""
    if not poli.autorise(url):
        print('interdit par robots.txt :', url)
        return None
    p = urllib.parse.urlsplit(url)
    poli._attendre(f'{p.scheme}://{p.netloc}')
    poli.requetes += 1
    req = urllib.request.Request(url, data=urllib.parse.urlencode(donnees).encode(),
                                 headers={'User-Agent': UA, 'Accept-Language': 'fr', 'X-Requested-With': 'XMLHttpRequest'})
    try:
        with poli.ouvreur.open(req, timeout=60) as r:
            return r.read().decode(r.headers.get_content_charset() or 'utf-8', 'replace')
    except urllib.error.HTTPError as e:
        if e.code in (429, 503): raise TropDeRequetes(f'{e.code} sur {url}')
        raise


def liste(poli, rubrique):
    """Chemins des fiches à venir d'une rubrique, dans l'ordre du site."""
    chemin, cat, itemid = LISTES[rubrique]
    chemins, offset = [], 0
    while True:
        brut = lire_post(poli, BASE + chemin, {
            'option': 'com_ajax', 'plugin': 'formajax', 'sect': '', 'org': '', 'spec': '', 'online': 0, 'year': 'upcoming',
            'content': '', 'category': cat, 'itemid': itemid, 'limit': LOT, 'offset': offset, 'method': 'ActuRecherche', 'format': 'json'})
        if not brut: break
        d = json.loads(brut)['data'][0]
        d = json.loads(d[0] if isinstance(d, list) else d)
        nouveaux = re.findall(r'href="(/recherche/actualites-de-la-recherche/(?:manifestations|appels)/\d+-[^"]+)"', d.get('html') or '')
        chemins += [c for c in dict.fromkeys(nouveaux) if c not in chemins]
        if not d.get('hasMore') or not nouveaux: break
        offset += LOT
    return chemins


def date_fr(texte):
    """« dimanche 28 fév. 2027 » -> 2027-02-28"""
    m = re.search(r'(\d{1,2})\s+([A-Za-zéèûôÉ]+)\.?\s+(\d{4})', texte)
    if not m: return None
    mo = m.group(2).lower()
    mm = MOIS.get(mo[:4]) or MOIS.get(mo[:3])
    return f'{m.group(3)}-{mm:02d}-{int(m.group(1)):02d}' if mm else None


def type_de(libelle, titre):
    t = (libelle + ' ' + titre).lower()
    if re.search(r'appel', libelle.lower()): return 'appel'
    if re.search(r'soutenance', t): return 'soutenance'
    if re.search(r'colloque|journ[ée]e?s? d.[ée]tude|congr[èe]s|symposium|rencontres? scientifique', t): return 'colloque'
    if re.search(r's[ée]minaire|atelier doctoral', t): return 'seminaire'
    if re.search(r'table[ -]ronde|d[ée]bat|rencontre', t): return 'rencontre'
    return 'conference'


def ville_propre(adresse, puce):
    """La commune qui suit le code postal de l'adresse (« 75007 Paris »), sinon la ville de la puce du site,
    sans « Cedex » ni pays, et en casse normale (« DIJON CEDEX » donne « Dijon »)."""
    m = re.findall(r"\b\d{4,5}\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’ -]*?)(?=\s+cedex\b|\s*,|\s*$)", adresse, re.I)
    v = m[-1] if m else puce
    v = re.sub(r'(?i)\s+cedex.*$', '', v.split(',')[0]).strip()
    return v.title() if v.isupper() and len(v) > 4 else v


def bloc(h, motif):
    m = re.search(motif, h, re.S)
    return m.group(1) if m else ''


def formation_continue(h):
    """Vrai si la notice porte la pastille « Formation continue » du portail (vue le 14/12/2026 sur un colloque de l'IRDP de
    Nantes : <span class="manif-chip" ...><i class="fa fa-briefcase"></i> Formation continue</span>). Un fait affiché par la
    source, jamais déduit du texte : une phrase comme « professionnels hors formation continue : 150 € » ne compte pas."""
    for puce in re.findall(r'<span[^>]*class="manif-chip\b[^"]*"[^>]*>(.*?)</span>', h, re.S):
        if re.fullmatch(r'formation continue', nettoyer(puce).strip().lower()): return True
    return False


def lire_fiche(poli, chemin):
    h, _ = poli.lire(BASE + chemin, conditionnel=False)
    if not h: return None
    titre = nettoyer(bloc(h, r'class="compo-hero__title"[^>]*>(.*?)</div>'))
    if not titre: return None
    libelle = nettoyer(bloc(h, r'manif-chip--type">(.*?)</span>'))
    sous_titre = nettoyer(bloc(h, r'class="compo-hero__subtitle">(.*?)</div>'))
    badge = nettoyer(bloc(h, r'manif-badge--online">(.*?)</span>'))
    chip_lieu = bloc(h, r'manif-chip--location">(.*?)</span>')
    ville = nettoyer(chip_lieu)
    adresse = re.sub(r'\s*[\r\n]+\s*', ', ', nettoyer(bloc(h, r'manif-geo-card__address-label">(.*?)</div>')))
    # Le QR « ajouter à mon agenda » porte l'événement au format iCalendar : DTSTART/DTEND en heure locale (le Z est abusif :
    # 18h30 affiché donne T183000Z).
    ics = urllib.parse.unquote(bloc(h, r'chl=(BEGIN:VEVENT[^"]+)'))
    debut = re.search(r'DTSTART:(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?', ics)
    fin = re.search(r'DTEND:(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?', ics)
    limite = date_fr(html.unescape(bloc(h, r'class="compo-hero__deadline">(.*?)</div>')).replace('\xa0', ' '))
    corps = bloc(h, r'<!-- Contenu principal[^>]*-->(.*?)<!-- R[ée]sum[ée]')
    resume_site = nettoyer(bloc(h, r'<div class="manif-resume">(.*?)</div>'))
    noms = [nettoyer(n) for n in re.findall(r'<a[^>]*href="/universitaires/[^"]*"[^>]*>(.*?)</a>', corps)]
    intervenants = ', '.join(dict.fromkeys(n for n in noms if n))
    specialites = [nettoyer(x) for x in re.findall(r'href="/specialites/[^"]*"[^>]*>(.*?)</a>', h)]
    themes = [nettoyer(x) for x in re.findall(r'href="/theme-de-recherche/[^"]*"[^>]*>(.*?)</a>', h)]
    externe = bloc(h, r'<a href="([^"]+)"[^>]*class="manif-btn"')
    formation = formation_continue(h)
    texte = nettoyer(corps)
    en_ligne = 'fa-laptop' in chip_lieu or badge.lower() in ('en ligne', 'uniquement en ligne', 'exclusivement en ligne')
    # 30/11/2026 (C9) : ville et en_ligne viennent de la même condition (une adresse écrite). En ligne avec une adresse :
    # hybride, la ville est gardée et la visio notée ; en ligne sans adresse : pas de ville, et en_ligne vrai.
    hybride = en_ligne and bool(adresse)
    en_ligne = en_ligne and not adresse
    num = re.search(r'/(\d+)-', chemin).group(1)
    e = {'id': f'univ-droit-{num}', 'titre': titre, 'type': type_de(libelle, titre), 'lien': BASE + chemin, 'source_url': BASE + chemin,
         'source': 'univ-droit', 'verifie_par': 'univ-droit', 'lieu': adresse, 'ville': '' if en_ligne else ville, 'pays': 'FR',
         'en_ligne': en_ligne, 'langue': 'fr', 'intervenants': intervenants,
         'resume': deux_phrases(resume_site or texte), 'disciplines': list(dict.fromkeys(specialites))[:6] or ['Droit'],
         'themes': list(dict.fromkeys(themes))[:8], 'verifie_le': time.strftime('%Y-%m-%d'),
         'texte_source': '\n'.join(filter(None, [libelle, titre, sous_titre, badge, adresse, ville, intervenants, externe, resume_site, texte]))[:8000]}
    # Pays : dernier mot de l'adresse s'il nomme un pays (« ... 1000 Bruxelles Belgique »), sinon la France.
    for nom, code in PAYS.items():
        if (adresse.endswith(nom) or ville.endswith(', ' + nom)) and code != 'FR': e['pays'] = code
    e['ville'] = '' if en_ligne else ville_propre(adresse, ville)
    if formation: e['formation_continue'] = True
    if 'sur place et en ligne' in badge.lower(): e['visio'] = True; e['visio_citation'] = badge
    elif hybride: e['visio'] = True
    if debut:
        e['date'] = '-'.join(debut.group(1, 2, 3))
        if debut.group(4) and debut.group(4, 5) != ('00', '00'): e['heure'] = f'{debut.group(4)}:{debut.group(5)}'
        if fin:
            df = '-'.join(fin.group(1, 2, 3))
            if df > e['date']: e['date_fin'] = df
            if fin.group(4) and fin.group(4, 5) != ('00', '00') and fin.group(4, 5) != debut.group(4, 5): e['fin'] = f'{fin.group(4)}:{fin.group(5)}'
    if e['type'] == 'appel':
        if not limite: return None
        e['date_limite'] = limite
        e.setdefault('date', limite)   # comme pour Calenda : un appel sans date d'événement est daté de sa date limite
        # Sous-titre « Colloque, Nîmes, 8-10 décembre 2027 » : la ville est le terme du milieu, s'il n'a ni chiffre ni mot d'usage.
        p = [x.strip() for x in sous_titre.split(',')]
        if not e['ville'] and len(p) == 3 and re.fullmatch(r"[A-ZÉ][\w'’ -]{1,40}", p[1]) and not re.search(r'\d|ligne|revue|universit', p[1], re.I) and not p[1].isupper():
            e['ville'] = p[1]
    if 'date' not in e: return None
    return e


def main():
    sortie = sys.argv[1]
    deja = set(open(arg('--deja')).read().split()) if arg('--deja') else set()
    maxi = int(arg('--max', '400'))
    poli = Poli(cache=arg('--cache'), delai=1.0)
    aujourdhui = time.strftime('%Y-%m-%d')
    resultats, ouvertes, arret = [], 0, ''
    connus = set(deja)
    fichier_vues = arg('--formation-vues')
    vues = set(open(fichier_vues, encoding='utf-8').read().split()) if fichier_vues and os.path.exists(fichier_vues) else set()
    relire_max = int(arg('--formation-max', '60'))
    formation, relues = [], 0
    try:
        for rubrique in LISTES:
            for chemin in liste(poli, rubrique):
                ident = 'univ-droit-' + re.search(r'/(\d+)-', chemin).group(1)
                if fichier_vues and ident in connus and ident not in vues and relues < relire_max:
                    relues += 1
                    try:
                        h, _ = poli.lire(BASE + chemin, conditionnel=False)
                    except TropDeRequetes: raise
                    except Exception as err:
                        print('échec', chemin, err, file=sys.stderr); continue
                    if h:
                        vues.add(ident)
                        if formation_continue(h): formation.append(ident)
                    continue
                if ident in deja or ouvertes >= maxi: continue
                deja.add(ident); ouvertes += 1
                try:
                    e = lire_fiche(poli, chemin)
                except TropDeRequetes: raise
                except Exception as err:
                    print('échec', chemin, err, file=sys.stderr); continue
                if not e: continue
                if (dans_un_an(e['date'], aujourdhui) or (e.get('date_fin') or '') >= aujourdhui >= e['date']
                        or dans_un_an(e.get('date_limite') or '', aujourdhui)):
                    resultats.append(e)
    except TropDeRequetes as err:
        arret = f' Arrêt poli : {err}.'
    poli.garder()
    # Mentions légales d'univ-droit : tous droits réservés. On ne garde que les faits et le lien, jamais le texte (choix du 30/11/2026).
    for e in resultats: e['resume'] = ''; e['texte_source'] = ''
    sortie_json = {'evenements': resultats}
    if formation: sortie_json['formation_continue'] = formation
    json.dump(sortie_json, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    if fichier_vues:
        os.makedirs(os.path.dirname(fichier_vues) or '.', exist_ok=True)
        open(fichier_vues, 'w', encoding='utf-8').write('\n'.join(sorted(vues)))
        print(f'univ-droit : {relues} fiches connues relues pour la formation continue, {len(formation)} avec la pastille.')
    print(f'univ-droit : {ouvertes} fiches nouvelles ouvertes, {len(resultats)} événements à venir ({poli.requetes} requêtes).{arret}')


if __name__ == '__main__':
    main()

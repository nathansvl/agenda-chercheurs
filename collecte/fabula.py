"""Collecte de Fabula (fabula.org, lettres et sciences humaines), sans IA : colloques, journées d'étude, séminaires,
conférences, expositions savantes de la rubrique « Agenda », et appels à contributions de la rubrique « Appels ».
Sources lues :
- /actualites/agenda/ : toutes les annonces à venir sur une seule page, une ligne par jour de séance ;
- /actualites/agenda-carte/ : les mêmes annonces avec lieu, ville, pays et coordonnées (données de la carte) ;
- /actualites/appels/, onglet « Par date d'échéance » : tous les appels ouverts, rangés par date limite ;
- la fiche de chaque annonce nouvelle (dates de l'événement au format schema.org, adresse, texte).
Licence : les annonces sont publiées sous Creative Commons BY-NC-ND (méta dc:rights des fiches). Aux aguets est
gratuit, ne recopie que des faits (titre, dates, lieu, lien) et les deux premières phrases du texte sans les modifier,
renvoie à la fiche Fabula et nomme la source. Les adresses électroniques des responsables ne sont jamais reprises.
Politesse : robots.txt lu et respecté (il interdit les robots d'IA, pas les lecteurs ordinaires ; /actualites/recentes/
et /recherche.html sont interdits et ne sont pas lus), User-Agent générique, une requête par seconde au plus.
Usage : python collecte/fabula.py sortie.json [--deja ids.txt] [--cache fichier.json] [--max 800]
"""
import html, json, re, sys, time, urllib.parse
from poli import Poli, PAYS, MOIS, TropDeRequetes, nettoyer, dans_un_an, deux_phrases

BASE = 'https://www.fabula.org'
PAYS_FABULA = dict(PAYS, **{"États-Unis d'Amérique": 'US', 'Etats-Unis': 'US', 'USA': 'US', 'Royaume-Uni': 'GB', 'Angleterre': 'GB',
                            'Écosse': 'GB', 'Roumanie': 'RO', 'Inde': 'IN', 'Liban': 'LB', 'Tunisie': 'TN', 'Pays-Bas': 'NL'})


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


def bloc(h, motif):
    m = re.search(motif, h, re.S)
    return m.group(1) if m else ''


def date_fr(texte):
    """« mardi 01 décembre 2026 » -> 2026-12-01"""
    m = re.search(r'(\d{1,2})(?:er)?\s+([A-Za-zéèûôÉ]+)\s+(\d{4})', texte)
    if not m: return None
    mo = m.group(2).lower()
    mm = MOIS.get(mo[:4]) or MOIS.get(mo[:3])
    return f'{m.group(3)}-{mm:02d}-{int(m.group(1)):02d}' if mm else None


def lire_agenda(poli):
    """{id: {'titre', 'jours': [...]}} depuis la liste, complété par les données de la carte."""
    h, _ = poli.lire(BASE + '/actualites/agenda/', conditionnel=False)
    annonces = {}
    for jour, chemin, num, titre in re.findall(r'<time datetime="(\d{4}-\d{2}-\d{2})">[^<]*</time>\s*</p>\s*<h3><a href="(/actualites/(\d+)/[^"]*)">(.*?)</a>', h or '', re.S):
        a = annonces.setdefault(num, {'titre': nettoyer(titre), 'jours': [], 'chemin': chemin})
        if jour not in a['jours']: a['jours'].append(jour)
    c, _ = poli.lire(BASE + '/actualites/agenda-carte/', conditionnel=False)
    m = re.search(r'var E = (\[.*?\]);', c or '', re.S)
    for p in (json.loads(m.group(1)) if m else []):
        annonces.setdefault(str(p['id']), {'titre': nettoyer(p['titre']), 'jours': [p['debut']], 'chemin': p['url']})['carte'] = p
    return annonces


def lire_appels(poli):
    """{id: date limite} depuis l'onglet « Par date d'échéance »."""
    h, _ = poli.lire(BASE + '/actualites/appels/', conditionnel=False)
    s = (h or '')[(h or '').find('id="echeance"'):]
    s = s[:s.find('</section>')]
    appels, limite = {}, None
    for m in re.finditer(r'<h4[^>]*>Date limite\s*:\s*([^<]+)</h4>|<article><a href="(/actualites/(\d+)/[^"]*)"', s):
        if m.group(1): limite = date_fr(m.group(1))
        elif limite: appels.setdefault(m.group(3), (limite, m.group(2)))
    return appels


def ville_adresse(adresse):
    """La commune qui suit un code postal (« 2 Rue de Lille, 75007 Paris »)."""
    m = re.findall(r"\b\d{4,5}\s+([A-ZÀ-Ý][A-Za-zÀ-ÿ'’ -]*?)(?=\s+cedex\b|\s*[,(]|\s*$)", adresse, re.I)
    return re.sub(r'(?i)\s+cedex.*$', '', m[-1]).strip() if m else ''


def lieu_du_titre(titre):
    """Convention de Fabula : le lieu entre parenthèses à la fin du titre, « (Louvain, Belgique) », « (Rennes & en ligne) ».
    Renvoie (ville, code pays, en ligne). Ville vide si la parenthèse nomme une revue, une institution ou un numéro."""
    m = re.search(r'\(([^()]*)\)\s*$', titre)
    if not m: return '', '', False
    parts = [x.strip() for x in re.split(r'\s*(?:,|&|\bet\b)\s*', m.group(1)) if x.strip()]
    en_ligne = any(re.fullmatch(r'(?i)en ligne|online|visio', x) for x in parts)
    parts = [x for x in parts if not re.fullmatch(r'(?i)en ligne|online|visio|hybride', x)]
    pays = ''
    if parts and parts[-1] in PAYS_FABULA:
        pays = PAYS_FABULA[parts.pop()]
    if len(parts) == 1 and re.fullmatch(r"[A-ZÀ-Ý][a-zà-ÿ'’-]+(?:[ -](?:sur|en|de|la|le|les|d'|l')?[ -]?[A-ZÀ-Ý]?[a-zà-ÿ'’-]+){0,3}", parts[0]) \
            and not re.search(r'(?i)revue|univ|n°|\d|ligne|ENS|institut|musée|bnf|maison|centre|école|cahiers', parts[0]):
        return parts[0], pays, en_ligne
    if len(parts) == 2 and re.fullmatch(r"[A-ZÀ-Ý][A-Za-zà-ÿ'’ -]{1,30}", parts[1]) and not re.search(r'(?i)revue|univ|\d', parts[1]):
        return parts[1], pays, en_ligne   # « (Inalco, Paris) »
    return '', pays, en_ligne


def type_de(titre, texte):
    t = titre.lower()
    if re.search(r'soutenance', t): return 'soutenance'
    if re.search(r'colloque|journ[ée]e?s? d.[ée]tudes?|congr[èe]s|symposium|workshop|conference\b|rencontres internationales', t): return 'colloque'
    if re.search(r's[ée]minaire|webinaire|groupe de lecture|atelier de recherche', t): return 'seminaire'
    if re.search(r'exposition|\bexpo\b', t): return 'exposition'
    if re.search(r'table[ -]ronde|d[ée]bat|rencontre|lecture', t): return 'rencontre'
    if re.search(r'festival', t): return 'festival'
    d = texte[:600].lower()
    if re.search(r'colloque|journ[ée]e?s? d.[ée]tudes?', d): return 'colloque'
    if re.search(r's[ée]minaire', d): return 'seminaire'
    return 'conference'


def lire_fiche(poli, num, info, limite):
    url_liste = BASE + urllib.parse.quote(info['chemin'], safe='/%:@')
    h, _ = poli.lire(url_liste, conditionnel=False)
    if not h: return None
    canon = re.search(r'<meta name="url" content="([^"]+)"', h)
    url = canon.group(1) if canon else url_liste
    titre = nettoyer(re.search(r'<h1[^>]*>(.*?)</h1>', h, re.S).group(1)) if re.search(r'<h1', h) else info.get('titre', '')
    evt = {}
    for s in re.findall(r'<script type="application/ld\+json"[^>]*>(.*?)</script>', h, re.S):
        try:
            d = json.loads(s)
        except Exception:
            continue
        if d.get('@type') == 'Event': evt = d
    # Les adresses électroniques des personnes ne sont jamais reprises, ni dans le résumé ni dans le texte gardé.
    texte = re.sub(r'\S+@\S+\.[a-z]{2,}', '', nettoyer(bloc(h, r'<div class="row texte">(.*?)<footer')))
    pied = re.search(r'<footer>(.*?)</footer>', h[h.find('class="row texte"'):], re.S)
    pied = pied.group(1) if pied else ''
    adresse = nettoyer(re.sub(r'<div class="dropdown.*', '', bloc(pied, r'<b>Adresse :</b><br/>(.*?)</li>'), flags=re.S))
    adresse = re.sub(r'\s*-\s*$', '', adresse)
    responsable = nettoyer(bloc(pied, r'<b>Responsable :</b><br/>(.*?)</li>'))
    reference = bloc(pied, r'<b>Url de référence :</b><br/><a href="([^"]+)"')
    a_lieu = re.search(r'&Agrave; : (.*?)(?: - \s*<div|</li>)', h, re.S)
    lieu = nettoyer(a_lieu.group(1)) if a_lieu else adresse
    debut_h = re.search(r'startTime="(\d{2}:\d{2})"', h)
    fin_h = re.search(r'endTime="(\d{2}:\d{2})"', h)
    carte = info.get('carte') or {}
    v_titre, p_titre, ligne_titre = lieu_du_titre(titre)
    ville = ville_adresse(adresse or lieu) or carte.get('ville') or v_titre
    pays = PAYS_FABULA.get(carte.get('pays') or '', '') or p_titre or 'FR'
    mode = evt.get('eventAttendanceMode', '')
    en_ligne = bool(carte.get('enligne')) or 'OnlineEventAttendanceMode' in mode or (lieu.lower() in ('en ligne', 'online'))
    hybride = 'MixedEventAttendanceMode' in mode or ligne_titre and not en_ligne
    # 30/11/2026 (C9) : ville et en_ligne viennent de la même condition (une adresse écrite). En ligne avec une adresse :
    # hybride, la ville est gardée et la visio notée ; en ligne sans adresse : pas de ville, et en_ligne vrai.
    if en_ligne and adresse: hybride = True
    en_ligne = en_ligne and not adresse
    e = {'id': f'fabula-{num}', 'titre': titre, 'lien': url, 'source_url': url, 'source': 'fabula', 'verifie_par': 'fabula',
         'lieu': '' if lieu.lower() in ('en ligne', 'online') else lieu, 'ville': '' if en_ligne else ville,
         'pays': pays, 'en_ligne': en_ligne, 'langue': 'fr', 'resume': deux_phrases(texte),
         'disciplines': ['Lettres'], 'verifie_le': time.strftime('%Y-%m-%d'),
         'texte_source': '\n'.join(filter(None, [titre, lieu, adresse, responsable and 'Responsable : ' + responsable, reference, texte]))[:8000]}
    if carte.get('lat') is not None and pays != 'FR': e['lat'], e['lon'] = carte['lat'], carte['lon']
    if hybride: e['visio'] = True
    if limite:
        e['type'] = 'appel'; e['date_limite'] = limite
        e['date'] = evt.get('startDate', '')[:10] or limite   # comme pour Calenda : un appel sans date d'événement prend sa date limite
    else:
        jours = sorted(set(info.get('jours', [])) | {x for x in [evt.get('startDate', '')[:10]] if x})
        if not jours: return None
        # Pour un cycle, le schema.org de la fiche donne parfois la dernière séance comme début : les jours de l'agenda font foi.
        debut = jours[0]
        fin = max([x for x in [evt.get('endDate', '')[:10], carte.get('fin') or '', jours[-1]] if x])
        e['type'] = type_de(titre, texte); e['date'] = debut
        if fin and fin > debut: e['date_fin'] = fin
        if len(jours) > 2: e['seances'] = jours   # séminaire : les jours de séance listés par l'agenda
        if debut_h: e['heure'] = debut_h.group(1)
        if fin_h and fin_h.group(1) != (debut_h.group(1) if debut_h else ''): e['fin'] = fin_h.group(1)
    return e


def main():
    sortie = sys.argv[1]
    deja = set(open(arg('--deja')).read().split()) if arg('--deja') else set()
    maxi = int(arg('--max', '800'))
    poli = Poli(cache=arg('--cache'), delai=1.0)
    aujourdhui = time.strftime('%Y-%m-%d')
    resultats, ouvertes, arret = [], 0, ''
    try:
        agenda = lire_agenda(poli)
        appels = lire_appels(poli)
        a_ouvrir = [(n, agenda[n], None) for n in agenda] + [(n, {'chemin': c}, l) for n, (l, c) in appels.items() if n not in agenda]
        for num, info, limite in a_ouvrir:
            ident = f'fabula-{num}'
            if ident in deja or ouvertes >= maxi: continue
            deja.add(ident); ouvertes += 1
            try:
                e = lire_fiche(poli, num, info, limite)
            except TropDeRequetes: raise
            except Exception as err:
                print('échec', num, err, file=sys.stderr); continue
            if not e: continue
            if (dans_un_an(e['date'], aujourdhui) or (e.get('date_fin') or '') >= aujourdhui >= e['date']
                    or dans_un_an(e.get('date_limite') or '', aujourdhui)):
                resultats.append(e)
    except TropDeRequetes as err:
        arret = f' Arrêt poli : {err}.'
    poli.garder()
    json.dump({'evenements': resultats}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'Fabula : {ouvertes} annonces nouvelles ouvertes, {len(resultats)} événements à venir ({poli.requetes} requêtes).{arret}')


if __name__ == '__main__':
    main()

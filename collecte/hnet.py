"""Collecte de H-Announce (H-Net, humanités et sciences sociales, surtout Amérique du Nord), sans IA.
Contenus sous licence Creative Commons BY-NC-ND 4.0 (pied des pages H-Net) : Aux aguets est gratuit, ne recopie que
des faits (titre, dates, lieu, disciplines, lien) sans modifier le texte, et nomme la source.
robots.txt demande 3 secondes entre deux requêtes ; le serveur limite fort (429) : on attend 8 secondes et on
s'arrête au premier refus. On lit les listes « Events » et « Calls for Papers » du plus récent au plus ancien et
on s'arrête dès qu'une page ne contient plus que des annonces connues.
Usage : python collecte/hnet.py sortie.json [--deja ids.txt] [--cache fichier.json] [--ecartes ids.txt] [--pages 1]
"""
import html, json, re, sys, time
from poli import Poli, TropDeRequetes, nettoyer, dans_un_an, deux_phrases

BASE = 'https://networks.h-net.org'
LISTES = {'Event': '/group/pages/20001763/events', 'Call for Papers': '/group/pages/20001709/call'}
MOIS_EN = {m: i + 1 for i, m in enumerate(['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september',
                                             'october', 'november', 'december'])}
PAYS_EN = {'United States': 'US', 'USA': 'US', 'Canada': 'CA', 'United Kingdom': 'GB', 'Ireland': 'IE', 'France': 'FR', 'Germany': 'DE',
           'Italy': 'IT', 'Spain': 'ES', 'Portugal': 'PT', 'Netherlands': 'NL', 'Belgium': 'BE', 'Switzerland': 'CH', 'Austria': 'AT',
           'Poland': 'PL', 'Czech Republic': 'CZ', 'Czechia': 'CZ', 'Hungary': 'HU', 'Greece': 'GR', 'Sweden': 'SE', 'Norway': 'NO',
           'Denmark': 'DK', 'Finland': 'FI', 'Iceland': 'IS', 'Estonia': 'EE', 'Latvia': 'LV', 'Lithuania': 'LT', 'Romania': 'RO',
           'Bulgaria': 'BG', 'Croatia': 'HR', 'Slovenia': 'SI', 'Slovakia': 'SK', 'Serbia': 'RS', 'Ukraine': 'UA', 'Turkey': 'TR', 'Türkiye': 'TR',
           'Israel': 'IL', 'Lebanon': 'LB', 'Egypt': 'EG', 'Morocco': 'MA', 'Tunisia': 'TN', 'South Africa': 'ZA', 'Nigeria': 'NG',
           'Ghana': 'GH', 'Kenya': 'KE', 'Senegal': 'SN', 'Ethiopia': 'ET', 'India': 'IN', 'China': 'CN', 'Japan': 'JP', 'South Korea': 'KR',
           'Korea, Republic of': 'KR', 'Taiwan': 'TW', 'Hong Kong': 'HK', 'Singapore': 'SG', 'Australia': 'AU', 'New Zealand': 'NZ',
           'Mexico': 'MX', 'Brazil': 'BR', 'Argentina': 'AR', 'Chile': 'CL', 'Colombia': 'CO', 'Peru': 'PE', 'Luxembourg': 'LU',
           'Cyprus': 'CY', 'Malta': 'MT', 'Georgia': 'GE', 'Armenia': 'AM', 'Indonesia': 'ID', 'Philippines': 'PH', 'Vietnam': 'VN',
           'Thailand': 'TH', 'Malaysia': 'MY', 'Pakistan': 'PK', 'Bangladesh': 'BD', 'Iran': 'IR', 'Qatar': 'QA', 'United Arab Emirates': 'AE'}


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


def date_limite(texte):
    """« Deadline: 15 March 2027 », « deadline for submissions is March 15, 2027 » : date recopiée, sinon rien."""
    for m in re.finditer(r'(?i)(deadline|due by|due on|submit[^.]{0,40}?by|no later than)[^.\n]{0,60}?'
                         r'(?:(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(\d{4})|([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4}))', texte):
        j, mo, a = (m[2], m[3], m[4]) if m[2] else (m[6], m[5], m[7])
        mm = MOIS_EN.get(mo.lower())
        if mm: return f'{a}-{mm:02d}-{int(j):02d}'
    return None


def lire_annonce(poli, chemin):
    h, _ = poli.lire(BASE + chemin, conditionnel=False)
    if not h: return None
    titre = re.search(r'<h1[^>]*>(.*?)</h1>', h, re.S)
    titre = nettoyer(titre.group(1)) if titre else ''
    genre = re.search(r'<div class="date-title">([^<]+)</div>', h)
    genre = genre.group(1).strip() if genre else ''
    bloc = re.search(r'field--name-field-related-date.*?</div>\s*</div>', h, re.S)
    jours = re.findall(r'<time datetime="(\d{4}-\d{2}-\d{2})', bloc.group(0)) if bloc else []
    if not titre or not jours: return None
    adr = re.search(r'field--name-field-announcement-location.*?<div class="address"[^>]*>(.*?)</div>', h, re.S)
    ville = pays_nom = ''
    if adr:
        a = adr.group(1)
        loc = re.search(r'class="locality">([^<]+)<', a); pc = re.search(r'class="country">([^<]+)<', a)
        if loc: ville = html.unescape(loc.group(1)).strip()
        if pc:
            pays_nom = html.unescape(pc.group(1)).strip()
        else:   # « Tokyo,\n Japan » : la ville, puis le pays
            parts = [x.strip() for x in re.split(r'[,\n]', nettoyer(a)) if x.strip()]
            pays_nom = parts[-1] if parts else ''
            if not ville and len(parts) > 1: ville = parts[-2]
    sujets = [html.unescape(x).strip() for x in re.findall(r'<span class="field__item">([^<]+)</span>',
                                                          (re.search(r'field--name-field-subject-fields.*?</div>\s*</div>', h, re.S) or [''])[0])][:6]
    corps = re.search(r'field--name-body[^>]*>(.*?)</div>\s*<div class="field field--name-field-announcement', h, re.S)
    corps = nettoyer(corps.group(1)) if corps else ''
    lien = re.search(r'field--name-field-announcement-url.*?<a href="([^"]+)"', h, re.S)
    en_ligne = bool(re.search(r'(?i)^(online|virtual|zoom)$', ville or pays_nom)) or bool(re.search(r'(?i)\b(virtual|online) (event|symposium|conference|workshop|seminar|lecture|talk)\b', titre))
    # 30/11/2026 (C9) : ville et en_ligne viennent de la même condition. « Online » écrit à la place de la ville n'est pas une
    # ville ; un événement annoncé en ligne qui donne une vraie ville est hybride : on garde la ville et on note la visio.
    if re.search(r'(?i)^(online|virtual|zoom)$', ville): ville = ''
    hybride = en_ligne and bool(ville)
    en_ligne = en_ligne and not ville
    num = re.search(r'/announcements/(\d+)/', chemin).group(1)
    e = {
        'id': f'hnet-{num}', 'titre': titre, 'date': jours[0], 'lien': BASE + chemin, 'source_url': BASE + chemin,
        'source': 'hnet', 'verifie_par': 'hnet', 'ville': '' if en_ligne else ville,
        'pays': PAYS_EN.get(pays_nom, '??'), 'lieu': '', 'en_ligne': en_ligne, 'langue': 'en', 'resume': deux_phrases(corps),
        'disciplines': sujets, 'verifie_le': time.strftime('%Y-%m-%d'),
        'texte_source': '\n'.join(filter(None, [genre, titre, ' - '.join(jours), ', '.join(filter(None, [ville, pays_nom])), ', '.join(sujets),
                                                lien.group(1) if lien else '', corps]))[:8000],
    }
    if len(jours) > 1 and jours[-1] != jours[0]: e['date_fin'] = jours[-1]
    if hybride: e['visio'] = True
    if genre == 'Call for Papers':
        # Pour un appel, la « Date » de H-Net est tantôt celle du colloque, tantôt la période de dépôt : on ne garde
        # l'appel que si sa date limite est écrite dans le texte (« Deadline: 15 March 2027 »).
        lim = date_limite(corps)
        if not lim: return None
        e['type'] = 'appel'; e['date_limite'] = lim
    else:
        t = titre.lower()
        e['type'] = ('colloque' if re.search(r'conference|symposium|congress|colloquium|workshop', t) else
                     'seminaire' if re.search(r'seminar', t) else 'rencontre' if re.search(r'roundtable|round table|panel|book talk|discussion', t)
                     else 'conference')
    return e


def main():
    sortie = sys.argv[1]
    deja = set(open(arg('--deja')).read().split()) if arg('--deja') else set()
    pages_max = int(arg('--pages', '1'))   # la page « suite » répond 429 très vite : une page par liste et par jour suffit
    poli = Poli(cache=arg('--cache'), delai=10)
    aujourdhui = time.strftime('%Y-%m-%d')
    resultats, ouvertes, arret = [], 0, ''
    fichier_ecartes = arg('--ecartes')   # annonces non retenues, gardées d'un jour à l'autre pour ne plus les rouvrir
    try:
        for genre, chemin in LISTES.items():
            url, n = BASE + chemin, 0
            while url and n < pages_max:
                h, _ = poli.lire(url, conditionnel=False)
                if not h: break
                annonces = list(dict.fromkeys(re.findall(r'href="(?:' + re.escape(BASE) + r')?(/group/announcements/\d+/[\w-]+)"', h)))
                nouvelles = [a for a in annonces if 'hnet-' + re.search(r'/(\d+)/', a).group(1) not in deja]
                for a in nouvelles:
                    deja.add('hnet-' + re.search(r'/(\d+)/', a).group(1)); ouvertes += 1
                    try:
                        e = lire_annonce(poli, a)
                    except TropDeRequetes: raise
                    except Exception as err:
                        print('échec', a, err, file=sys.stderr); continue
                    if e and (dans_un_an(e['date'], aujourdhui) or (e.get('date_fin') or '') >= aujourdhui >= e['date']
                              or dans_un_an(e.get('date_limite') or '', aujourdhui)):
                        resultats.append(e)
                    elif fichier_ecartes and (not e or max(e['date'], e.get('date_fin') or '') < aujourdhui):
                        # passée, sans date, ou appel sans date limite écrite : on ne la rouvrira plus
                        with open(fichier_ecartes, 'a', encoding='utf-8') as f: f.write('hnet-' + re.search(r'/(\d+)/', a).group(1) + chr(10))
                if not nouvelles and n > 0: break   # tout est connu : rien de plus ancien à lire
                suite = re.search(r'href="([^"]*\?page=' + str(n + 1) + r')"', h)
                url = (BASE + html.unescape(suite.group(1))) if suite and suite.group(1).startswith('/') else (html.unescape(suite.group(1)) if suite else None)
                n += 1
    except TropDeRequetes as err:
        arret = f' Arrêt poli : {err}.'
    poli.garder()
    json.dump({'evenements': resultats}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'H-Net : {ouvertes} annonces nouvelles ouvertes, {len(resultats)} événements à venir ({poli.requetes} requêtes).{arret}')


if __name__ == '__main__':
    main()

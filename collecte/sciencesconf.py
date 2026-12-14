"""Collecte Sciencesconf.org (plateforme de colloques du CCSD, toutes disciplines), sans IA.
Sciencesconf n'a ni API ni flux à jour (le flux RSS est vide, la carte ne garde que d'anciennes conférences) :
on lit la liste publique des conférences à venir (portal.sciencesconf.org/browse/list, permise par robots.txt),
puis la fiche de chaque conférence inconnue (titre, dates, ville, pays, coordonnées, site, discipline).
Les conditions d'utilisation réservent la reproduction des textes : on ne recopie que des faits (titre, dates,
lieu, lien) ; la description sert seulement au tri (texte_source, jamais affiché) et n'est pas reprise en résumé.
La date limite d'un appel n'est écrite que dans le texte libre du site de chaque colloque : laissée vide.
Usage : python collecte/sciencesconf.py sortie.json [--deja ids.txt] [--cache fichier.json] [--max 400]
"""
import json, re, sys, time, html
from poli import Poli, TropDeRequetes, PAYS, MOIS, nettoyer, dans_un_an
import agendas_france
# LOG12 (revue du 14/12/2026) : même limite de mot que collecte/geocoder-fr.mjs (« Maisons-Alfort », « Labège » sont des communes).
PAS_UNE_VILLE = re.compile(r'(?i)^(?:(?:salle|room|amphi|amphith[ée][aâ]tre|auditorium|b[aâ]timent|b[aâ]t|building|campus|site|espace|maison|universit[ée]|university|laboratoire|lab|institut|centre|center|h[oô]tel)(?![^\W\d_]|-)|\d)')

LISTE = 'https://portal.sciencesconf.org/browse/list'
FICHE = 'https://portal.sciencesconf.org/browse/conference/?confid='


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


def mois(m):
    return MOIS.get(m.strip('.').lower()[:5]) or MOIS.get(m.strip('.').lower()[:4]) or MOIS.get(m.strip('.').lower()[:3])


def dates(texte):
    """« 11-15 déc. 2026 », « 30 nov.-2 déc. 2026 », « 9 déc. 2026 - 9 juil. 2027 », « 27 nov. 2026 »."""
    t = texte.replace('\xa0', ' ').strip()
    m = re.fullmatch(r'(\d{1,2})\s+(\S+)\s+(\d{4})\s*-\s*(\d{1,2})\s+(\S+)\s+(\d{4})', t)
    if m:
        a = (int(m[3]), mois(m[2]), int(m[1])); b = (int(m[6]), mois(m[5]), int(m[4]))
    else:
        m = re.fullmatch(r'(\d{1,2})\s+(\S+?)\s*-\s*(\d{1,2})\s+(\S+)\s+(\d{4})', t)
        if m:
            a = (int(m[5]), mois(m[2]), int(m[1])); b = (int(m[5]), mois(m[4]), int(m[3]))
        else:
            m = re.fullmatch(r'(\d{1,2})(?:\s*-\s*(\d{1,2}))?\s+(\S+)\s+(\d{4})', t)
            if not m: return None, None
            a = (int(m[4]), mois(m[3]), int(m[1])); b = (int(m[4]), mois(m[3]), int(m[2] or m[1]))
    if not a[1] or not b[1]: return None, None
    iso = lambda x: f'{x[0]}-{x[1]:02d}-{x[2]:02d}'
    return iso(a), (iso(b) if b != a else None)


def type_de(titre):
    t = titre.lower()
    if re.search(r"école d'été|école d’été|summer school|winter school|école thématique|ecole thématique|\bschool\b|\bécole\b", t): return 'ecole'
    if re.search(r'séminaire|seminar', t): return 'seminaire'
    if re.search(r'appel à (projets|candidatures)', t): return 'appel'
    return 'colloque'


def lire_fiche(poli, confid):
    h, _ = poli.lire(FICHE + confid, conditionnel=False)
    if not h: return None
    bloc = re.search(r'<div class="conference">(.*?)<div id=[\'"]pied', h, re.S)
    if not bloc: return None
    b = bloc.group(1)
    titre = html.unescape(re.sub(r'<[^>]+>', '', re.search(r'<h1>(.*?)</h1>', b, re.S).group(1))).strip()
    d = re.search(r"conf_dates'>(.*?)</div>", b, re.S)
    debut, fin = dates(html.unescape(d.group(1))) if d else (None, None)
    if not titre or not debut: return None
    ville_txt = re.search(r"<div class='city'>(.*?)</div>", b, re.S)
    ville_txt = re.sub(r'\s+', ' ', html.unescape(ville_txt.group(1))).strip(' -') if ville_txt else ''
    # « Salle à la fresque, 17 rue de la Sorbonne - Paris, 75005 (France) » : adresse, puis « - Ville » et le pays
    # entre parenthèses ; sans adresse, « Grenoble, France (France) ».
    m = re.match(r'(.*?)\s*\(([^()]*)\)\s*$', ville_txt)
    lieu_brut, nom_pays = (m.group(1), m.group(2).strip()) if m else (ville_txt, '')
    if ' - ' in lieu_brut:
        lieu, ville = [x.strip() for x in lieu_brut.rsplit(' - ', 1)]
    else:
        lieu, ville = '', lieu_brut
    # 14/12/2026 (tests C1, Y7) : « Salle 105, LIP6, 4 place Jussieu (France) », sans « - Ville » : la salle était prise pour
    # la ville, puis géocodée en Gironde. Une salle, un bâtiment ou une adresse passent dans le lieu ; la ville n'est gardée
    # que si le texte en nomme une (code postal ou ville universitaire connue), sinon le lieu reste à préciser.
    if PAS_UNE_VILLE.match(ville.strip()):
        lieu, ville = ', '.join(filter(None, [lieu, ville])), agendas_france._ville(lieu_brut)
    ville = re.sub(r'\s*,?\s*\b\d{4,5}\b\s*', ' ', ville).split(',')[0].strip()
    ville = re.sub(r'(?i)\s+cedex\b.*$', '', ville).strip()
    if ville.isupper() and len(ville) > 3: ville = ville.title()   # « REIMS » écrit en capitales
    en_ligne = bool(re.fullmatch(r'(?i)online|en ligne|virtuel(le)?|virtual|visio(conférence)?|distanciel|zoom|teams', ville))
    site = re.search(r'<h3>\s*<a href="([^"]+)"', b)
    site = site.group(1).strip() if site else ''
    desc = re.search(r'<section class="description"\s*>(.*?)</section>', b, re.S)
    desc = nettoyer(desc.group(1)) if desc else ''
    disc = re.search(r'conf_domain.*?<strong>(.*?)</strong>', b, re.S)
    disc = [x.strip() for x in nettoyer(disc.group(1)).split(',') if x.strip()][:4] if disc else []
    lat = re.search(r'var lat = (-?\d+\.\d+);', b); lon = re.search(r'var lon = (-?\d+\.\d+);', b)
    pays = PAYS.get(nom_pays, '??' if nom_pays else 'FR')
    e = {
        'id': f'sciencesconf-{confid}', 'titre': titre, 'type': type_de(titre), 'date': debut,
        'lien': site or FICHE + confid, 'source_url': FICHE + confid, 'source': 'sciencesconf', 'verifie_par': 'sciencesconf',
        'resume': '', 'disciplines': disc, 'lieu': '' if en_ligne else lieu, 'ville': '' if en_ligne else ville, 'pays': pays, 'en_ligne': en_ligne,
        'verifie_le': time.strftime('%Y-%m-%d'),
        'texte_source': f'{titre}\n{html.unescape(d.group(1)).strip() if d else ""} - {ville_txt}\n{site}\n{desc}'[:8000],
    }
    if fin: e['date_fin'] = fin
    # La fiche donne les coordonnées du lieu ; on garde la ville (au centième de degré, environ 1 km).
    if lat and lon and not en_ligne and not (float(lat.group(1)) == 0 and float(lon.group(1)) == 0):
        e['lat'], e['lon'] = round(float(lat.group(1)), 2), round(float(lon.group(1)), 2)
    return e


def main():
    sortie = sys.argv[1]
    deja = set(open(arg('--deja')).read().split()) if arg('--deja') else set()
    maxi = int(arg('--max', '400'))
    poli = Poli(cache=arg('--cache'))
    aujourdhui = time.strftime('%Y-%m-%d')
    h, change = poli.lire(LISTE)
    if h is None:
        print('Liste Sciencesconf inchangée depuis le dernier passage : rien à lire.')
        json.dump({'evenements': []}, open(sortie, 'w', encoding='utf-8')); poli.garder(); return
    ids = list(dict.fromkeys(re.findall(r'confid=(\d+)', h)))
    resultats, ouvertes, manquees = [], 0, 0
    for confid in ids:
        if f'sciencesconf-{confid}' in deja: continue
        if ouvertes >= maxi: manquees += 1; continue
        ouvertes += 1
        try:
            e = lire_fiche(poli, confid)
        except TropDeRequetes as err:
            # 30/11/2026 (R25) : un 429 arrête le passage au lieu de solliciter le site fiche après fiche.
            print('arrêt,', err, file=sys.stderr); manquees += 1; break
        except Exception as err:
            print('échec', confid, err, file=sys.stderr); manquees += 1; continue
        if e and (dans_un_an(e['date'], aujourdhui) or (e.get('date_fin') or '') >= aujourdhui >= e['date']):
            resultats.append(e)
    # 30/11/2026 (R25) : l'ETag de la liste n'est gardé que si toutes ses fiches nouvelles ont été lues ; sinon la liste
    # répondrait 304 demain et les fiches manquées ne seraient jamais rattrapées. (Si l'import échoue ensuite, la tâche
    # GitHub efface ce cache : voir collecte.yml.)
    if manquees:
        poli.cache.pop(LISTE, None)
        print(f'{manquees} fiches non lues (plafond --max, échec ou 429) : la liste sera relue au prochain passage.')
    poli.garder()
    json.dump({'evenements': resultats}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'Sciencesconf : {len(ids)} conférences listées, {ouvertes} fiches nouvelles ouvertes, {len(resultats)} événements à venir ({poli.requetes} requêtes).')


if __name__ == '__main__':
    main()

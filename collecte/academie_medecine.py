"""Séances et journées de l'Académie nationale de médecine (Paris), sans IA. Lot couverture, 22/12/2026 (décision D9).

La page d'agenda (https://www.academie-medecine.fr/agenda_complet/) porte un bloc JSON-LD schema.org Event par séance, avec
des dates sans zéros (« 2027-1-12T14:00+1:00 ») que le lecteur générique de fiches ne lit pas : une seule page lue par
passage, robots.txt respecté (il n'interdit que /wp-admin/), robot annoncé « AuxAguetsBot/1.0 (+https://auxaguets.org) ».
Mentions légales : droits réservés (« toute reproduction des textes [...] sur autorisation ») : faits et lien seulement,
comme pour les autres sources aux droits réservés (titre, date, heure, lieu, lien vers la fiche de l'Académie).
Écartés : séances « sur invitation » (remise des prix, séance solennelle). Une séance sans thème (« Séance ») est titrée
« Séance de l'Académie nationale de médecine ».
Usage : python collecte/academie_medecine.py sortie.json [--page fichier.html] (page déjà lue : conversion seule)
"""
import datetime as dt
import html, json, os, re, sys, time
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from poli import Poli   # noqa: E402

UA = 'AuxAguetsBot/1.0 (+https://auxaguets.org)'
BASE = 'https://www.academie-medecine.fr'
PAGE = BASE + '/agenda_complet/'
SOURCE = 'academie-medecine'
LIEU = 'Académie nationale de médecine, 16 rue Bonaparte, 75006 Paris'
PARIS = ZoneInfo('Europe/Paris')
ECARTER = re.compile(r'(?i)sur invitation|remise des prix|assembl[ée]e g[ée]n[ée]rale|comit[ée] secret')


def instant(v):
    """« 2027-1-12T14:00+1:00 » ou « 2026-12-8 » -> (datetime à Paris, avec heure ?) ; (None, False) si illisible."""
    m = re.fullmatch(r'\s*(\d{4})-(\d{1,2})-(\d{1,2})(?:T(\d{1,2}):(\d{2})(?::\d{2})?\s*(?:([+-])(\d{1,2}):?(\d{2}))?)?\s*', str(v or ''))
    if not m:
        return None, False
    a, mo, j = int(m[1]), int(m[2]), int(m[3])
    try:
        if not m[4]:
            return dt.datetime(a, mo, j, tzinfo=PARIS), False
        d = dt.datetime(a, mo, j, int(m[4]), int(m[5]))
        if m[6]:
            dec = dt.timedelta(hours=int(m[7]), minutes=int(m[8]))
            d = d.replace(tzinfo=dt.timezone(dec if m[6] == '+' else -dec))
        else:
            d = d.replace(tzinfo=PARIS)
        return d.astimezone(PARIS), True
    except ValueError:
        return None, False


def blocs(page):
    out = []
    for b in re.findall(r'(?is)<script[^>]*ld\+json[^>]*>(.*?)</script>', page):
        try:
            j = json.loads(b.strip())
        except ValueError:
            continue
        for x in j if isinstance(j, list) else [j]:
            if isinstance(x, dict) and 'Event' in str(x.get('@type')) and x.get('startDate'):
                out.append(x)
    return out


def convertir(page, aujourdhui):
    jour = dt.date.fromisoformat(aujourdhui)
    limite = jour.replace(year=jour.year + 1)
    vus, gardes = set(), []
    for x in blocs(page):
        titre = re.sub(r'\s+', ' ', html.unescape(str(x.get('name') or ''))).strip()
        if not titre or ECARTER.search(titre):
            continue
        if re.fullmatch(r'(?i)s[ée]ance( inaugurale| solennelle)?', titre):
            titre = f"{titre} de l'Académie nationale de médecine"
        debut, avec_heure = instant(x.get('startDate'))
        if not debut or not (jour <= debut.date() <= limite):
            continue
        fin, fin_heure = instant(x.get('endDate'))
        lien = str(x.get('url') or '')
        lien = lien if lien.startswith('http') else BASE + '/' + lien.lstrip('/')
        num = re.search(r'p=(\d+)', lien)
        ident = f"{SOURCE}-{num.group(1) if num else debut.strftime('%Y%m%d%H%M')}"
        if ident in vus:
            continue
        vus.add(ident)
        e = {'id': ident, 'titre': titre, 'type': 'colloque' if re.search(r'(?i)journ[ée]e|colloque', titre) else 'conference',
             'date': debut.date().isoformat(), 'lien': lien, 'source_url': PAGE, 'source': SOURCE, 'verifie_par': SOURCE,
             'lieu': LIEU, 'ville': 'Paris', 'pays': 'FR', 'en_ligne': False, 'langue': 'fr', 'intervenants': '', 'resume': '',
             'disciplines': ['Médecine'], 'verifie_le': aujourdhui}
        if avec_heure:
            e['heure'] = debut.strftime('%H:%M')
            if fin and fin_heure and fin.date() == debut.date() and fin > debut: e['fin'] = fin.strftime('%H:%M')
        if fin and fin.date() > debut.date():
            e['date_fin'] = fin.date().isoformat()
        gardes.append(e)
    return gardes


def main():
    sortie = sys.argv[1]
    aujourdhui = sys.argv[sys.argv.index('--jour') + 1] if '--jour' in sys.argv else time.strftime('%Y-%m-%d')
    if '--page' in sys.argv:
        page = open(sys.argv[sys.argv.index('--page') + 1], encoding='utf-8').read()
    else:
        page, _ = Poli(delai=2.0, ua=UA).lire(PAGE, conditionnel=False)
        if not page:
            print('Académie nationale de médecine : page refusée par robots.txt ou vide.'); sys.exit(1)
    ev = convertir(page, aujourdhui)
    json.dump({'evenements': ev}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f'Académie nationale de médecine : {len(ev)} séances à venir gardées sur {len(blocs(page))} annoncées.')


if __name__ == '__main__':
    main()

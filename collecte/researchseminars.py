"""Collecte des exposés annoncés sur researchseminars.org (MIT), sans IA. Lot couverture, 22/12/2026 (décision D9 de Nathan).

researchseminars.org réunit les séminaires et colloques de recherche du monde entier, surtout en mathématiques, physique et
informatique, souvent en ligne. Son API publique et anonyme (/api/0/...) est faite pour « rechercher et parcourir sans passer
par le site » ; ses règles d'usage permettent de « voir, organiser et faire connaître des événements de recherche ». Aucun
accord n'est nécessaire ; un mot de politesse a été préparé pour ses responsables (researchseminars@mit.edu).

Lecture : robots.txt (RFC 9309) puis quatre requêtes (celle des séries en POST, seule forme que l'API accepte) par passage, deux secondes d'écart au moins (ou le Crawl-delay) :
les exposés de l'année à venir, les séries qui les portent, les institutions (ville) et les thèmes (noms des disciplines).
Le robot s'annonce « AuxAguetsBot/1.0 (+https://auxaguets.org) ».

Ce qui est gardé : des faits (titre, date et heure, intervenant et son institution, salle et ville, en ligne ou non, thèmes)
et le lien vers la page de l'exposé sur researchseminars.org. Le résumé n'est pas affiché (pas de licence ouverte) : il
reste interne (texte_source, jamais affiché) pour le juge de pertinence. Le lien de visioconférence n'est jamais recopié
(le site le montre seulement aux inscrits ou peu avant l'exposé).
Écartés : séries non publiques, exposés masqués ou supprimés, créneaux sans intervenant (« TBA », « Holiday »), reports
et annulations. Un exposé sans titre mais avec son intervenant devient « <série> : <intervenant> ».
Heure : celle du lieu pour un exposé en salle ; pour un exposé seulement en ligne, l'heure de Paris (le public du site).

Usage : python collecte/researchseminars.py sortie.json [--deja ids.txt] [--cache cache-http/researchseminars.json]
        python collecte/researchseminars.py sortie.json --depuis dossier/   (fichiers talks, series, institutions, topics
        déjà lus : conversion seule, sans réseau)
"""
import datetime as dt
import json, os, re, sys, time, urllib.error, urllib.parse, urllib.request
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from poli import Poli, TropDeRequetes   # noqa: E402

UA = 'AuxAguetsBot/1.0 (+https://auxaguets.org)'
BASE = 'https://researchseminars.org'
SOURCE = 'researchseminars'
PARIS = ZoneInfo('Europe/Paris')

# Titre ou intervenant qui ne disent rien de l'exposé : créneau réservé, vacances, report.
VIDE = re.compile(r'(?i)^\W*(tb[ad]|tbc|to be (announced|determined|confirmed)|n/?a|none|-+|\?+)?\W*$')
PAS_UN_EXPOSE = re.compile(r'(?i)\b(holiday|no (seminar|talk|meeting|colloquium)|cancel+ed|postponed?|pospond|break|'
                           r'reading week|spring recess|thanksgiving|winter recess|vacation)\b')

# Pays tiré de la fin de la ville d'une institution (« Amherst, MA, USA »), sinon de son fuseau.
PAYS_NOM = {'usa': 'US', 'us': 'US', 'united states': 'US', 'uk': 'GB', 'united kingdom': 'GB', 'england': 'GB', 'scotland': 'GB',
            'wales': 'GB', 'france': 'FR', 'germany': 'DE', 'italy': 'IT', 'spain': 'ES', 'portugal': 'PT', 'canada': 'CA',
            'australia': 'AU', 'new zealand': 'NZ', 'japan': 'JP', 'china': 'CN', 'india': 'IN', 'brazil': 'BR', 'mexico': 'MX',
            'argentina': 'AR', 'chile': 'CL', 'colombia': 'CO', 'sweden': 'SE', 'norway': 'NO', 'denmark': 'DK', 'finland': 'FI',
            'netherlands': 'NL', 'belgium': 'BE', 'switzerland': 'CH', 'austria': 'AT', 'poland': 'PL', 'czech republic': 'CZ',
            'czechia': 'CZ', 'hungary': 'HU', 'greece': 'GR', 'turkey': 'TR', 'türkiye': 'TR', 'israel': 'IL', 'ireland': 'IE',
            'russia': 'RU', 'ukraine': 'UA', 'korea': 'KR', 'south korea': 'KR', 'republic of korea': 'KR', 'taiwan': 'TW',
            'singapore': 'SG', 'hong kong': 'HK', 'iran': 'IR', 'egypt': 'EG', 'south africa': 'ZA', 'romania': 'RO',
            'croatia': 'HR', 'slovenia': 'SI', 'slovakia': 'SK', 'serbia': 'RS', 'bulgaria': 'BG', 'estonia': 'EE',
            'latvia': 'LV', 'lithuania': 'LT', 'iceland': 'IS', 'luxembourg': 'LU', 'vietnam': 'VN', 'thailand': 'TH',
            'indonesia': 'ID', 'malaysia': 'MY', 'philippines': 'PH', 'pakistan': 'PK', 'saudi arabia': 'SA', 'morocco': 'MA',
            'tunisia': 'TN', 'algeria': 'DZ', 'nigeria': 'NG', 'kenya': 'KE', 'peru': 'PE', 'uruguay': 'UY'}
ETATS_US = set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA '
               'RI SC SD TN TX UT VT VA WA WV WI WY DC'.split())
PROVINCES_CA = set('AB BC MB NB NL NS ON PE QC SK'.split())
FUSEAU_PAYS = {'Europe/Paris': 'FR', 'Europe/London': 'GB', 'Europe/Berlin': 'DE', 'Europe/Rome': 'IT', 'Europe/Madrid': 'ES',
               'Europe/Lisbon': 'PT', 'Europe/Brussels': 'BE', 'Europe/Amsterdam': 'NL', 'Europe/Zurich': 'CH', 'Europe/Vienna': 'AT',
               'Europe/Prague': 'CZ', 'Europe/Warsaw': 'PL', 'Europe/Budapest': 'HU', 'Europe/Athens': 'GR', 'Europe/Istanbul': 'TR',
               'Europe/Stockholm': 'SE', 'Europe/Oslo': 'NO', 'Europe/Copenhagen': 'DK', 'Europe/Helsinki': 'FI', 'Europe/Dublin': 'IE',
               'Europe/Moscow': 'RU', 'Europe/Kyiv': 'UA', 'Europe/Kiev': 'UA', 'Europe/Bucharest': 'RO', 'Europe/Zagreb': 'HR',
               'Europe/Ljubljana': 'SI', 'Europe/Bratislava': 'SK', 'Europe/Belgrade': 'RS', 'Europe/Sofia': 'BG',
               'Europe/Luxembourg': 'LU', 'Atlantic/Reykjavik': 'IS', 'Asia/Tokyo': 'JP', 'Asia/Shanghai': 'CN', 'Asia/Kolkata': 'IN',
               'Asia/Calcutta': 'IN', 'Asia/Seoul': 'KR', 'Asia/Taipei': 'TW', 'Asia/Singapore': 'SG', 'Asia/Hong_Kong': 'HK',
               'Asia/Jerusalem': 'IL', 'Asia/Tel_Aviv': 'IL', 'Asia/Tehran': 'IR', 'Australia/Sydney': 'AU', 'Australia/Melbourne': 'AU',
               'Australia/Brisbane': 'AU', 'Australia/Perth': 'AU', 'Australia/Adelaide': 'AU', 'Pacific/Auckland': 'NZ',
               'America/Sao_Paulo': 'BR', 'America/Mexico_City': 'MX', 'America/Argentina/Buenos_Aires': 'AR',
               'America/Santiago': 'CL', 'America/Bogota': 'CO', 'America/Lima': 'PE', 'Africa/Johannesburg': 'ZA',
               'Africa/Cairo': 'EG', 'America/Toronto': 'CA', 'America/Vancouver': 'CA', 'America/Montreal': 'CA',
               'America/Halifax': 'CA', 'America/Edmonton': 'CA', 'America/Winnipeg': 'CA', 'Canada/Eastern': 'CA',
               'Canada/Pacific': 'CA', 'America/New_York': 'US', 'America/Chicago': 'US', 'America/Denver': 'US',
               'America/Los_Angeles': 'US', 'America/Phoenix': 'US', 'America/Detroit': 'US', 'US/Eastern': 'US',
               'US/Central': 'US', 'US/Mountain': 'US', 'US/Pacific': 'US', 'Pacific/Honolulu': 'US', 'America/Anchorage': 'US'}


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


def ville_pays(institutions, codes, fuseau):
    """(ville, pays) du lieu d'une série : première institution dont la ville est connue, pays par la ville ou le fuseau."""
    for code in codes or []:
        brut = ((institutions.get(code) or {}).get('city') or '').strip()
        if not brut:
            continue
        morceaux = [m.strip() for m in brut.split(',') if m.strip()]
        ville = morceaux[0]
        pays = ''
        for m in reversed(morceaux[1:]):
            if m.lower() in PAYS_NOM: pays = PAYS_NOM[m.lower()]; break
            if m.upper() in ETATS_US: pays = 'US'; break
            if m.upper() in PROVINCES_CA: pays = 'CA'; break
        if ville.lower() == 'new york city': ville = 'New York'
        if ville.lower() == 'university' and pays == 'US' and len(morceaux) > 1 and morceaux[1].upper() == 'MS': ville = 'Oxford'
        return ville, pays or FUSEAU_PAYS.get(fuseau or '', '')
    return '', FUSEAU_PAYS.get(fuseau or '', '')


def instant(texte):
    """« 2026-12-23 02:30:00-05:00 » -> datetime avec fuseau (None si illisible)."""
    try:
        d = dt.datetime.fromisoformat(str(texte).replace(' ', 'T', 1))
        return d if d.tzinfo else None
    except (TypeError, ValueError):
        return None


def zone(nom):
    try: return ZoneInfo(nom)
    except Exception: return None


def noms_themes(codes, themes):
    """Noms lisibles des thèmes (« number theory »), les disciplines d'abord (« Mathematics »), sans doublon."""
    larges = [c for c in codes if '_' not in c]
    fins = [c for c in codes if '_' in c]
    r = []
    for c in larges + fins:
        nom = ((themes.get(c) or {}).get('name') or '').strip()
        if nom and nom.lower() not in (x.lower() for x in r): r.append(nom[:1].upper() + nom[1:] if c in larges else nom)
    return r[:8]


def convertir(talks, series, institutions, themes, aujourdhui, deja=frozenset()):
    """Exposés de l'API -> événements au format de la collecte. Renvoie (événements, raisons d'écart comptées)."""
    jour = dt.date.fromisoformat(aujourdhui)
    limite = jour.replace(year=jour.year + 1)
    par_serie = {s.get('shortname'): s for s in series}
    ecarts = {}
    def ecarter(raison):
        ecarts[raison] = ecarts.get(raison, 0) + 1
    gardes = []
    for x in talks:
        s = par_serie.get(x.get('seminar_id'))
        if not s or s.get('visibility') != 2 or s.get('deleted'):
            ecarter('série non publique'); continue
        if x.get('hidden') or x.get('deleted') or x.get('display') is False:
            ecarter('exposé masqué'); continue
        ident = f"{SOURCE}-{x['seminar_id']}-{x['seminar_ctr']}"
        if ident in deja:
            ecarter('déjà connu'); continue
        debut, fin = instant(x.get('start_time')), instant(x.get('end_time'))
        if not debut:
            ecarter('date illisible'); continue
        titre = re.sub(r'\s+', ' ', x.get('title') or '').strip()
        orateur = re.sub(r'\s+', ' ', x.get('speaker') or '').strip()
        if PAS_UN_EXPOSE.search(titre) or PAS_UN_EXPOSE.search(orateur):
            ecarter('report, vacances ou annulation'); continue
        if VIDE.match(titre):
            if VIDE.match(orateur):
                ecarter('créneau sans titre ni intervenant'); continue
            serie = re.sub(r'\s+', ' ', s.get('name') or '').strip() or x['seminar_id']
            titre = f'{serie}: {orateur}'
        salle = (x.get('room') or '').strip() or (s.get('room') or '').strip()
        en_ligne = bool(x.get('online')) and not salle
        ville, pays = ville_pays(institutions, s.get('institutions'), x.get('timezone') or s.get('timezone'))
        if not en_ligne and not pays:
            ecarter('pays inconnu'); continue
        fz = PARIS if en_ligne else (zone(x.get('timezone') or s.get('timezone') or '') or PARIS)
        d_loc = debut.astimezone(fz)
        f_loc = fin.astimezone(fz) if fin else None
        if not (jour <= d_loc.date() <= limite):
            ecarter('hors de l\'année à venir'); continue
        inst = [((institutions.get(c) or {}).get('name') or '').strip() for c in s.get('institutions') or []]
        inst = [i for i in inst if i]
        affil = (x.get('speaker_affiliation') or '').strip()
        lien = f"{BASE}/talk/{urllib.parse.quote(x['seminar_id'])}/{x['seminar_ctr']}/"
        e = {
            'id': ident, 'titre': titre, 'type': 'colloque' if s.get('is_conference') else 'seminaire',
            'date': d_loc.date().isoformat(), 'lien': lien, 'source_url': BASE, 'source': SOURCE, 'verifie_par': SOURCE,
            'lieu': '' if en_ligne else ', '.join(filter(None, [salle, inst[0] if inst and inst[0].lower() not in salle.lower() else '']))[:200],
            'ville': '' if en_ligne else ville, 'pays': pays or 'FR', 'en_ligne': en_ligne,
            'langue': (x.get('language') or s.get('language') or 'en')[:2],
            'intervenants': f'{orateur} ({affil})' if orateur and affil else orateur,
            'resume': '', 'disciplines': noms_themes(x.get('topics') or s.get('topics') or [], themes),
            'verifie_le': aujourdhui, 'heure': d_loc.strftime('%H:%M'),
        }
        if f_loc and f_loc.date() == d_loc.date() and f_loc > d_loc:
            e['fin'] = f_loc.strftime('%H:%M')
        elif f_loc and f_loc.date() > d_loc.date():
            e['date_fin'] = f_loc.date().isoformat()
        if en_ligne:
            e['pays'] = pays   # pays des organisateurs (fuseau) ; inconnu : vide, l'exposé n'est alors ni « en France » ni « à l'étranger »
        if x.get('online') and salle:
            e['visio'] = True
            e['visio_citation'] = 'researchseminars.org : online and in person'
        if x.get('online') and en_ligne:
            e['visio'] = True
            e['visio_citation'] = 'researchseminars.org : online'
        abstract = re.sub(r'\s+', ' ', x.get('abstract') or '').strip()
        e['texte_source'] = '\n'.join(filter(None, [
            s.get('name') or '', ', '.join(inst), titre, orateur, affil,
            f"{debut.isoformat()} ({x.get('timezone') or s.get('timezone') or ''})", salle,
            'online' if x.get('online') else '', ', '.join(x.get('topics') or []), lien, s.get('homepage') or '', abstract]))[:8000]
        gardes.append(e)
    # Un même exposé annoncé par deux séries : même titre, même intervenant, même jour ; on garde le premier.
    vus, uniques = set(), []
    for e in gardes:
        cle = (re.sub(r'\W+', '', e['titre'].lower()), e['intervenants'].lower(), e['date'])
        if cle in vus: ecarter('annoncé par deux séries'); continue
        vus.add(cle); uniques.append(e)
    return uniques, ecarts


def poster(poli, url, corps):
    """Requête POST en JSON, après robots.txt et le délai poli du site (comme Poli.lire)."""
    if not poli.autorise(url):
        raise RuntimeError(f'interdit par robots.txt : {url}')
    p = urllib.parse.urlsplit(url)
    poli._attendre(f'{p.scheme}://{p.netloc}')
    poli.requetes += 1
    req = urllib.request.Request(url, data=json.dumps(corps).encode(), method='POST',
                                 headers={'User-Agent': poli.ua, 'Content-Type': 'application/json'})
    try:
        with poli.ouvreur.open(req, timeout=60) as r:
            return json.loads(r.read().decode('utf-8', 'replace'))
    except urllib.error.HTTPError as e:
        if e.code in (429, 503): raise TropDeRequetes(f'{e.code} sur {url}')
        raise


def lire(poli, aujourdhui):
    """Les quatre lectures de l'API. Renvoie (talks, series, institutions, themes)."""
    a = dt.date.fromisoformat(aujourdhui)
    fenetre = {'$gte': f'{aujourdhui}T00:00:00+00:00', '$lte': f'{a.replace(year=a.year + 1).isoformat()}T00:00:00+00:00'}
    url = f'{BASE}/api/0/search/talks?' + urllib.parse.urlencode({'start_time': json.dumps(fenetre)})
    j, _ = poli.lire_json(url, conditionnel=False)
    if not j or j.get('code') != 'success':
        raise RuntimeError(f'exposés illisibles : {(j or {}).get("description") or "refusé par robots.txt ou vide"}')
    talks = j.get('results') or []
    noms = sorted({t.get('seminar_id') for t in talks if t.get('seminar_id')})
    series = []
    for i in range(0, len(noms), 80):   # adresse de taille raisonnable
        # La recherche de séries n'accepte « $in » qu'en POST (le GET répond 500) : même politesse que poli.lire.
        s = poster(poli, f'{BASE}/api/0/search/series', {'query': {'shortname': {'$in': noms[i:i + 80]}}})
        if not s or s.get('code') != 'success':
            raise RuntimeError('séries illisibles')
        series += s.get('results') or []
    institutions, _ = poli.lire_json(f'{BASE}/api/0/institutions', conditionnel=False)
    themes, _ = poli.lire_json(f'{BASE}/api/0/topics', conditionnel=False)
    return talks, series, institutions or {}, themes or {}


def main():
    sortie = sys.argv[1]
    deja = frozenset(open(arg('--deja')).read().split()) if arg('--deja') else frozenset()
    aujourdhui = arg('--jour') or time.strftime('%Y-%m-%d')
    debut = time.time()
    poli = None
    if arg('--depuis'):
        d = arg('--depuis')
        charge = lambda n: json.load(open(os.path.join(d, n), encoding='utf-8'))
        talks = charge('talks.json'); talks = talks.get('results', talks) if isinstance(talks, dict) else talks
        series = charge('series.json'); series = series.get('results', series) if isinstance(series, dict) else series
        institutions, themes = charge('institutions.json'), charge('topics.json')
    else:
        poli = Poli(cache=arg('--cache'), delai=2.0, ua=UA)
        try:
            talks, series, institutions, themes = lire(poli, aujourdhui)
        except TropDeRequetes as err:
            print(f'researchseminars.org : arrêt poli ({err}), rien écrit.'); sys.exit(1)
        if arg('--garder-brut'):
            g = arg('--garder-brut'); os.makedirs(g, exist_ok=True)
            for n, v in (('talks', talks), ('series', series), ('institutions', institutions), ('topics', themes)):
                json.dump(v, open(os.path.join(g, n + '.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    evenements, ecarts = convertir(talks, series, institutions, themes, aujourdhui, deja)
    json.dump({'evenements': evenements}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    detail = ', '.join(f'{k} {v}' for k, v in sorted(ecarts.items(), key=lambda kv: -kv[1]))
    print(f'researchseminars.org : {len(evenements)} gardés sur {len(talks)} exposés lus'
          f'{f" ({poli.requetes} requêtes)" if poli else ""}, en {time.time() - debut:.0f} s.' + (f' Écartés : {detail}.' if detail else ''))


if __name__ == '__main__':
    main()

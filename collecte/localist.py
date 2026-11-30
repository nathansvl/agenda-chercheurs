"""Collecte des agendas publics des universités américaines publiés par Localist, sans IA.
Localist est la plateforme d'agenda de nombreuses universités nord-américaines ; chacune expose la même API JSON
publique et anonyme (/api/2/events). La liste des instances lues est dans collecte/localist.json (adresse, nom,
ville, pays) ; elle a été vérifiée le 30/11/2026 : l'API répond en JSON et le robots.txt l'autorise.
On ne recopie que des faits (titre, dates, heures, lieu, prix, lien vers la fiche d'origine) et les deux premières
phrases de la description, sans réécriture. On garde les événements de recherche ouverts au public : conférences,
séminaires, colloques, symposiums, ateliers, tables rondes, présentations de livres, soutenances ; on écarte le sport,
les admissions, l'accueil des étudiants, les forums d'emploi, la vie étudiante, les offices religieux, la forme
physique, les concerts et spectacles, les anciens élèves et les échéances administratives. Un événement dont
l'audience déclarée ne contient aucun public ouvert (étudiants, personnel ou anciens seulement) est écarté.
Une requête par seconde au plus par instance (ou le Crawl-delay du robots.txt), les instances étant lues en parallèle.
Usage : python collecte/localist.py sortie.json [--deja ids.txt] [--instances collecte/localist.json] [--seules cornell,mit]
"""
import json, os, re, ssl, sys, time, threading, urllib.parse, urllib.request, http.cookiejar
import concurrent.futures as cf
from poli import Poli, TropDeRequetes, nettoyer, dans_un_an, deux_phrases

ICI = os.path.dirname(os.path.abspath(__file__))
PAR_PAGE = 100
PAGES_MAX = 40          # 4 000 occurrences par instance au plus, bien au-delà des plus grandes (2 500 environ)

# Ce qui fait un événement de recherche : dans les types de la source ou dans le titre.
OUI_TITRE = re.compile(r"(?i)\b(lectures?|talks?|seminars?|colloqui(a|um|ums)|conferences?|symposi(a|um|ums)|workshops?|panels?|"
                       r"book (talk|launch|discussion)|author talk|(dissertation|thesis|doctoral|phd|final) (defen[cs]e|oral exam)|defen[cs]e of|"
                       r"round ?tables?|keynotes?|speaker series|distinguished lecture|research (forum|day|showcase)|brown ?bag|"
                       r"lecture series|in conversation|fireside chat|teach-in|study day)\b")
OUI_TYPE = re.compile(r"(?i)lecture|seminar|colloqui|conference|symposi|talk|panel|defen[cs]e|research|keynote|speaker|presentation")
# Ce qui l'exclut, même si le titre dit « talk » ou « workshop ».
NON = re.compile(r"(?i)\b(vs\.?|versus|basketball|football|soccer|volleyball|baseball|softball|hockey|tennis|golf|swim(ming)?|"
                 r"track (and|&) field|cross country|wrestling|lacrosse|gymnastics|athletics?|intramurals?|tailgate|"
                 r"admissions?|admitted students?|prospective students?|open house|campus tours?|visit days?|preview day|info(rmation)? sessions?|"
                 r"(student|new student|transfer|graduate|international student) orientation|orientation (session|for)|welcome week|move-in|"
                 r"career (fair|expo|fest|panel|workshop|development)|job fair|internship fair|resume|cover letter|interview prep|recruit(ing|ment)|"
                 r"employer|networking (event|night|reception)|"
                 r"student (life|org(anization)?s?|government|activities)|club meeting|"
                 r"worship|(holy|catholic|daily|sunday|weekday) mass|prayer|vespers|chapel service|bible|shabbat|eucharist|rosary|liturgy|sermon|"
                 r"fitness|yoga|zumba|pilates|workout|meditation|mindfulness|wellness|massage|"
                 r"concerts?|recitals?|ensembles?|orchestra|choir|chorale|symphony|opera|musicals?|ballet|comedy|improv|"
                 r"film screening|movie night|exhibit(ion)?s?|"
                 r"alumni|reunion|homecoming|donors?|gala|fundrais(er|ing)|"
                 r"deadline|last day|add/drop|tuition|withdraw(al)?|financial aid|fafsa|census date|grades due|classes (begin|end)|"
                 r"no classes|commencement|graduation|convocation|finals week|"
                 r"happy hour|party|mixer|trivia|bingo|karaoke|game night|potluck|tabling|blood drive|bake sale|farmers market|"
                 r"office hours|drop-in|tutoring|advising|support group|"
                 r"(staff|employee|faculty|supervisor|mandatory|compliance) training|training session|benefits enrollment|payroll|"
                 r"careers?|internships?|receptions?|luncheon|tours?|registration|applicants?|training|sign up|volunteers?|faculty circle|mba|webinar series for students|canvas|excel|cpr|first aid)\b")
# Types de la source qui écartent un événement, sauf si un autre de ses types dit conférence ou séminaire.
NON_TYPE = re.compile(r"(?i)athletic|sport|recreation|admission|orientation|career|alumni|religio|spiritual|worship|fitness|wellness|"
                      r"academic calendar|deadline|concert|perform|music|theat|dance|entertainment|social|student life|exhibit|film")
# Audiences déclarées qui disent « ouvert à tous ».
PUBLIC = re.compile(r"(?i)public|everyone|open to all|community|neighbo|all welcome|general|visitors|guests|friends")


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


class PoliCertifi(Poli):
    """Comme Poli, avec le magasin de certificats de certifi : certaines universités n'envoient pas leur certificat
    intermédiaire et Python sous Windows refuse alors la connexion (le navigateur, lui, le retrouve)."""
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        try:
            import certifi
            ctx = ssl.create_default_context(cafile=certifi.where())
            self.ouvreur = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()),
                                                       urllib.request.HTTPSHandler(context=ctx))
        except ImportError:
            pass


def noms(ev, cle):
    return [x.get('name', '') for x in (ev.get('filters') or {}).get(cle) or [] if x.get('name')]


def filtres(ev, motif):
    """Tous les noms des filtres de la source dont la clé contient le motif (event_types, event_audience...)."""
    r = []
    for k, v in (ev.get('filters') or {}).items():
        if re.search(motif, k): r += [x.get('name', '') for x in v or [] if x.get('name')]
    return r


def de_recherche(ev):
    titre = ev.get('title') or ''
    types = filtres(ev, r'type|categor')
    depts = noms(ev, 'departments')
    type_oui = any(OUI_TYPE.search(t) for t in types)
    if NON.search(titre) or (not type_oui and any(NON_TYPE.search(t) for t in types)):
        return False
    if any(re.search(r'(?i)athletic|admission|alumni|career', d) for d in depts):
        return False
    if not (OUI_TITRE.search(titre) or type_oui):
        return False
    aud = filtres(ev, r'audience')
    if aud and not any(PUBLIC.search(a) for a in aud):
        return False    # réservé aux étudiants, au personnel ou aux anciens
    return True


def type_de(titre, types):
    t = (titre + ' ' + ' '.join(types)).lower()
    if re.search(r'defen[cs]e|oral exam', t): return 'soutenance'
    if re.search(r'conference|symposi|congress|summit', titre.lower()): return 'colloque'
    if re.search(r'seminar|colloqui|brown ?bag', t): return 'seminaire'
    if re.search(r'workshop', titre.lower()): return 'atelier'
    if re.search(r'round ?table|panel|book (talk|launch|discussion)|author talk|in conversation|fireside|discussion', t): return 'rencontre'
    return 'conference'


def lire_instance(inst, deja, aujourdhui):
    """Toutes les pages d'une instance ; renvoie (événements gardés, occurrences lues, requêtes, message)."""
    base = inst['url'].rstrip('/')
    hote = re.sub(r'^www\.', '', urllib.parse.urlsplit(base).netloc)
    slug = re.sub(r'^(events|calendar|campuscalendar)\.', '', hote).split('.')[0]   # events.cornell.edu -> cornell
    poli = PoliCertifi(delai=1.0)
    occ = {}   # identifiant de l'événement -> [événement, [(début, fin, journée entière)]]
    lues, page, msg = 0, 1, ''
    try:
        while page <= PAGES_MAX:
            j, _ = poli.lire_json(f'{base}/api/2/events?days=365&pp={PAR_PAGE}&page={page}', conditionnel=False)
            if not j: msg = 'refusé par robots.txt ou vide'; break
            for item in j.get('events', []):
                ev = item.get('event') or {}
                lues += 1
                for ins in ev.get('event_instances') or []:
                    i = ins.get('event_instance') or {}
                    if i.get('start'):
                        occ.setdefault(ev['id'], [ev, []])[1].append((i['start'], i.get('end') or '', bool(i.get('all_day'))))
            p = j.get('page') or {}
            if not p.get('next_page') or page >= (p.get('total') or 0): break
            page += 1
    except TropDeRequetes as err:
        msg = f'arrêt poli : {err}'
    except Exception as err:
        msg = f'échec : {err}'
    gardes = []
    for ev, instances in occ.values():
        if ev.get('private') or ev.get('status') not in (None, 'live') or not de_recherche(ev):
            continue
        ident = f'localist-{slug}-{ev["id"]}'
        if ident in deja: continue
        instances = sorted(set(instances))
        jours = sorted({d[:10] for d, f, _ in instances if dans_un_an(d[:10], aujourdhui) or (f[:10] >= aujourdhui >= d[:10])})
        if not jours: continue
        premier = next(x for x in instances if x[0][:10] == jours[0])
        debut, fin, journee = premier
        titre = nettoyer(ev.get('title') or '')
        types = filtres(ev, r'type|categor')
        experience = ev.get('experience') or ''
        en_ligne = experience == 'virtual'
        geo = ev.get('geo') or {}
        lieu = ', '.join(filter(None, [(ev.get('location_name') or '').strip(), (ev.get('room_number') or '').strip()]))
        corps = (ev.get('description_text') or '').strip()
        sujets = list(dict.fromkeys(filtres(ev, r'topic|subject|interest|theme')))[:6]
        e = {
            'id': ident, 'titre': titre, 'type': type_de(titre, types), 'date': jours[0],
            'lien': ev.get('localist_url') or base, 'source_url': base, 'source': 'localist', 'verifie_par': 'localist',
            'lieu': '' if en_ligne else lieu[:200], 'ville': '' if en_ligne else inst['ville'], 'pays': inst['pays'],
            'en_ligne': en_ligne, 'langue': 'en', 'intervenants': '', 'resume': deux_phrases(corps),
            'disciplines': sujets, 'verifie_le': time.strftime('%Y-%m-%d'),
        }
        if not journee and len(debut) >= 16:
            e['heure'] = debut[11:16]
            if fin[:10] == debut[:10] and len(fin) >= 16: e['fin'] = fin[11:16]
        if len(jours) > 1:
            e['seances'] = jours; e['date_fin'] = jours[-1]
        elif fin and fin[:10] > debut[:10]:
            e['date_fin'] = fin[:10]
        # Coordonnées du lieu quand la source les donne, sur le campus de l'université seulement (sinon la ville serait fausse).
        try:
            lat, lon = float(geo.get('latitude')), float(geo.get('longitude'))
            if not en_ligne and (not geo.get('city') or geo['city'].strip().lower() == inst['ville'].lower()):
                e['lat'], e['lon'] = lat, lon
        except (TypeError, ValueError):
            pass
        if experience == 'hybrid' or (ev.get('stream_url') or '').strip():
            e['visio'] = True; e['visio_citation'] = 'Experience: hybrid' if experience == 'hybrid' else 'Stream: ' + ev['stream_url'][:200]
        cout = (ev.get('ticket_cost') or '').strip()
        if cout: e['prix'] = cout[:200]
        if ev.get('free') or re.fullmatch(r'(?i)\s*(free|free and open to the public|no charge|\$?0(\.00)?)\.?\s*', cout):
            e['gratuit'] = True
        e['texte_source'] = '\n'.join(filter(None, [inst['nom'], titre, ' - '.join(jours), lieu, (ev.get('address') or '').strip(),
                                                    ', '.join(types), ', '.join(filtres(ev, r'audience')), experience,
                                                    cout, ev.get('localist_url') or '', corps]))[:8000]
        gardes.append(e)
    return gardes, lues, poli.requetes, msg


def main():
    sortie = sys.argv[1]
    deja = set(open(arg('--deja')).read().split()) if arg('--deja') else set()
    instances = json.load(open(arg('--instances', os.path.join(ICI, 'localist.json')), encoding='utf-8'))
    if arg('--seules'):
        voulues = arg('--seules').split(',')
        instances = [i for i in instances if any(v in i['url'] for v in voulues)]
    aujourdhui = time.strftime('%Y-%m-%d')
    debut = time.time()
    resultats, bilan = [], []
    # Instances lues en parallèle (sites différents), chacune à son rythme d'une requête par seconde.
    with cf.ThreadPoolExecutor(8) as ex:
        for inst, (gardes, lues, req, msg) in zip(instances, ex.map(lambda i: lire_instance(i, deja, aujourdhui), instances)):
            resultats += gardes
            bilan.append((inst['nom'], len(gardes), lues, req, msg))
    vus, uniques = set(), []
    for e in resultats:
        if e['id'] not in vus: vus.add(e['id']); uniques.append(e)
    json.dump({'evenements': uniques}, open(sortie, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for nom, n, lues, req, msg in sorted(bilan, key=lambda b: -b[1]):
        print(f'  {nom} : {n} gardés sur {lues} occurrences ({req} requêtes){" ; " + msg if msg else ""}')
    print(f'Localist : {len(instances)} universités, {len(uniques)} événements de recherche à venir, en {time.time() - debut:.0f} s.')


if __name__ == '__main__':
    main()

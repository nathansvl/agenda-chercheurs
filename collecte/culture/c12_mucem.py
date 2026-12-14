"""C12 MuCEM, Marseille (J4, fort Saint-Jean, Centre de conservation et de ressources) : expositions et rendez-vous savants.

Relu le 14/12/2026 :
- robots.txt : « Crawl-delay: 2 », /api/, /admin/, /preview/, /draft/ interdits, le reste permis ; aucun robot d'IA nommé.
- Mentions légales (https://www.mucem.org/mentions-legales/) : la clause générale réserve la reproduction des contenus,
  MAIS la rubrique « Informations publiques administratives » dit : « Les contenus informatifs et de programmation de ce
  site sont des informations publiques administratives [...]. Toute réutilisation de ces informations est libre, à la
  condition que ces dernières ne soient pas altérées, que leur sens ne soit pas dénaturé, et que leurs sources et la date
  de leur dernière mise à jour soient mentionnées. » On ne reprend que des faits de programmation, avec le lien vers la
  page du MuCEM (source) et la date de relecture (verifie_le).
Format : site Nuxt. L'agenda complet arrive par /api/ (interdit) : on ne le lit pas. Les pages HTML embarquent leurs
données dans le bloc __NUXT_DATA__ (format « devalue »), décodé ici sans rien exécuter :
- /expositions/ : expositions en cours et à venir avec début et fin (les expositions permanentes, sans fin, sont laissées) ;
- la page de chaque exposition retenue : ses rendez-vous liés (related_event), avec séances et type ;
- l'accueil et les « temps forts » mis en avant dans le menu Programme : leurs rendez-vous.
Rendez-vous gardés : conférences, tables rondes, colloques, rencontres, débats, cours, séminaires, journées d'étude, et
les événements sans type des cycles de débats (« Procès du siècle »...) ; une projection suivie d'une rencontre (« Ciné-
Dimanche ») est un ciné-débat (c.debat). Ateliers, visites, spectacles, concerts, lectures jeune public : laissés. Un
rendez-vous à plusieurs dates donne un événement par date.
Synopsis (chapô et texte de la fiche) : pour le tri seulement.
"""
import datetime as dt
import json
import re

from . import commun as c

CODE = 'C12'
SITE = 'https://www.mucem.org'
PLAFOND = 40  # pages lues au plus par passage (accueil, liste, expositions, temps forts)
SAVANT = re.compile(r'conf[ée]rence|table[- ]ronde|colloque|rencontre|d[ée]bat|cours|s[ée]minaire|journ[ée]e d|'
                    r'universit[ée]|dialogue', re.I)
CINE = re.compile(r'cin[ée]ma|projection|film', re.I)
CYCLE_DEBAT = re.compile(r'proc[eè]s du si[eè]cle|conf[ée]rence|d[ée]bat|rencontre|universit[ée]|s[ée]minaire', re.I)
ADRESSES = {
    'j4': 'J4, 1 esplanade Gisèle Halimi, 13002 Marseille',
    'fort': 'Fort Saint-Jean, 13002 Marseille',
    'centre': 'Centre de conservation et de ressources, 1 rue Clovis Hugues, 13003 Marseille',
}


def nuxt(page):
    """Données __NUXT_DATA__ (tableau « devalue » : chaque valeur renvoie par index aux autres), en objets Python."""
    m = re.search(r'<script[^>]*id="__NUXT_DATA__"[^>]*>(.*?)</script>', page or '', re.S)
    if not m:
        return {}
    try:
        a = json.loads(m.group(1))
    except ValueError:
        return {}
    memo = {}

    def r(i):
        if not isinstance(i, int) or i < 0 or i >= len(a):
            return None
        if i in memo:
            return memo[i]
        v = a[i]
        if isinstance(v, list):
            if v and isinstance(v[0], str) and v[0] in ('Reactive', 'ShallowReactive', 'Ref', 'ShallowRef'):
                memo[i] = r(v[1]) if len(v) > 1 else None
                return memo[i]
            if v and isinstance(v[0], str) and v[0] in ('EmptyRef', 'EmptyShallowRef', 'null', 'undefined'):
                return None
            if v and isinstance(v[0], str) and v[0] in ('Set', 'Map', 'Date', 'BigInt', 'RegExp', 'NuxtError'):
                return v[1] if v[0] == 'Date' and len(v) > 1 else None
            out = []
            memo[i] = out
            out.extend(r(x) for x in v)
            return out
        if isinstance(v, dict):
            out = {}
            memo[i] = out
            for k, x in v.items():
                out[k] = r(x)
            return out
        return v
    try:
        return r(0) or {}
    except RecursionError:
        return {}


def objets(x, type_, chemin=''):
    """Tous les objets WordPress d'un post_type donné, avec le chemin où ils ont été trouvés."""
    if isinstance(x, dict):
        if x.get('post_type') == type_:
            yield chemin, x
        for k, v in x.items():
            yield from objets(v, type_, chemin + '/' + str(k))
    elif isinstance(x, list):
        for v in x:
            yield from objets(v, type_, chemin)


def jour(s):
    try:
        return dt.datetime.strptime(str(s), '%Y%m%d').date()
    except (TypeError, ValueError):
        return None


def lieu_de(o):
    meta = o.get('meta') or {}
    locs = [l for l in ((meta.get('practical_info') or {}).get('location') or []) if isinstance(l, dict)]
    noms = [l.get('post_title', '') for l in locs if l.get('post_title')]
    nom = max(noms, key=len) if noms else ''
    s = c.sans_accents(nom)
    adr = next((a for k, a in ADRESSES.items() if k in s), 'Mucem, 13002 Marseille')
    if nom and c.sans_accents(nom.split('/')[0].strip()) not in c.sans_accents(adr):
        return f'Mucem, {nom}, {adr}'
    return f'Mucem, {nom}, {adr.split(", ", 1)[1]}' if nom else adr


def synopsis_de(o):
    ed = ((o.get('meta') or {}).get('editorial') or {}).get('content_mini') or []
    morceaux = []
    for b in ed if isinstance(ed, list) else []:
        if isinstance(b, dict):
            morceaux.append(c.ligne(b.get('text') or b.get('wysiwyg_text') or ''))
    return ' '.join(m for m in morceaux if m)[:3000]


def intervenants_de(texte):
    m = re.search(r'(?:avec|en pr[ée]sence de|par|conf[ée]rence de|anim[ée]e? par)\s+([^.\n]{3,160})', texte or '', re.I)
    if not m:
        return ''
    s = re.sub(r"^(?:la )?participation de\s+", '', m.group(1).strip(' ,;:'), flags=re.I)
    return s[:160] if re.search(r'\b[A-ZÉÈ][a-zéèëïç\-]+\s+[A-ZÉÈ][\w\-]+', s) else ''


def seances(o):
    """[(jour, heure début, heure fin)] des séances à venir d'un événement."""
    s = (o.get('meta') or {}).get('sessions') or {}
    out = []
    for u in s.get('event__unique') or []:
        if isinstance(u, dict):
            out.append((jour(u.get('date')), u.get('start_time') or '', u.get('end_time') or ''))
    rec = s.get('event__recurrent') or {}
    if s.get('has_recurrence') and rec.get('start_date'):
        a, b = jour(rec.get('start_date')), jour(rec.get('end_date'))
        jours = {int(x) % 7 for x in (rec.get('recurrence') or []) if str(x).isdigit()}  # 1 = lundi ... 0/7 = dimanche
        d = max(a, c.AUJ) if a else None
        while d and b and d <= b and len(out) < 60:
            if not jours or (d.isoweekday() % 7) in jours:
                out.append((d, rec.get('start_time') or '', rec.get('end_time') or ''))
            d += dt.timedelta(1)
    return [x for x in out if x[0] and x[0] >= c.AUJ]


def collecter(web, journal):
    ia = web.ia_permise(SITE + '/')
    lues, sortie, vus_ev = 0, [], set()

    def lire(chemin):
        nonlocal lues
        if lues >= PLAFOND or web.epuise():
            return {}
        lues += 1
        return nuxt(web.get(SITE + chemin, garder=False))

    # 1. Expositions en cours et à venir
    d = lire('/expositions/')
    expos = {}
    for _, x in objets(d.get('data') or {}, 'exhibition'):
        dd = (x.get('meta') or {}).get('date') or {}
        fin = jour(dd.get('exhibition__end_date'))
        if dd.get('is_permanent') or not fin or fin < c.AUJ or not x.get('path'):
            continue
        expos[x['path']] = x
    for chemin, x in expos.items():
        dd = x['meta']['date']
        titre = c.ligne(x.get('post_title', ''))
        sous = c.ligne((x.get('meta') or {}).get('subtitle') or '')
        e = c.expo(CODE, f'{titre} : {sous}' if sous else titre, jour(dd.get('exhibition__start_date')),
                   jour(dd.get('exhibition__end_date')), SITE + chemin, lieu=lieu_de(x), ville='Marseille',
                   synopsis=synopsis_de(x), ia=ia, ident=x.get('post_name') or titre)
        if e:
            sortie.append(e)
    n_expos = len(sortie)

    # 2. Rendez-vous : pages des expositions retenues, accueil, temps forts mis en avant dans le menu
    accueil = lire('/')
    pages = [accueil]
    temps_forts = []
    for _, h in list(objets(d.get('data') or {}, 'highlight')) + list(objets(accueil.get('data') or {}, 'highlight')):
        p = h.get('path') or ''
        if p.startswith('/temps-fort/') and p not in temps_forts:
            temps_forts.append(p)
    for chemin in list(expos) + temps_forts:
        pages.append(lire(chemin))
    candidats = []
    for page in pages:
        data = (page or {}).get('data') or {}
        for cle, racine in data.items():
            if not str(cle).startswith('/'):
                continue
            parent = c.ligne(racine.get('post_title', '')) if isinstance(racine, dict) else ''
            for _, ev in objets(racine, 'event'):
                candidats.append((parent, ev))
    vus_id = {e['id'] for e in sortie}
    for parent, ev in candidats:
        if ev.get('ID') in vus_ev or not ev.get('path'):
            continue
        vus_ev.add(ev.get('ID'))
        types = ' '.join(t.get('name', '') for t in ((ev.get('taxonomies') or {}).get('event_type') or [])
                         if isinstance(t, dict))
        if not (SAVANT.search(types) or (not types.strip() and CYCLE_DEBAT.search(parent))):
            continue
        titre = c.ligne(ev.get('post_title', ''))
        syn = synopsis_de(ev)
        typ = 'conference' if re.search(r'conf[ée]rence|colloque|cours|s[ée]minaire|journ[ée]e d|table', types, re.I) \
            else 'rencontre'
        for j, h1, h2 in seances(ev):
            ident = f"{ev.get('post_name') or titre}-{j.isoformat()}-{h1}"
            if CINE.search(types):
                e = c.debat(CODE, titre, j, SITE + ev['path'], lieu=lieu_de(ev), ville='Marseille', heure=h1,
                            synopsis=syn, ia=ia, intervenants=intervenants_de(syn), ident=ident)
            else:
                e = c.rencontre(CODE, titre, j, SITE + ev['path'], lieu=lieu_de(ev), ville='Marseille', typ=typ,
                                heure=h1, fin=h2, synopsis=syn, ia=ia, intervenants=intervenants_de(syn), ident=ident)
            if e and e['id'] not in vus_id:
                vus_id.add(e['id'])
                sortie.append(e)
    journal(f'  {CODE} MuCEM : {lues} pages, {n_expos} expositions, {len(sortie) - n_expos} rendez-vous à venir')
    return sortie

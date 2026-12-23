"""D8 (22/12/2026) : relecture polie de la page de chaque fiche, pour en tirer les faits pratiques (horaire, inscription,
prix, visio ; date et lieu d'un appel) par règles, sans IA (src/lib/faits-pratiques.ts, via collecte/faits-pages.ts).
Sources visées : labos-rnsr, agendas-france et H-Soz-Kult, dont les droits sont tenus pour réservés : leur collecte ne garde
ni résumé ni texte (« faits et lien seulement », choix du 30/11/2026). Le texte lu ici ne va donc jamais en base : il passe
par un fichier de travail local (JSONL), le temps d'en tirer les faits, puis ce fichier est effacé.

Politesse :
- robot annoncé « AuxAguetsBot/1.0 (+https://auxaguets.org) » ;
- robots.txt lu une fois par site selon la RFC 9309 (collecte/robots_rfc.py : jokers, groupe « AuxAguetsBot ») ;
  robots.txt en erreur 5xx ou injoignable : tout le site est sauté ;
- au moins 2 s entre deux pages d'un même site (ou le Crawl-delay s'il est plus long), un seul fil par site ;
- aucun contournement : 401, 403, page de connexion ou de captcha, le site est noté et la page sautée ; 429 ou 503,
  on arrête ce site pour ce passage.
Reprise : les adresses déjà écrites dans le fichier de sortie ne sont pas relues ; on peut couper et relancer.

Usage : python collecte/relire-pages.py <fiches.json> <sortie.jsonl> [--minutes N] [--fils 16]
  fiches.json : [{"id", "lien", "source"}] (npx tsx collecte/faits-pages.ts liste fiches.json)
"""
import collections, concurrent.futures, json, os, re, sys, threading, time, urllib.error, urllib.parse, urllib.request

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
import robots_rfc   # noqa: E402
from agendas_france import texte_page   # noqa: E402  (même lecture que la collecte quotidienne)

UA = 'AuxAguetsBot/1.0 (+https://auxaguets.org)'
JETON = 'auxaguetsbot aux-aguets-collecte'
DELAI_MIN = 2.0
BLOQUE = re.compile(r'(?i)(g-recaptcha|hcaptcha|cf-challenge|challenge-platform|captcha|are you a robot|access denied|please log ?in|connectez-vous pour|anmelden um)')


def arg(nom, defaut=None):
    return sys.argv[sys.argv.index(nom) + 1] if nom in sys.argv else defaut


class Site:
    def __init__(self, origine):
        self.origine = origine
        self.robots = robots_rfc.charger(origine, UA, JETON)
        self.pause = max(DELAI_MIN, self.robots.delai or 0)
        self.dernier = 0.0
        self.arret = ''

    def attendre(self):
        reste = self.dernier + self.pause - time.time()
        if reste > 0: time.sleep(reste)
        self.dernier = time.time()


def lire(site, url):
    """(statut, texte) ; statut : ok, interdit, refuse, bloque, arret, erreur, type."""
    if not site.robots.permis(url): return 'interdit', ''
    site.attendre()
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'fr,en;q=0.8,de;q=0.6'})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            ctype = r.headers.get('Content-Type', '')
            if 'html' not in ctype.lower() and 'xml' not in ctype.lower(): return 'type', ''
            corps = r.read(3_000_000)
            # Une redirection vers une autre adresse est suivie seulement si robots.txt la permet aussi.
            final = r.geturl()
            if urllib.parse.urlsplit(final).netloc == urllib.parse.urlsplit(url).netloc and not site.robots.permis(final): return 'interdit', ''
            h = corps.decode(r.headers.get_content_charset() or 'utf-8', 'replace')
    except urllib.error.HTTPError as e:
        if e.code in (401, 403, 407): return 'refuse', ''
        if e.code in (429, 503): site.arret = f'{e.code}'; return 'arret', ''
        return f'http{e.code}', ''
    except Exception as e:
        return 'erreur', ''
    t = texte_page(h)
    # Page de captcha ou de connexion à la place de la fiche : on ne force rien.
    if len(t) < 1500 and BLOQUE.search(h[:20000]): return 'bloque', ''
    return 'ok', t


def main():
    entree, sortie = sys.argv[1], sys.argv[2]
    minutes, fils = float(arg('--minutes', '600')), int(arg('--fils', '16'))
    fiches = json.load(open(entree, encoding='utf-8'))
    deja = set()
    if os.path.exists(sortie):
        for l in open(sortie, encoding='utf-8'):
            try: deja.add(json.loads(l)['id'])
            except Exception: pass
    a_lire = [f for f in fiches if f['id'] not in deja and f.get('lien', '').startswith('http')]
    par_site = collections.defaultdict(list)
    for f in a_lire:
        p = urllib.parse.urlsplit(f['lien'])
        par_site[f'{p.scheme}://{p.netloc}'].append(f)
    print(f'{len(fiches)} fiches, {len(deja)} déjà lues, {len(a_lire)} à lire sur {len(par_site)} sites.', flush=True)
    verrou, fin = threading.Lock(), time.time() + minutes * 60
    compte = collections.Counter()
    sites_refus = collections.Counter()
    f_sortie = open(sortie, 'a', encoding='utf-8')

    def un_site(origine, liste):
        site = Site(origine)
        if site.robots.tout_interdit:
            with verrou:
                for f in liste: compte['robots_illisible'] += 1
                print(f'robots.txt illisible, site sauté : {origine} ({len(liste)} fiches)', flush=True)
            return
        cache, refus_suite = {}, 0
        for f in liste:
            if time.time() > fin or (site.arret and site.arret != 'refus'): break
            url = f['lien'].split('#')[0]
            # Trois refus de suite (403, captcha, connexion) : le site ne veut pas de nous, ses autres pages sont sautées.
            statut, t = ('refuse', '') if site.arret == 'refus' else (cache.get(url) or lire(site, url))
            cache[url] = (statut, t)
            refus_suite = refus_suite + 1 if statut in ('refuse', 'bloque') else 0
            if refus_suite >= 3: site.arret = 'refus'
            with verrou:
                compte[statut] += 1
                if statut in ('refuse', 'bloque', 'arret'): sites_refus[f'{origine} ({statut})'] += 1
                f_sortie.write(json.dumps({'id': f['id'], 'source': f.get('source', ''), 'url': url, 'statut': statut, 'texte': t}, ensure_ascii=False) + '\n')
                f_sortie.flush()
                n = sum(compte.values())
                if n % 50 == 0: print(f'{n}/{len(a_lire)} : {dict(compte)}', flush=True)
        if site.arret:
            with verrou: print(f'arrêt poli ({site.arret}) : {origine}', flush=True)

    with concurrent.futures.ThreadPoolExecutor(fils) as ex:
        list(ex.map(lambda kv: un_site(*kv), sorted(par_site.items(), key=lambda kv: -len(kv[1]))))
    f_sortie.close()
    print(f'Fini : {dict(compte)}', flush=True)
    if sites_refus: print('Sites qui refusent ou bloquent : ' + ', '.join(f'{k} {v}' for k, v in sites_refus.most_common()), flush=True)


if __name__ == '__main__':
    main()

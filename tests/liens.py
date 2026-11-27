"""S7 : au plus 3 liens par adresse en 15 min, et un nouveau lien annule le précédent. Code de sortie 1 au moindre échec."""
import glob, os, re, sys, time, urllib.request, urllib.parse, http.cookiejar
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4790'
MAILS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), '.mails')
email = f'liens.{int(time.time())}@exemple.org'
echecs = 0
def ok(c, m):
    global echecs
    print(('ok    ' if c else 'ÉCHEC ') + m); echecs += 0 if c else 1
class SansRedir(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None
nav = urllib.request.build_opener(SansRedir)
def demander():
    try: nav.open(urllib.request.Request(BASE + '/connexion', data=urllib.parse.urlencode({'email': email}).encode(), headers={'Origin': BASE}))
    except urllib.error.HTTPError as e: return e.headers.get('location', '')
def liens():
    out = []
    for f in sorted(glob.glob(os.path.join(MAILS, '*' + re.sub(r'[^a-z0-9]', '_', email, flags=re.I) + '.txt')), key=os.path.getmtime):
        m = re.search(r'(https?://\S+)', open(f, encoding='utf-8').read())
        if m: out.append(m.group(1))
    return out
r1 = demander(); time.sleep(1); r2 = demander(); time.sleep(1)
l = liens()
ok(len(l) == 2, f'deux liens envoyés ({len(l)})')
def statut(url):
    try: nav.open(url); return ''
    except urllib.error.HTTPError as e: return e.headers.get('location', '')
ok('lien-expire' in statut(l[0]) or 'error' in statut(l[0]), 'le premier lien ne marche plus après la seconde demande')
r3 = demander(); r4 = demander()
ok('trop' in (r4 or ''), f'4e demande en 15 min refusée ({r4})')
sys.exit(1 if echecs else 0)

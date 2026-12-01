"""Confirme chaque jour les abonnements du robot Aux aguets aux listes de diffusion (boîte collecte@auxaguets.org, lue
par l'API Gmail), et tient à jour le champ « abonne » de collecte/listes.json, qui décide des listes affichées sur /sources.

Porté le 01/12/2026 depuis cadrage/listes-diffusion/confirmer.py, mêmes règles :
- ne confirme que les demandes automatiques des robots de listes (Sympa AUTH, Listserv OK, Mailman 2 et 3, Google Groups,
  double inscription des lettres d'information), par réponse au robot ou lien de confirmation ouvert ;
- ne répond JAMAIS à une personne : un message écrit par un humain reçoit le libellé « reponse-responsable », rien d'autre ;
- tout le reste est ignoré.
État : dans la boîte elle-même (libellé « confirmer-vu » sur chaque message lu), donc rien à garder entre deux passages.
Champ abonne : vrai quand une liste est confirmée, quand son robot annonce l'abonnement, ou quand un de ses messages
arrive (en-tête List-Id ou adresse de la liste) ; faux quand son robot refuse l'abonnement. Le fichier n'est écrit que s'il change.
Usage : python collecte/listes-confirmer.py [--essai]   (--essai : aucun envoi, aucun libellé, aucun fichier écrit)
Identifiants : LISTES_GMAIL_CLIENT_ID, LISTES_GMAIL_CLIENT_SECRET, LISTES_GMAIL_REFRESH_TOKEN, sinon
~/.secrets/gmail-collecte-auxaguets.json ; sans identifiants, le script ne fait rien (code 0)."""
import base64, html, json, os, re, sys, time, urllib.parse, urllib.request
from email.mime.text import MIMEText
from email.header import Header
from email.utils import formataddr, parseaddr

ICI = os.path.dirname(os.path.abspath(__file__))
FICHIER_LISTES = os.path.join(ICI, 'listes.json')
ESSAI = '--essai' in sys.argv
MOI = 'auxaguets.collecte@gmail.com'
API = 'https://gmail.googleapis.com/gmail/v1/users/me/'
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
LIB_OK, LIB_SUIVI, LIB_HUMAIN, LIB_VU = 'abonnement-confirmé', 'abonnement-suivi', 'reponse-responsable', 'confirmer-vu'


def identifiants():
    e = os.environ
    if e.get('LISTES_GMAIL_CLIENT_ID') and e.get('LISTES_GMAIL_CLIENT_SECRET') and e.get('LISTES_GMAIL_REFRESH_TOKEN'):
        return {'client_id': e['LISTES_GMAIL_CLIENT_ID'], 'client_secret': e['LISTES_GMAIL_CLIENT_SECRET'],
                'refresh_token': e['LISTES_GMAIL_REFRESH_TOKEN']}
    f = os.path.expanduser('~/.secrets/gmail-collecte-auxaguets.json')
    return json.load(open(f)) if os.path.exists(f) else None


def jeton(j):
    d = urllib.parse.urlencode({'client_id': j['client_id'], 'client_secret': j['client_secret'],
                                'refresh_token': j['refresh_token'], 'grant_type': 'refresh_token'}).encode()
    return json.load(urllib.request.urlopen('https://oauth2.googleapis.com/token', d))['access_token']


TOK = None

def api(chemin, donnees=None, methode=None):
    r = urllib.request.Request(API + chemin, data=json.dumps(donnees).encode() if donnees is not None else None,
                               headers={'Authorization': 'Bearer ' + TOK, 'Content-Type': 'application/json'}, method=methode)
    return json.load(urllib.request.urlopen(r))

def libelle(nom):
    for l in api('labels')['labels']:
        if l['name'] == nom: return l['id']
    return api('labels', {'name': nom, 'labelListVisibility': 'labelShow', 'messageListVisibility': 'show'})['id']

def envoyer(a, objet, corps='', repond_a=None, fil=None):
    m = MIMEText(corps, 'plain', 'utf-8')
    m['From'] = formataddr((str(Header('Aux aguets', 'utf-8')), MOI)); m['To'] = a; m['Subject'] = Header(objet, 'utf-8')
    if repond_a: m['In-Reply-To'] = repond_a; m['References'] = repond_a
    if ESSAI: print('   [essai] envoi', a, '|', objet[:90]); return 'essai'
    corps_api = {'raw': base64.urlsafe_b64encode(m.as_bytes()).decode()}
    if fil: corps_api['threadId'] = fil
    return api('messages/send', corps_api)['id']

def ouvrir(url):
    """Ouvre un lien de confirmation ; si la page ne présente qu'un bouton de confirmation, le soumet."""
    if ESSAI: print('   [essai] GET', url[:120]); return 'essai'
    import requests
    s = requests.Session(); s.headers['User-Agent'] = UA
    r = s.get(url, timeout=40, allow_redirects=True)
    page = r.text
    for f in re.finditer(r'<form\b([^>]*)>(.*?)</form>', page, re.S | re.I):
        attrs, contenu = f.group(1), f.group(2)
        if not re.search(r'confirm|valid|subscribe|abonn|inscri|\bok\b', contenu, re.I): continue
        if re.search(r'type=["\']?password|g-recaptcha|h-captcha|cf-turnstile', contenu, re.I): continue
        if re.search(r'unsubscribe|désabonn|desabonn|signoff', contenu + attrs, re.I): continue
        action = re.search(r'action=["\']([^"\']*)', attrs, re.I)
        methode = re.search(r'method=["\']?(\w+)', attrs, re.I)
        champs = {}
        for i in re.finditer(r'<(?:input|button)\b[^>]*>', contenu, re.I):
            n = re.search(r'name=["\']([^"\']+)', i.group(0)); v = re.search(r'value=["\']([^"\']*)', i.group(0))
            t = re.search(r'type=["\']?(\w+)', i.group(0))
            typ = t.group(1).lower() if t else ('submit' if i.group(0).lower().startswith('<button') else 'text')
            if not n or typ not in ('hidden', 'submit', 'text', 'email'): continue
            if typ == 'submit' and (re.search(r'cancel|annul|unsub|désabonn|desabonn|refus|login|log-in', i.group(0), re.I)
                                    or not re.search(r'confirm|valid|subscri|abonn|inscri|ok', i.group(0), re.I)):
                continue
            champs.setdefault(html.unescape(n.group(1)), html.unescape(v.group(1)) if v else '')
        cible = urllib.parse.urljoin(r.url, html.unescape(action.group(1))) if action and action.group(1) else r.url
        if methode and methode.group(1).lower() == 'get': r2 = s.get(cible, params=champs, timeout=40)
        else: r2 = s.post(cible, data=champs, timeout=40)
        return f'{r.status_code} puis formulaire {r2.status_code}'
    return str(r.status_code)

def corps_texte(p):
    t, h = '', ''
    def tour(q):
        nonlocal t, h
        d = q.get('body', {}).get('data')
        if d:
            x = base64.urlsafe_b64decode(d).decode('utf-8', 'replace')
            if q.get('mimeType') == 'text/html': h += x
            else: t += x
        for e in q.get('parts', []) or []: tour(e)
    tour(p)
    return t, h

# --- correspondance message -> liste (collecte/listes.json) -------------------------------------------------
BRUT = open(FICHIER_LISTES, encoding='utf-8', newline='').read()
CONF = json.loads(BRUT)
LISTES = CONF['listes']
CLES = []  # (motif, code, domaine)
PAR_LIST_ID = {}
for x in LISTES:
    if x.get('list_id'): PAR_LIST_ID[x['list_id'].lower()] = x['id']
    for e in x.get('expediteurs') or []:
        if '@' in e:
            loc, dom = e.lower().split('@', 1)
            CLES.append((loc, x['id'], dom))
    if x.get('page'):
        dom = urllib.parse.urlparse(x['page']).netloc.lower().removeprefix('www.')
        g = re.search(r'groups\.google\.com/g/([\w.-]+)', x['page'])
        if g: CLES.append((g.group(1).lower(), x['id'], 'googlegroups.com'))
        # Les serveurs de listes partagés (Renater, CNRS, JISCMail...) ne disent pas de quelle liste il s'agit.
        if dom and not re.search(r'renater\.fr|services\.cnrs\.fr|groups\.google|googlegroups|h-net\.org|jiscmail|listserv', dom):
            CLES.append((None, x['id'], dom))
CLES.sort(key=lambda c: -len(c[0] or ''))


def code_de(texte, expediteur):
    dom = expediteur.split('@')[-1].lower()
    tl = texte.lower()
    for motif, code, d in CLES:
        if motif and len(motif) > 3 and re.search(r'(?<![\w.-])' + re.escape(motif) + r'(?![\w-])', tl): return code
    for motif, code, d in CLES:
        if not motif and (dom == d or dom.endswith('.' + d)): return code
    return None


def liste_du_message(h):
    """Message diffusé par une liste connue (en-tête List-Id ou adresse de la liste) : preuve d'abonnement."""
    lid = re.search(r'<([^>]+)>', h.get('list-id', ''))
    lid = (lid.group(1) if lid else h.get('list-id', '')).strip().lower()
    if lid in PAR_LIST_ID: return PAR_LIST_ID[lid]
    exp = parseaddr(h.get('from', ''))[1].lower()
    for x in LISTES:
        if exp and exp in [e.lower() for e in x.get('expediteurs') or [] if '@' in e]: return x['id']
    return None


ROBOT_LOCAUX = {'sympa', 'listserv', 'listproc', 'majordomo', 'mailman', 'ecartis', 'lyris', 'no-reply', 'noreply',
                'ne-pas-repondre', 'nepasrepondre', 'donotreply', 'do-not-reply', 'newsletter', 'news', 'bounce'}
ESP = ('list-manage.com', 'mailchimp', 'mcsv.net', 'sendinblue', 'brevo', 'sib', 'mailjet', 'mjt.lu', 'mailpoet',
       'dynamics.com', 'sendgrid', 'mailgun', 'campaign-archive', 'createsend', 'mailerlite', 'sarbacane', 'h-net.org',
       'msu.edu', 'googlegroups.com', 'hsozkult', 'arthist', 'substack', 'acymailing', 'cyberimpact')
EXCLUS = ('google.com', 'accounts.google', 'improvmx', 'gmail.com')

def est_robot(expediteur, h):
    loc, dom = (expediteur.lower().split('@') + [''])[:2]
    if loc in ROBOT_LOCAUX or re.search(r'-(request|owner|bounces?|confirm|admin|join|subscribe)(\+|$)', loc) or loc.startswith('confirm+'):
        return True
    if dom.endswith('googlegroups.com') or any(e in dom for e in ESP): return True
    if (h.get('auto-submitted', 'no').lower() != 'no') or h.get('precedence', '').lower() in ('bulk', 'list', 'junk'): return True
    if h.get('list-id') or h.get('list-unsubscribe') or h.get('x-listserver') or h.get('x-mailer', '').lower().startswith(('sympa', 'listserv', 'mailman')): return True
    return False

DEMANDE_CONF = re.compile(r'confirm|valid|activat|opt-?in|vérif|verif|bestätig|bestaetig|double', re.I)
SUJET_LISTE = re.compile(r'abonn|inscri|subscri|newsletter|lettre|liste|list|mailing|join|adhésion à la liste|anmeld|abonnement', re.I)
LIEN_CONF = re.compile(r'https?://[^\s<>"\')\]]+', re.I)

def reponse_humaine_possible(exp):
    loc = exp.split('@')[0].lower()
    return not (loc in ROBOT_LOCAUX or re.search(r'-(request|owner|bounces?|confirm)$', loc))

def traiter(m, h, texte, html_brut, etat_fils):
    """Retourne (statut, action, details) ; statut parmi confirmé, abonné, modération, refusé, erreur, humain, ignoré."""
    exp = parseaddr(h.get('from', ''))[1].lower()
    rep = parseaddr(h.get('reply-to', ''))[1].lower() or exp
    sujet = h.get('subject', '')
    tout = sujet + '\n' + texte + '\n' + html.unescape(re.sub(r'<[^>]+>', ' ', html_brut))
    if exp == MOI: return ('ignoré', 'mon propre envoi', '')
    if any(e in exp.split('@')[-1] for e in EXCLUS) and not exp.endswith('googlegroups.com'):
        # Exception : un humain qui répond depuis une adresse gmail
        if not exp.endswith('gmail.com'): return ('ignoré', 'service Google ou ImprovMX', '')
    loc = exp.split('@')[0]

    # Rebonds
    if loc in ('mailer-daemon', 'postmaster') or re.search(r'Delivery Status Notification|Undeliver|Mail delivery failed|non remis|Returned mail', sujet, re.I):
        dest = re.search(r'(?:delivering your message to|Final-Recipient:\s*rfc822;|destinataire[s]?\s*:?|to the following recipients?:?)\s*<?([\w.+-]+@[\w.-]+)', texte + html_brut, re.I)
        return ('erreur', 'rebond', 'dest=' + (dest.group(1).lower() if dest else '?') + ' ' + re.sub(r'\s+', ' ', texte[:200]))

    robot = est_robot(exp, h)
    hl = h.get('auto-submitted', '').lower()
    reponse = re.match(r'\s*(re|ré|aw|sv|antw|r)\s*:', sujet, re.I) or m['threadId'] in etat_fils
    if not robot and not reponse and re.search(r'abonn|inscri|subscri|newsletter|lettre d.information|mailing list|liste de diffusion', sujet, re.I):
        robot = True  # avis automatique d'un site (confirmation, bienvenue) envoyé depuis une adresse ordinaire
    if not robot:
        if hl == 'auto-replied' or re.search(r'absent|out of office|abwesen|réponse automatique|automatic reply|auto(matic)?[- ]?reply', sujet, re.I):
            return ('ignoré', 'réponse automatique d\'absence', sujet)
        if sujet.startswith('[Test agent]'): return ('ignoré', 'hors sujet', '')
        if m['threadId'] in etat_fils or re.search(r'aux aguets|auxaguets|abonnement|subscription', tout[:4000], re.I):
            return ('humain', 'à lire par Nathan', '')
        return ('ignoré', 'hors sujet', '')

    # Réponse d'un robot à une de nos commandes : un résultat, jamais une demande
    if re.match(r'\s*re\s*:', sujet, re.I) and not reponse_humaine_possible(exp):
        if re.search(r'could not be extracted|could not|unable|impossible|erreur|error|failed|échec', texte[:1500], re.I):
            return ('erreur', "le robot n'a pas compris la confirmation", re.sub(r'\s+', ' ', texte[:200]))
        return ('ignoré', "résultat d'une commande", sujet)
    # 1. Sympa : commande AUTH (mailto ou texte)
    mt = re.search(r'mailto:([\w.+-]+@[\w.-]+)\?subject=([^"\s>&]*(?:AUTH|auth)(?:%20|\+|\s)[^"\s>&]+)', html_brut + '\n' + texte)
    if mt:
        cmd = urllib.parse.unquote(mt.group(2))
        return ('confirmé', 'Sympa AUTH par mail', envoyer(mt.group(1), cmd))
    at = re.search(r'^\s*(AUTH\s+[0-9a-f]{6,}\s+(?:sub|subscribe|add)\s+\S+.*)$', texte, re.I | re.M)
    if at and re.search(r'sympa', exp + texte, re.I):
        return ('confirmé', 'Sympa AUTH par mail', envoyer(exp if loc == 'sympa' else 'sympa@' + exp.split('@')[1], at.group(1).strip()))
    lien_sympa = re.search(r'https?://[^\s<>"]+/(?:auth|ticket)/[^\s<>"]+', tout)
    if lien_sympa and re.search(r'sympa|wws', exp + lien_sympa.group(0), re.I):
        return ('confirmé', 'Sympa lien', ouvrir(lien_sympa.group(0)))

    if re.search(r'sent_to_user|demande de validation a été envoyée|forwarded to the user', tout[:2000], re.I):
        return ('demandé', 'accusé Sympa, confirmation envoyée à part', '')
    # 2. Listserv : lien OK=cookie, sinon réponse « ok »
    if re.search(r'listserv|/wa(?:\.exe)?\?|\bOK=', exp + tout, re.I) and re.search(r'\bOK\b', tout) and DEMANDE_CONF.search(tout):
        lien = re.search(r'https?://[^\s<>"]*/wa(?:\.exe)?\?OK=[^\s<>"]+', tout)
        if lien: return ('confirmé', 'Listserv lien OK', ouvrir(html.unescape(lien.group(0))))
        cookie = re.search(r'\bOK\s+([0-9A-F]{8})\b', tout)
        corps = f'OK {cookie.group(1)}' if cookie else 'ok'
        return ('confirmé', 'Listserv réponse OK', envoyer(rep, 'Re: ' + sujet, corps, h.get('message-id'), m['threadId']))

    # 3. Mailman 2 : sujet « confirm <jeton> »
    mm2 = re.search(r'\bconfirm\s+([0-9a-f]{20,})\b', sujet + '\n' + texte, re.I)
    if mm2:
        return ('confirmé', 'Mailman 2 réponse confirm', envoyer(rep, 'confirm ' + mm2.group(1)))
    # 4. Mailman 3 : adresse de réponse list-confirm+jeton@domaine
    mm3 = re.search(r'([\w.-]+-confirm\+[\w]+@[\w.-]+)', h.get('reply-to', '') + ' ' + h.get('from', '') + ' ' + texte)
    if mm3:
        return ('confirmé', 'Mailman 3 réponse', envoyer(mm3.group(1), sujet))
    # 5. Google Groups : on répond à l'adresse de confirmation
    if exp.endswith('googlegroups.com') or 'googlegroups.com' in rep:
        if re.search(r'join|rejoindre|confirm|request|demande', sujet, re.I) and re.search(r'reply|répond', tout, re.I):
            return ('confirmé', 'Google Groups réponse', envoyer(rep, 'Re: ' + sujet, '', h.get('message-id'), m['threadId']))

    # Avis des robots, avant la double inscription générique
    if re.search(r'subscribe_closed|not_allowed|refus|rejet|rejected|denied|not allowed|n\'est pas autoris|non autoris|declined', tout[:3000], re.I) and not DEMANDE_CONF.search(sujet):
        return ('refusé', 'avis du robot', re.sub(r'\s+', ' ', texte[:200]))
    if re.search(r'unknown_list|unknown list|liste inconnue|no such list|n\'existe pas|commande inconnue|command not understood|unknown command|incorrect|syntax error|introuvable', tout[:3000], re.I):
        return ('erreur', 'avis du robot', re.sub(r'\s+', ' ', texte[:200]))
    if re.search(r'sent_to_owner|envoyée aux propriétaires|pour examen|transmise? (au|aux) (propriétaire|modérateur|gestionnaire)|forwarded to the (list )?(owner|moderator)|awaiting (moderator|approval)|en attente|soumise? à (la )?(validation|modération)|pending|requires? (the )?approval|will be reviewed|must be approved|doit être (validée|approuvée)', tout[:3000], re.I):
        return ('modération', 'avis du robot', '')
    if re.search(r'you have joined|vous avez rejoint|bienvenue|welcome|add_performed|adresses ont été abonnées|vous êtes (maintenant )?abonn|you (are|have been) (now )?subscribed|subscription (is )?(complete|confirmed)|inscription (est )?(confirmée|validée)|abonnement (est )?(confirmé|validé)|successfully subscribed', tout[:4000], re.I):
        return ('abonné', 'avis du robot', '')

    # 6. Double inscription d'une lettre d'information : un lien de confirmation
    if DEMANDE_CONF.search(sujet + texte[:1500]) and SUJET_LISTE.search(tout[:3000]):
        liens = [html.unescape(u).rstrip('.,;') for u in LIEN_CONF.findall(html_brut + '\n' + texte)]
        bons = [u for u in liens if re.search(r'confirm|opt-?in|valid|activat|verif|subscribe|abonn|inscri|bestaet|doi', u, re.I)
                and not re.search(r'unsubscribe|desabonn|désabonn|optout|opt-out|abmelden|privacy|confidentialit|\.(png|jpe?g|gif|css)(\?|$)', u, re.I)]
        if bons:
            return ('confirmé', 'lien de double inscription', ouvrir(bons[0]))
        return ('erreur', 'demande de confirmation sans lien reconnu', sujet)
    return ('ignoré', 'message de robot sans demande', sujet)

def main():
    global TOK
    ids = identifiants()
    if not ids:
        print('Boîte non réglée (LISTES_GMAIL_* absents) : rien à faire.'); return
    TOK = jeton(ids)
    ids_lib = {n: libelle(n) for n in (LIB_OK, LIB_SUIVI, LIB_HUMAIN, LIB_VU)}
    deja = {ids_lib[LIB_OK], ids_lib[LIB_SUIVI], ids_lib[LIB_HUMAIN]}
    msgs = []
    for spam, q in ((False, '-in:sent -in:drafts -in:chats newer_than:30d -label:' + LIB_VU),
                    (True, 'in:spam newer_than:30d -label:' + LIB_VU)):  # le spam aussi : certaines confirmations y tombent
        page = ''
        while True:
            r = api(f"messages?maxResults=200&includeSpamTrash={'true' if spam else 'false'}&q={urllib.parse.quote(q)}"
                    + (f'&pageToken={page}' if page else ''))
            msgs += r.get('messages', [])
            page = r.get('nextPageToken')
            if not page: break
    bilan, abonne = {}, {}
    for mm in msgs:
        m = api(f"messages/{mm['id']}?format=full")
        h = {a['name'].lower(): a['value'] for a in m['payload']['headers']}
        poser = [ids_lib[LIB_VU]]
        if deja & set(m.get('labelIds', [])):
            # Déjà traité par confirmer.py en local avant le passage automatique : on ne refait rien.
            statut, action = 'ignoré', 'déjà traité'
        else:
            texte, html_brut = corps_texte(m['payload'])
            try:
                statut, action, details = traiter(m, h, texte, html_brut, {})
            except Exception as e:
                statut, action, details = 'erreur', 'exception du script', str(e)[:200]
            exp = parseaddr(h.get('from', ''))[1].lower()
            code = code_de(h.get('subject', '') + '\n' + texte[:4000], exp)
            diffuse = liste_du_message(h) if statut in ('ignoré', 'abonné') else None
            if diffuse:
                code = diffuse
                if statut == 'ignoré': statut, action = 'abonné', 'message diffusé par la liste'
            if code and statut in ('confirmé', 'abonné'): abonne[code] = True
            elif code and statut == 'refusé': abonne[code] = False
            lib = {'confirmé': LIB_OK, 'humain': LIB_HUMAIN}.get(statut)
            if not lib and statut in ('abonné', 'modération', 'refusé', 'erreur') and action != 'message diffusé par la liste':
                lib = LIB_SUIVI
            if lib: poser.append(ids_lib[lib])
            if statut != 'ignoré':
                print(f"{code or '?':6} {statut:10} {action:32} {h.get('from', '')[:50]} | {h.get('subject', '')[:60]}", flush=True)
        if not ESSAI:
            api(f"messages/{mm['id']}/modify", {'addLabelIds': poser})
        bilan[statut] = bilan.get(statut, 0) + 1
        if statut == 'confirmé': time.sleep(3)
    print('Bilan de ce passage :', bilan or 'rien de nouveau')
    # Champ abonne de collecte/listes.json : écrit seulement s'il change (même fin de ligne que le fichier lu).
    changes = []
    for x in LISTES:
        if x['id'] in abonne and bool(x.get('abonne')) != abonne[x['id']]:
            x['abonne'] = abonne[x['id']]
            changes.append(f"{x['id']} {x['nom']} : {'abonnée' if x['abonne'] else 'abonnement refusé'}")
    if not changes:
        print("Aucune liste ne change d'état."); return
    print('Listes mises à jour :\n  ' + '\n  '.join(changes))
    if ESSAI: return
    fin = '\r\n' if '\r\n' in BRUT else '\n'
    texte = json.dumps(CONF, ensure_ascii=False, indent=1) + ('\n' if BRUT.endswith('\n') else '')
    open(FICHIER_LISTES, 'w', encoding='utf-8', newline='').write(texte.replace('\n', fin))


if __name__ == '__main__':
    main()

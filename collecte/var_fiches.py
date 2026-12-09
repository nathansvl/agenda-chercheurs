"""Lecture des fiches des sorties du Var : extraction des faits pratiques et cache disque (09/12/2026).

Pourquoi : la collecte ne lisait que les listes (et 40 fiches de l'office par passage). Heure, lieu précis, prix,
réservation et descriptif n'étaient connus que pour une sortie sur trois ou quatre (mesure du 09/12/2026,
travail/completude-var.mjs). Ce module lit la page de chaque sortie, poliment, et en tire les faits dans cet ordre :
  1. JSON-LD schema.org Event (startDate, location et address, offers avec price, isAccessibleForFree et url,
     description, organizer) ;
  2. microdonnées schema.org (itemprop) ;
  3. champs WordPress The Events Calendar (classes tribe-*) ;
  4. le texte de la page, par règles prudentes (ligne courte qui nomme le fait).
Une étape ne remplit que ce que les précédentes ont laissé vide. Rien n'est deviné : « Gratuit » seulement si la page le
dit, « Sur réservation » seulement si elle le dit, une heure seulement si elle est écrite près d'un mot d'horaire.
Un fait faux coûte plus qu'un fait manquant : dans le doute, rien.

Cache (cache-http-var/fiches.json, gardé d'un passage à l'autre par actions/cache) : par adresse, date de lecture,
ETag et Last-Modified, et les faits extraits (pas la page). Une fiche lue depuis moins de 7 jours n'est pas relue ; au-delà,
elle est redemandée avec If-None-Match / If-Modified-Since (304 : faits gardés). Une fiche dont la source annonce une
mise à jour postérieure à la lecture est relue.

Ordonnancement : une file par site ; on sert toujours le site dont la prochaine requête permise arrive le plus tôt
(une seconde au moins, Crawl-delay du robots.txt s'il est plus long), jusqu'à l'échéance donnée. Les fiches jamais lues
passent d'abord, puis les plus anciennes.
"""
import datetime as dt
import html
import json
import os
import re
import time
import unicodedata

FRAICHEUR_JOURS = 7
# Version des règles d'extraction : la monter quand extraire() change. Une fiche lue avec une version plus ancienne est
# relue (sans GET conditionnel, un 304 rendrait les faits périmés), après les fiches jamais lues.
EXTRACTEUR = 2
CHAMPS = ('heure', 'fin', 'lieu', 'lat', 'lon', 'prix', 'gratuit', 'reservation', 'reservation_lien', 'reservation_tel',
          'description', 'organisateur')


def _sa(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s or '') if unicodedata.category(c) != 'Mn').lower()


def texte(h):
    if not h:
        return ''
    h = re.sub(r'(?is)<(script|style|noscript|svg)[^>]*>.*?</\1>', ' ', h)
    h = re.sub(r'(?i)<br\s*/?>|</p>|</li>|</h\d>|</div>|</tr>|</dd>|</dt>', '\n', h)
    h = re.sub(r'<[^>]+>', ' ', h)
    h = html.unescape(h).replace('\xa0', ' ').replace(' ', ' ')
    lignes = [re.sub(r'[ \t\r\f\v]+', ' ', l).strip() for l in h.split('\n')]
    return '\n'.join(l for l in lignes if l)


def _hhmm(s):
    m = re.search(r'(\d{1,2})\s*[:hH]\s*(\d{2})?', str(s or ''))
    if not m:
        return ''
    h, mi = int(m.group(1)), int(m.group(2) or 0)
    return f'{h:02d}:{mi:02d}' if 0 <= h < 24 and 0 <= mi < 60 else ''


def _heure_iso(v):
    """« 2026-12-12T20:30:00+01:00 » -> « 20:30 » ; une date seule ou minuit -> ''."""
    v = str(v or '')
    m = re.match(r'\d{4}-\d{2}-\d{2}[T ](\d{2}):(\d{2})', v)
    if not m or (m.group(1), m.group(2)) == ('00', '00'):
        return ''
    return f'{m.group(1)}:{m.group(2)}'


# ---------------------------------------------------------------- prix, gratuité, réservation : règles communes
# Une seule source de vérité pour toutes les sources (DATAtourisme, API Tribe, iCal, pages).
RX_GRATUIT = re.compile(r"\bgratuit(e|s|es)?\b|\bentree (libre|gratuite)\b|\bacces (libre|gratuit)\b|\bfree\b|\bsans frais\b")
RX_PAYANT = re.compile(r"\d+([,.]\d+)?\s?(€|eur\b|euros?\b)|\bpayant(e)?\b|\btarifs? (unique|plein|reduit|normal|adulte)|\bplein tarif\b")
RX_PAS_GRATUIT = re.compile(r"libre participation|participation libre|au chapeau|participation (aux frais|consciente)|prix libre")
# « Gratuit pour les moins de 6 ans », « gratuit pour les enfants », « gratuit pour les adhérents » : tarif partiel.
RX_GRATUIT_PARTIEL = re.compile(r"gratuit(e|s|es)? (pour|jusqu|aux|moins|enfant|des|les|sauf)|gratuit(e)? (-|\()|(enfants?|moins de \d+ ans)[^.\n]{0,30}gratuit")
RX_NON_COMMUNIQUE = re.compile(r"non communiqu|nc\b|a definir|a venir|pas de tarif")

RX_RESA = re.compile(r"sur (reservation|inscription)|(reservation|inscription|reserv\w*)s? (obligatoire|conseillee|recommandee|indispensable|"
                     r"necessaire|souhaitee|vivement conseillee|fortement conseillee|requise|preferable)|(obligatoire|conseille\w*|recommande\w*) de reserver|"
                     r"reservez (vos places|votre place|en ligne|des maintenant)|"
                     r"inscription (prealable|aupres|au|par|sur)|reservations? (au|aupres|par|sur|en ligne|:)")
RX_LIBRE = re.compile(r"\bsans (reservation|inscription)\b|\bentree libre\b|\bacces libre\b|\ben acces libre\b|\blibre acces\b")
RX_TEL = re.compile(r"(?<!\d)(?:\+33\s?|0)[1-9](?:[ .-]?\d{2}){4}(?!\d)")


def gratuite_de(*textes):
    """True si le texte dit gratuit sans prix ni réserve, False s'il donne un prix ou dit payant, None sinon."""
    t = _sa(' '.join(x for x in textes if x))
    if not t.strip():
        return None
    if RX_PAS_GRATUIT.search(t):
        return None
    payant = bool(RX_PAYANT.search(t))
    if RX_GRATUIT.search(t) and not payant and not RX_GRATUIT_PARTIEL.search(t):
        return True
    if payant:
        return False
    return None


def reservation_de(t):
    """'reservation', 'libre' ou '' d'après un texte (prix, descriptif, conditions). Réservation l'emporte :
    « entrée libre sur réservation » est sur réservation. « Places limitées » ou « billetterie » seuls ne disent
    ni l'un ni l'autre (09/12/2026 : une billetterie vend aussi sur place) ; le lien de billetterie est gardé à part."""
    s = _sa(t or '')
    if not s.strip():
        return ''
    if re.search(r"sans (reservation|inscription)", s):
        return 'libre'
    if RX_RESA.search(s):
        return 'reservation'
    if RX_LIBRE.search(s):
        return 'libre'
    return ''


def tel_de(t):
    m = RX_TEL.search(t or '')
    if not m:
        return ''
    chiffres = re.sub(r'\D', '', m.group(0))
    if chiffres.startswith('33'):
        chiffres = '0' + chiffres[2:]
    return ' '.join(chiffres[i:i + 2] for i in range(0, 10, 2)) if len(chiffres) == 10 else ''


def prix_propre(p):
    """Texte de prix nettoyé (une ligne), ou '' si la source dit ne rien savoir."""
    p = re.sub(r'\s+', ' ', html.unescape(p or '')).strip().strip('.').strip()
    if not p or RX_NON_COMMUNIQUE.search(_sa(p)):
        return ''
    if len(p) > 160:
        p = p[:160].rsplit(' ', 1)[0].rstrip(',;:') + '…'
    return p


def couper(t, maxi=300):
    """Descriptif nettoyé, coupé à la fin d'une phrase avant `maxi` signes si possible, sinon à un mot, avec « … »."""
    t = re.sub(r'\s+', ' ', html.unescape(t or '')).strip()
    # Phrases de navigation du site (« Plus d'infos ? Cliquez ici ! ») : elles renvoient à un lien absent du résumé.
    t = re.sub(r"[^.!?…]*\b(?:cliquez ici|cliquer ici|plus d'infos?|en savoir plus|voir la bande[- ]annonce)(?![a-zà-ÿ])[^.!?…]*[.!?…]*\s*", ' ', t, flags=re.I)
    t = re.sub(r'\s+', ' ', t).strip()
    if len(t) <= maxi:
        return t
    morceau = t[:maxi]
    # Pas de coupe après une initiale (« Avenue H. Ville », « J. Dupont ») : ce n'est pas une fin de phrase.
    fins = [m.end() for m in re.finditer(r'[.!?…](?=\s)', morceau)
            if not (m.group(0) == '.' and re.search(r'(?:^|\s)[A-ZÀ-Ý]$', morceau[:m.start()]))]
    if fins and fins[-1] >= maxi * 0.5:
        return morceau[:fins[-1]].strip()
    return morceau.rsplit(' ', 1)[0].rstrip(',;:-–') + '…'


# ---------------------------------------------------------------- 1. JSON-LD
def _objets_ld(page):
    for bloc in re.findall(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', page, re.S | re.I):
        b = bloc.strip()
        if b.startswith('<!--'):
            b = b[4:].rsplit('-->', 1)[0]
        try:
            j = json.loads(b)
        except Exception:
            try:
                j = json.loads(re.sub(r'[\x00-\x1f]', ' ', b))
            except Exception:
                continue
        pile = j if isinstance(j, list) else [j]
        while pile:
            o = pile.pop(0)
            if isinstance(o, list):
                pile.extend(o)
                continue
            if not isinstance(o, dict):
                continue
            if '@graph' in o:
                pile.extend(o['@graph'] if isinstance(o['@graph'], list) else [o['@graph']])
            yield o


def _types(o):
    t = o.get('@type', '')
    return [str(x) for x in (t if isinstance(t, list) else [t])]


def _premier(v):
    return v[0] if isinstance(v, list) and v else v


def _nom(v):
    v = _premier(v)
    if isinstance(v, dict):
        return str(v.get('name') or '').strip()
    return str(v or '').strip()


def _adresse(adr):
    adr = _premier(adr)
    if isinstance(adr, str):
        return adr.strip(), ''
    if not isinstance(adr, dict):
        return '', ''
    rue = adr.get('streetAddress') or ''
    if isinstance(rue, list):
        rue = ' '.join(rue)
    cp, ville = str(adr.get('postalCode') or ''), str(adr.get('addressLocality') or '')
    return ', '.join(x for x in [str(rue).strip(), ' '.join(x for x in [cp, ville] if x)] if x), ville


def lieu_complet(nom, adresse):
    nom = (nom or '').strip()
    adresse = (adresse or '').strip()
    if nom and adresse and _sa(nom) in _sa(adresse):
        return adresse
    return ', '.join(x for x in [nom, adresse] if x)


def depuis_jsonld(page, url=''):
    r = {}
    for o in _objets_ld(page):
        if not any(t.endswith('Event') or t in ('Festival', 'ExhibitionEvent') for t in _types(o)):
            continue
        h = _heure_iso(o.get('startDate'))
        if h:
            r['heure'] = h
            f = _heure_iso(o.get('endDate'))
            if f and str(o.get('endDate', ''))[:10] == str(o.get('startDate', ''))[:10]:
                r['fin'] = f
        loc = _premier(o.get('location'))
        if isinstance(loc, dict) and not any('Virtual' in t for t in _types(loc)):
            nom = _nom(loc)
            adr, _ = _adresse(loc.get('address'))
            l = lieu_complet(nom, adr)
            if l:
                r['lieu'] = l
            geo = loc.get('geo') or {}
            try:
                if geo.get('latitude') not in (None, ''):
                    r['lat'], r['lon'] = float(geo['latitude']), float(geo['longitude'])
            except (TypeError, ValueError):
                pass
        elif isinstance(loc, str) and loc.strip():
            r['lieu'] = loc.strip()
        libre = o.get('isAccessibleForFree')
        offres = o.get('offers')
        offres = offres if isinstance(offres, list) else [offres] if offres else []
        prix = []
        for of in offres:
            if not isinstance(of, dict):
                continue
            if libre is None and of.get('isAccessibleForFree') is not None:
                libre = of.get('isAccessibleForFree')
            p = of.get('price', of.get('lowPrice'))
            if p not in (None, ''):
                try:
                    v = float(str(p).replace(',', '.'))
                    if v > 0:
                        prix.append(v)
                except ValueError:
                    pp = prix_propre(str(p))
                    if pp:
                        r.setdefault('prix', pp)
            u = str(of.get('url') or '')
            if u.startswith('http') and u.split('#')[0].rstrip('/') != url.split('#')[0].rstrip('/'):
                r['reservation_lien'] = u
        if libre in (True, 'true', 'True', 'https://schema.org/True', 'http://schema.org/True'):
            r['gratuit'] = True
        elif prix:
            mini, maxi = min(prix), max(prix)
            r['prix'] = f'{mini:g} €' if mini == maxi else f'De {mini:g} à {maxi:g} €'
            r['prix'] = r['prix'].replace('.', ',')
            r['gratuit'] = False
        d = o.get('description')
        if isinstance(d, str) and d.strip():
            r['description'] = re.sub(r'\s+', ' ', texte(d)).strip()
        org = _nom(o.get('organizer'))
        if org:
            r['organisateur'] = org
        if r:
            return r
    return r


# ---------------------------------------------------------------- 2. microdonnées
def _itemprop(page, nom):
    m = re.search(rf'<[^>]*itemprop=["\']{nom}["\'][^>]*?(?:content=["\']([^"\']*)["\'])?[^>]*>([^<]*)', page, re.I)
    if not m:
        return ''
    return html.unescape((m.group(1) or m.group(2) or '').strip())


def depuis_microdonnees(page):
    r = {}
    if not re.search(r'itemtype=["\']https?://schema\.org/\w*Event', page, re.I):
        return r
    h = _heure_iso(_itemprop(page, 'startDate'))
    if h:
        r['heure'] = h
    rue = _itemprop(page, 'streetAddress')
    ville = _itemprop(page, 'addressLocality')
    cp = _itemprop(page, 'postalCode')
    adr = ', '.join(x for x in [rue, ' '.join(x for x in [cp, ville] if x)] if x)
    if adr:
        r['lieu'] = adr
    p = _itemprop(page, 'price')
    if p:
        try:
            v = float(p.replace(',', '.'))
            if v > 0:
                r['prix'], r['gratuit'] = f'{v:g} €'.replace('.', ','), False
        except ValueError:
            pass
    if _itemprop(page, 'isAccessibleForFree').lower() in ('true', 'https://schema.org/true'):
        r['gratuit'] = True
    return r


# ---------------------------------------------------------------- 3. The Events Calendar (WordPress)
def _classe(page, cl):
    m = re.search(rf'<(\w+)[^>]*class="[^"]*\b{cl}\b[^"]*"[^>]*>(.*?)</\1>', page, re.S)
    return texte(m.group(2)) if m else ''


def depuis_tribe(page):
    r = {}
    if 'tribe-events' not in page:
        return r
    cout = _classe(page, 'tribe-events-event-cost') or _classe(page, 'tribe-events-cost')
    if cout:
        cout = re.sub(r'^\s*(co[uû]t|prix|tarifs?)\s*:?\s*', '', cout, flags=re.I)
        p = prix_propre(cout)
        g = gratuite_de(p)
        if g is True:
            r['gratuit'] = True
        elif p:
            r['prix'] = p
            if g is False:
                r['gratuit'] = False
    sched = _classe(page, 'tribe-event-time') or _classe(page, 'tribe-events-schedule')
    m = re.search(r'(\d{1,2})\s*[:h]\s*(\d{2})?', sched or '')
    if m and re.search(r'\d{1,2}\s*[:h]', sched):
        h = _hhmm(m.group(0))
        if h and h != '00:00':
            r['heure'] = h
    nom = _classe(page, 'tribe-venue')
    adr = ', '.join(x for x in [_classe(page, 'tribe-street-address'),
                                ' '.join(x for x in [_classe(page, 'tribe-postal-code'), _classe(page, 'tribe-locality')] if x)] if x)
    l = lieu_complet(nom, adr)
    if l:
        r['lieu'] = l
    desc = _classe(page, 'tribe-events-single-event-description')
    if desc:
        r['description'] = re.sub(r'\s+', ' ', desc).strip()
    org = _classe(page, 'tribe-organizer')
    if org:
        r['organisateur'] = org.split('\n')[0].strip()
    return r


# ---------------------------------------------------------------- 4. texte de la page, par règles
def corps_principal(page):
    """Le contenu principal : <main>, sinon <article>, sinon <body> ; en-tête, pied, navigation et colonnes retirés."""
    for bal in ('main', 'article'):
        m = re.search(rf'<{bal}\b[^>]*>(.*)</{bal}>', page, re.S | re.I)
        if m:
            page = m.group(1)
            break
    else:
        m = re.search(r'<body\b[^>]*>(.*)</body>', page, re.S | re.I)
        page = m.group(1) if m else page
    page = re.sub(r'(?is)<(nav|header|footer|aside|form)\b[^>]*>.*?</\1>', ' ', page)
    # Blocs « autres événements », « à voir aussi », partage et cookies : ils parlent d'autre chose.
    page = re.sub(r'(?is)<(section|div|ul)\b[^>]*(class|id)="[^"]*(related|similar|autres|suggest|share|partage|cookie|newsletter|'
                  r'breadcrumb|fil-ariane|menu|sidebar)[^"]*"[^>]*>.*?</\1>', ' ', page)
    return page


ETIQ_PRIX = re.compile(r"^(tarifs?|prix|entree|participation|cout|billet(s|terie)?|plein tarif|tarif unique)\b\s*:?\s*(.*)$")
ETIQ_HORAIRE = re.compile(r"^(horaires?|heure|debut|ouverture des portes|a partir de|des)\b\s*:?\s*")


def depuis_texte(page, url=''):
    r = {}
    corps = corps_principal(page)
    lignes = texte(corps).split('\n')
    sa = [_sa(l) for l in lignes]
    # Lieu : bloc « Coordonnées » / « Adresse » / « Lieu » suivi du nom, de la rue, du code postal et de la commune
    # (gabarit Tourinsoft des offices, 09/12/2026). Arrêt au téléphone, au mail ou à la quatrième ligne.
    for i, l in enumerate(sa):
        if l in ('coordonnees', 'adresse', 'lieu', 'ou ?', 'ou', "lieu de l'evenement", 'adresse du lieu'):
            morceaux = []
            for x in lignes[i + 1:i + 6]:
                x = x.strip()
                if (not x or RX_TEL.search(x) or '@' in x or len(x) > 90 or re.match(r'(?i)afficher|langues|t[ée]l', x)
                        or re.fullmatch(r"(date|dates|horaires?|tarifs?|prix|presentation|description|acces|contact)s?\s*:?", _sa(x))):
                    break
                morceaux.append(x)
            # « 83250 » puis « La Londe-les-Maures » sur deux lignes : recollés.
            joints = []
            for x in morceaux:
                if joints and re.fullmatch(r'\d{5}', joints[-1]):
                    joints[-1] += ' ' + x
                else:
                    joints.append(x)
            adresse = any(re.search(r"\b\d{5}\b|\b\d+(?: ?bis| ?ter)?,? (?:rue|avenue|av\.|bd|boulevard|place|chemin|route|allee|quai|cours|impasse|square)\b", _sa(x)) for x in joints)
            if joints and adresse and len(joints) >= 2:
                r['lieu'] = ', '.join(joints)
                break
    # Prix : une ligne courte qui commence par une étiquette de prix, ou qui ne contient que « Gratuit » / « Entrée libre ».
    for i, l in enumerate(sa):
        if len(l) > 160:
            continue
        m = ETIQ_PRIX.match(l)
        val = ''
        if m:
            val = lignes[i][len(lignes[i]) - len(m.group(3)):].strip() if m.group(3) else (lignes[i + 1].strip() if i + 1 < len(lignes) and len(lignes[i + 1]) < 120 else '')
        elif re.fullmatch(r"(entree |acces )?(libre et )?(gratuit(e)?|libre)( et (libre|gratuit(e)?))?( pour tous)?\.?", l):
            val = lignes[i]
        if not val:
            continue
        p = prix_propre(val)
        g = gratuite_de(p)
        if g is None:
            g = gratuite_de(lignes[i])
        if g is True:
            r['gratuit'] = True
            break
        if g is False and p:
            r['prix'], r['gratuit'] = p, False
            break
    # Heure : ligne courte avec une étiquette d'horaire ou « à 20h30 » ; on écarte les lignes à plusieurs heures
    # contradictoires (« 10h, 14h et 16h ») : l'heure de début n'y est pas unique.
    for i, l in enumerate(sa):
        if len(l) > 120:
            continue
        hs = re.findall(r'(?<![\d/])(\d{1,2})\s*h\s*(\d{2})?(?![\d])', l)
        if not hs:
            continue
        # Étiquette seule sur la ligne précédente (« HORAIRES » puis « 20h »).
        avant = sa[i - 1].strip(' :') if i else ''
        etiq = (ETIQ_HORAIRE.match(l) or re.fullmatch(r"horaires?|heure", avant) or re.search(r"\ba (\d{1,2})\s*h", l) or re.search(r"\bde (\d{1,2})\s*h\s*\d{0,2} a (\d{1,2})\s*h", l))
        if not etiq:
            continue
        uniques = {f'{int(a):02d}:{int(b or 0):02d}' for a, b in hs}
        de_a = re.search(r"\bde (\d{1,2})\s*h\s*(\d{2})? a (\d{1,2})\s*h\s*(\d{2})?", l)
        if de_a and len(uniques) == 2:
            r['heure'] = f'{int(de_a.group(1)):02d}:{int(de_a.group(2) or 0):02d}'
            r['fin'] = f'{int(de_a.group(3)):02d}:{int(de_a.group(4) or 0):02d}'
            break
        if len(uniques) == 1:
            h = uniques.pop()
            if h != '00:00' and int(h[:2]) < 24:
                r['heure'] = h
                break
        break
    # Réservation : ce que dit le texte principal, puis un lien « réserver », « billetterie » ou « inscription ».
    tout = '\n'.join(l for l in lignes if len(l) < 400)
    etat = reservation_de(tout)
    if etat:
        r['reservation'] = etat
    for m in re.finditer(r'<a\b[^>]*href="(https?://[^"]+)"[^>]*>(.*?)</a>', corps, re.S | re.I):
        if re.search(r"reserv|billet|ticket|inscri", _sa(texte(m.group(2)))) and len(texte(m.group(2))) < 60:
            u = html.unescape(m.group(1))
            if u.split('#')[0].rstrip('/') != url.split('#')[0].rstrip('/'):
                r['reservation_lien'] = u
                break
    for l, s in zip(lignes, sa):
        if re.search(r"reserv|inscri|billet", s) and len(l) < 200:
            t = tel_de(l)
            if t:
                r['reservation_tel'] = t
                break
    return r


def extraire(page, url=''):
    """Faits pratiques d'une fiche, dans l'ordre JSON-LD, microdonnées, The Events Calendar, texte."""
    r = {}
    for etape in (lambda: depuis_jsonld(page, url), lambda: depuis_microdonnees(page), lambda: depuis_tribe(page),
                  lambda: depuis_texte(page, url)):
        try:
            x = etape()
        except Exception:
            x = {}
        for k, v in x.items():
            if v not in (None, '') and r.get(k) in (None, ''):
                r[k] = v
    # Réservation lue dans le descriptif structuré si la page n'en disait rien ailleurs.
    if not r.get('reservation') and r.get('description'):
        e = reservation_de(r['description'])
        if e:
            r['reservation'] = e
    if r.get('reservation_lien') and not r.get('reservation'):
        r['reservation'] = ''
    if r.get('description'):
        r['description'] = r['description'][:2000]
    return {k: r[k] for k in CHAMPS if k in r}


# ---------------------------------------------------------------- application à une sortie
def appliquer(e, faits, sans_texte=False):
    """Complète la sortie e avec les faits d'une fiche : seuls les champs vides sont remplis (la liste ou l'API de la
    source passent devant). sans_texte : source sous licence fermée ou qui refuse les robots d'IA, aucun descriptif."""
    if not faits:
        return e
    for k in ('heure', 'fin'):
        if faits.get(k) and not e.get(k):
            e[k] = faits[k]
    if faits.get('lieu') and len(faits['lieu']) > len(e.get('lieu') or ''):
        e['lieu'] = faits['lieu']
    if faits.get('lat') is not None and e.get('lat') is None:
        e['lat'], e['lon'] = faits['lat'], faits['lon']
    if faits.get('prix') and not e.get('prix'):
        e['prix'] = faits['prix']
    if e.get('gratuit') is None and faits.get('gratuit') is not None:
        e['gratuit'] = faits['gratuit']
    if faits.get('reservation') and not e.get('reservation'):
        e['reservation'] = faits['reservation']
    for k in ('reservation_lien', 'reservation_tel'):
        if faits.get(k) and not e.get(k):
            e[k] = faits[k]
    if not sans_texte and faits.get('description') and not e.get('resume'):
        e['resume'] = couper(faits['description'])
    return e


# ---------------------------------------------------------------- cache et ordonnancement poli
class Fiches:
    def __init__(self, web, fichier=None, aujourdhui=None):
        self.web, self.fichier = web, fichier
        self.auj = aujourdhui or dt.date.today()
        self.cache = {}
        if fichier and os.path.exists(fichier):
            try:
                self.cache = json.load(open(fichier, encoding='utf-8'))
            except Exception:
                self.cache = {}
        self.taches = []  # (url, maj_source, rappel)
        self.stats = {'cache': 0, 'lues': 0, 'inchangees': 0, 'echecs': 0, 'restantes': 0}

    def sauver(self):
        if not self.fichier:
            return
        os.makedirs(os.path.dirname(os.path.abspath(self.fichier)), exist_ok=True)
        tmp = self.fichier + '.tmp'
        json.dump(self.cache, open(tmp, 'w', encoding='utf-8'), ensure_ascii=False)
        os.replace(tmp, self.fichier)

    def faits(self, url):
        c = self.cache.get(url)
        return (c or {}).get('faits')

    def frais(self, url, maj_source=None):
        c = self.cache.get(url)
        if not c or not c.get('lu') or c.get('v') != EXTRACTEUR:
            return False
        lu = dt.date.fromisoformat(c['lu'][:10])
        if maj_source and str(maj_source)[:10] > c['lu'][:10]:
            return False
        return (self.auj - lu).days < FRAICHEUR_JOURS

    def demander(self, url, rappel, maj_source=None):
        """Inscrit une fiche à lire ; rappel(faits) est appelé avec les faits (du cache ou de la lecture)."""
        if not url or not url.startswith('http'):
            return
        self.taches.append((url, maj_source, rappel))

    def lire_tout(self, echeance):
        """Sert d'abord le cache frais, puis lit les autres fiches site par site jusqu'à l'échéance (time.time())."""
        files = {}
        for url, maj, rappel in self.taches:
            if self.frais(url, maj):
                self.stats['cache'] += 1
                rappel(self.faits(url))
                continue
            o = self.web._origine(url)
            files.setdefault(o, []).append((url, rappel))
        # Jamais lues d'abord, puis les plus anciennes ; une même adresse n'est lue qu'une fois.
        for o in files:
            files[o].sort(key=lambda x: (self.cache.get(x[0], {}).get('lu') or '0000'))
        prochaine = {o: 0.0 for o in files}
        lues_ici = {}
        while any(files.values()):
            if time.time() >= echeance:
                break
            o = min((o for o in files if files[o]), key=lambda o: max(prochaine[o], self.web.dernier.get(o, 0) + self._delai(o)))
            attente = max(prochaine[o], self.web.dernier.get(o, 0) + self._delai(o)) - time.time()
            if attente > 0:
                if time.time() + attente >= echeance:
                    break
                time.sleep(attente)
            url, rappel = files[o].pop(0)
            if url in lues_ici:
                rappel(lues_ici[url])
                continue
            if o in self.web.arretes:
                files[o] = []
                continue
            f = self._lire(url)
            lues_ici[url] = f
            rappel(f)
            prochaine[o] = time.time() + self._delai(o)
        reste = sum(len(v) for v in files.values())
        self.stats['restantes'] = reste
        # Une fiche non relue faute de temps garde ses faits d'avant (même périmés de plus de 7 jours).
        for v in files.values():
            for url, rappel in v:
                if self.faits(url):
                    rappel(self.faits(url))
        return self.stats

    def _delai(self, o):
        try:
            r = self.web.robots.get(o)
            return max(1.0, (r.delai or 0) if r else 1.0)
        except Exception:
            return 1.0

    def _lire(self, url):
        c = self.cache.get(url) or {}
        h = {}
        if c.get('v') == EXTRACTEUR and c.get('etag'):
            h['If-None-Match'] = c['etag']
        if c.get('v') == EXTRACTEUR and c.get('lm'):
            h['If-Modified-Since'] = c['lm']
        rep = self.web.get_detail(url, h)
        maintenant = dt.datetime.now().isoformat(timespec='seconds')
        if rep is None:
            self.stats['echecs'] += 1
            return c.get('faits')
        statut, corps, etag, lm = rep
        if statut == 304 and c.get('faits') is not None:
            self.stats['inchangees'] += 1
            c['lu'] = maintenant
            self.cache[url] = c
            return c['faits']
        if not corps:
            self.stats['echecs'] += 1
            return c.get('faits')
        faits = extraire(corps, url)
        self.stats['lues'] += 1
        self.cache[url] = {'lu': maintenant, 'etag': etag, 'lm': lm, 'faits': faits, 'v': EXTRACTEUR}
        return faits

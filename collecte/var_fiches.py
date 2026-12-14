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
import hashlib
import html
import json
import os
import re
import time
import unicodedata

FRAICHEUR_JOURS = 7
# Version des règles d'extraction : la monter quand extraire() change. Une fiche lue avec une version plus ancienne est
# relue (sans GET conditionnel, un 304 rendrait les faits périmés), après les fiches jamais lues.
EXTRACTEUR = 3  # 10/12/2026 : heure écrite en texte, nom de la salle, prix nettoyé, descriptif du corps de la page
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


MOIS_LONGS = r"(?:janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[ée]cembre)"
_NB = r"\d+(?:[.,]\d{1,2})?"


def prix_propre(p):
    """Texte de prix nettoyé (une ligne), ou '' si la source dit ne rien savoir (10/12/2026 : jamais de dates dans le
    prix, « 12€ » écrit « 12 € », fourchette « 12 à 16 € », étiquette gardée : « Plein tarif 16 €, réduit 12 € »)."""
    p = re.sub(r'\s+', ' ', html.unescape(p or '')).strip()
    if not p or RX_NON_COMMUNIQUE.search(_sa(p)):
        return ''
    # Dates et périodes de validité (« Du 12/12/2026 au 12/12/2026 », « le 3 janvier 2027 ») : pas un prix.
    p = re.sub(r'(?i)[,;]?\s*\b(?:du|le|au|jusqu.au|valable)?\s*\d{1,2}/\d{1,2}(?:/\d{2,4})?(?:\s*(?:au|-|–)\s*\d{1,2}/\d{1,2}(?:/\d{2,4})?)?', '', p)
    p = re.sub(rf'(?i)[,;]?\s*\b(?:du|le|au)\s+\d{{1,2}}(?:er)?\s+{MOIS_LONGS}(?:\s+\d{{4}})?(?:\s+(?:au|-)\s+\d{{1,2}}(?:er)?\s+{MOIS_LONGS}(?:\s+\d{{4}})?)?', '', p)
    p = re.sub(r'(?i)^\s*(?:tarifs?|prix|co[uû]t)\s*:\s*', '', p)
    # Euros : « 12€ », « 12 euros », « 12.50 € » -> « 12 € », « 12,50 € ».
    p = re.sub(rf'(?i)({_NB})\s*(?:€|eur\b|euros?\b)', lambda m: m.group(1).replace('.', ',') + ' €', p)
    # Fourchettes : « de 12 € à 16 € », « 12 € - 16 € », « De 12 à 16 € » -> « 12 à 16 € ».
    p = re.sub(rf'(?i)\b(?:de\s+)?({_NB})(?: €)?\s*(?:à|a|-|–)\s*({_NB}) €', r'\1 à \2 €', p)
    # « Plein tarif - 16 € » -> « Plein tarif 16 € » ; tirets, virgules et points en trop aux bords.
    p = re.sub(r'\s+[-–:]\s+(?=\d)', ' ', p)
    p = re.sub(r'\s*,\s*(?:,\s*)+', ', ', p)
    p = re.sub(r'\s+', ' ', p).strip(' ,;:.-–').strip()
    if not p:
        return ''
    if not re.search(r'\d|gratuit|libre|payant|participation|chapeau|prix libre|offert', _sa(p)):
        return ''
    # Conditions sans montant après un prix (« Enfant 10 €, Moins de 18 ans, PMR ») : entre parenthèses derrière lui.
    # Virgules hors parenthèses seulement : la règle s'applique deux fois sans rien changer la seconde.
    morceaux, prof, cour = [], 0, ''
    for k, ch in enumerate(p):
        prof += (ch == '(') - (ch == ')')
        if ch == ',' and prof == 0 and p[k + 1:k + 2] == ' ':  # « 18,50 € » reste un nombre
            morceaux.append(cour.strip())
            cour = ''
        else:
            cour += ch
    morceaux = [x for x in morceaux + [cour.strip()] if x]
    if len(morceaux) > 1:
        sortie = []
        for x in morceaux:
            if sortie and not re.search(r'€|gratuit|libre|offert', _sa(x)) and len(x) < 40:
                base, conds = sortie[-1]
                sortie[-1] = (base, conds + [x if re.match(r'[A-ZÀ-Ý]{2,}\b', x) else x[0].lower() + x[1:]])
            else:
                sortie.append((x, []))
        p = ', '.join(b + (f" ({', '.join(c)})" if c else '') for b, c in sortie)
    if len(p) > 160:
        p = p[:160].rsplit(' ', 1)[0].rstrip(',;:') + '…'
    return p


# ---------------------------------------------------------------- phrases : présentation d'abord, administratif ensuite
# Une phrase « administrative » dit qui organise, avec qui, comment réserver ou payer : elle ne dit pas ce qu'est la sortie.
RX_ADMIN = re.compile(
    r"^(?:\W*)(?:propose|organise|presente|co-?organise|co-?produit|realise|soutenu|finance|produit par|en partenariat|en collaboration|"
    r"avec le (?:soutien|concours|partenariat)|dans le cadre|a l.initiative|en lien avec|une proposition|un evenement (?:propose|organise)|"
    r"manifestation organisee|evenement organise|informations?\b|infos?\b|renseignements?|reservations?|billetterie|inscriptions?|"
    r"tarifs?\b|prix\b|entree\b|acces\b|parking|contact|plus d.infos?|places? limitees|ouvert a tous|tout public|gratuit|duree|"
    r"rendez-vous\b|rdv\b|horaires?\b|ouverture\b|attention\b|a noter|nb\b|n\.b|pass\b|port du masque|sous reserve|annulation|"
    r"retrouvez|suivez|pour plus|pour tout renseignement|pour reserver|organisation\b|organisateur)")
def administrative(s):
    return bool(RX_ADMIN.search(_sa(s).strip()))


def sans_emoji(t):
    """Le texte sans emoji ni pictogramme (11/12/2026 : « … pour les fêtes ? 🎁 » donnait « ? � » à l'écran et passait
    pour une phrase qui ne finit pas par un point d'interrogation). Retire symboles graphiques, sélecteurs de variante,
    liants d'emoji, caractères privés et le caractère de remplacement."""
    t = ''.join(c for c in (t or '') if unicodedata.category(c) not in ('So', 'Cs', 'Co')
                and c not in '\ufe0e\ufe0f\u200d\ufffd\u20e3' and not 0x1F3FB <= ord(c) <= 0x1F3FF)
    return re.sub(r'[ \t]{2,}', ' ', t)


def phrases_de(t):
    """Phrases d'un texte (fin de phrase ou de ligne)."""
    t = sans_emoji(html.unescape(t or '')).replace('\r', '')
    morceaux = []
    for ligne in t.split('\n'):
        ligne = re.sub(r'\s+', ' ', ligne).strip()
        if not ligne:
            continue
        # Coupe après . ! ? … suivis d'une majuscule, d'un chiffre ou d'un guillemet (pas après une initiale « J. »).
        debut = 0
        for m in re.finditer(r'[.!?…]+(?=\s+[«"A-ZÀ-Ý0-9])', ligne):
            if m.group(0) == '.' and re.search(r'(?:^|\s)(?:[A-ZÀ-Ý]|M|Mme|Dr|St|Ste|av|bd|n°|env|ex|cf)$', ligne[:m.start()]):
                continue
            morceaux.append(ligne[debut:m.end()].strip())
            debut = m.end()
        if ligne[debut:].strip():
            morceaux.append(ligne[debut:].strip())
    return [m for m in morceaux if m]


def presentation_d_abord(t):
    """Le texte avec ses phrases administratives (« Proposé par… », « Réservation au… ») renvoyées après les phrases qui
    disent ce qu'est la sortie (10/12/2026, retour de Nathan : « Proposé par la ville d'Hyères en partenariat avec Tandem »
    tenait lieu de descriptif à un concert). L'ordre des autres phrases est gardé."""
    ph = phrases_de(t)
    if not ph:
        return ''
    fond = [p for p in ph if not administrative(p)]
    admin = [p for p in ph if administrative(p)]
    if not fond or not admin:
        return ' '.join(ph)
    return ' '.join(fond + admin)


JOURS_SA = r"(?:lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)"
MOIS_SA = r"(?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre)"
_VIDES = set("""a au aux de du des le la les l un une et ou en a partir dans sur pour par avec sans ce cette ces son sa ses
leur leurs nos vos notre votre est sont sera seront h heure heures soir matin apres midi jusqu au debut fin ouverture portes
du le les tous toutes chaque partir""".split())


def residu(s):
    """Mots porteurs d'une phrase, une fois retirés jours, mois, nombres, heures et petits mots."""
    mots = re.findall(r"[a-z]+", re.sub(rf"\b{JOURS_SA}s?\b|\b{MOIS_SA}\b|\d+", ' ', _sa(s)))
    return [m for m in mots if len(m) > 2 and m not in _VIDES]


def informative(s, titre=''):
    """Une phrase qui dit ce qu'est la sortie : assez longue, pas une question ni une exclamation d'accroche, pas une
    ligne de dates ou de prix, pas le titre recopié, pas de lien ni de téléphone."""
    s = s.strip()
    if len(s) < 30 or len(s.split()) < 6:
        return False
    if s.endswith('?') or (s.endswith('!') and len(s) < 70):
        return False
    lettres = [c for c in s if c.isalpha()]
    if lettres and sum(c.isupper() for c in lettres) > 0.6 * len(lettres):
        return False
    if re.search(r'https?://|www\.|@|\b\d{2}[ .]?\d{2}[ .]?\d{2}[ .]?\d{2}[ .]?\d{2}\b', s):
        return False
    # Une heure ou une durée (« de 9h à 18h », « 1h30 ») : ligne de programme ou d'horaires, déjà affichés à côté.
    if re.search(r'(?<![\w/])\d{1,2}\s*h\s*\d{0,2}\b|\b\d{1,2}:\d{2}\b', _sa(s)):
        return False
    # Puce de liste (« ● Bourse aux jouets… ») ou phrase qui renvoie à la précédente (« Celle d'une ville… ») : pas seule.
    if re.match(r'[●•▪◦■\-–—*>]', s) or re.match(r"(celle|celui|ceux|celles|elle|elles|il|ils|cela|ceci|ce dernier|cette derniere|lui|eux)\b", _sa(s)):
        return False
    r = residu(s)
    if len(r) < 4:
        return False
    if titre:
        rt = set(residu(titre))
        if rt and len([m for m in r if m not in rt]) < 3:
            return False
    return True


PHRASE_MAX = 160


def couper_phrase(s, maxi=PHRASE_MAX):
    """Une phrase de `maxi` signes au plus : entière si elle tient, sinon coupée à la fin d'une proposition (virgule,
    point-virgule, deux-points, tiret, parenthèse), jamais au milieu d'une proposition ni avec un guillemet ouvert. ''
    si aucune coupe propre ne laisse au moins 50 signes."""
    s = re.sub(r'\s+', ' ', s).strip()
    if len(s) <= maxi:
        return s
    coupes = [m.start() for m in re.finditer(r'\s*(?:,|;|:|\s[-–—]\s|\s\()', s) if 50 <= m.start() <= maxi - 1]
    for c in reversed(coupes):
        bout = s[:c].rstrip(' ,;:-–—(')
        if bout.count('«') != bout.count('»') or bout.count('(') != bout.count(')') or bout.count('"') % 2:
            continue
        if re.search(r"\b(?:de|du|des|le|la|les|l'|d'|un|une|et|ou|en|au|aux|avec|pour|par|sur|dans|à|a)$", bout, re.I):
            continue
        return bout + '…'
    return ''


def phrase_source(texte_source, titre=''):
    """La première phrase vraiment informative du texte de l'organisateur (règles du 10/12/2026, choix de Nathan) :
    elle dit ce qu'est la sortie (genre, artistes, contenu), 160 signes au plus, coupée proprement ; jamais une phrase
    administrative seule. '' si le texte n'en a pas (un modèle peut alors en rédiger une, collecte/var-phrases.ts)."""
    ph = phrases_de(texte_source)
    # Un texte déjà coupé (« … » final, resume de 300 signes) : sa dernière phrase est incomplète, jamais reprise.
    if ph and (texte_source or '').rstrip().endswith('…'):
        ph = ph[:-1]
    for p in ph:
        if administrative(p) or not informative(p, titre):
            continue
        c = couper_phrase(p)
        # Une phrase qui annonce une liste (« … produits frais et authentiques : ») finit sur un point (11/12/2026).
        c = re.sub(r'\s*[:;,–—-]+$', '.', c) if c else c
        if c and informative(c, titre):
            return re.sub(r'([.!?])…$', r'\1', c)
    return ''


def couper(t, maxi=300):
    """Descriptif nettoyé, coupé à la fin d'une phrase avant `maxi` signes si possible, sinon à un mot, avec « … ».
    Les phrases administratives passent après celles qui disent ce qu'est la sortie (presentation_d_abord)."""
    t = presentation_d_abord(re.sub(r'[ \t]+', ' ', html.unescape(t or '')))
    t = re.sub(r'\s+', ' ', t).strip()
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
            # 23:59 n'est pas une heure de fin mais « jusqu'au bout de la journée » (Apidae, relevé le 14/12/2026 sur
            # Destinations Vins de Provence) : la fiche aurait affiché « jusqu'à 23 h 59 ».
            if f and f != '23:59' and str(o.get('endDate', ''))[:10] == str(o.get('startDate', ''))[:10]:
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
            r['prix'] = f'{mini:g} €' if mini == maxi else f'{mini:g} à {maxi:g} €'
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
# Titres de blocs qui ouvrent une autre partie de la page (autres sorties, lieux voisins) : rien n'est lu au-delà.
RX_SUITE = re.compile(r'>\s*(?:À|A) découvrir(?: aussi)?\s*<|>\s*Offres? spéciales?\s*<|>\s*Vous êtes actuellement|>\s*Vous aimerez aussi|>\s*Autres? (?:événements|évènements|sorties|dates)'
                      r'|>\s*(?:À|A) proximité\s*<|>\s*Dans le même lieu|>\s*(?:À|A) voir aussi|>\s*Sur le même thème|>\s*(?:Événements|Évènements) similaires'
                      r'|>\s*Ces (?:événements|évènements) pourraient', re.I)


def corps_principal(page):
    """Le contenu principal : <main>, sinon <article>, sinon <body> ; en-tête, pied, navigation et colonnes retirés,
    et rien après un bloc « À découvrir » ou « Autres événements » (10/12/2026)."""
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
    m = RX_SUITE.search(page)
    if m:
        page = page[:m.start() + 1]
    return page


ETIQ_PRIX = re.compile(r"^(tarifs?|prix|entree|participation|cout|billet(s|terie)?|plein tarif|tarif (unique|reduit|normal|plein|adulte|enfant)s?)\b\s*:?\s*(.*)$")
# Étiquette de catégorie de tarif gardée dans le prix (« Plein tarif 16 €, réduit 12 € ») : elle dit à qui s'applique le prix.
ETIQ_CATEGORIE = re.compile(r"^(plein tarif|tarif (unique|reduit|normal|plein|adulte|enfant)s?|adultes?|enfants?|reduit|etudiants?|"
                            r"moins de \d+ ans|-\s?\d+ ans|groupes?|abonnes?|adherents?|seniors?|jeunes?|demandeurs? d.emploi|famille)\b")
ETIQ_HORAIRE = re.compile(r"^(horaires?|heures?|debut|ouverture des portes|a partir de|des|rendez-vous|rdv|depart|accueil)\b\s*:?\s*")

# Heures écrites en texte (10/12/2026) : « 20h30 », « 20 h 30 », « 9 h », « 15h », « 20:30 », « 10 heures ».
RX_HEURE = re.compile(r"(?<![\d/:.,])(\d{1,2})\s*(?:h|heures?)\s*(\d{2})?(?![\d])|(?<![\d/:.,])(\d{1,2}):(\d{2})(?![\d:])")
# Une durée n'est pas une heure : « durée 1h30 », « pendant 2 h », « environ 1h », « 1h30 de spectacle », « (1h15) ».
RX_AVANT_DUREE = re.compile(r"(duree\s*:?|dure|durera|pendant|environ|durant|toutes les|plus de|moins de|maxi?mum|minimum|en|\(|~|\+|chaque)\s*$")
RX_APRES_DUREE = re.compile(r"^\s*(d(e|')\s*[a-z]|environ|max|/|par (jour|semaine|personne)|non[- ]?stop|\)|en moyenne|aller|a pied|"
                            r"de trajet|chrono|sur 24|minutes?\b|mn\b)")
# Ce qui introduit une heure de début : « à 20h30 », « dès 19h », « à partir de 20h30 », « début 20h », « de 14h à 18h ».
RX_AVANT_DEBUT = re.compile(r"(\ba|\bdes|a partir de|debut( du (concert|spectacle|film))?( a)?|rendez-vous( a)?|rdv( a)?|depart( a)?|"
                            r"ouverture( des portes)?( a)?|accueil( a)?|horaires?\s*:?|heure\s*:?|\bde|[,|\-–•])\s*$")
RX_DATE_LIGNE = re.compile(rf"\b{JOURS_SA}\b|\b\d{{1,2}}(er)?\s+{MOIS_SA}\b|\b\d{{1,2}}/\d{{1,2}}(/\d{{2,4}})?\b")


def _heures_ligne(l, avant_ligne=''):
    """Heures de début (et de fin) lues dans une ligne déjà sans accents : liste de (début, fin ou '', priorité)."""
    res = []
    trouves = list(RX_HEURE.finditer(l))
    pris_fin = set()
    for k, m in enumerate(trouves):
        if k in pris_fin:
            continue
        h, mi = (m.group(1), m.group(2)) if m.group(1) else (m.group(3), m.group(4))
        h, mi = int(h), int(mi or 0)
        if not (6 <= h <= 23 and 0 <= mi < 60):
            continue
        avant, apres = l[:m.start()], l[m.end():]
        if RX_AVANT_DUREE.search(avant) or RX_APRES_DUREE.search(apres):
            continue
        intro = RX_AVANT_DEBUT.search(avant)
        etiquette = ETIQ_HORAIRE.match(l) or re.fullmatch(r"horaires?|heures?|horaire de debut", avant_ligne.strip(' :'))
        if not (intro or etiquette or (RX_DATE_LIGNE.search(l) and len(l) < 120)):
            continue
        fin = ''
        # « de 14h à 18h », « 14h-18h », « 14h à 18h » : l'heure suivante est la fin.
        m2 = re.match(r"\s*(?:a|-|–|jusqu'?a)\s*", apres)
        if m2 and k + 1 < len(trouves) and trouves[k + 1].start() == m.end() + m2.end():
            n = trouves[k + 1]
            hf, mf = (n.group(1), n.group(2)) if n.group(1) else (n.group(3), n.group(4))
            if 0 <= int(hf) <= 24 and int(mf or 0) < 60:
                fin = f'{int(hf) % 24:02d}:{int(mf or 0):02d}'
                pris_fin.add(k + 1)
        # Priorité : une heure sur la ligne de la date (« Samedi 12 décembre à partir de 20h30 ») passe devant le reste du
        # texte (« Rendez-vous à 20h pour l'apéritif, passage à table à 20h30 ») ; « début » passe devant « ouverture des portes ».
        date_ligne = bool(RX_DATE_LIGNE.search(l)) and len(l) < 300
        prio = (2 if date_ligne else 0) + (1 if re.search(r"debut|concert a|spectacle a|seance a", avant[-30:]) else 0) \
            - (1 if re.search(r"portes", avant[-30:]) else 0)
        res.append((f'{h:02d}:{mi:02d}', fin, prio, date_ligne))
    return res


# Lignes qui parlent d'autre chose que de la sortie : stationnement, navettes, bureaux, billetterie (10/12/2026, « de 9h
# à 20h : parkings Liberté » sur la page d'un spectacle de 18 h).
RX_HORS_SORTIE = re.compile(r"parking|stationnement|navette|circulation|bureau|billetterie|permanence|secretariat|mairie|"
                            r"office de tourisme|accueil du public|horaires d.ouverture|au plus tard|date limite|inscriptions? (se|avant|jusqu)")


def heure_du_texte(lignes):
    """Heure de début (et de fin) d'une sortie dans le texte de sa page, ou ('', '') au moindre doute : plusieurs heures
    de début différentes (séances à 10 h, 14 h et 16 h ; un jour à 20 h, l'autre à 15 h) ne donnent rien, ni un programme
    de plus de trois horaires sans heure sur la ligne de la date. « Ouverture des portes à 19h30, début à 20h30 » donne
    20 h 30."""
    cands = []
    for i, l in enumerate(lignes):
        if len(l) > 600:
            continue
        s = _sa(l)
        if RX_HORS_SORTIE.search(s):
            continue
        cands += _heures_ligne(s, _sa(lignes[i - 1]) if i else '')
    if not cands:
        return '', ''
    tous = {c[0] for c in cands}
    meilleure = max(c[2] for c in cands)
    choisis = [c for c in cands if c[2] == meilleure]
    if len(tous) > 3 and not any(c[3] for c in choisis):
        return '', ''
    debuts = {c[0] for c in choisis}
    if len(debuts) != 1:
        return '', ''
    fins = {c[1] for c in choisis if c[1]}
    return debuts.pop(), (fins.pop() if len(fins) == 1 else '')


RX_LIEU_MOT = re.compile(r"\b(salle|theatre|espace|eglise|chapelle|musee|mediatheque|bibliotheque|centre|parc|port|plage|galerie|"
                         r"auditorium|cinema|maison|chateau|domaine|jardin|stade|gymnase|palais|villa|fort|abbaye|opera|zenith|scene|"
                         r"complexe|halle|office|mairie|hotel|conservatoire|cathedrale|bastide|cave|cloitre|collegiale|forum|pole|"
                         r"cite|site|ferme|moulin|tour|base|club|cafe|bar|restaurant|librairie|arena|dome|kiosque|esplanade|square|"
                         r"capitainerie|phare|ile|presqu|camping|golf|hippodrome|ecole|college|lycee|universite|campus|carre|atelier)\b")
RX_ADRESSE = re.compile(r"\b\d{5}\b|\b\d+(?: ?bis| ?ter)?,? (?:rue|avenue|av\.|bd|boulevard|place|chemin|route|allee|quai|cours|impasse|square|"
                        r"traverse|montee|esplanade|parvis|rond-point|lotissement|zac|za|zi)\b")


def nom_du_lieu(corps, lignes, sa, titre=''):
    """Nom de la salle quand la page le donne à côté de l'adresse (« Théâtre Denis » puis « 12 Cours de Strasbourg ») :
    balise dont la classe le nomme (address-name, venue, lieu-nom), sinon ligne courte, juste avant une ligne d'adresse,
    qui contient un mot de lieu (salle, théâtre, église, médiathèque...). '' sinon, et jamais le titre de la sortie
    (« Loto de la maison des familles » n'est pas une salle)."""
    t = re.sub(r'[^a-z0-9]+', '', _sa(titre))

    def pas_le_titre(n):
        k = re.sub(r'[^a-z0-9]+', '', _sa(n))
        return not t or (k not in t and t not in k)
    m = re.search(r'<(\w+)[^>]*class=["\'][^"\']*\b(address-name|venue-name|venue|lieu-nom|nom-lieu|location-name|place-name)\b[^"\']*["\'][^>]*>(.*?)</\1>', corps, re.S | re.I)
    if m:
        n = texte(m.group(3)).split('\n')[0].strip()
        if 2 < len(n) <= 80 and not RX_ADRESSE.search(_sa(n)) and pas_le_titre(n):
            return n
    for i in range(1, len(sa)):
        if RX_ADRESSE.search(sa[i]) and len(lignes[i]) < 120:
            n = lignes[i - 1].strip()
            if 3 < len(n) <= 70 and RX_LIEU_MOT.search(sa[i - 1]) and not RX_ADRESSE.search(sa[i - 1]) and not re.search(r'\d{2}[ .]?\d{2}[ .]?\d{2}', n) \
                    and not re.match(r"(adresse|lieu|coordonnees|contact|ou)\b", sa[i - 1]) and pas_le_titre(n):
                return n
    return ''


RX_HORS_TEXTE = re.compile(r"cookies?|donnees personnelles|newsletter|javascript|navigateur|mentions legales|tous droits|"
                           r"connectez-vous|identifiez-vous|ajouter a (mon|votre) (agenda|calendrier)|partager sur")


def description_du_corps(corps):
    """Le texte de présentation de la page : ses paragraphes (balises <p> et zones de description), dans l'ordre, sans les
    lignes de dates, de prix, d'adresse ou de contact. Les paragraphes administratifs (« Proposé par… ») passent après."""
    blocs = []
    for m in re.finditer(r'<p\b[^>]*>(.*?)</p>', corps, re.S | re.I):
        for l in texte(m.group(1)).split('\n'):
            blocs.append(l)
    # Zones de description sans <p> (texte coupé par des <br>) : classes qui la nomment.
    if not blocs:
        for m in re.finditer(r'<(div|section)\b[^>]*class="[^"]*\b(description|descriptif|desc|content|text|body|presentation)\b[^"]*"[^>]*>(.*?)</\1>', corps, re.S | re.I):
            blocs += texte(m.group(3)).split('\n')
    gardes, vus = [], set()
    for b in blocs:
        b = re.sub(r'\s+', ' ', b).strip()
        s = _sa(b)
        if len(b) < 40 or len(b.split()) < 7 or RX_HORS_TEXTE.search(s) or len(residu(b)) < 5:
            continue
        if ETIQ_PRIX.match(s) or (RX_TEL.search(b) or RX_ADRESSE.search(s)) and len(b) < 120:
            continue
        cle = s[:80]
        if cle in vus:
            continue
        vus.add(cle)
        gardes.append(b)
    fond = [b for b in gardes if not administrative(b)]
    admin = [b for b in gardes if administrative(b)]
    return '\n'.join(fond + admin)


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
                if (not x or RX_TEL.search(x) or '@' in x or len(x) > 90 or re.match(r'(?i)afficher|langues|t[ée]l|contacter|site web|e-?mail|courriel', x)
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
            adresse = any(RX_ADRESSE.search(_sa(x)) for x in joints)
            if joints and adresse and len(joints) >= 2:
                r['lieu'] = ', '.join(joints)
                break
    h1 = re.search(r'<h1\b[^>]*>(.*?)</h1>', page, re.S | re.I) or re.search(r'<title\b[^>]*>(.*?)</title>', page, re.S | re.I)
    nom = nom_du_lieu(corps, lignes, sa, texte(h1.group(1)) if h1 else '')
    if nom:
        r['lieu_nom'] = nom
    # Prix : une ligne courte qui commence par une étiquette de prix, ou qui ne contient que « Gratuit » / « Entrée libre ».
    # Les lignes de tarif qui suivent (« Plein tarif - 16€ », « Tarif réduit - 12€ ») sont jointes.
    for i, l in enumerate(sa):
        if len(l) > 160:
            continue
        m = ETIQ_PRIX.match(l)
        val, suite = '', []
        if m:
            if ETIQ_CATEGORIE.match(l):
                val = lignes[i].strip()
            else:
                val = lignes[i][len(lignes[i]) - len(m.group(4)):].strip() if m.group(4) else (lignes[i + 1].strip() if i + 1 < len(lignes) and len(lignes[i + 1]) < 120 else '')
                j0 = i + (0 if m.group(4) else 1)
                i = j0
            for x, xs in zip(lignes[i + 1:i + 6], sa[i + 1:i + 6]):
                if len(x) < 120 and (ETIQ_CATEGORIE.match(xs) or ETIQ_PRIX.match(xs)) and re.search(r'\d|gratuit', xs):
                    suite.append(x.strip())
                else:
                    break
            if suite and not val:
                val, suite = suite[0], suite[1:]
        elif re.fullmatch(r"(entree |acces )?(libre et )?(gratuit(e)?|libre)( et (libre|gratuit(e)?))?( pour tous)?\.?", l):
            val = lignes[i]
        if not val:
            continue
        p = ', '.join(x for x in (prix_propre(v) for v in [val] + suite) if x) if suite else prix_propre(val)
        p = re.sub(r'(?i),\s*(tarif|plein)', lambda x: ', ' + x.group(1).lower(), p) if p else p
        g = gratuite_de(p)
        if g is None:
            g = gratuite_de(lignes[i])
        if g is True:
            r['gratuit'] = True
            break
        if g is False and p:
            r['prix'], r['gratuit'] = p, False
            break
    # Heure : écrite en texte (« Samedi 12 décembre à partir de 20h30 »), une seule heure de début sur la page.
    h, f = heure_du_texte(lignes)
    if h:
        r['heure'] = h
        if f and f > h:
            r['fin'] = f
    # Descriptif : les paragraphes de présentation (corps de la fiche).
    d = description_du_corps(corps)
    if d:
        r['description_corps'] = d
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
    """Faits pratiques d'une fiche, dans l'ordre JSON-LD, microdonnées, The Events Calendar, texte.
    10/12/2026 : le nom de la salle lu dans le texte complète une adresse structurée sans nom ; le descriptif est le texte
    de présentation de la page, la phrase d'accroche structurée (souvent « Proposé par… ») passant après."""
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
    nom = r.pop('lieu_nom', '')
    debut_rue = re.match(r"\s*(\d|(rue|avenue|av\.|bd|boulevard|place|chemin|route|allee|quai|cours|impasse|square|traverse)\b)", _sa(r.get('lieu', '')))
    if nom and r.get('lieu') and _sa(nom) not in _sa(r['lieu']) and debut_rue:
        r['lieu'] = f"{nom}, {r['lieu']}"
    elif nom and not r.get('lieu'):
        r['lieu'] = nom
    corps = r.pop('description_corps', '')
    struct = r.get('description', '')
    # Descriptif structuré qui contient du HTML échappé (« &lt;p&gt;Présenté par…&lt;/p&gt;\n », The Events Calendar de
    # La Seyne, 10/12/2026) : balises et « \n » écrits en toutes lettres retirés.
    for _ in range(2):
        if re.search(r'<\w+[^>]*>|&lt;|&amp;|\\n', struct):
            struct = texte(html.unescape(struct.replace('\\n', '\n')))
    struct = re.sub(r'[ \t]+', ' ', struct).strip()
    if corps and struct and not administrative(struct) and len(struct) >= len(corps):
        r['description'] = presentation_d_abord(struct + ('' if _sa(corps)[:60] in _sa(struct) else '\n' + corps))
    elif corps:
        r['description'] = presentation_d_abord(corps + ('\n' + struct if struct and _sa(struct)[:60] not in _sa(corps) else ''))
    elif struct:
        r['description'] = presentation_d_abord(struct)
    # Réservation lue dans le descriptif structuré si la page n'en disait rien ailleurs.
    if not r.get('reservation') and r.get('description'):
        e = reservation_de(r['description'])
        if e:
            r['reservation'] = e
    if r.get('reservation_lien') and not r.get('reservation'):
        r['reservation'] = ''
    if r.get('prix'):
        r['prix'] = prix_propre(r['prix']) or r['prix']
    if r.get('description'):
        r['description'] = r['description'][:3000]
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
        # 10/12/2026 : 6 à 8 jours selon l'adresse, pour que les relectures se répartissent sur plusieurs passages au lieu
        # de tomber le même jour (une fiche de Provence Méditerranée coûte 20 s de Crawl-delay).
        ecart = int(hashlib.md5(url.encode()).hexdigest()[:4], 16) % 3 - 1
        return (self.auj - lu).days < FRAICHEUR_JOURS + ecart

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

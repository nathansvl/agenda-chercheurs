"""C38 Cinéma Le Royal, Toulon (art et essai, association), branché le 24/12/2026 après l'accord du 15/12/2026 (DA31).

Accord par Messenger, page Facebook du cinéma, 15/12/2026 à 17 h 37 : « nous n'y voyons aucun inconvénient d'autant que
c'est une initiative non lucrative ». La demande promettait : « que les faits : le titre, les dates et le lieu, avec le
lien vers votre page. Il n'afficherait aucun de vos textes ni aucune image. Le résumé du film servirait seulement à notre
tri […]. Il ne serait jamais publié. » Donc faits et lien ; le texte de la fiche va dans texte_source (jamais affiché,
jamais dans l'instantané public), pour le juge seulement.

Relu le 24/12/2026 : robots.txt vide (tout est permis), aucun robot d'IA banni ; conditions d'utilisation (article 9) :
reproduction soumise à accord, d'où la demande. Format : site Gatsby de Webedia. Les pages des films et des séances sont
remplies par JavaScript (aucune séance dans le HTML) : elles ne sont pas lisibles proprement et ne sont pas lues. Les
événements (ciné-débats, avant-premières, rencontres) le sont : liste dans le plan du site (sitemap-0.xml) et dans la page
/evenements/, puis chaque fiche /evenements/<n>-<nom>/ porte un objet schema.org Event (nom, date et heure, mot-clé du
genre : « Ciné-débat », « Avant-première »…, phrase de présentation).
Un événement = un ciné-débat (c.debat), à date unique, jugé seul.
"""
import re

from . import commun as c

CODE = 'C38'
BASE = 'https://www.cineroyaltoulon.com'
LIEU = 'Cinéma Le Royal, 2 rue du Docteur Jean Bertholet, Toulon'
VILLE = 'Toulon'
MAX_FICHES = 40


def fiches(plan, page):
    vus = re.findall(r'<loc>\s*(https://www\.cineroyaltoulon\.com/evenements/\d+-[^<\s]+)\s*</loc>', plan or '')
    vus += [BASE + h for h in re.findall(r'href="(/evenements/\d+-[^"]+)"', page or '')]
    return list(dict.fromkeys(u if u.endswith('/') else u + '/' for u in vus))


def evenement(page, url):
    """Événement C38 tiré de la fiche (objet Event), ou None (passé, annulé, illisible)."""
    for o in c.jsonld_evenements(page):
        nom = c.ligne(o.get('name') or '')
        debut = str(o.get('startDate') or '')
        jour = c.date_iso(debut)
        if not nom or not jour or str(o.get('eventStatus') or '').endswith(('Cancelled', 'Postponed')):
            continue
        genre = c.ligne(str(o.get('keywords') or '')).split(',')[0].strip()
        titre = f'{genre} : {nom}' if genre and not c.sans_accents(nom).startswith(c.sans_accents(genre)) else nom
        # Pour le tri seulement (texte_source) : la phrase de l'objet Event et le texte de la fiche.
        corps = page.split('<main', 1)[-1]
        synopsis = ' '.join(x for x in [c.ligne(o.get('description') or ''), c.ligne(corps)[:1800]] if x)
        e = c.debat(CODE, titre, jour, url, lieu=LIEU, ville=VILLE, heure=c.hhmm(debut[11:16]), source_url=BASE + '/evenements/',
                    synopsis=synopsis, ident=re.search(r'/evenements/(\d+)', url).group(1) + f'-{jour}', film_titre=nom)
        if e:
            e['producteur'] = 'Cinéma Le Royal'
            e['categories'] = ['Cinéma', genre or 'Ciné-débat']
        return e
    return None


def collecter(web, journal):
    plan = web.get(BASE + '/sitemap-0.xml')
    liste = web.get(BASE + '/evenements/')
    if not plan and not liste:
        journal(f'  {CODE} Le Royal : plan du site et page des événements illisibles')
        return []
    ia = web.ia_permise(BASE + '/')
    sortie, lues = [], 0
    for url in fiches(plan, liste)[:MAX_FICHES]:
        if web.epuise():
            break
        page = web.get(url)
        lues += 1
        e = evenement(page or '', url)
        if e:
            if not ia:
                e.pop('texte_source', None)
            sortie.append(e)
    journal(f'  {CODE} Le Royal : {lues} fiches d\'événements lues, {len(sortie)} à venir')
    return sortie

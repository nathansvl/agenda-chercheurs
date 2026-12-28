"""C37 Cinémas Olbia, Hyères (art et essai, 6 salles).

Relu le 14/12/2026 :
- robots.txt : « User-agent: * » sans aucune règle (plus un Sitemap), aucun robot d'IA nommé ;
- mentions légales (/mentions-legales.php) : éditeur SAS Cinémas Olbia, 4 rue Soldat Bellon, Hyères,
  webmaster@cinemasolbia.com ; aucune clause sur la reproduction ou l'extraction, seulement « Copyright © 2026
  cinemasolbia.com / Tous droits réservés » en pied de page ; conditions de vente (CGV Cinetik) sans objet ici ;
- format : le repérage indiquait le programme hebdomadaire en PDF (medias/files/pdf/programme-hebdomadaire_NN.pdf).
  Testé le 14/12 : texte du PDF mal ordonné, titres parfois en image (« Avengers » absent du texte), synopsis et horaires
  mêlés d'un film à l'autre : inutilisable sans risque d'erreur. Retenu à la place : la fiche HTML de chaque film
  (<titre>-cinemasolbia-hyeres-fNNNN.php), liée depuis l'accueil, dont la grille « Horaires & E-Tickets » range les
  séances par colonne datée (id="col-<horodatage Unix de minuit, heure de Paris>", une balise <h4> par séance), sur
  quatre semaines environ. Même site, mêmes faits, plus juste.
Ce qui est pris : titre, jours de séance, lieu, lien de la fiche. ia=False en dur (décision du repérage) : aucun texte
gardé, le synopsis n'est pas lu. Un film = un événement (c.film) ; une séance unique présentée par une association
(Ciné-feel, ciné-club, ciné-débat, rencontre) = c.debat à part.
Plafond : 150 fiches par passage.
"""
import datetime as dt
import re

from . import commun as c

CODE = 'C37'
BASE = 'https://www.cinemasolbia.com/'
LIEU = 'Cinémas Olbia, 4 rue du Soldat Bellon, 83400 Hyères'
VILLE = 'Hyères'
MAX_FICHES = 150
SPECIAL = re.compile(r'cin[ée][- ]?feel|cin[ée][- ]?club|cin[ée][- ]?d[ée]bat|rencontre avec|en pr[ée]sence d|'
                     r'suivie? d.un d[ée]bat|avant-premi[eè]re', re.I)


def _jour(ts):
    # Minuit à Paris en horodatage Unix : +6 h tombe toujours dans le bon jour (UTC+1 ou UTC+2).
    return dt.datetime.utcfromtimestamp(int(ts) + 6 * 3600).date()


def seances(page):
    """{jour: [heures]} lus dans la grille des séances de la fiche."""
    out = {}
    blocs = re.split(r'id="col-(\d{9,11})"', page or '')
    for i in range(1, len(blocs) - 1, 2):
        heures = re.findall(r'<h4>\s*(\d{1,2})h\s*(\d{2})min\s*</h4>', blocs[i + 1].split('id="col-')[0])
        if heures:
            out.setdefault(_jour(blocs[i]), []).extend(f'{int(h):02d}:{m}' for h, m in heures)
    return out


def lire(web, url):
    """Pages en ISO-8859-1 (<meta charset="iso-8859-1">) sans charset dans l'en-tête HTTP : décodées ici."""
    brut = web.get(url, binaire=True)
    if not brut:
        return None
    try:
        return brut.decode('utf-8')
    except UnicodeDecodeError:
        return brut.decode('cp1252', 'replace')


def titre_de(page):
    m = re.search(r'<title>\s*([^<]+?)\s*</title>', page or '', re.I)
    return c.ligne(m.group(1)) if m else ''


def collecter(web, journal):
    accueil = lire(web, BASE)
    if not accueil:
        journal(f'  {CODE} Olbia : accueil illisible')
        return []
    fiches = list(dict.fromkeys(re.findall(r'href="([a-z0-9\-]+-cinemasolbia-hyeres-f\d+\.php)"', accueil)))
    sortie, lues = [], 0
    for f in fiches[:MAX_FICHES]:
        if web.epuise():
            break
        url = BASE + f
        page = lire(web, url)
        lues += 1
        if not page:
            continue
        titre = titre_de(page)
        jours = {d: h for d, h in seances(page).items() if d >= c.AUJ}
        if not titre or not jours:
            continue
        ident = re.search(r'-f(\d+)\.php$', f).group(1)
        texte_fiche = c.ligne(page.split('Horaires &amp; E-Tickets')[0][-6000:])
        nb = sum(len(h) for h in jours.values())
        if nb == 1 and SPECIAL.search(texte_fiche):
            jour = next(iter(jours))
            e = c.debat(CODE, titre, jour, url, lieu=LIEU, ville=VILLE, heure=jours[jour][0], source_url=BASE,
                        ia=False, ident=f'f{ident}-{jour}', film_titre=titre)
        else:
            e = c.film(CODE, titre, list(jours), url, lieu=LIEU, ville=VILLE, source_url=BASE, ia=False,
                       ident=f'f{ident}')
            # V3 (28/12/2026) : les séances de chaque jour (« 14 h, 17 h 25 »), lues dans la même grille.
            if e:
                e['faits_var'] = {'horaires': {d.isoformat(): sorted(set(h)) for d, h in jours.items()}}
        if e:
            sortie.append(e)
    journal(f'  {CODE} Olbia : {len(fiches)} fiches à l\'accueil, {lues} lues, {len(sortie)} événements')
    return sortie
